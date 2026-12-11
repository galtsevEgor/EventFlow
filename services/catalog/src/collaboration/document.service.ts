import { createHash } from 'node:crypto';
import { ApiError, type UserIdentity } from '@eventflow/service-runtime';
import { Y, readDocument, type DraftSnapshot } from '@eventflow/collaboration';
import { Database } from '../database';
import type { Prisma } from '../generated/client';
import { lockOrganization, requireMembership } from '../organizations/access';

function initialSnapshot(eventId: string, description: string) {
  // A read-only preview and the first editable snapshot share the same initial Yjs state.
  const seed = createHash('sha256')
    .update(JSON.stringify([eventId, description]))
    .digest();
  seed[6] = (seed[6]! & 0x0f) | 0x80;
  seed[8] = (seed[8]! & 0x3f) | 0x80;
  const hex = seed.subarray(0, 16).toString('hex');
  const epoch = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  const doc = new Y.Doc();
  try {
    doc.clientID = seed.readUInt32BE(16);
    doc.getText('description').insert(0, description);
    const { state } = readDocument(Y.encodeStateAsUpdate(doc));
    return { epoch, state };
  } finally {
    doc.destroy();
  }
}

export class DraftDocumentService {
  constructor(private readonly db: Database) {}

  private async access(
    tx: Prisma.TransactionClient,
    actor: UserIdentity,
    organizationId: string,
    eventId: string,
  ) {
    await lockOrganization(tx, organizationId);
    const member = await requireMembership(tx, actor, organizationId);
    const event = await tx.eventDraft.findFirst({
      where: {
        id: eventId,
        organizationId,
        ...(member.role === 'STAFF'
          ? { assignments: { some: { userSubject: actor.subject } } }
          : {}),
      },
      include: { publication: true, document: true },
    });
    if (!event) throw new ApiError(404, 'NOT_FOUND', 'Черновик не найден.');
    if (event.publication)
      throw new ApiError(
        409,
        'DRAFT_CLOSED',
        'Совместное редактирование завершено: публикация уже началась.',
      );
    return { event, canEdit: member.role !== 'STAFF' };
  }

  async run(
    actor: UserIdentity,
    organizationId: string,
    eventId: string,
    update?: { epoch: string; state: string },
  ): Promise<DraftSnapshot> {
    return this.db.$transaction(async (tx) => {
      const { event, canEdit } = await this.access(tx, actor, organizationId, eventId);
      if (update && !canEdit)
        throw new ApiError(403, 'FORBIDDEN', 'Доступен только просмотр черновика.');
      let document = event.document;
      if (!document) {
        const { epoch, state } = initialSnapshot(event.id, event.description);
        if (!canEdit)
          return {
            epoch,
            state: Buffer.from(state).toString('base64'),
            version: 1,
            canEdit,
            description: event.description,
          };
        document = await tx.draftDocument.create({ data: { eventId, epoch, state } });
      }
      if (update && update.epoch !== document.epoch)
        throw new ApiError(
          409,
          'DOCUMENT_CHANGED',
          'Открыта другая версия документа. Сохраните локальные правки отдельно.',
        );
      let current = { state: new Uint8Array(document.state), text: event.description };
      if (update) {
        try {
          current = readDocument(document.state, Buffer.from(update.state, 'base64'));
        } catch {
          throw new ApiError(
            422,
            'INVALID_DOCUMENT',
            'Изменения не приняты: проверьте формат и лимит описания.',
          );
        }
      }
      let version = document.version;
      if (!Buffer.from(current.state).equals(Buffer.from(document.state))) {
        const saved = await tx.draftDocument.update({
          where: { eventId },
          data: { state: current.state, version: { increment: 1 } },
        });
        version = saved.version;
        if (current.text !== event.description) {
          await tx.eventDraft.update({
            where: { id: eventId },
            data: { description: current.text, revision: { increment: 1 } },
          });
          await tx.auditEntry.create({
            data: {
              organizationId,
              actorSubject: actor.subject,
              action: 'draft.description.updated',
              targetId: eventId,
              details: { version },
            },
          });
        }
      }
      return {
        epoch: document.epoch,
        state: Buffer.from(current.state).toString('base64'),
        version,
        canEdit,
        description: current.text,
      };
    });
  }
}
