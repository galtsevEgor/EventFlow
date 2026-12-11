import type { Schemas } from '@eventflow/api-client';
import type { AnalyticsReportData, RecommendationPage } from '@eventflow/event-contracts';

export function isDemoMode(): boolean {
  return process.env.EVENTFLOW_DEMO_MODE === 'true';
}

export const DEMO_ORG_ID = '11111111-1111-4111-8111-111111111111';
export const DEMO_ACTOR_ID = '22222222-2222-4222-8222-222222222222';
export const DEMO_SEED_ORDER_ID = '44444444-4444-4444-8444-000000000001';
export const DEMO_SEED_ATTEMPT_ID = '66666666-6666-4666-8666-000000000001';
export const DEMO_DRAFT_EVENT_ID = '33333333-3333-4333-8333-000000000007';

export type SpotlightMood = 'amber' | 'crimson' | 'emerald' | 'gold';

export type DemoEventMeta = {
  event: Schemas['PublicEvent'];
  coverFile: string;
  mood: SpotlightMood;
  tiers: {
    vip: number;
    parter: number;
    balcony: number;
  };
};

export const DEMO_COVER_FILES: Record<string, string> = {
  '55555555-5555-4555-8555-000000000001': 'jazz-garden.webp',
  '55555555-5555-4555-8555-000000000002': 'short-film-night.webp',
  '55555555-5555-4555-8555-000000000003': 'city-voices.webp',
  '55555555-5555-4555-8555-000000000004': 'electronic-symphony.webp',
  '55555555-5555-4555-8555-000000000005': 'vinyl-rooftop.webp',
  '55555555-5555-4555-8555-000000000006': 'candlelight-cello.webp',
};

