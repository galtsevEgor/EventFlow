import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NextResponse, type NextRequest } from 'next/server';
import {
  buildDemoProductAnalytics,
  buildDemoSalesStatistics,
  buildSimilarDemoEvents,
  DEMO_AUDIT,
  DEMO_COVER_FILES,
  DEMO_EVENTS,
  DEMO_INTERESTS,
  DEMO_INVITATIONS,
  DEMO_MEMBERS,
  DEMO_ORG_ID,
  isDemoMode,
} from '../../../demo/data';
import {
  buildSaleSeats,
  DEMO_COOKIE_NAME,
  demoActorSession,
  getDemoDrafts,
  getDemoEventById,
  getDemoPublicEvents,
  parseDemoStateCookie,
  queryDemoPublicEventPage,
  queryDemoSearch,
  renderTicketQrSvg,
  seatCategoryForRow,
  serializeDemoStateCookie,
  ticketCodeFor,
  toPublicOrder,
  type DemoState,
  type StoredOrder,
} from '../../../demo/store';
import { DEMO_VENUE_MAP } from '../../../demo/data';

export const dynamic = 'force-dynamic';

function reply(
  request: NextRequest,
  body: unknown,
  status = 200,
  nextState?: DemoState,
): NextResponse {
  const response =
    status === 204 ? new NextResponse(null, { status: 204 }) : NextResponse.json(body, { status });
  response.headers.set('Cache-Control', 'no-store');
  const actor = request.headers.get('x-eventflow-actor');
  if (actor) response.headers.set('x-eventflow-actor', actor);
  if (nextState) {
    response.cookies.set(DEMO_COOKIE_NAME, serializeDemoStateCookie(nextState), {
      path: '/',
      sameSite: 'lax',
      maxAge: 86_400,
    });
  }
  return response;
}

function problem(request: NextRequest, code: string, message: string, status: number) {
  return reply(request, { code, message, requestId: 'demo-request', retryable: false }, status);
}

async function readCoverFile(request: NextRequest, file: string) {
  const safeFile = file.replace(/[^a-z0-9.-]/gi, '');
  try {
    const filePath = join(process.cwd(), 'public', 'demo-covers', safeFile);
    const bytes = await readFile(/*turbopackIgnore: true*/ filePath);
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': 'public, max-age=3600',
      },
    });
  } catch {
    return NextResponse.redirect(new URL(`/demo-covers/${safeFile}`, request.url), 307);
  }
}

async function readJsonBody<T>(request: NextRequest): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    return {} as T;
  }
}

function ticketIdFor(orderId: string, index: number) {
  return `${orderId.slice(0, 24)}${String(index + 1).padStart(12, '0')}`;
}

