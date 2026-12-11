import {
  createHash,
  createHmac,
  generateKeyPairSync,
  randomBytes,
  sign,
  timingSafeEqual,
  type KeyObject,
} from 'node:crypto';
import type { Schemas } from '@eventflow/api-client';
import type {
  AnalyticsReportData,
  BrowserAnalyticsEvent,
  OfflineManifest,
  RecommendationPage,
} from '@eventflow/event-contracts';
import {
  analyticsPeriodSchema,
  MAX_RECOMMENDATION_FAVORITES,
  MAX_RECOMMENDATIONS_PAGE_SIZE,
  RECOMMENDATIONS_DEFAULT_PAGE_SIZE,
} from '@eventflow/event-contracts';
import type { Search } from '../catalog-api';
import { priceMinor, SearchInputError } from '../search-api';
import {
  DEMO_ACTOR_ID,
  DEMO_AUDIT,
  DEMO_DRAFT_EVENT_ID,
  DEMO_EVENT_INTERESTS,
  DEMO_EVENTS,
  DEMO_INVITATIONS,
  DEMO_MEMBERS,
  DEMO_ORG_ID,
  DEMO_SEED_ATTEMPT_ID,
  DEMO_SEED_ORDER_ID,
  DEMO_VENUE_MAP,
  type DemoEventMeta,
} from './data';
import { seedDemoOpsIssues, type StoredOpsIssue } from './ops';
import { DemoValidationError, isIsoDate } from './validation';

export const DEMO_COOKIE_NAME = 'ef-demo-sid';
const MAX_DEMO_SESSIONS = 250;
const DEMO_SESSION_TTL_MS = 24 * 60 * 60 * 1_000;
const MAX_STORED_ANALYTICS_EVENTS = 500;
const MAX_IDEMPOTENCY_ENTRIES = 200;

export type StoredOrderItem = {
  seatId: string;
  categoryName: string;
  row: number;
  number: number;
  priceMinor: number;
};

export type StoredTicket = {
  id: string;
  row: number;
  number: number;
  categoryName: string;
  code: string;
  qrHash: string;
};

export type StoredRefund = Schemas['OrderRefund'];

export type StoredOrder = {
  id: string;
  saleId: string;
  organizationId: string;
  title: string;
  state: 'HELD' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED' | 'REFUNDED';
  seatIds: string[];
  items: StoredOrderItem[];
  totalMinor: number;
  createdAt: string;
  expiresAt: string;
  confirmedAt?: string;
  attemptId?: string;
  paymentState?:
    | 'CREATED'
    | 'REQUIRES_ACTION'
    | 'PROCESSING'
    | 'SUCCEEDED'
    | 'CANCELLED'
    | 'NEEDS_RECONCILIATION'
    | 'REQUIRES_REVIEW';
  refund?: StoredRefund | null;
  tickets?: StoredTicket[];
};

export type StoredDraft = Schemas['Draft'];

export type StoredCover = {
  bytes: Uint8Array;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  isPublic: boolean;
};

export type StoredInvitation = Schemas['Invitation'] & {
  token?: string;
};

export type StoredWaitlistEntry = Omit<Schemas['WaitlistEntry'], 'serverNow'>;

export type StoredOfflineSession = {
  sessionId: string;
  deviceId: string;
  actorSubject: string;
  organizationId: string;
  eventId: string;
  issuedAt: string;
  expiresAt: string;
  hashes: string[];
};

export type IdempotencyRecord = {
  fingerprint: string;
  status: number;
  body: unknown;
};

export type CheckInRequestRecord = {
  requestHash: string;
  result: Schemas['CheckInResponse']['result'];
  admittedAt: string | null;
  reason: Schemas['OfflineResult']['reason'];
};

export type DemoState = {
  guest: boolean;
  csrfToken: string;
  organizations: Schemas['Organization'][];
  drafts: StoredDraft[];
  covers: Record<string, StoredCover>;
  orders: StoredOrder[];
  waitlistEntries: StoredWaitlistEntry[];
  waitlistEnabledByEvent: Record<string, boolean>;
  membersByOrg: Record<string, Schemas['Member'][]>;
  invitationsByOrg: Record<string, StoredInvitation[]>;
  auditByOrg: Record<string, Schemas['AuditEntry'][]>;
  opsIssues: StoredOpsIssue[];
  checkedInTickets: Record<string, string>;
  checkInRequests: Record<string, CheckInRequestRecord>;
  offlineSessions: Record<string, StoredOfflineSession>;
  favorites: string[];
  interests: string[];
  revision: number;
  analyticsEvents: BrowserAnalyticsEvent[];
  idempotencyCache: Record<string, IdempotencyRecord>;
};

type SessionEntry = {
  state: DemoState;
  lastSeen: number;
};

type OfflineKeyPair = {
  keyId: string;
  jwk: { kty: 'OKP'; crv: 'Ed25519'; x: string };
  privateKey: KeyObject;
  publicKey: KeyObject;
};

const SECRET_SYMBOL = Symbol.for('eventflow.demo.secret');
const SESSIONS_SYMBOL = Symbol.for('eventflow.demo.sessions');
const OFFLINE_KEY_SYMBOL = Symbol.for('eventflow.demo.offlineKeyPair');

type GlobalDemoStore = typeof globalThis & {
  [SECRET_SYMBOL]?: Buffer;
  [SESSIONS_SYMBOL]?: Map<string, SessionEntry>;
  [OFFLINE_KEY_SYMBOL]?: OfflineKeyPair;
};

function getSessionSecret(): Buffer {
  const envSecret = process.env.EVENTFLOW_DEMO_SECRET;
  if (envSecret && envSecret.length >= 16) {
    return createHash('sha256').update(envSecret).digest();
  }
  const g = globalThis as GlobalDemoStore;
  if (!g[SECRET_SYMBOL]) {
    g[SECRET_SYMBOL] = randomBytes(32);
  }
  return g[SECRET_SYMBOL];
}

function getSessionMap(): Map<string, SessionEntry> {
  const g = globalThis as GlobalDemoStore;
  if (!g[SESSIONS_SYMBOL]) {
    g[SESSIONS_SYMBOL] = new Map<string, SessionEntry>();
  }
  return g[SESSIONS_SYMBOL];
}