export const DEMO_EVENTS: DemoEventMeta[] = [
  {
    coverFile: 'jazz-garden.webp',
    mood: 'amber',
    tiers: { vip: 4500, parter: 2500, balcony: 1800 },
    event: {
      id: '33333333-3333-4333-8333-000000000001',
      title: 'Джаз в саду',
      description:
        'Вечер живой музыки под открытым небом. На каменной эстраде выступает джазовое трио с акустическим роялем и тенор-саксофоном.\n\nДвери амфитеатра открываются за час до начала. В антракте работает виниловый бар и тёплая терраса.',
      city: 'Кишинёв',
      address: 'Сад у Национального музея, ул. 31 Августа, 121',
      timeZone: 'Europe/Chisinau',
      localDate: '2027-06-05',
      currency: 'EUR',
      coverId: '55555555-5555-4555-8555-000000000001',
      startsAt: '2027-06-05T17:00:00Z',
      endsAt: '2027-06-05T20:00:00Z',
      minPriceMinor: 1800,
      capacity: 50,
    },
  },
  {
    coverFile: 'short-film-night.webp',
    mood: 'crimson',
    tiers: { vip: 2800, parter: 1800, balcony: 1200 },
    event: {
      id: '33333333-3333-4333-8333-000000000002',
      title: 'Ночь короткого метра',
      description:
        'Фестивальная подборка пяти независимых короткометражных фильмов с плёночного проектора 35 мм под открытым небом.\n\nПосле показа — открытая беседа с режиссёрами и кураторский разбор звука и света.',
      city: 'Тирасполь',
      address: 'Каменный двор на Набережной, 8',
      timeZone: 'Europe/Chisinau',
      localDate: '2027-06-12',
      currency: 'EUR',
      coverId: '55555555-5555-4555-8555-000000000002',
      startsAt: '2027-06-12T18:30:00Z',
      endsAt: '2027-06-12T21:30:00Z',
      minPriceMinor: 1200,
      capacity: 50,
    },
  },
  {
    coverFile: 'city-voices.webp',
    mood: 'amber',
    tiers: { vip: 3600, parter: 2400, balcony: 1600 },
    event: {
      id: '33333333-3333-4333-8333-000000000003',
      title: 'Голоса города',
      description:
        'Камерный документальный спектакль о людях, голосах и ночных маршрутах, которые формируют память города.\n\nПостановка без лишних декораций: живой вокал, камерное освещение и акустика малого зала.',
      city: 'Кишинёв',
      address: 'Малая сцена на Пушкина, 19',
      timeZone: 'Europe/Chisinau',
      localDate: '2027-06-19',
      currency: 'EUR',
      coverId: '55555555-5555-4555-8555-000000000003',
      startsAt: '2027-06-19T17:00:00Z',
      endsAt: '2027-06-19T19:30:00Z',
      minPriceMinor: 1600,
      capacity: 50,
    },
  },
  {
    coverFile: 'electronic-symphony.webp',
    mood: 'crimson',
    tiers: { vip: 5200, parter: 3200, balcony: 2000 },
    event: {
      id: '33333333-3333-4333-8333-000000000004',
      title: 'Электронная симфония',
      description:
        'Струнный октет и модульные аналоговые синтезаторы в пространстве бетонного концертного зала.\n\nДве части: академическая неоклассика с живой электроникой и световая партитура от студийных художников.',
      city: 'Кишинёв',
      address: 'Зал Филармонии, ул. Митрополит Варлаам, 78',
      timeZone: 'Europe/Chisinau',
      localDate: '2027-06-26',
      currency: 'EUR',
      coverId: '55555555-5555-4555-8555-000000000004',
      startsAt: '2027-06-26T18:00:00Z',
      endsAt: '2027-06-26T20:45:00Z',
      minPriceMinor: 2000,
      capacity: 50,
    },
  },
  {
    coverFile: 'vinyl-rooftop.webp',
    mood: 'emerald',
    tiers: { vip: 3800, parter: 2600, balcony: 2000 },
    event: {
      id: '33333333-3333-4333-8333-000000000005',
      title: 'Винил на крыше',
      description:
        'Ночная аудиофильская сессия на тёплой ламповой акустике под открытым небом.\n\nТри коллекционера ставят редкие пластинки джаз-фанка, даба и японского эмбиента с видом на огни города.',
      city: 'Бельцы',
      address: 'Терраса Северного квартала, ул. Индепенденцей, 44',
      timeZone: 'Europe/Chisinau',
      localDate: '2027-07-03',
      currency: 'EUR',
      coverId: '55555555-5555-4555-8555-000000000005',
      startsAt: '2027-07-03T19:00:00Z',
      endsAt: '2027-07-03T22:30:00Z',
      minPriceMinor: 2000,
      capacity: 50,
    },
  },
  {
    coverFile: 'candlelight-cello.webp',
    mood: 'gold',
    tiers: { vip: 5500, parter: 3500, balcony: 2400 },
    event: {
      id: '33333333-3333-4333-8333-000000000006',
      title: 'Виолончель при свечах',
      description:
        'Сольный концерт виолончели в зале, освещённом сотнями живых восковых свечей.\n\nВ программе — Бах, Рихтер и современные кинематографические миниатюры без микрофонного усиления.',
      city: 'Кишинёв',
      address: 'Большой зал усадьбы, ул. А. Щусева, 62',
      timeZone: 'Europe/Chisinau',
      localDate: '2027-07-10',
      currency: 'EUR',
      coverId: '55555555-5555-4555-8555-000000000006',
      startsAt: '2027-07-10T17:30:00Z',
      endsAt: '2027-07-10T19:30:00Z',
      minPriceMinor: 2400,
      capacity: 50,
    },
  },
];

export const DEMO_VENUE_MAP: Schemas['VenueMap'] = {
  version: 1,
  width: 680,
  height: 410,
  seats: Array.from({ length: 50 }, (_, index) => {
    const row = Math.floor(index / 10) + 1;
    const col = (index % 10) + 1;
    const x = col <= 5 ? 122 + (col - 1) * 44 : 382 + (col - 6) * 44;
    const rowY = [134, 204, 254, 320, 368][row - 1] ?? 368;
    return {
      seatId: `r${row}-s${col}`,
      x,
      y: rowY,
      rotation: 0,
    };
  }),
  features: [
    { id: 'main-stage', kind: 'stage', label: 'Сцена', x: 140, y: 26, width: 400, height: 52 },
    {
      id: 'sector-vip',
      kind: 'sector',
      label: 'VIP Партер',
      x: 78,
      y: 92,
      width: 524,
      height: 70,
    },
    {
      id: 'sector-parter',
      kind: 'sector',
      label: 'Партер',
      x: 78,
      y: 168,
      width: 524,
      height: 112,
    },
    {
      id: 'sector-balcony',
      kind: 'sector',
      label: 'Балкон',
      x: 78,
      y: 285,
      width: 524,
      height: 112,
    },
  ],
};

