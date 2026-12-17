import {
  Y,
  serverFrameSchema,
  cursorSchema,
  MAX_DOCUMENT_BYTES,
  type Member,
  type DraftSnapshot,
} from '@eventflow/collaboration';
import { Awareness } from 'y-protocols/awareness';
import { cacheKey, loadCopy, saveCopy, copyGeneration, type CachedDraft } from './cache';
import { PeerAwareness, REMOTE } from './awareness';

const DOCUMENT_SEND_DEBOUNCE_MS = 300;
const PRESENCE_SEND_DEBOUNCE_MS = 150;
const LOCAL_PERSIST_DEBOUNCE_MS = 350;
const COLLABORATION_JOIN_TIMEOUT_MS = 7_000;
const DOCUMENT_ACK_TIMEOUT_MS = 5_000;
const RECONNECT_INITIAL_DELAY_MS = 500;
const RECONNECT_MAX_DELAY_MS = 10_000;
const RECONNECT_MAX_EXPONENT = 5;
const MAX_CONSECUTIVE_PRE_OPEN_FAILURES = 2;

export type EditorStatus = {
  ready: boolean;
  canEdit: boolean;
  connection: 'connecting' | 'online' | 'offline' | 'unavailable' | 'blocked';
  dirty: boolean;
  error: string;
  copyError: string;
  members: Member[];
};

export function encodeDocument(doc: Y.Doc) {
  const bytes = Y.encodeStateAsUpdate(doc);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(binary);
}
const decode = (state: string) => Uint8Array.from(atob(state), (char) => char.charCodeAt(0));