export function getDemoOfflineKeyPair(): OfflineKeyPair {
  const g = globalThis as GlobalDemoStore;
  if (!g[OFFLINE_KEY_SYMBOL]) {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const jwkRaw = publicKey.export({ format: 'jwk' });
    const x = jwkRaw.x ?? '';
    const keyId = createHash('sha256').update(Buffer.from(x, 'base64url')).digest('hex');
    g[OFFLINE_KEY_SYMBOL] = {
      keyId,
      jwk: { kty: 'OKP', crv: 'Ed25519', x },
      privateKey,
      publicKey,
    };
  }
  return g[OFFLINE_KEY_SYMBOL];
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function generateTicketCode(): string {
  return randomBytes(24).toString('base64url');
}

export function ticketIdFor(orderId: string, index: number): string {
  return `${orderId.slice(0, 24)}${String(index + 1).padStart(12, '0')}`;
}

export function ticketCodeFor(orderId: string, ticketId: string): string {
  return createHash('sha256').update(`${orderId}:${ticketId}`).digest('base64url').slice(0, 32);
}

const SEED_EVENT_IDS = new Set(DEMO_EVENTS.map((item) => item.event.id));
// Exclude r2-s5 and r2-s6 because DEMO_SEED_ORDER_ID holds them as CONFIRMED in state.orders.
const SEED_SOLD = new Set(['r1-s3', 'r1-s4', 'r3-s2']);
const SEED_HELD = new Set(['r1-s8', 'r4-s4']);

function buildSeedDrafts(): StoredDraft[] {
  const publishedDrafts: StoredDraft[] = DEMO_EVENTS.map((meta, index) => ({
    id: meta.event.id,
    organizationId: DEMO_ORG_ID,
    title: meta.event.title,
    description: meta.event.description,
    createdAt: '2026-11-20T10:00:00Z',
    revision: 2,
    coverId: meta.event.coverId,
    configuration: {
      city: meta.event.city,
      address: meta.event.address,
      timeZone: meta.event.timeZone,
      startsAt: meta.event.startsAt,
      endsAt: meta.event.endsAt,
      salesStartsAt: '2026-12-01T08:00:00Z',
      salesEndsAt: meta.event.startsAt,
      admissionStartsAt: meta.event.startsAt,
      admissionEndsAt: meta.event.endsAt,
      currency: 'EUR',
      categories: [
        { id: 'vip', name: 'VIP Партер', priceMinor: meta.tiers.vip },
        { id: 'parter', name: 'Партер', priceMinor: meta.tiers.parter },
        { id: 'balcony', name: 'Балкон', priceMinor: meta.tiers.balcony },
      ],
      layout: {
        rows: 5,
        columns: 10,
        defaultCategoryId: 'parter',
        overrides: [
          ...Array.from({ length: 10 }, (_, i) => ({
            row: 1,
            number: i + 1,
            categoryId: 'vip',
            disabled: false,
          })),
          ...Array.from({ length: 20 }, (_, i) => ({
            row: Math.floor(i / 10) + 4,
            number: (i % 10) + 1,
            categoryId: 'balcony',
            disabled: false,
          })),
        ],
        map: DEMO_VENUE_MAP,
      },
    },
    publication: {
      eventId: meta.event.id,
      version: 1,
      state: 'PUBLISHED',
      snapshotHash: `demo-snapshot-${index + 1}`,
      requestedAt: '2026-11-22T12:00:00Z',
      publishedAt: '2026-11-22T12:01:00Z',
      desiredPaused: false,
      acknowledgedPaused: false,
      commandVersion: 1,
      acknowledgedVersion: 1,
      attempt: 1,
      failureCode: null,
    },
  }));

  const seedDraft: StoredDraft = {
    id: DEMO_DRAFT_EVENT_ID,
    organizationId: DEMO_ORG_ID,
    title: 'Акустический джем в оранжерее',
    description:
      'Камерная вечерняя импровизация среди тропических растений. Сцена и свет в подготовке.',
    createdAt: '2026-12-08T15:30:00Z',
    revision: 1,
    coverId: null,
    configuration: {
      city: 'Кишинёв',
      address: 'Ботанический сад, павильон 2',
      timeZone: 'Europe/Chisinau',
      startsAt: '2027-07-24T17:00:00Z',
      endsAt: '2027-07-24T20:00:00Z',
      salesStartsAt: '2026-12-01T08:00:00Z',
      salesEndsAt: '2027-07-24T16:30:00Z',
      admissionStartsAt: '2027-07-24T16:00:00Z',
      admissionEndsAt: '2027-07-24T20:00:00Z',
      currency: 'EUR',
      categories: [{ id: 'standard', name: 'Стандарт', priceMinor: 2200 }],
      layout: {
        rows: 5,
        columns: 10,
        defaultCategoryId: 'standard',
        overrides: [],
        map: DEMO_VENUE_MAP,
      },
    },
    publication: null,
  };

  return [seedDraft, ...publishedDrafts];
}

export function issueOrderTickets(orderId: string, items: StoredOrderItem[]): StoredTicket[] {
  return items.map((item, idx) => {
    const code = generateTicketCode();
    return {
      id: ticketIdFor(orderId, idx),
      row: item.row,
      number: item.number,
      categoryName: item.categoryName,
      code,
      qrHash: sha256Hex(code),
    };
  });
}

function defaultOrder(now = Date.now()): StoredOrder {
  const firstEvent = DEMO_EVENTS[0]!;
  const items: StoredOrderItem[] = [
    {
      seatId: 'r2-s5',
      categoryName: 'Партер',
      row: 2,
      number: 5,
      priceMinor: firstEvent.tiers.parter,
    },
    {
      seatId: 'r2-s6',
      categoryName: 'Партер',
      row: 2,
      number: 6,
      priceMinor: firstEvent.tiers.parter,
    },
  ];
  const createdAt = new Date(now - 3_600_000).toISOString();
  return {
    id: DEMO_SEED_ORDER_ID,
    saleId: firstEvent.event.id,
    organizationId: DEMO_ORG_ID,
    title: firstEvent.event.title,
    state: 'CONFIRMED',
    seatIds: ['r2-s5', 'r2-s6'],
    items,
    totalMinor: firstEvent.tiers.parter * 2,
    createdAt,
    expiresAt: new Date(now + 86_400_000).toISOString(),
    confirmedAt: createdAt,
    attemptId: DEMO_SEED_ATTEMPT_ID,
    paymentState: 'SUCCEEDED',
    refund: null,
    tickets: issueOrderTickets(DEMO_SEED_ORDER_ID, items),
  };
}

export function emptyDemoState(): DemoState {
  const now = Date.now();
  return {
    guest: false,
    csrfToken: randomBytes(24).toString('base64url'),
    organizations: [{ id: DEMO_ORG_ID, name: 'Городская сцена', role: 'OWNER' }],
    drafts: buildSeedDrafts(),
    covers: {},
    orders: [defaultOrder(now)],
    waitlistEntries: [],
    waitlistEnabledByEvent: {},
    membersByOrg: {
      [DEMO_ORG_ID]: DEMO_MEMBERS.map((m) => ({
        ...m,
        assignments: m.assignments.map((a) => ({ ...a })),
      })),
    },
    invitationsByOrg: {
      [DEMO_ORG_ID]: DEMO_INVITATIONS.map((inv) => ({ ...inv })),
    },
    auditByOrg: {
      [DEMO_ORG_ID]: DEMO_AUDIT.map((entry) => ({
        ...entry,
        details: { ...entry.details },
      })),
    },
    opsIssues: seedDemoOpsIssues(now),
    checkedInTickets: {},
    checkInRequests: {},
    offlineSessions: {},
    favorites: [DEMO_EVENTS[0]!.event.id],
    interests: ['jazz', 'cinema'],
    revision: 1,
    analyticsEvents: [],
    idempotencyCache: {},
  };
}

export function expireHeldOrders(state: DemoState, now = Date.now()): boolean {
  let changed = false;
  for (const order of state.orders) {
    if (order.state === 'HELD' && now >= Date.parse(order.expiresAt)) {
      order.state = 'EXPIRED';
      if (
        order.paymentState === 'CREATED' ||
        order.paymentState === 'REQUIRES_ACTION' ||
        order.paymentState === 'PROCESSING'
      ) {
        order.paymentState = 'CANCELLED';
      }
      changed = true;
    }
  }
  return changed;
}

function signSessionId(sid: string): string {
  const sig = createHmac('sha256', getSessionSecret()).update(sid).digest('base64url');
  return `${sid}.${sig}`;
}

export function verifySessionCookie(raw: string | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const match = /^([A-Za-z0-9_-]{16,64})\.([A-Za-z0-9_-]{43})$/.exec(raw);
  if (!match) return null;
  const sid = match[1]!;
  const providedSig = Buffer.from(match[2]!, 'utf8');
  const expectedSig = Buffer.from(
    createHmac('sha256', getSessionSecret()).update(sid).digest('base64url'),
    'utf8',
  );
  if (providedSig.length !== expectedSig.length) return null;
  return timingSafeEqual(providedSig, expectedSig) ? sid : null;
}

function touchSessionEntry(
  map: Map<string, SessionEntry>,
  sid: string,
  entry: SessionEntry,
  now: number,
) {
  map.delete(sid);
  while (map.size >= MAX_DEMO_SESSIONS) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
  entry.lastSeen = now;
  map.set(sid, entry);
}

function purgeExpiredSessions(map: Map<string, SessionEntry>, now: number) {
  for (const [key, entry] of map.entries()) {
    if (now - entry.lastSeen > DEMO_SESSION_TTL_MS) {
      map.delete(key);
    } else {
      break;
    }
  }
}

export function serializeSessionCookie(sid: string): string {
  return signSessionId(sid);
}

export function parseDemoStateCookie(raw: string | undefined): DemoState {
  const sid = verifySessionCookie(raw);
  if (!sid) return emptyDemoState();
  const map = getSessionMap();
  const now = Date.now();
  const entry = map.get(sid);
  if (!entry || now - entry.lastSeen > DEMO_SESSION_TTL_MS) {
    if (entry) map.delete(sid);
    return emptyDemoState();
  }
  expireHeldOrders(entry.state, now);
  touchSessionEntry(map, sid, entry, now);
  return entry.state;
}

export function resolveDemoSession(
  raw: string | undefined,
  allocateIfMissing: boolean,
): { sid: string | null; state: DemoState; isNew: boolean } {
  const map = getSessionMap();
  const now = Date.now();
  purgeExpiredSessions(map, now);

  const verifiedSid = verifySessionCookie(raw);
  if (verifiedSid) {
    const entry = map.get(verifiedSid);
    if (entry && now - entry.lastSeen <= DEMO_SESSION_TTL_MS) {
      expireHeldOrders(entry.state, now);
      touchSessionEntry(map, verifiedSid, entry, now);
      return { sid: verifiedSid, state: entry.state, isNew: false };
    }
    if (entry) map.delete(verifiedSid);
  }

  const fresh = emptyDemoState();
  if (!allocateIfMissing) {
    return { sid: null, state: fresh, isNew: false };
  }
  const newSid = randomBytes(18).toString('base64url');
  touchSessionEntry(map, newSid, { state: fresh, lastSeen: now }, now);
  return { sid: newSid, state: fresh, isNew: true };
}

export function commitDemoSession(sid: string, state: DemoState): void {
  const map = getSessionMap();
  const now = Date.now();
  expireHeldOrders(state, now);
  touchSessionEntry(map, sid, { state, lastSeen: now }, now);
}

export function rotateDemoSession(oldSid: string | null, nextState: DemoState): string {
  const map = getSessionMap();
  if (oldSid) map.delete(oldSid);
  const newSid = randomBytes(18).toString('base64url');
  const rotatedState: DemoState = {
    ...nextState,
    csrfToken: randomBytes(24).toString('base64url'),
  };
  touchSessionEntry(map, newSid, { state: rotatedState, lastSeen: Date.now() }, Date.now());
  return newSid;
}

export function recordIdempotency(
  state: DemoState,
  key: string,
  fingerprint: string,
  status: number,
  body: unknown,
): void {
  const keys = Object.keys(state.idempotencyCache);
  if (keys.length >= MAX_IDEMPOTENCY_ENTRIES) {
    delete state.idempotencyCache[keys[0]!];
  }
  state.idempotencyCache[key] = { fingerprint, status, body };
}

export function isHttpsRequest(request: Request): boolean {
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (proto === 'https') return true;
  if (proto === 'http') return false;
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function seatCategoryForRow(meta: DemoEventMeta, row: number) {
  if (row === 1)
    return { categoryId: 'vip', categoryName: 'VIP Партер', priceMinor: meta.tiers.vip };
  if (row <= 3)
    return { categoryId: 'parter', categoryName: 'Партер', priceMinor: meta.tiers.parter };
  return { categoryId: 'balcony', categoryName: 'Балкон', priceMinor: meta.tiers.balcony };
}

function formatLocalDate(instantIso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(instantIso));
  } catch {
    return instantIso.slice(0, 10);
  }
}