export const DEMO_INTERESTS = [
  { id: 'jazz', title: 'Джаз и импровизация' },
  { id: 'cinema', title: 'Авторское кино' },
  { id: 'theater', title: 'Камерный театр' },
  { id: 'electronic', title: 'Электроника и эмбиент' },
  { id: 'classical', title: 'Неоклассика' },
  { id: 'vinyl', title: 'Виниловые сессии' },
];

export const DEMO_EVENT_INTERESTS: Record<string, string[]> = {
  '33333333-3333-4333-8333-000000000001': ['jazz', 'vinyl'],
  '33333333-3333-4333-8333-000000000002': ['cinema'],
  '33333333-3333-4333-8333-000000000003': ['theater'],
  '33333333-3333-4333-8333-000000000004': ['electronic', 'classical'],
  '33333333-3333-4333-8333-000000000005': ['vinyl', 'jazz', 'electronic'],
  '33333333-3333-4333-8333-000000000006': ['classical'],
};

export const DEMO_MEMBERS: Schemas['Member'][] = [
  {
    userSubject: DEMO_ACTOR_ID,
    email: 'owner@eventflow.test',
    role: 'OWNER',
    assignments: [],
  },
  {
    userSubject: '22222222-2222-4222-8222-000000000002',
    email: 'director@eventflow.test',
    role: 'MANAGER',
    assignments: [],
  },
  {
    userSubject: '22222222-2222-4222-8222-000000000003',
    email: 'checkin@eventflow.test',
    role: 'STAFF',
    assignments: [{ eventId: '33333333-3333-4333-8333-000000000001' }],
  },
];

export const DEMO_INVITATIONS: Schemas['Invitation'][] = [
  {
    id: '77777777-7777-4777-8777-000000000001',
    email: 'sound@eventflow.test',
    role: 'STAFF',
    expiresAt: '2027-07-01T12:00:00Z',
    acceptedAt: null,
    revokedAt: null,
  },
];

export const DEMO_AUDIT: Schemas['AuditEntry'][] = [
  {
    id: '88888888-8888-4888-8888-000000000001',
    organizationId: DEMO_ORG_ID,
    actorSubject: DEMO_ACTOR_ID,
    action: 'organization.created',
    targetId: DEMO_ORG_ID,
    details: { name: 'Городская сцена' },
    createdAt: '2026-11-18T10:00:00Z',
  },
  {
    id: '88888888-8888-4888-8888-000000000002',
    organizationId: DEMO_ORG_ID,
    actorSubject: DEMO_ACTOR_ID,
    action: 'staff.assigned',
    targetId: '33333333-3333-4333-8333-000000000001',
    details: {},
    createdAt: '2026-12-02T14:20:00Z',
  },
];

