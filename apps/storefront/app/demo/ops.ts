import { createHash } from 'node:crypto';
import type { Schemas } from '@eventflow/api-client';
import { opsQuerySchema } from '@eventflow/event-contracts';
import { DEMO_EVENTS, DEMO_SEED_ORDER_ID } from './data';

export type OpsService = 'payments' | 'catalog' | 'tickets';
export type OpsKind = Schemas['OpsIssue']['kind'];

export type StoredOpsIssue = {
  service: OpsService;
  issue: Schemas['OpsIssue'];
  facts: Schemas['OpsDetail']['facts'];
  actions: Schemas['OpsAction'][];
  syntheticOrder?: Schemas['OpsOrder'] | null;
};

export type OpsOrderLike = {
  id: string;
  saleId: string;
  state: string;
  totalMinor: number;
  seatIds: string[];
};

export function seedDemoOpsIssues(now = Date.now()): StoredOpsIssue[] {
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const ahead = (minutes: number) => new Date(now + minutes * 60_000).toISOString();

  return [
    {
      service: 'payments',
      issue: {
        id: '91111111-1111-4111-8111-000000000001',
        kind: 'payment',
        state: 'NEEDS_RECONCILIATION',
        code: 'PROVIDER_TIMEOUT',
        orderId: DEMO_SEED_ORDER_ID,
        recordedAt: ago(42),
        traceId: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4',
      },
      facts: {
        amountMinor: DEMO_EVENTS[0]!.tiers.parter * 2,
        currency: 'EUR',
        bookingState: 'PENDING',
        attempts: 2,
        nextRunAt: ahead(5),
      },
      actions: [
        {
          key: '92222222-2222-4222-8222-000000000001',
          actor: 'system:payments-reconciler',
          actorType: 'SERVICE',
          reason: 'Таймаут ответа платёжного провайдера при подтверждении',
          createdAt: ago(40),
          traceId: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4',
        },
      ],
    },
    {
      service: 'payments',
      issue: {
        id: '91111111-1111-4111-8111-000000000002',
        kind: 'refund',
        state: 'REQUIRES_REVIEW',
        code: 'REFUND_TIMEOUT',
        orderId: '44444444-4444-4444-8444-000000000099',
        recordedAt: ago(95),
        traceId: 'b1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d5',
      },
      facts: {
        amountMinor: DEMO_EVENTS[1]!.tiers.parter,
        currency: 'EUR',
        attempts: 3,
        nextRunAt: null,
      },
      actions: [
        {
          key: '92222222-2222-4222-8222-000000000002',
          actor: 'system:refund-worker',
          actorType: 'SERVICE',
          reason: 'Повторный запрос возврата требует сверки с провайдером',
          createdAt: ago(90),
          traceId: 'b1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d5',
        },
      ],
      syntheticOrder: {
        id: '44444444-4444-4444-8444-000000000099',
        saleId: DEMO_EVENTS[1]!.event.id,
        state: 'CONFIRMED',
        totalMinor: DEMO_EVENTS[1]!.tiers.parter,
        currency: 'EUR',
        seatCount: 1,
      },
    },
    {
      service: 'payments',
      issue: {
        id: 'evt_demo_webhook_001',
        kind: 'webhook',
        state: 'REQUIRES_REVIEW',
        code: 'UNKNOWN_PAYMENT_INTENT',
        orderId: null,
        recordedAt: ago(150),
        traceId: null,
      },
      facts: {
        attempts: 1,
        nextRunAt: null,
      },
      actions: [],
    },
    {
      service: 'catalog',
      issue: {
        id: '91111111-1111-4111-8111-000000000003',
        kind: 'mail',
        state: 'DEAD',
        code: 'SMTP_REJECTED',
        orderId: null,
        recordedAt: ago(180),
        traceId: null,
      },
      facts: {
        attempts: 5,
        nextRunAt: ago(120),
      },
      actions: [
        {
          key: '92222222-2222-4222-8222-000000000003',
          actor: 'system:catalog-mailer',
          actorType: 'SERVICE',
          reason: 'Письмо-приглашение отклонено почтовым релеем',
          createdAt: ago(120),
          traceId: null,
        },
      ],
    },
    {
      service: 'tickets',
      issue: {
        id: '91111111-1111-4111-8111-000000000004',
        kind: 'mail',
        state: 'DEAD',
        code: 'DELIVERY_BOUNCED',
        orderId: DEMO_SEED_ORDER_ID,
        recordedAt: ago(65),
        traceId: 'c1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d6',
      },
      facts: {
        attempts: 4,
        nextRunAt: ago(30),
      },
      actions: [
        {
          key: '92222222-2222-4222-8222-000000000004',
          actor: 'system:tickets-delivery',
          actorType: 'SERVICE',
          reason: 'Повторная отправка письма с билетами исчерпала попытки',
          createdAt: ago(30),
          traceId: 'c1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d6',
        },
      ],
    },
  ];
}

