import type { Schemas } from '@eventflow/api-client';
import type { Search } from '../catalog-api';
import { priceMinor } from '../search-api';
import {
  DEMO_ACTOR_ID,
  DEMO_DRAFT_EVENT_ID,
  DEMO_EVENTS,
  DEMO_ORG_ID,
  DEMO_SEED_ATTEMPT_ID,
  DEMO_SEED_ORDER_ID,
  DEMO_VENUE_MAP,
  type DemoEventMeta,
} from './data';

export const DEMO_COOKIE_NAME = 'ef-demo-state';

export type StoredOrder = {
  id: string;
  saleId: string;
  title: string;
  state: 'HELD' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED' | 'REFUNDED';
  seatIds: string[];
  totalMinor: number;
  createdAt: string;
  expiresAt: string;
  attemptId?: string;
  paymentState?: 'CREATED' | 'PROCESSING' | 'SUCCEEDED' | 'CANCELLED';
};

export type StoredDraft = {
  id: string;
  title: string;
  description: string;
  createdAt: string;
  published?: boolean;
};

export type DemoState = {
  guest?: boolean;
  orgName?: string;
  orders: StoredOrder[];
  drafts: StoredDraft[];
  favorites: string[];
  interests: string[];
  revision: number;
};

const SEED_SOLD = new Set(['r1-s3', 'r1-s4', 'r2-s5', 'r2-s6', 'r3-s2']);
const SEED_HELD = new Set(['r1-s8', 'r4-s4']);

function defaultOrder(): StoredOrder {
  const now = Date.now();
  return {
    id: DEMO_SEED_ORDER_ID,
    saleId: DEMO_EVENTS[0]!.event.id,
    title: DEMO_EVENTS[0]!.event.title,
    state: 'CONFIRMED',
    seatIds: ['r2-s5', 'r2-s6'],
    totalMinor: DEMO_EVENTS[0]!.tiers.parter * 2,
    createdAt: new Date(now - 3_600_000).toISOString(),
    expiresAt: new Date(now + 86_400_000).toISOString(),
    attemptId: DEMO_SEED_ATTEMPT_ID,
    paymentState: 'SUCCEEDED',
  };
}

export function emptyDemoState(): DemoState {
  return {
    orders: [defaultOrder()],
    drafts: [],
    favorites: [DEMO_EVENTS[0]!.event.id],
    interests: ['jazz', 'cinema'],
    revision: 1,
  };
}

export function parseDemoStateCookie(raw: string | undefined): DemoState {
  const base = emptyDemoState();
  if (!raw) return base;
  try {
    const decoded = JSON.parse(decodeURIComponent(raw)) as Partial<DemoState>;
    return {
      ...(typeof decoded.guest === 'boolean' ? { guest: decoded.guest } : {}),
      ...(typeof decoded.orgName === 'string' && decoded.orgName.trim()
        ? { orgName: decoded.orgName.trim().slice(0, 100) }
        : {}),
      orders:
        Array.isArray(decoded.orders) && decoded.orders.length > 0 ? decoded.orders : base.orders,
      drafts: Array.isArray(decoded.drafts) ? decoded.drafts : base.drafts,
      favorites: Array.isArray(decoded.favorites) ? decoded.favorites : base.favorites,
      interests: Array.isArray(decoded.interests) ? decoded.interests : base.interests,
      revision: typeof decoded.revision === 'number' ? decoded.revision : 1,
    };
  } catch {
    return base;
  }
}

export function serializeDemoStateCookie(state: DemoState): string {
  const compact: DemoState = {
    ...(state.guest !== undefined ? { guest: state.guest } : {}),
    ...(state.orgName ? { orgName: state.orgName } : {}),
    orders: state.orders.slice(-8),
    drafts: state.drafts.slice(-6),
    favorites: state.favorites.slice(0, 20),
    interests: state.interests.slice(0, 8),
    revision: state.revision,
  };
  return encodeURIComponent(JSON.stringify(compact));
}

export function seatCategoryForRow(meta: DemoEventMeta, row: number) {
  if (row === 1)
    return { categoryId: 'vip', categoryName: 'VIP Партер', priceMinor: meta.tiers.vip };
  if (row <= 3)
    return { categoryId: 'parter', categoryName: 'Партер', priceMinor: meta.tiers.parter };
  return { categoryId: 'balcony', categoryName: 'Балкон', priceMinor: meta.tiers.balcony };
}

export function buildSaleSeats(
  meta: DemoEventMeta,
  state: DemoState,
): Schemas['PublicSale']['seats'] {
  const userHeld = new Set<string>();
  const userSold = new Set<string>();
  for (const order of state.orders) {
    if (order.saleId !== meta.event.id) continue;
    if (order.state === 'HELD') order.seatIds.forEach((id) => userHeld.add(id));
    if (order.state === 'CONFIRMED') order.seatIds.forEach((id) => userSold.add(id));
  }
  const result: Schemas['PublicSale']['seats'] = [];
  for (let row = 1; row <= 5; row++) {
    for (let num = 1; num <= 10; num++) {
      const seatId = `r${row}-s${num}`;
      const cat = seatCategoryForRow(meta, row);
      const seatState: 'AVAILABLE' | 'HELD' | 'SOLD' =
        userSold.has(seatId) || SEED_SOLD.has(seatId)
          ? 'SOLD'
          : userHeld.has(seatId) || SEED_HELD.has(seatId)
            ? 'HELD'
            : 'AVAILABLE';
      result.push({
        seatId,
        categoryId: cat.categoryId,
        categoryName: cat.categoryName,
        row,
        number: num,
        priceMinor: cat.priceMinor,
        state: seatState,
      });
    }
  }
  return result;
}