async function handle(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  if (!isDemoMode()) {
    return new NextResponse(null, { status: 404 });
  }
  const { path } = await context.params;
  const fullPath = '/' + path.join('/');
  const state = parseDemoStateCookie(request.cookies.get(DEMO_COOKIE_NAME)?.value);
  const url = new URL(request.url);
  const method = request.method.toUpperCase();

  // Streaming/polling updates endpoints finish immediately in serverless demo mode.
  if (path.at(-1) === 'updates') {
    return reply(request, null, 204);
  }

  // Analytics context & collector
  if (fullPath === '/analytics/context') {
    return reply(request, { enabled: true, serverTime: Date.now() });
  }
  if (fullPath === '/analytics/events') {
    const body = await readJsonBody<{ events?: unknown[] }>(request);
    return reply(request, { accepted: Array.isArray(body.events) ? body.events.length : 0 }, 202);
  }
  if (fullPath === '/analytics/search-quality') {
    const from = url.searchParams.get('from') ?? new Date().toISOString().slice(0, 10);
    const to = url.searchParams.get('to') ?? from;
    return reply(request, {
      searches: 148,
      empty: 6,
      limited: 0,
      emptyRate: 0.041,
      status: {
        sequence: '1240',
        pending: 0,
        updatedAt: new Date().toISOString(),
        stale: false,
      },
      period: { from, to },
    });
  }

  // Auth
  if (fullPath === '/auth/session') {
    return reply(request, demoActorSession(state));
  }
  if (fullPath === '/auth/login') {
    const returnTo = url.searchParams.get('returnTo') ?? '/';
    const safeReturn = returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/';
    const nextState: DemoState = { ...state, guest: false };
    const response = NextResponse.redirect(new URL(safeReturn, request.url), 303);
    response.cookies.set(DEMO_COOKIE_NAME, serializeDemoStateCookie(nextState), {
      path: '/',
      sameSite: 'lax',
      maxAge: 86_400,
    });
    return response;
  }
  if (fullPath === '/auth/logout' && method === 'POST') {
    const nextState: DemoState = { ...state, guest: true };
    return reply(request, { logoutUrl: '/' }, 200, nextState);
  }

  // Covers
  if (path[0] === 'covers' && path[1]) {
    const file = DEMO_COVER_FILES[path[1]] ?? 'jazz-garden.webp';
    return readCoverFile(request, file);
  }

  // Catalog & Search
  if (fullPath === '/events' && method === 'GET') {
    const searchObj = Object.fromEntries(url.searchParams.entries());
    return reply(request, queryDemoPublicEventPage(searchObj, state));
  }
  if (fullPath === '/search/events' && method === 'GET') {
    const searchObj = Object.fromEntries(url.searchParams.entries());
    return reply(request, queryDemoSearch(searchObj, state));
  }
  if (fullPath === '/search/suggest' && method === 'GET') {
    const q = (url.searchParams.get('q') ?? '').trim().toLocaleLowerCase('ru');
    const suggestions = getDemoPublicEvents(state)
      .filter((e) => !q || `${e.title} ${e.city}`.toLocaleLowerCase('ru').includes(q))
      .slice(0, 6)
      .map((e) => ({ id: e.id, title: e.title, city: e.city }));
    return reply(request, { suggestions, limited: false });
  }

  // Public Event Detail, Similar, Waitlist
  if (path[0] === 'events' && path[1]) {
    const eventId = path[1];
    if (path[2] === 'similar') {
      return reply(request, buildSimilarDemoEvents(eventId));
    }
    if (path[2] === 'waitlist') {
      return reply(request, {
        enabled: true,
        state: 'OPEN',
        categories: [
          { id: 'vip', name: 'VIP Партер' },
          { id: 'parter', name: 'Партер' },
          { id: 'balcony', name: 'Балкон' },
        ],
      });
    }
    const event = getDemoEventById(eventId, state);
    if (!event) return problem(request, 'NOT_FOUND', 'Мероприятие не найдено.', 404);
    return reply(request, event);
  }

  // Public Sale
  if (path[0] === 'sales' && path[1]) {
    const saleId = path[1];
    const meta = DEMO_EVENTS.find((m) => m.event.id === saleId) ?? DEMO_EVENTS[0]!;
    const now = Date.now();
    return reply(request, {
      id: saleId,
      currency: 'EUR',
      state: 'OPEN',
      paused: false,
      commandVersion: 1,
      seats: buildSaleSeats(meta, state),
      serverNow: new Date(now).toISOString(),
      salesStartsAt: new Date(now - 86_400_000).toISOString(),
      salesEndsAt: meta.event.startsAt,
      seatMap: DEMO_VENUE_MAP,
    });
  }

  // Waitlist entries
  if (fullPath === '/waitlist') {
    return reply(request, { entries: [] });
  }

  // Orders & Payments & Tickets
  if (fullPath === '/orders') {
    if (method === 'POST') {
      if (state.guest)
        return problem(request, 'UNAUTHENTICATED', 'Войдите, чтобы забронировать.', 401);
      const body = await readJsonBody<{ saleId?: string; seatIds?: string[] }>(request);
      const saleId = body.saleId ?? DEMO_EVENTS[0]!.event.id;
      const meta = DEMO_EVENTS.find((m) => m.event.id === saleId) ?? DEMO_EVENTS[0]!;
      const seats = buildSaleSeats(meta, state);
      const requested = Array.isArray(body.seatIds) ? body.seatIds.slice(0, 6) : [];
      const availableSet = new Set(
        seats.filter((s) => s.state === 'AVAILABLE').map((s) => s.seatId),
      );
      if (!requested.length || requested.some((id) => !availableSet.has(id))) {
        return problem(
          request,
          'SEAT_UNAVAILABLE',
          'Одно из мест уже занято. Обновите схему зала.',
          409,
        );
      }
      const totalMinor = requested.reduce((sum, seatId) => {
        const match = /^r(\d+)-s/.exec(seatId);
        return sum + seatCategoryForRow(meta, Number(match?.[1] ?? 1)).priceMinor;
      }, 0);
      const now = Date.now();
      const stored: StoredOrder = {
        id: crypto.randomUUID(),
        saleId,
        title: getDemoEventById(saleId, state)?.title ?? meta.event.title,
        state: 'HELD',
        seatIds: requested,
        totalMinor,
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 600_000).toISOString(),
      };
      const nextState: DemoState = {
        ...state,
        orders: [...state.orders, stored],
      };
      return reply(request, toPublicOrder(stored), 201, nextState);
    }
    const saleIdFilter = url.searchParams.get('saleId');
    const items = state.orders
      .filter((o) => !saleIdFilter || o.saleId === saleIdFilter)
      .slice()
      .reverse()
      .map(toPublicOrder);
    return reply(request, {
      items,
      total: items.length,
      page: 1,
      pageSize: 25,
      serverNow: new Date().toISOString(),
    });
  }

  if (path[0] === 'orders' && path[1]) {
    const orderId = path[1];
    const index = state.orders.findIndex((o) => o.id === orderId);
    if (index === -1) return problem(request, 'NOT_FOUND', 'Заказ не найден.', 404);
    const stored = state.orders[index]!;

    if (path.length === 2 && method === 'GET') {
      return reply(request, toPublicOrder(stored));
    }
    if (path[2] === 'cancel' && method === 'POST') {
      const updated: StoredOrder = { ...stored, state: 'CANCELLED', paymentState: 'CANCELLED' };
      const orders = [...state.orders];
      orders[index] = updated;
      return reply(request, toPublicOrder(updated), 200, { ...state, orders });
    }
    if (path[2] === 'payment-attempt' && path.length === 3 && method === 'POST') {
      const attemptId = stored.attemptId ?? crypto.randomUUID();
      const updated: StoredOrder = {
        ...stored,
        attemptId,
        paymentState: stored.paymentState ?? 'CREATED',
      };
      const orders = [...state.orders];
      orders[index] = updated;
      return reply(request, { attemptId, orderId }, 201, { ...state, orders });
    }
    if (path[2] === 'payment-status' && method === 'GET') {
      if (!stored.attemptId)
        return problem(request, 'NOT_FOUND', 'Попытка оплаты не создана.', 404);
      const isConfirmed = stored.state === 'CONFIRMED';
      return reply(request, {
        attemptId: stored.attemptId,
        orderId,
        provider: 'fake',
        state: isConfirmed ? 'SUCCEEDED' : (stored.paymentState ?? 'CREATED'),
        bookingState: isConfirmed ? 'CONFIRMED' : 'PENDING',
        amountMinor: stored.totalMinor,
        currency: 'EUR',
        refundState: null,
        reviewCode: null,
        canPay: stored.state === 'HELD' && stored.paymentState !== 'SUCCEEDED',
        clientSecret: null,
        publishableKey: null,
      });
    }
    if (path[2] === 'payment-attempt' && path[3] === 'fake-confirm' && method === 'POST') {
      const body = await readJsonBody<{ outcome?: 'success' | 'decline' | 'processing' }>(request);
      const outcome = body.outcome ?? 'success';
      const updated: StoredOrder =
        outcome === 'success'
          ? { ...stored, state: 'CONFIRMED', paymentState: 'SUCCEEDED' }
          : outcome === 'processing'
            ? { ...stored, paymentState: 'PROCESSING' }
            : { ...stored, paymentState: 'CREATED' };
      const orders = [...state.orders];
      orders[index] = updated;
      return reply(request, { accepted: true }, 202, { ...state, orders });
    }
    if (path[2] === 'tickets' && path.length === 3 && method === 'GET') {
      if (stored.state !== 'CONFIRMED') {
        return problem(request, 'NOT_FOUND', 'Билеты появятся после подтверждения оплаты.', 404);
      }
      const orderObj = toPublicOrder(stored);
      const tickets = orderObj.items.map((item, idx) => ({
        id: ticketIdFor(orderId, idx),
        row: item.row,
        number: item.number,
        categoryName: item.categoryName,
      }));
      return reply(request, { tickets });
    }
    if (path[2] === 'tickets' && path[3] && path[4] === 'code') {
      return reply(request, { code: ticketCodeFor(orderId, path[3]) });
    }
    if (path[2] === 'tickets' && path[3] && path[4] === 'qr') {
      const svg = renderTicketQrSvg(ticketCodeFor(orderId, path[3]));
      return new NextResponse(svg, {
        status: 200,
        headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' },
      });
    }
  }

  // Recommendations
  if (fullPath === '/recommendations/interests') {
    return reply(request, { interests: DEMO_INTERESTS });
  }
  if (fullPath === '/recommendations/profile') {
    const profilePayload = (s: DemoState) => ({
      revision: s.revision,
      interests: s.interests,
      favorites: s.favorites.map((eventId) => {
        const found = getDemoEventById(eventId, s);
        return {
          eventId,
          event: found ? { ...found, currency: 'EUR' as const } : null,
        };
      }),
    });
    if (method === 'PUT') {
      const body = await readJsonBody<{ interests?: string[] }>(request);
      const nextState: DemoState = {
        ...state,
        interests: Array.isArray(body.interests) ? body.interests.slice(0, 8) : state.interests,
        revision: state.revision + 1,
      };
      return reply(request, profilePayload(nextState), 200, nextState);
    }
    return reply(request, profilePayload(state));
  }
  if (path[0] === 'recommendations' && path[1] === 'favorites' && path[2]) {
    const favId = path[2];
    const nextFavs =
      method === 'DELETE'
        ? state.favorites.filter((id) => id !== favId)
        : [...new Set([...state.favorites, favId])];
    const nextState: DemoState = { ...state, favorites: nextFavs, revision: state.revision + 1 };
    return reply(
      request,
      {
        revision: nextState.revision,
        interests: nextState.interests,
        favorites: nextState.favorites.map((eventId) => {
          const found = getDemoEventById(eventId, nextState);
          return {
            eventId,
            event: found ? { ...found, currency: 'EUR' as const } : null,
          };
        }),
      },
      200,
      nextState,
    );
  }
  if (fullPath === '/recommendations/me' || fullPath === '/recommendations') {
    const items = getDemoPublicEvents(state)
      .slice(0, 6)
      .map((e, idx) => ({
        event: { ...e, currency: 'EUR' as const },
        reason:
          idx === 0 && state.favorites.includes(e.id)
            ? ('FAVORITES' as const)
            : ('INTERESTS' as const),
      }));
    return reply(request, { items, mode: 'personal', degraded: false });
  }

  // Organizer & Organizations
  const org = { id: DEMO_ORG_ID, name: state.orgName ?? 'Городская сцена', role: 'OWNER' as const };
  if (fullPath === '/organizations') {
    return reply(request, { organizations: [org] });
  }
  if (path[0] === 'organizations' && path[1] === DEMO_ORG_ID) {
    if (path.length === 2) {
      if (method === 'PATCH') {
        const body = await readJsonBody<{ name?: string }>(request);
        const nextName = body.name?.trim() || org.name;
        return reply(request, { ...org, name: nextName }, 200, { ...state, orgName: nextName });
      }
      return reply(request, org);
    }
    if (path[2] === 'events' && path.length === 3) {
      if (method === 'POST') {
        const body = await readJsonBody<{ title?: string; description?: string }>(request);
        const draft = {
          id: crypto.randomUUID(),
          title: body.title?.trim() || 'Новое событие',
          description: body.description?.trim() ?? '',
          createdAt: new Date().toISOString(),
        };
        const nextState: DemoState = { ...state, drafts: [draft, ...state.drafts] };
        const fullDraft = getDemoDrafts(nextState).find((item) => item.id === draft.id)!;
        return reply(request, fullDraft, 201, nextState);
      }
      return reply(request, { events: getDemoDrafts(state) });
    }
    if (path[2] === 'events' && path[3]) {
      const eventId = path[3];
      if (path[4] === 'cover') {
        const meta = DEMO_EVENTS.find((m) => m.event.id === eventId);
        return readCoverFile(request, meta?.coverFile ?? 'jazz-garden.webp');
      }
      if (path[4] === 'publication' && method === 'POST') {
        const idx = state.drafts.findIndex((d) => d.id === eventId);
        const drafts = [...state.drafts];
        if (idx >= 0) {
          drafts[idx] = { ...drafts[idx]!, published: true };
        }
        const nextState: DemoState = { ...state, drafts };
        const updated = getDemoDrafts(nextState).find((d) => d.id === eventId);
        return reply(
          request,
          updated?.publication ?? {
            eventId,
            version: 1,
            state: 'PUBLISHED',
            snapshotHash: 'demo-published',
            requestedAt: new Date().toISOString(),
            publishedAt: new Date().toISOString(),
            desiredPaused: false,
            acknowledgedPaused: false,
            commandVersion: 1,
            acknowledgedVersion: 1,
            attempt: 1,
            failureCode: null,
          },
          201,
          nextState,
        );
      }
      if (path[4] === 'waitlist') {
        return reply(request, {
          enabled: true,
          counts: { WAITING: 3, OFFERED: 1, PURCHASED: 4 },
          entries: [],
        });
      }
      if (path[4] === 'orders') {
        const eventOrders = state.orders
          .filter((o) => o.saleId === eventId && o.state === 'CONFIRMED')
          .map((o) => ({
            ...toPublicOrder(o),
            refundDeadline: DEMO_EVENTS[0]!.event.startsAt,
            canRequestRefund: false,
          }));
        return reply(request, {
          orders: eventOrders,
          total: eventOrders.length,
          page: 1,
          pageSize: 20,
          pages: 1,
          serverNow: new Date().toISOString(),
        });
      }
      if (method === 'PATCH') {
        const body = await readJsonBody<{ title?: string; description?: string }>(request);
        const idx = state.drafts.findIndex((d) => d.id === eventId);
        const drafts = [...state.drafts];
        if (idx >= 0) {
          drafts[idx] = {
            ...drafts[idx]!,
            ...(body.title ? { title: body.title.trim() } : {}),
            ...(body.description !== undefined ? { description: body.description.trim() } : {}),
          };
        }
        const nextState: DemoState = { ...state, drafts };
        const found = getDemoDrafts(nextState).find((d) => d.id === eventId);
        return reply(request, found ?? getDemoDrafts(nextState)[0], 200, nextState);
      }
    }
    if (path[2] === 'statistics') {
      return reply(request, buildDemoSalesStatistics());
    }
    if (path[2] === 'analytics' && path[3] === 'waitlist') {
      const today = new Date().toISOString().slice(0, 10);
      return reply(request, {
        joined: 12,
        offered: 6,
        purchased: 5,
        expired: 1,
        cancelled: 0,
        closed: 0,
        skipped: 0,
        conversion: 0.417,
        offerConversion: 0.833,
        period: { from: today, to: today },
        status: { sequence: '1240', pending: 0, updatedAt: new Date().toISOString(), stale: false },
        generatedAt: new Date().toISOString(),
        timeZone: 'UTC',
      });
    }
    if (path[2] === 'analytics') {
      return reply(
        request,
        buildDemoProductAnalytics(
          url.searchParams.get('from') ?? undefined,
          url.searchParams.get('to') ?? undefined,
          url.searchParams.get('eventId') ?? undefined,
        ),
      );
    }
    if (path[2] === 'members') {
      return reply(request, { members: DEMO_MEMBERS });
    }
    if (path[2] === 'invitations') {
      return reply(request, { invitations: DEMO_INVITATIONS });
    }
    if (path[2] === 'audit') {
      return reply(request, { entries: DEMO_AUDIT });
    }
  }

  // Ops console
  if (fullPath === '/ops/access') {
    return reply(request, { canRecover: false });
  }
  if (path[0] === 'ops') {
    return reply(request, { items: [], nextCursor: null });
  }

  return problem(request, 'NOT_FOUND', 'Демо-метод не найден.', 404);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const HEAD = handle;