export function opsIssueVersion(entry: StoredOpsIssue): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        service: entry.service,
        kind: entry.issue.kind,
        id: entry.issue.id,
        state: entry.issue.state,
        attempts: entry.facts.attempts,
        actions: entry.actions.map((a) => a.key),
      }),
    )
    .digest('hex');
}

export function isOpsIssueRecoverable(entry: StoredOpsIssue): boolean {
  if (entry.service === 'payments') {
    if (entry.issue.kind === 'payment') {
      return ['NEEDS_RECONCILIATION', 'REQUIRES_REVIEW'].includes(entry.issue.state);
    }
    if (entry.issue.kind === 'refund') {
      return ['UNKNOWN', 'REQUIRES_REVIEW'].includes(entry.issue.state);
    }
    return false;
  }
  return entry.issue.kind === 'mail' && entry.issue.state === 'DEAD';
}

export function buildOpsDetail(
  entry: StoredOpsIssue,
  orders: OpsOrderLike[],
): Schemas['OpsDetail'] {
  let order: Schemas['OpsOrder'] | null = null;
  let orderStatus: Schemas['OpsDetail']['orderStatus'] = 'none';
  if (entry.issue.orderId) {
    const found = orders.find((o) => o.id === entry.issue.orderId);
    if (found) {
      order = {
        id: found.id,
        saleId: found.saleId,
        state: found.state,
        totalMinor: found.totalMinor,
        currency: 'EUR',
        seatCount: found.seatIds.length,
      };
      orderStatus = 'available';
    } else if (entry.syntheticOrder) {
      order = entry.syntheticOrder;
      orderStatus = 'available';
    } else {
      orderStatus = 'missing';
    }
  }
  return {
    issue: entry.issue,
    version: opsIssueVersion(entry),
    recoverable: isOpsIssueRecoverable(entry),
    facts: entry.facts,
    actions: entry.actions.slice(0, 20),
    order,
    orderStatus,
    traceUrl: null,
  };
}

export function queryOpsServicePage(
  issues: StoredOpsIssue[],
  service: OpsService,
  rawQuery: Record<string, string>,
): Schemas['OpsPage'] {
  const parsed = opsQuerySchema.parse(rawQuery);
  const matching = issues
    .filter((entry) => entry.service === service)
    .map((entry) => entry.issue)
    .filter(
      (issue) =>
        (!parsed.kind || issue.kind === parsed.kind) &&
        (!parsed.orderId || issue.orderId === parsed.orderId),
    )
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt) || a.id.localeCompare(b.id));

  const cursor = parsed.cursor;
  const afterCursor = cursor
    ? matching.filter((item) => {
        if (item.recordedAt < cursor.at) return true;
        if (item.recordedAt > cursor.at) return false;
        return item.kind + ':' + item.id > cursor.kind + ':' + cursor.id;
      })
    : matching;

  const items = afterCursor.slice(0, parsed.limit);
  const last = items.at(-1);
  const nextCursor =
    afterCursor.length > parsed.limit && last
      ? Buffer.from(JSON.stringify({ at: last.recordedAt, kind: last.kind, id: last.id })).toString(
          'base64url',
        )
      : null;

  return { items, nextCursor };
}