function materializeConfiguredSeats(config: Schemas['EventConfiguration']): Array<{
  seatId: string;
  categoryId: string;
  categoryName: string;
  row: number;
  number: number;
  priceMinor: number;
}> {
  const { rows, columns, defaultCategoryId, overrides } = config.layout;
  const overrideMap = new Map(overrides.map((o) => [`${o.row}:${o.number}`, o]));
  const categoryMap = new Map(config.categories.map((c) => [c.id, c]));
  const fallbackCategory = config.categories[0]!;
  const seats: Array<{
    seatId: string;
    categoryId: string;
    categoryName: string;
    row: number;
    number: number;
    priceMinor: number;
  }> = [];

  for (let row = 1; row <= rows; row++) {
    for (let number = 1; number <= columns; number++) {
      const ov = overrideMap.get(`${row}:${number}`);
      if (ov?.disabled) continue;
      const cat = categoryMap.get(ov?.categoryId ?? defaultCategoryId) ?? fallbackCategory;
      seats.push({
        seatId: `r${row}-s${number}`,
        categoryId: cat.id,
        categoryName: cat.name,
        row,
        number,
        priceMinor: cat.priceMinor,
      });
    }
  }
  return seats;
}

export function draftToPublicEvent(draft: StoredDraft): Schemas['PublicEvent'] | null {
  if (draft.publication?.state !== 'PUBLISHED' || !draft.configuration) return null;
  const config = draft.configuration;
  const seats = materializeConfiguredSeats(config);
  if (seats.length === 0) return null;
  const minPriceMinor = Math.min(...seats.map((s) => s.priceMinor));
  return {
    id: draft.id,
    title: draft.title,
    description: draft.description || 'Авторское событие в демо-режиме.',
    city: config.city,
    address: config.address,
    timeZone: config.timeZone,
    localDate: formatLocalDate(config.startsAt, config.timeZone),
    currency: 'EUR',
    coverId: draft.coverId,
    startsAt: config.startsAt,
    endsAt: config.endsAt,
    minPriceMinor,
    capacity: seats.length,
  };
}