export function buildDemoSalesStatistics(): Schemas['SalesStatistics'] {
  const now = new Date();
  const series: Schemas['SalesStatistics']['series'] = [];
  for (let offset = 13; offset >= 0; offset--) {
    const day = new Date(now.getTime() - offset * 86_400_000).toISOString().slice(0, 10);
    const base = [
      14200, 9800, 18500, 12000, 24600, 31200, 21400, 15800, 27900, 34500, 29100, 38400, 41200,
      46800,
    ][13 - offset]!;
    series.push({
      date: day,
      confirmedOrders: Math.max(2, Math.round(base / 4200)),
      revenueMinor: base,
    });
  }
  const eventStats: Schemas['SalesEventStatistics'][] = DEMO_EVENTS.map((meta, idx) => {
    const sold = [18, 14, 11, 22, 9, 26][idx] ?? 10;
    const held = [2, 1, 2, 3, 1, 2][idx] ?? 1;
    const revenue = sold * meta.tiers.parter;
    return {
      id: meta.event.id,
      title: meta.event.title,
      startsAt: meta.event.startsAt,
      updatedAt: now.toISOString(),
      capacity: 50,
      soldSeats: sold,
      heldSeats: held,
      availableSeats: 50 - sold - held,
      confirmedOrders: Math.max(3, Math.round(sold / 2)),
      revenueMinor: revenue,
      paidMinor: revenue,
      refundedMinor: idx === 1 ? 1800 : 0,
      netMinor: revenue - (idx === 1 ? 1800 : 0),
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
  return {
    currency: 'EUR',
    from: series[0]!.date,
    to: series.at(-1)!.date,
    asOf: now.toISOString(),
    lastUpdatedAt: now.toISOString(),
    totals,
    events: eventStats,
    series,
    total: eventStats.length,
    page: 1,
    pageSize: 12,
    pages: 1,
  };
}

export function buildDemoProductAnalytics(
  fromInput?: string,
  toInput?: string,
  eventId?: string,
): AnalyticsReportData {
  const now = new Date();
  const to = toInput || now.toISOString().slice(0, 10);
  const from = fromInput || new Date(now.getTime() - 6 * 86_400_000).toISOString().slice(0, 10);
  const days = Math.max(
    1,
    Math.min(31, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1),
  );
  const prevTo = new Date(Date.parse(from) - 86_400_000).toISOString().slice(0, 10);
  const prevFrom = new Date(Date.parse(prevTo) - (days - 1) * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const targetEvent = eventId || DEMO_EVENTS[0]!.event.id;
  const currentGroups: AnalyticsReportData['current']['groups'] = [];
  const prevGroups: AnalyticsReportData['previous']['groups'] = [];
  let imp = 0,
    views = 0,
    held = 0,
    conf = 0,
    clicks = 0,
    sImp = 0;
  let pImp = 0,
    pViews = 0,
    pHeld = 0,
    pConf = 0,
    pClicks = 0,
    pSImp = 0;
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.parse(from) + i * 86_400_000).toISOString().slice(0, 10);
    const pd = new Date(Date.parse(prevFrom) + i * 86_400_000).toISOString().slice(0, 10);
    const factor = 1 + (i % 4) * 0.25;
    const ci = Math.round(140 * factor),
      cv = Math.round(62 * factor),
      ch = Math.round(16 * factor),
      cc = Math.round(11 * factor),
      ck = Math.round(28 * factor),
      cs = Math.round(92 * factor);
    const pi = Math.round(108 * factor),
      pv = Math.round(44 * factor),
      ph = Math.round(11 * factor),
      pc = Math.round(7 * factor),
      pk = Math.round(19 * factor),
      ps = Math.round(74 * factor);
    imp += ci;
    views += cv;
    held += ch;
    conf += cc;
    clicks += ck;
    sImp += cs;
    pImp += pi;
    pViews += pv;
    pHeld += ph;
    pConf += pc;
    pClicks += pk;
    pSImp += ps;
    currentGroups.push({
      date: d,
      eventId: targetEvent,
      source: 'catalog',
      impressions: ci,
      views: cv,
      held: ch,
      confirmed: cc,
      clicks: ck,
      searchImpressions: cs,
    });
    prevGroups.push({
      date: pd,
      eventId: targetEvent,
      source: 'catalog',
      impressions: pi,
      views: pv,
      held: ph,
      confirmed: pc,
      clicks: pk,
      searchImpressions: ps,
    });
  }
  return {
    period: { from, to, ...(eventId ? { eventId } : {}) },
    previousPeriod: { from: prevFrom, to: prevTo, ...(eventId ? { eventId } : {}) },
    current: {
      impressions: imp,
      views,
      held,
      confirmed: conf,
      clicks,
      searchImpressions: sImp,
      conversion: imp > 0 ? Math.min(1, Number((conf / imp).toFixed(3))) : null,
      ctr: sImp > 0 ? Math.min(1, Number((clicks / sImp).toFixed(3))) : null,
      groups: currentGroups,
    },
    previous: {
      impressions: pImp,
      views: pViews,
      held: pHeld,
      confirmed: pConf,
      clicks: pClicks,
      searchImpressions: pSImp,
      conversion: pImp > 0 ? Math.min(1, Number((pConf / pImp).toFixed(3))) : null,
      ctr: pSImp > 0 ? Math.min(1, Number((pClicks / pSImp).toFixed(3))) : null,
      groups: prevGroups,
    },
    status: {
      sequence: '1240',
      pending: 0,
      updatedAt: now.toISOString(),
      stale: false,
    },
    generatedAt: now.toISOString(),
    timeZone: 'UTC',
    windowHours: 24,
  };
}

export function buildSimilarDemoEvents(id: string): RecommendationPage {
  const others = DEMO_EVENTS.filter((item) => item.event.id !== id).slice(0, 3);
  return {
    items: others.map((item) => ({
      event: {
        ...item.event,
        currency: 'EUR' as const,
      },
      reason: 'SIMILAR' as const,
    })),
    mode: 'similar',
    degraded: false,
  };
}
