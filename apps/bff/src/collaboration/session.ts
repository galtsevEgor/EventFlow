import { randomUUID } from 'node:crypto';
import { WebSocket } from 'ws';
import { ApiError } from '@eventflow/service-runtime';
import {
  clientFrameSchema,
  type DraftSnapshot,
  type ServerFrame,
  type Member,
} from '@eventflow/collaboration';
import { DocumentAccess } from './access';
import { CollaborationBus } from './bus';
import { DocumentPresence } from './presence';

const DOCUMENT_JOIN_DEADLINE_MS = 5_000;
const DOCUMENT_REFRESH_INTERVAL_MS = 2_000;
const SOCKET_PING_EVERY_TICKS = 5;
const PRESENCE_REBROADCAST_INTERVAL_MS = 10_000;
const SOCKET_CLOSE_GRACE_MS = 1_000;

export class DocumentSession {
  readonly peerId = randomUUID();
  private closed = false;
  private joined = false;
  private alive = true;
  private pending = 0;
  private windowAt = Date.now();
  private messages = 0;
  private processing = Promise.resolve();
  private refreshing = false;
  private readonly timer;
  private readonly joinDeadline;
  private ticks = 0;
  private member: Member | undefined;
  private membersState = '';
  private membersSentAt = 0;

  constructor(
    readonly socket: WebSocket,
    readonly access: DocumentAccess,
    private snapshot: DraftSnapshot,
    private readonly bus: CollaborationBus,
    private readonly presence: DocumentPresence,
    private readonly remove: () => void,
  ) {
    socket.on('error', () => this.stop());
    socket.on('close', () => this.stop());
    socket.on('pong', () => {
      this.alive = true;
    });
    socket.on('message', (data, binary) => {
      if (binary) {
        this.fail(new ApiError(422, 'INVALID_MESSAGE', 'Ожидается сообщение редактора.'));
        return;
      }
      if (Date.now() - this.windowAt >= 1000) {
        this.windowAt = Date.now();
        this.messages = 0;
      }
      if (++this.messages > 20 || this.pending >= 4) {
        this.fail(new ApiError(429, 'EDITOR_BUSY', 'Слишком много изменений.'));
        return;
      }
      this.pending++;
      this.processing = this.processing
        .then(async () => {
          if (this.closed) return;
          const parsed = clientFrameSchema.safeParse(JSON.parse(data.toString()));
          if (!parsed.success)
            throw new ApiError(422, 'INVALID_MESSAGE', 'Некорректное сообщение редактора.');
          if (parsed.data.type === 'join') {
            if (this.joined) throw new ApiError(422, 'INVALID_MESSAGE', 'Повторное начало сессии.');
            this.joined = true;
            clearTimeout(this.joinDeadline);
            this.member = {
              peerId: this.peerId,
              clientId: parsed.data.clientId,
              ...this.access.identity,
              cursor: null,
            };
            await this.syncMembers();
            void this.bus.publish(this.access.target).catch(() => {});
            this.send({ type: 'snapshot', snapshot: this.snapshot, peerId: this.peerId });
            return;
          }
          if (!this.joined)
            throw new ApiError(422, 'INVALID_MESSAGE', 'Сначала откройте документ.');
          if (parsed.data.type === 'presence') {
            await this.access.load();
            this.member!.cursor = parsed.data.cursor;
            await this.syncMembers();
            void this.bus.publish(this.access.target).catch(() => {});
            return;
          }
          const next = await this.access.load({
            epoch: parsed.data.epoch,
            state: parsed.data.state,
          });
          if (next.version >= this.snapshot.version) this.snapshot = next;
          this.send({ type: 'ack', id: parsed.data.id, snapshot: next });
          void this.bus.publish(this.access.target).catch(() => {});
        })
        .catch((error) => this.fail(error))
        .finally(() => {
          this.pending--;
        });
    });
    this.joinDeadline = setTimeout(
      () => this.fail(new ApiError(422, 'JOIN_REQUIRED', 'Время подключения к документу истекло.')),
      DOCUMENT_JOIN_DEADLINE_MS,
    );
    this.timer = setInterval(() => {
      void this.refresh();
      if (++this.ticks % SOCKET_PING_EVERY_TICKS === 0) {
        if (!this.alive) {
          this.stop();
          return;
        }
        this.alive = false;
        socket.ping();
      }
    }, DOCUMENT_REFRESH_INTERVAL_MS);
    this.send({ type: 'snapshot', snapshot, peerId: this.peerId });
  }

  send(frame: ServerFrame) {
    if (this.closed || this.socket.readyState !== WebSocket.OPEN) return;
    if (this.socket.bufferedAmount > 256 * 1024) {
      this.stop();
      return;
    }
    this.socket.send(JSON.stringify(frame));
  }
  async refresh() {
    if (this.closed || this.refreshing) return;
    this.refreshing = true;
    try {
      const next = await this.access.load();
      if (this.closed) return;
      await this.syncMembers();
      const changedEpoch = next.epoch !== this.snapshot.epoch;
      if (
        changedEpoch ||
        next.version > this.snapshot.version ||
        next.canEdit !== this.snapshot.canEdit
      ) {
        if (changedEpoch || next.version >= this.snapshot.version) this.snapshot = next;
        this.send({ type: 'snapshot', snapshot: this.snapshot, peerId: this.peerId });
      }
    } catch (error) {
      this.fail(error);
    } finally {
      this.refreshing = false;
    }
  }
  private async syncMembers() {
    if (!this.member || this.closed) return;
    const members = await this.presence.touch(this.access.target, this.member);
    if (this.closed) {
      await this.presence.leave(this.access.target, this.peerId);
      return;
    }
    const state = JSON.stringify(members);
    // Awareness expires remote cursors after 30 seconds, even if the peer stays idle.
    if (
      state !== this.membersState ||
      Date.now() - this.membersSentAt >= PRESENCE_REBROADCAST_INTERVAL_MS
    ) {
      this.membersState = state;
      this.membersSentAt = Date.now();
      this.send({ type: 'members', members });
    }
  }
  fail(error: unknown) {
    const status =
      error instanceof ApiError ? error.getStatus() : error instanceof SyntaxError ? 422 : 503;
    const problem =
      error instanceof ApiError
        ? (error.getResponse() as { code: string; message: string })
        : { code: 'COLLABORATION_UNAVAILABLE', message: 'Редактор временно недоступен.' };
    this.send({ type: 'error', ...problem });
    this.stop(status === 503 || status === 429 ? 1013 : 1008);
  }
  stop(code = 1013) {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.joinDeadline);
    this.remove();
    void this.presence
      .leave(this.access.target, this.peerId)
      .then(() => this.bus.publish(this.access.target))
      .catch(() => {});
    this.socket.close(code);
    const deadline = setTimeout(() => this.socket.terminate(), SOCKET_CLOSE_GRACE_MS);
    deadline.unref();
    this.socket.once('close', () => clearTimeout(deadline));
  }
}