export function getDemoPublicEvents(state: DemoState): Schemas['PublicEvent'][] {
  const result: Schemas['PublicEvent'][] = [];
  for (const draft of state.drafts) {
    const pub = draftToPublicEvent(draft);
    if (pub) result.push(pub);
  }
  return result;
}

export function getDemoEventById(id: string, state: DemoState): Schemas['PublicEvent'] | undefined {
  return getDemoPublicEvents(state).find((event) => event.id === id);
}

export function buildPublicSaleForEvent(
  saleId: string,
  state: DemoState,
  now = Date.now(),
): Schemas['PublicSale'] | null {
  expireHeldOrders(state, now);
  const draft = state.drafts.find(
    (d) => d.id === saleId && d.publication?.state === 'PUBLISHED' && d.configuration,
  );
  if (!draft || !draft.configuration || !draft.publication) return null;
  const config = draft.configuration;
  const baseSeats = materializeConfiguredSeats(config);
  const userHeld = new Set<string>();
  const userSold = new Set<string>();
  for (const order of state.orders) {
    if (order.saleId !== saleId) continue;
    if (order.state === 'HELD') order.seatIds.forEach((id) => userHeld.add(id));
    if (order.state === 'CONFIRMED') order.seatIds.forEach((id) => userSold.add(id));
  }
  const applySeedInventory = SEED_EVENT_IDS.has(saleId);
  const seats: Schemas['PublicSale']['seats'] = baseSeats.map((s) => {
    const seatState: 'AVAILABLE' | 'HELD' | 'SOLD' =
      userSold.has(s.seatId) || (applySeedInventory && SEED_SOLD.has(s.seatId))
        ? 'SOLD'
        : userHeld.has(s.seatId) || (applySeedInventory && SEED_HELD.has(s.seatId))
          ? 'HELD'
          : 'AVAILABLE';
    return {
      ...s,
      state: seatState,
    };
  });

  const paused = Boolean(draft.publication.acknowledgedPaused || draft.publication.desiredPaused);
  const salesStartsMs = Date.parse(config.salesStartsAt);
  const salesEndsMs = Date.parse(config.salesEndsAt);
  const saleState: Schemas['PublicSale']['state'] = paused
    ? 'PAUSED'
    : now < salesStartsMs
      ? 'SCHEDULED'
      : now >= salesEndsMs
        ? 'CLOSED'
        : 'OPEN';

  return {
    id: saleId,
    currency: 'EUR',
    state: saleState,
    paused,
    commandVersion: draft.publication.commandVersion,
    seats,
    serverNow: new Date(now).toISOString(),
    salesStartsAt: config.salesStartsAt,
    salesEndsAt: config.salesEndsAt,
    seatMap: config.layout.map ?? null,
  };
}