export class DraftClient {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);
  private readonly peers = new PeerAwareness(this.awareness);
  private readonly key;
  private cached: CachedDraft | null = null;
  private epoch = '';
  private generation = 0;
  private acknowledged = 0;
  private inflight: CachedDraft['inflight'] = null;
  private socket: WebSocket | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private sending: ReturnType<typeof setTimeout> | undefined;
  private cursorTimer: ReturnType<typeof setTimeout> | undefined;
  private persistTimer: ReturnType<typeof setTimeout> | undefined;
  private persistPending = false;
  private stopped = false;
  private received = false;
  private attempts = 0;
  private preOpenFailures = 0;
  private sentId = '';
  private acknowledgementTimer: ReturnType<typeof setTimeout> | undefined;
  private connectDeadline: ReturnType<typeof setTimeout> | undefined;
  private readonly copyGeneration = copyGeneration();
  status: EditorStatus = {
    ready: false,
    canEdit: false,
    connection: 'connecting',
    dirty: false,
    error: '',
    copyError: '',
    members: [],
  };

  constructor(
    readonly organizationId: string,
    readonly eventId: string,
    subject: string,
    private readonly changed: (status: EditorStatus) => void,
    private readonly saved: () => void,
  ) {
    this.key = cacheKey(subject, organizationId, eventId);
    try {
      this.cached = loadCopy(sessionStorage, this.key);
      if (this.cached) {
        Y.applyUpdate(this.doc, decode(this.cached.state), REMOTE);
        this.generation = this.cached.generation;
        this.acknowledged = this.cached.acknowledged;
        this.inflight = this.cached.inflight;
        this.epoch = this.cached.epoch;
      }
    } catch {
      this.status.copyError =
        'Не удалось прочитать локальную копию. Она сохранена в хранилище вкладки; автоматическая перезапись остановлена.';
      this.status.connection = 'blocked';
      this.emit();
      return;
    }
    this.doc.on('update', (_bytes: Uint8Array, origin: unknown) => {
      if (origin === REMOTE) return;
      this.generation++;
      this.schedulePersist();
      this.emit();
      clearTimeout(this.sending);
      this.sending = setTimeout(() => this.flush(), DOCUMENT_SEND_DEBOUNCE_MS);
    });
    this.awareness.on('update', (_change: unknown, origin: unknown) => {
      if (origin === REMOTE || this.stopped) return;
      clearTimeout(this.cursorTimer);
      this.cursorTimer = setTimeout(() => {
        const cursor = cursorSchema.safeParse(this.awareness.getLocalState()?.cursor ?? null);
        if (cursor.success && this.received) this.send({ type: 'presence', cursor: cursor.data });
      }, PRESENCE_SEND_DEBOUNCE_MS);
    });
    window.addEventListener('online', this.handleOnline);
    window.addEventListener('pagehide', this.onPageHide);
    window.addEventListener('beforeunload', this.beforeUnload);
    this.connect();
  }

  private readonly handleOnline = () => {
    if (this.status.connection === 'offline') {
      this.reconnect();
    }
  };

  private readonly onPageHide = () => {
    this.flushPersist();
  };

  private readonly beforeUnload = (event: BeforeUnloadEvent) => {
    this.flushPersist();
    if (this.generation > this.acknowledged) {
      event.preventDefault();
      event.returnValue = '';
    }
  };

  readonly reconnect = () => {
    if (this.stopped || this.status.connection === 'blocked') return;
    clearTimeout(this.retry);
    if (this.socket && this.socket.readyState !== WebSocket.CLOSED) return;
    this.preOpenFailures = 0;
    this.attempts = 0;
    this.status.error = '';
    this.connect();
  };

  private emit() {
    this.status = { ...this.status, dirty: this.generation > this.acknowledged || !!this.inflight };
    this.changed(this.status);
  }

  private schedulePersist() {
    if (!this.epoch) return;
    this.persistPending = true;
    clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.flushPersist();
    }, LOCAL_PERSIST_DEBOUNCE_MS);
  }

  private flushPersist() {
    clearTimeout(this.persistTimer);
    this.persistTimer = undefined;
    if (!this.persistPending) return;
    this.persistPending = false;
    this.persist();
  }

  private persist() {
    clearTimeout(this.persistTimer);
    this.persistTimer = undefined;
    this.persistPending = false;
    if (!this.epoch || copyGeneration() !== this.copyGeneration) return;
    try {
      saveCopy(sessionStorage, this.key, {
        epoch: this.epoch,
        state: encodeDocument(this.doc),
        generation: this.generation,
        acknowledged: this.acknowledged,
        inflight: this.inflight,
        updatedAt: Date.now(),
      });
      this.status.copyError = '';
    } catch {
      this.status.copyError = 'Локальная копия недоступна. Скачайте текст перед закрытием.';
    }
  }

  private send(frame: unknown) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(frame));
  }

  private markUnavailable(message?: string) {
    clearTimeout(this.retry);
    this.retry = undefined;
    this.status.connection = 'unavailable';
    this.status.canEdit = false;
    this.status.error =
      message ||
      'Совместное редактирование в реальном времени недоступно на текущем сервере. Используйте кнопку «Редактировать» в карточке мероприятия.';
    this.emit();
  }

  private probeSocketEndpoint(socketPath: string) {
    if (typeof fetch !== 'function') return;
    void fetch(socketPath, { method: 'HEAD', credentials: 'same-origin' })
      .then((response) => {
        void response.body?.cancel?.().catch(() => {});
        if (this.stopped || this.received || this.epoch || this.status.connection === 'unavailable')
          return;
        if (
          response.status === 404 ||
          response.status === 405 ||
          response.status === 501 ||
          (response.status >= 200 && response.status < 300)
        ) {
          this.socket?.close();
          this.markUnavailable();
        }
      })
      .catch(() => {});
  }

  private connect() {
    this.received = false;
    this.sentId = '';
    this.status.connection = 'connecting';
    this.emit();
    const socketPath =
      '/api/v1/organizations/' +
      this.organizationId +
      '/events/' +
      this.eventId +
      '/collaboration/socket';
    const url = new URL(socketPath, location.origin);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';

    let socket: WebSocket;
    try {
      socket = this.socket = new WebSocket(url);
    } catch {
      this.markUnavailable();
      return;
    }

    let opened = false;
    clearTimeout(this.connectDeadline);
    this.connectDeadline = setTimeout(() => {
      if (!this.received && this.socket === socket) socket.close();
    }, COLLABORATION_JOIN_TIMEOUT_MS);

    socket.onopen = () => {
      opened = true;
      this.preOpenFailures = 0;
      this.send({ type: 'join', clientId: this.doc.clientID });
    };

    socket.onmessage = (event) => {
      if (this.stopped || this.socket !== socket) return;
      try {
        const parsed = serverFrameSchema.safeParse(JSON.parse(event.data));
        if (!parsed.success) throw new Error('Некорректный ответ редактора.');
        const frame = parsed.data;
        if (frame.type === 'error') {
          if (frame.code === 'COLLABORATION_UNAVAILABLE') {
            this.markUnavailable(frame.message);
            socket.close();
            return;
          }
          this.status.error = frame.message;
          if (frame.code !== 'EDITOR_BUSY') {
            this.status.connection = 'blocked';
            this.status.canEdit = false;
          }
          this.emit();
          return;
        }
        if (frame.type === 'members') {
          this.status.members = frame.members;
          this.peers.update(frame.members);
          this.emit();
          return;
        }
        if (!this.accept(frame.snapshot)) return;
        if (frame.type === 'ack' && this.inflight?.id === frame.id) {
          clearTimeout(this.acknowledgementTimer);
          this.sentId = '';
          this.acknowledged = this.inflight.generation;
          this.inflight = null;
          this.persist();
          this.saved();
        }
        this.emit();
        this.flush();
      } catch {
        this.status.error = 'Не удалось синхронизировать документ. Скачайте локальный текст.';
        this.status.connection = 'blocked';
        this.status.canEdit = false;
        this.emit();
        socket.close();
      }
    };

    socket.onerror = () => {
      /* onclose handles bounded retry or unavailability transition. */
    };

    socket.onclose = (event) => {
      if (this.stopped || this.socket !== socket) return;
      clearTimeout(this.connectDeadline);
      const hadSnapshot = this.received;
      this.received = false;
      this.status.members = [];
      this.peers.update([]);
      if (this.status.connection === 'blocked' || this.status.connection === 'unavailable') {
        this.emit();
        return;
      }
      const transientClose = event?.code === 1012 || event?.code === 1013;
      if (!opened && !hadSnapshot && !this.epoch && !transientClose) {
        this.preOpenFailures++;
        if (this.preOpenFailures >= MAX_CONSECUTIVE_PRE_OPEN_FAILURES) {
          this.markUnavailable();
          return;
        }
        this.probeSocketEndpoint(socketPath);
      }
      this.status.connection = 'offline';
      this.emit();
      clearTimeout(this.retry);
      this.retry = setTimeout(
        () => {
          if (this.stopped || this.status.connection !== 'offline') return;
          this.connect();
        },
        Math.min(
          RECONNECT_MAX_DELAY_MS,
          RECONNECT_INITIAL_DELAY_MS * 2 ** Math.min(this.attempts++, RECONNECT_MAX_EXPONENT),
        ),
      );
    };
  }

  private accept(snapshot: DraftSnapshot) {
    if (this.epoch && snapshot.epoch !== this.epoch) {
      this.status.error = 'Версия документа изменилась. Локальная копия сохранена; скачайте её.';
      this.status.connection = 'blocked';
      this.status.canEdit = false;
      this.emit();
      this.socket?.close();
      return false;
    }
    this.epoch = snapshot.epoch;
    Y.applyUpdate(this.doc, decode(snapshot.state), REMOTE);
    this.received = true;
    clearTimeout(this.connectDeadline);
    this.attempts = 0;
    this.preOpenFailures = 0;
    this.status.ready = true;
    this.status.connection = 'online';
    this.status.error = '';
    this.status.canEdit = snapshot.canEdit;
    if (!snapshot.canEdit && this.generation > this.acknowledged)
      this.status.error =
        'Доступ только для чтения. Ваши неподтверждённые правки доступны для скачивания.';
    this.persist();
    return true;
  }

  private flush() {
    if (!this.received || !this.status.canEdit || this.status.connection !== 'online') return;
    if (!this.inflight && this.generation > this.acknowledged) {
      const state = encodeDocument(this.doc);
      if (decode(state).byteLength > MAX_DOCUMENT_BYTES) {
        this.status.error = 'Документ достиг лимита. Скачайте текст и сохраните его отдельно.';
        this.status.connection = 'blocked';
        this.status.canEdit = false;
        this.emit();
        this.socket?.close();
        return;
      }
      this.inflight = {
        id: crypto.randomUUID(),
        epoch: this.epoch,
        state,
        generation: this.generation,
      };
      this.persist();
    }
    if (this.inflight && this.sentId !== this.inflight.id) {
      const { id, epoch, state } = this.inflight;
      this.sentId = id;
      this.send({ type: 'update', id, epoch, state });
      clearTimeout(this.acknowledgementTimer);
      this.acknowledgementTimer = setTimeout(() => {
        this.sentId = '';
        this.flush();
      }, DOCUMENT_ACK_TIMEOUT_MS);
    }
  }

  destroy() {
    this.flushPersist();
    this.stopped = true;
    clearTimeout(this.retry);
    clearTimeout(this.sending);
    clearTimeout(this.cursorTimer);
    clearTimeout(this.persistTimer);
    clearTimeout(this.acknowledgementTimer);
    clearTimeout(this.connectDeadline);
    window.removeEventListener('online', this.handleOnline);
    window.removeEventListener('pagehide', this.onPageHide);
    window.removeEventListener('beforeunload', this.beforeUnload);
    this.socket?.close();
    this.awareness.destroy();
    this.doc.destroy();
  }
}