export function getDemoPublicEvents(state: DemoState): Schemas['PublicEvent'][] {
  const customPublished: Schemas['PublicEvent'][] = state.drafts
    .filter((d) => d.published)
    .map((d) => ({
      id: d.id,
      title: d.title,
      description: d.description || 'Авторское событие в демо-режиме.',
      city: 'Кишинёв',
      address: 'Сцена EventFlow, ул. Центральная, 10',
      timeZone: 'Europe/Chisinau',
      localDate: '2027-07-17',
      currency: 'EUR',
      coverId: '55555555-5555-4555-8555-000000000001',
      startsAt: '2027-07-17T17:00:00Z',
      endsAt: '2027-07-17T20:00:00Z',
      minPriceMinor: 1800,
      capacity: 50,
    }));
  return [...DEMO_EVENTS.map((item) => item.event), ...customPublished];
}

export function queryDemoSearch(search: Search, state: DemoState): Schemas['SearchPage'] {
  const text = (key: string) => (typeof search[key] === 'string' ? search[key] : '');
  const q = text('q').trim().toLocaleLowerCase('ru');
  const city = text('city').trim().toLocaleLowerCase('ru');
  const from = text('from');
  const to = text('to');
  const minPriceMinor = priceMinor(search.minPrice);
  const maxPriceMinor = priceMinor(search.maxPrice);
  const sort = text('sort') || (q ? 'relevance' : 'date');
  if (!['relevance', 'date', 'price_asc', 'price_desc'].includes(sort)) {
    throw new Error('Выберите порядок сортировки из списка.');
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

  const pageSize = Math.max(1, Math.min(48, Number(text('pageSize') || 12)));
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.max(1, Math.min(pages, Number(text('page') || 1)));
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

export function getDemoEventById(id: string, state: DemoState): Schemas['PublicEvent'] | undefined {
  return getDemoPublicEvents(state).find((event) => event.id === id);
}

export function toPublicOrder(stored: StoredOrder): Schemas['Order'] {
  const meta = DEMO_EVENTS.find((item) => item.event.id === stored.saleId) ?? DEMO_EVENTS[0]!;
  const items = stored.seatIds.map((seatId) => {
    const match = /^r(\d+)-s(\d+)$/.exec(seatId);
    const row = Number(match?.[1] ?? 1);
    const number = Number(match?.[2] ?? 1);
    const cat = seatCategoryForRow(meta, row);
    return {
      seatId,
      categoryName: cat.categoryName,
      row,
      number,
      priceMinor: cat.priceMinor,
    };
  });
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
    items,
  };
}

export function getDemoDrafts(state: DemoState): Schemas['Draft'][] {
  const publishedDrafts: Schemas['Draft'][] = DEMO_EVENTS.map((meta, index) => ({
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
        overrides: [],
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

  const seedDraft: Schemas['Draft'] = {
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
      salesStartsAt: '2027-05-01T08:00:00Z',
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

  const userDrafts: Schemas['Draft'][] = state.drafts.map((d, idx) => ({
    id: d.id,
    organizationId: DEMO_ORG_ID,
    title: d.title,
    description: d.description,
    createdAt: d.createdAt,
    revision: 1,
    coverId: null,
    configuration: seedDraft.configuration,
    publication: d.published
      ? {
          eventId: d.id,
          version: 1,
          state: 'PUBLISHED',
          snapshotHash: `demo-user-${idx}`,
          requestedAt: d.createdAt,
          publishedAt: d.createdAt,
          desiredPaused: false,
          acknowledgedPaused: false,
          commandVersion: 1,
          acknowledgedVersion: 1,
          attempt: 1,
          failureCode: null,
        }
      : null,
  }));

  return [...userDrafts, seedDraft, ...publishedDrafts];
}

export function ticketCodeFor(orderId: string, ticketId: string): string {
  const cleanOrder = orderId.replace(/-/g, '').slice(0, 6).toUpperCase();
  const cleanTicket = ticketId.replace(/-/g, '').slice(-6).toUpperCase();
  return `EF-${cleanOrder}-${cleanTicket}`;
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
  return `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240" role="img" aria-label="QR ${code}"><rect width="240" height="240" rx="12" fill="#faf8f3"/><g fill="#0b0b12">${rects.join('')}</g></svg>`;
}

export function demoActorSession(state: DemoState): Schemas['Session'] {
  if (state.guest) return { user: null };
  return {
    user: {
      sub: DEMO_ACTOR_ID,
      email: 'owner@eventflow.test',
      emailVerified: true,
      name: 'Городская сцена',
    },
    csrfToken: 'demo-csrf-token',
  };
}