export function queryDemoSearch(search: Search, state: DemoState): Schemas['SearchPage'] {
  const text = (key: string) => (typeof search[key] === 'string' ? search[key] : '');
  const q = text('q').trim().toLocaleLowerCase('ru');
  const city = text('city').trim().toLocaleLowerCase('ru');
  const from = text('from');
  const to = text('to');

  if (from && !isIsoDate(from)) {
    throw new SearchInputError('Проверьте дату начала периода.');
  }
  if (to && !isIsoDate(to)) {
    throw new SearchInputError('Проверьте дату окончания периода.');
  }
  if (from && to && from > to) {
    throw new SearchInputError('Проверьте диапазон дат.');
  }

  let minPriceMinor: number | undefined;
  let maxPriceMinor: number | undefined;
  if (text('minPriceMinor')) {
    const val = Number(text('minPriceMinor'));
    if (!Number.isSafeInteger(val) || val < 0 || val > 100_000_000) {
      throw new SearchInputError('Проверьте минимальную цену.');
    }
    minPriceMinor = val;
  } else {
    minPriceMinor = priceMinor(search.minPrice);
  }
  if (text('maxPriceMinor')) {
    const val = Number(text('maxPriceMinor'));
    if (!Number.isSafeInteger(val) || val < 0 || val > 100_000_000) {
      throw new SearchInputError('Проверьте максимальную цену.');
    }
    maxPriceMinor = val;
  } else {
    maxPriceMinor = priceMinor(search.maxPrice);
  }
  if (minPriceMinor !== undefined && maxPriceMinor !== undefined && minPriceMinor > maxPriceMinor) {
    throw new SearchInputError('Проверьте диапазон цены.');
  }

  const sort = text('sort') || (q ? 'relevance' : 'date');
  if (!['relevance', 'date', 'price_asc', 'price_desc'].includes(sort)) {
    throw new SearchInputError('Выберите порядок сортировки из списка.');
  }

  const rawPageSize = text('pageSize');
  let pageSize = 12;
  if (rawPageSize !== '') {
    const parsed = Number(rawPageSize);
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      throw new SearchInputError('Некорректный размер страницы.');
    }
    pageSize = Math.min(48, parsed);
  }

  const rawPage = text('page');
  let requestedPage = 1;
  if (rawPage !== '') {
    const parsed = Number(rawPage);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 200) {
      throw new SearchInputError('Некорректный номер страницы.');
    }
    requestedPage = parsed;
  }

  const all = getDemoPublicEvents(state);
  const filtered = all.filter((event) => {
    const matchesQ =
      !q ||
      `${event.title} ${event.description} ${event.city} ${event.address}`
        .toLocaleLowerCase('ru')
        .includes(q);
    const matchesCity = !city || event.city.toLocaleLowerCase('ru').includes(city);
    const matchesFrom = !from || event.localDate >= from;
    const matchesTo = !to || event.localDate <= to;
    const matchesMin = minPriceMinor === undefined || event.minPriceMinor >= minPriceMinor;
    const matchesMax = maxPriceMinor === undefined || event.minPriceMinor <= maxPriceMinor;
    return matchesQ && matchesCity && matchesFrom && matchesTo && matchesMin && matchesMax;
  });

  if (sort === 'price_asc') filtered.sort((a, b) => a.minPriceMinor - b.minPriceMinor);
  else if (sort === 'price_desc') filtered.sort((a, b) => b.minPriceMinor - a.minPriceMinor);
  else filtered.sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.max(1, Math.min(pages, requestedPage));
  const slice = filtered.slice((page - 1) * pageSize, page * pageSize);

  const cityCounts = new Map<string, number>();
  for (const event of all) cityCounts.set(event.city, (cityCounts.get(event.city) ?? 0) + 1);
  const cities = [...cityCounts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], 'ru'))
    .map(([value, count]) => ({ value, count }));
  const prices = all.map((e) => e.minPriceMinor);

  return {
    events: slice.map((e) => ({ ...e, currency: 'EUR' as const })),
    total,
    page,
    pageSize,
    pages,
    facets: {
      cities,
      price: {
        min: prices.length ? Math.min(...prices) : null,
        max: prices.length ? Math.max(...prices) : null,
      },
    },
    source: 'search',
    limited: false,
    searchProof: 'demo-search-proof',
  };
}

export function queryDemoPublicEventPage(
  search: Search,
  state: DemoState,
): Schemas['PublicEventPage'] {
  const page = queryDemoSearch(search, state);
  return {
    events: page.events,
    total: page.total,
    page: page.page,
    pageSize: page.pageSize,
    pages: page.pages,
  };
}

export function toPublicOrder(stored: StoredOrder): Schemas['Order'] {
  return {
    id: stored.id,
    saleId: stored.saleId,
    title: stored.title,
    currency: 'EUR',
    totalMinor: stored.totalMinor,
    state: stored.state,
    createdAt: stored.createdAt,
    expiresAt: stored.expiresAt,
    serverNow: new Date().toISOString(),
    items: stored.items,
    ...(stored.refund !== undefined ? { refund: stored.refund } : {}),
  };
}

export function getDemoDrafts(state: DemoState, organizationId = DEMO_ORG_ID): Schemas['Draft'][] {
  return state.drafts.filter((d) => d.organizationId === organizationId);
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderTicketQrSvg(code: string): string {
  const size = 21;
  let hash = 2166136261;
  for (let i = 0; i < code.length; i++) {
    hash ^= code.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const finder = (r: number, c: number) =>
    (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);
  const finderFilled = (r: number, c: number, top: number, left: number) => {
    const dr = r - top;
    const dc = c - left;
    if (dr === 0 || dr === 6 || dc === 0 || dc === 6) return true;
    return dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
  };
  const rects: string[] = [];
  const cell = 10;
  const pad = 15;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let dark = false;
      if (r < 7 && c < 7) dark = finderFilled(r, c, 0, 0);
      else if (r < 7 && c >= size - 7) dark = finderFilled(r, c, 0, size - 7);
      else if (r >= size - 7 && c < 7) dark = finderFilled(r, c, size - 7, 0);
      else if (!finder(r, c)) {
        const bit = ((hash ^ (r * 31 + c * 17)) >>> ((r + c) % 16)) & 1;
        dark = bit === 1 || (r === 6 && c % 2 === 0) || (c === 6 && r % 2 === 0);
      }
      if (dark)
        rects.push(
          `<rect x="${pad + c * cell}" y="${pad + r * cell}" width="${cell}" height="${cell}" rx="1.5"/>`,
        );
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240" role="img" aria-label="QR ${escapeXml(code)}"><rect width="240" height="240" rx="12" fill="#faf8f3"/><g fill="#0b0b12">${rects.join('')}</g></svg>`;
}

export function demoActorSession(state: DemoState): Schemas['Session'] {
  if (state.guest) return { user: null };
  return {
    user: {
      sub: DEMO_ACTOR_ID,
      email: 'owner@eventflow.test',
      emailVerified: true,
      name: state.organizations[0]?.name ?? 'Городская сцена',
    },
    csrfToken: state.csrfToken,
  };
}

export function buildDemoSimilarFromState(
  id: string,
  state: DemoState,
  limitInput?: number,
): RecommendationPage | null {
  const all = getDemoPublicEvents(state);
  if (!all.some((event) => event.id === id)) return null;
  const limit = Math.max(1, Math.min(MAX_RECOMMENDATIONS_PAGE_SIZE, limitInput ?? 6));
  const items = all
    .filter((event) => event.id !== id)
    .slice(0, limit)
    .map((event) => ({
      event: { ...event, currency: 'EUR' as const },
      reason: 'SIMILAR' as const,
    }));
  return { items, mode: 'similar', degraded: false };
}

function eventMatchesInterests(event: Schemas['PublicEvent'], interests: string[]): boolean {
  if (interests.length === 0) return false;
  const mapped = DEMO_EVENT_INTERESTS[event.id];
  if (mapped && mapped.some((tag) => interests.includes(tag))) return true;
  const haystack = `${event.title} ${event.description}`.toLocaleLowerCase('ru');
  const keywords: Record<string, string[]> = {
    jazz: ['джаз', 'импровиз'],
    cinema: ['кино', 'фильм', 'метр'],
    theater: ['театр', 'спектакль', 'сцен'],
    electronic: ['электр', 'синтез', 'эмбиент'],
    classical: ['симфон', 'виолончел', 'классик', 'бах'],
    vinyl: ['винил', 'пластин'],
  };
  return interests.some((interest) =>
    (keywords[interest] ?? [interest]).some((kw) => haystack.includes(kw)),
  );
}

export function buildPersonalRecommendations(
  state: DemoState,
  params: URLSearchParams,
): RecommendationPage {
  const city = (params.get('city') ?? '').trim().toLocaleLowerCase('ru');
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const maxPriceParam = params.get('maxPriceMinor');
  const limitParam = params.get('limit');
  const interestsParam = params.getAll('interests').flatMap((v) =>
    v
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

  if (from && !isIsoDate(from)) throw new DemoValidationError('Проверьте дату начала периода.');
  if (to && !isIsoDate(to)) throw new DemoValidationError('Проверьте дату окончания периода.');
  if (from && to && from > to) throw new DemoValidationError('Проверьте диапазон дат.');

  let maxPriceMinor: number | undefined;
  if (maxPriceParam !== null && maxPriceParam !== '') {
    const val = Number(maxPriceParam);
    if (!Number.isSafeInteger(val) || val < 0 || val > 100_000_000) {
      throw new DemoValidationError('Некорректный максимальный бюджет.');
    }
    maxPriceMinor = val;
  }

  let limit = RECOMMENDATIONS_DEFAULT_PAGE_SIZE;
  if (limitParam !== null && limitParam !== '') {
    const val = Number(limitParam);
    if (!Number.isSafeInteger(val) || val < 1 || val > MAX_RECOMMENDATIONS_PAGE_SIZE) {
      throw new DemoValidationError('Некорректный лимит подборки.');
    }
    limit = val;
  }

  const effectiveInterests =
    interestsParam.length > 0 ? interestsParam.slice(0, 8) : state.interests;
  const favSet = new Set(state.favorites);
  const mode: RecommendationPage['mode'] =
    favSet.size > 0 || effectiveInterests.length > 0 ? 'personal' : 'upcoming';

  const filtered = getDemoPublicEvents(state).filter((event) => {
    if (city && !event.city.toLocaleLowerCase('ru').includes(city)) return false;
    if (from && event.localDate < from) return false;
    if (to && event.localDate > to) return false;
    if (maxPriceMinor !== undefined && event.minPriceMinor > maxPriceMinor) return false;
    return true;
  });

  const scored = filtered.map((event) => {
    const isFav = favSet.has(event.id);
    const isInterest = eventMatchesInterests(event, effectiveInterests);
    const score = (isFav ? 4 : 0) + (isInterest ? 2 : 0);
    return { event, isFav, score };
  });

  scored.sort((a, b) => b.score - a.score || a.event.startsAt.localeCompare(b.event.startsAt));

  const items = scored.slice(0, limit).map(({ event, isFav }) => ({
    event: { ...event, currency: 'EUR' as const },
    reason:
      mode === 'upcoming'
        ? ('UPCOMING' as const)
        : isFav
          ? ('FAVORITES' as const)
          : ('INTERESTS' as const),
  }));

  return { items, mode, degraded: false };
}

export function buildOrgSalesStatistics(
  state: DemoState,
  organizationId: string,
  params: URLSearchParams,
): Schemas['SalesStatistics'] | null {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const rawFrom = params.get('from');
  const rawTo = params.get('to');
  const eventIdFilter = params.get('eventId') ?? undefined;
  const rawPage = params.get('page');
  const rawPageSize = params.get('pageSize');

  const to = rawTo || today;
  const from =
    rawFrom || new Date(Date.parse(`${to}T00:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10);

  if (!isIsoDate(from) || !isIsoDate(to)) {
    throw new DemoValidationError('Укажите корректные даты в формате YYYY-MM-DD.', 'INVALID_INPUT');
  }
  const startMs = Date.parse(`${from}T00:00:00Z`);
  const endMs = Date.parse(`${to}T00:00:00Z`);
  const days = Math.round((endMs - startMs) / 86_400_000) + 1;
  if (!Number.isFinite(days) || days < 1 || days > 366) {
    throw new DemoValidationError('Выберите период от 1 до 366 дней.', 'INVALID_INPUT');
  }

  let page = 1;
  if (rawPage !== null && rawPage !== '') {
    const parsed = Number(rawPage);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 1000) {
      throw new DemoValidationError('Некорректный номер страницы.', 'INVALID_INPUT');
    }
    page = parsed;
  }

  let pageSize = 20;
  if (rawPageSize !== null && rawPageSize !== '') {
    const parsed = Number(rawPageSize);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 50) {
      throw new DemoValidationError('Некорректный размер страницы.', 'INVALID_INPUT');
    }
    pageSize = parsed;
  }

  expireHeldOrders(state, now.getTime());

  const orgPublished = state.drafts.filter(
    (d) =>
      d.organizationId === organizationId &&
      d.publication?.state === 'PUBLISHED' &&
      d.configuration !== null,
  );

  if (eventIdFilter && !orgPublished.some((d) => d.id === eventIdFilter)) {
    return null;
  }

  const targetDrafts = eventIdFilter
    ? orgPublished.filter((d) => d.id === eventIdFilter)
    : orgPublished;

  const seedBaselines: Record<string, { sold: number; held: number; refundedMinor: number }> = {
    '33333333-3333-4333-8333-000000000001': { sold: 16, held: 2, refundedMinor: 0 },
    '33333333-3333-4333-8333-000000000002': { sold: 14, held: 1, refundedMinor: 1800 },
    '33333333-3333-4333-8333-000000000003': { sold: 11, held: 2, refundedMinor: 0 },
    '33333333-3333-4333-8333-000000000004': { sold: 22, held: 3, refundedMinor: 0 },
    '33333333-3333-4333-8333-000000000005': { sold: 9, held: 1, refundedMinor: 0 },
    '33333333-3333-4333-8333-000000000006': { sold: 26, held: 2, refundedMinor: 0 },
  };

  const eventStats: Schemas['SalesEventStatistics'][] = targetDrafts.map((draft) => {
    const config = draft.configuration!;
    const sale = buildPublicSaleForEvent(draft.id, state, now.getTime());
    const capacity = sale?.seats.length ?? 0;
    const base = seedBaselines[draft.id];
    const seedMeta = DEMO_EVENTS.find((m) => m.event.id === draft.id);

    const matchingOrders = state.orders.filter((o) => o.saleId === draft.id);
    const liveSoldSeats = matchingOrders
      .filter((o) => o.state === 'CONFIRMED')
      .reduce((sum, o) => sum + o.seatIds.length, 0);
    const liveHeldSeats = matchingOrders
      .filter((o) => o.state === 'HELD')
      .reduce((sum, o) => sum + o.seatIds.length, 0);

    const soldSeats = (base?.sold ?? 0) + liveSoldSeats;
    const heldSeats = (base?.held ?? 0) + liveHeldSeats;
    const availableSeats = Math.max(0, capacity - soldSeats - heldSeats);

    const periodOrders = matchingOrders.filter((o) => {
      const dateStr = (o.confirmedAt ?? o.createdAt).slice(0, 10);
      return dateStr >= from && dateStr <= to;
    });
    const liveConfirmedOrders = periodOrders.filter((o) => o.state === 'CONFIRMED').length;
    const liveConfirmedRevenue = periodOrders
      .filter((o) => o.state === 'CONFIRMED')
      .reduce((sum, o) => sum + o.totalMinor, 0);
    const livePaidAll = periodOrders
      .filter((o) => o.state === 'CONFIRMED' || o.state === 'REFUNDED')
      .reduce((sum, o) => sum + o.totalMinor, 0);
    const liveRefunded = periodOrders
      .filter((o) => o.state === 'REFUNDED')
      .reduce((sum, o) => sum + o.totalMinor, 0);

    const baseOrdersCount = base
      ? Math.max(2, Math.round((base.sold * Math.min(days, 30)) / 60))
      : 0;
    const baseRevenue =
      base && seedMeta
        ? Math.round((base.sold * seedMeta.tiers.parter * Math.min(days, 30)) / 30)
        : 0;
    const baseRefunded = base?.refundedMinor ?? 0;

    const confirmedOrders = baseOrdersCount + liveConfirmedOrders;
    const revenueMinor = baseRevenue + liveConfirmedRevenue;
    const paidMinor = baseRevenue + livePaidAll;
    const refundedMinor = baseRefunded + liveRefunded;
    const netMinor = paidMinor - refundedMinor;

    return {
      id: draft.id,
      title: draft.title,
      startsAt: config.startsAt,
      updatedAt: now.toISOString(),
      capacity,
      soldSeats,
      heldSeats,
      availableSeats,
      confirmedOrders,
      revenueMinor,
      paidMinor,
      refundedMinor,
      netMinor,
    };
  });

  const totals = eventStats.reduce(
    (acc, item) => ({
      capacity: acc.capacity + item.capacity,
      soldSeats: acc.soldSeats + item.soldSeats,
      heldSeats: acc.heldSeats + item.heldSeats,
      availableSeats: acc.availableSeats + item.availableSeats,
      confirmedOrders: acc.confirmedOrders + item.confirmedOrders,
      revenueMinor: acc.revenueMinor + item.revenueMinor,
      paidMinor: acc.paidMinor + item.paidMinor,
      refundedMinor: acc.refundedMinor + item.refundedMinor,
      netMinor: acc.netMinor + item.netMinor,
    }),
    {
      capacity: 0,
      soldSeats: 0,
      heldSeats: 0,
      availableSeats: 0,
      confirmedOrders: 0,
      revenueMinor: 0,
      paidMinor: 0,
      refundedMinor: 0,
      netMinor: 0,
    },
  );

  const liveByDate = new Map<string, { orders: number; revenueMinor: number }>();
  const targetEventSet = new Set(targetDrafts.map((d) => d.id));
  for (const order of state.orders) {
    if (!targetEventSet.has(order.saleId) || order.state !== 'CONFIRMED') continue;
    const day = (order.confirmedAt ?? order.createdAt).slice(0, 10);
    if (day < from || day > to) continue;
    const cur = liveByDate.get(day) ?? { orders: 0, revenueMinor: 0 };
    cur.orders += 1;
    cur.revenueMinor += order.totalMinor;
    liveByDate.set(day, cur);
  }

  const hasSeedTarget = targetDrafts.some((d) => SEED_EVENT_IDS.has(d.id));
  const series: Schemas['SalesStatistics']['series'] = Array.from({ length: days }, (_, i) => {
    const date = new Date(startMs + i * 86_400_000).toISOString().slice(0, 10);
    const live = liveByDate.get(date) ?? { orders: 0, revenueMinor: 0 };
    const dayOffset = Math.max(
      0,
      Math.round((now.getTime() - Date.parse(`${date}T00:00:00Z`)) / 86_400_000),
    );
    const seedRev =
      hasSeedTarget && dayOffset <= 30 && date <= today
        ? Math.round(
            (12_000 + ((i * 7919) % 24_000)) *
              (targetDrafts.filter((d) => SEED_EVENT_IDS.has(d.id)).length / 6),
          )
        : 0;
    const seedOrders = seedRev > 0 ? Math.max(1, Math.round(seedRev / 4500)) : 0;
    return {
      date,
      confirmedOrders: seedOrders + live.orders,
      revenueMinor: seedRev + live.revenueMinor,
    };
  });

  const total = eventStats.length;
  const pages = Math.ceil(total / pageSize);
  const slicedEvents = eventStats.slice((page - 1) * pageSize, page * pageSize);

  return {
    currency: 'EUR',
    from,
    to,
    asOf: now.toISOString(),
    lastUpdatedAt: now.toISOString(),
    totals,
    events: slicedEvents,
    series,
    total,
    page,
    pageSize,
    pages,
  };
}

export function buildOrgProductAnalytics(
  state: DemoState,
  organizationId: string,
  params: URLSearchParams,
): AnalyticsReportData | null {
  const now = new Date();
  const rawTo = params.get('to') || now.toISOString().slice(0, 10);
  const rawFrom =
    params.get('from') ||
    new Date(Date.parse(`${rawTo}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
  const rawEventId = params.get('eventId') || undefined;
  const rawSource = params.get('source') || undefined;

  const parsed = analyticsPeriodSchema.safeParse({
    from: rawFrom,
    to: rawTo,
    ...(rawEventId ? { eventId: rawEventId } : {}),
    ...(rawSource ? { source: rawSource } : {}),
  });
  if (!parsed.success) {
    throw new DemoValidationError(
      parsed.error.issues[0]?.message ?? 'Выберите корректный период до 31 дня.',
    );
  }

  const { from, to, eventId, source } = parsed.data;
  const orgDrafts = state.drafts.filter((d) => d.organizationId === organizationId);
  if (eventId && !orgDrafts.some((d) => d.id === eventId)) {
    return null;
  }

  const targetDrafts = eventId
    ? orgDrafts.filter((d) => d.id === eventId)
    : orgDrafts.filter((d) => d.publication?.state === 'PUBLISHED');
  const activeEventIds = targetDrafts.length > 0 ? targetDrafts.map((d) => d.id) : [];

  const fromMs = Date.parse(`${from}T00:00:00Z`);
  const toMs = Date.parse(`${to}T00:00:00Z`);
  const days = Math.round((toMs - fromMs) / 86_400_000) + 1;
  const prevToMs = fromMs - 86_400_000;
  const prevFromMs = prevToMs - (days - 1) * 86_400_000;
  const prevFrom = new Date(prevFromMs).toISOString().slice(0, 10);
  const prevTo = new Date(prevToMs).toISOString().slice(0, 10);

  const sources: Array<'catalog' | 'search' | 'direct'> = source
    ? [source]
    : ['catalog', 'search', 'direct'];

  const buildWindow = (windowStartMs: number, isPrevious: boolean) => {
    const groups: AnalyticsReportData['current']['groups'] = [];
    let impressions = 0;
    let views = 0;
    let held = 0;
    let confirmed = 0;
    let clicks = 0;
    let searchImpressions = 0;

    for (let i = 0; i < days; i++) {
      const date = new Date(windowStartMs + i * 86_400_000).toISOString().slice(0, 10);
      for (const evId of activeEventIds) {
        const isSeed = SEED_EVENT_IDS.has(evId);
        for (const src of sources) {
          const seedMult = isSeed ? (isPrevious ? 0.78 : 1) * (1 + (i % 4) * 0.2) : 0;
          const baseImp = isSeed
            ? Math.round((src === 'catalog' ? 42 : src === 'search' ? 35 : 18) * seedMult)
            : 0;
          const baseViews = isSeed
            ? Math.round((src === 'catalog' ? 18 : src === 'search' ? 16 : 10) * seedMult)
            : 0;
          const baseHeld = isSeed
            ? Math.round((src === 'catalog' ? 4 : src === 'search' ? 4 : 2) * seedMult)
            : 0;
          const baseConf = isSeed
            ? Math.round((src === 'catalog' ? 3 : src === 'search' ? 3 : 1) * seedMult)
            : 0;
          const baseClicks = isSeed && src === 'search' ? Math.round(11 * seedMult) : 0;
          const baseSearchImp = isSeed && src === 'search' ? Math.round(35 * seedMult) : 0;

          const liveBrowser = state.analyticsEvents.filter(
            (ev) => ev.eventId === evId && ev.source === src && ev.occurredAt.slice(0, 10) === date,
          );
          const liveImp = liveBrowser.filter((ev) => ev.kind === 'impression').length;
          const liveViews = liveBrowser.filter((ev) => ev.kind === 'event_view').length;
          const liveClicks = liveBrowser.filter((ev) => ev.kind === 'search_click').length;

          const liveOrdersOnDate =
            src === 'catalog'
              ? state.orders.filter(
                  (o) =>
                    o.saleId === evId &&
                    o.id !== DEMO_SEED_ORDER_ID &&
                    o.createdAt.slice(0, 10) === date,
                )
              : [];
          const liveHeld = liveOrdersOnDate.filter(
            (o) => o.state === 'HELD' || o.state === 'CONFIRMED',
          ).length;
          const liveConf = liveOrdersOnDate.filter((o) => o.state === 'CONFIRMED').length;

          const rowImp = baseImp + liveImp;
          const rowViews = baseViews + liveViews;
          const rowHeld = baseHeld + liveHeld;
          const rowConf = baseConf + liveConf;
          const rowClicks = baseClicks + liveClicks;
          const rowSearchImp = baseSearchImp + (src === 'search' ? liveImp : 0);

          if (
            rowImp === 0 &&
            rowViews === 0 &&
            rowHeld === 0 &&
            rowConf === 0 &&
            rowClicks === 0 &&
            rowSearchImp === 0
          ) {
            continue;
          }

          impressions += rowImp;
          views += rowViews;
          held += rowHeld;
          confirmed += rowConf;
          clicks += rowClicks;
          searchImpressions += rowSearchImp;

          groups.push({
            date,
            eventId: evId,
            source: src,
            impressions: rowImp,
            views: rowViews,
            held: rowHeld,
            confirmed: rowConf,
            clicks: rowClicks,
            searchImpressions: rowSearchImp,
          });
        }
      }
    }

    return {
      impressions,
      views,
      held,
      confirmed,
      clicks,
      searchImpressions,
      conversion:
        impressions > 0 ? Math.min(1, Number((confirmed / impressions).toFixed(3))) : null,
      ctr:
        searchImpressions > 0 ? Math.min(1, Number((clicks / searchImpressions).toFixed(3))) : null,
      groups,
    };
  };

  return {
    period: parsed.data,
    previousPeriod: {
      from: prevFrom,
      to: prevTo,
      ...(eventId ? { eventId } : {}),
      ...(source ? { source } : {}),
    },
    current: buildWindow(fromMs, false),
    previous: buildWindow(prevFromMs, true),
    status: {
      sequence: String(1240 + state.analyticsEvents.length),
      pending: 0,
      updatedAt: now.toISOString(),
      stale: false,
    },
    generatedAt: now.toISOString(),
    timeZone: 'UTC',
    windowHours: 24,
  };
}

export function appendBrowserAnalyticsEvents(
  state: DemoState,
  events: BrowserAnalyticsEvent[],
): void {
  const seenIds = new Set(state.analyticsEvents.map((e) => e.id));
  for (const ev of events) {
    if (!seenIds.has(ev.id)) {
      seenIds.add(ev.id);
      state.analyticsEvents.push(ev);
    }
  }
  if (state.analyticsEvents.length > MAX_STORED_ANALYTICS_EVENTS) {
    state.analyticsEvents = state.analyticsEvents.slice(-MAX_STORED_ANALYTICS_EVENTS);
  }
}

export function signOfflineManifestBundle(manifest: OfflineManifest): Schemas['OfflineBundle'] {
  const keyPair = getDemoOfflineKeyPair();
  const payload = JSON.stringify(manifest);
  const signature = sign(null, Buffer.from(payload, 'utf8'), keyPair.privateKey).toString(
    'base64url',
  );
  return {
    payload,
    signature,
    keyId: keyPair.keyId,
  };
}

export function capFavoritesNewest(favorites: string[], addId?: string): string[] {
  const next = addId ? [addId, ...favorites.filter((id) => id !== addId)] : [...favorites];
  return next.slice(0, MAX_RECOMMENDATION_FAVORITES);
}
