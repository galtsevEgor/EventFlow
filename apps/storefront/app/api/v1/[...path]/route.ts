import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { NextResponse, type NextRequest } from 'next/server';
import type { Schemas } from '@eventflow/api-client';
import {
  analyticsBatchSchema,
  analyticsPeriodSchema,
  checkInInput,
  MAX_SEATS_PER_ORDER,
  offlineManifestSchema,
  offlinePrepareSchema,
  offlineSyncSchema,
  opsKind,
  opsQuerySchema,
  opsRecoverySchema,
  organizerRefundInput,
} from '@eventflow/event-contracts';
import { DEMO_ACTOR_ID, DEMO_COVER_FILES, DEMO_INTERESTS, isDemoMode } from '../../../demo/data';
import {
  buildOpsDetail,
  isOpsIssueRecoverable,
  opsIssueVersion,
  queryOpsServicePage,
  type OpsService,
} from '../../../demo/ops';
import {
  appendBrowserAnalyticsEvents,
  buildDemoSimilarFromState,
  buildOrgProductAnalytics,
  buildOrgSalesStatistics,
  buildPersonalRecommendations,
  buildPublicSaleForEvent,
  capFavoritesNewest,
  commitDemoSession,
  DEMO_COOKIE_NAME,
  demoActorSession,
  expireHeldOrders,
  getDemoDrafts,
  getDemoEventById,
  getDemoOfflineKeyPair,
  getDemoPublicEvents,
  isHttpsRequest,
  issueOrderTickets,
  queryDemoPublicEventPage,
  queryDemoSearch,
  recordIdempotency,
  renderTicketQrSvg,
  resolveDemoSession,
  rotateDemoSession,
  serializeSessionCookie,
  sha256Hex,
  signOfflineManifestBundle,
  toPublicOrder,
  type DemoState,
  type StoredDraft,
  type StoredInvitation,
  type StoredOrder,
  type StoredOrderItem,
} from '../../../demo/store';
import {
  DemoValidationError,
  detectCoverImageMime,
  isUuid,
  isValidEmail,
  validateDraftInput,
  validateEventConfiguration,
  validateOrganizationName,
} from '../../../demo/validation';
import { SearchInputError } from '../../../search-api';

export const dynamic = 'force-dynamic';

const MAX_ORGANIZATIONS_IN_DEMO = 10;
const HOLD_DURATION_MS = 600_000;
const INVITATION_TTL_MS = 86_400_000;
const OFFLINE_SESSION_TTL_MS = 30 * 60_000;
const OFFLINE_WINDOW_MIN_EXTENSION_MS = 24 * 60 * 60_000;

type ReplyContext = {
  request: NextRequest;
  state: DemoState;
  sid: string | null;
  forceCookie?: boolean;
};

function setSessionCookie(response: NextResponse, request: NextRequest, sid: string): void {
  response.cookies.set(DEMO_COOKIE_NAME, serializeSessionCookie(sid), {
    httpOnly: true,
    path: '/',
    sameSite: 'lax',
    secure: isHttpsRequest(request),
    maxAge: 86_400,
  });
}

function reply(
  ctx: ReplyContext,
  body: unknown,
  status = 200,
  mutatedState?: DemoState,
): NextResponse {
  const response =
    status === 204 ? new NextResponse(null, { status: 204 }) : NextResponse.json(body, { status });
  response.headers.set('Cache-Control', 'no-store');
  const activeState = mutatedState ?? ctx.state;
  const actor = ctx.request.headers.get('x-eventflow-actor');
  if (!activeState.guest && actor === DEMO_ACTOR_ID) {
    response.headers.set('x-eventflow-actor', DEMO_ACTOR_ID);
  }
  if (ctx.sid && (mutatedState || ctx.forceCookie)) {
    commitDemoSession(ctx.sid, activeState);
    setSessionCookie(response, ctx.request, ctx.sid);
  }
  return response;
}

function problem(
  ctx: ReplyContext,
  code: string,
  message: string,
  status: number,
  fieldErrors?: Record<string, string[]>,
): NextResponse {
  return reply(
    ctx,
    {
      code,
      message,
      requestId: 'demo-request',
      retryable: false,
      ...(fieldErrors ? { fieldErrors } : {}),
    },
    status,
  );
}

function getEffectiveOrigin(request: NextRequest, requestUrl: URL): string {
  const fwdHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const fwdProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (fwdHost && (fwdProto === 'http' || fwdProto === 'https')) {
    return `${fwdProto}://${fwdHost}`;
  }
  const host = request.headers.get('host')?.trim();
  if (host) {
    return `${requestUrl.protocol}//${host}`;
  }
  return requestUrl.origin;
}

function isSameOriginMutation(request: NextRequest, requestUrl: URL): boolean {
  const allowed = new Set([requestUrl.origin, getEffectiveOrigin(request, requestUrl)]);
  const origin = request.headers.get('origin');
  if (origin !== null) {
    return origin !== 'null' && allowed.has(origin);
  }
  const referer = request.headers.get('referer');
  if (referer !== null) {
    try {
      return allowed.has(new URL(referer).origin);
    } catch {
      return false;
    }
  }
  return true;
}

function csrfTokensMatch(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

function hasUnsafeRedirectChars(value: string): boolean {
  return (
    value.includes('\\') ||
    [...value].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)
  );
}

function sanitizeReturnTo(raw: string | null, baseOrigin: string): string {
  if (
    !raw ||
    raw.length > 2048 ||
    !raw.startsWith('/') ||
    raw.startsWith('//') ||
    hasUnsafeRedirectChars(raw)
  ) {
    return '/';
  }
  try {
    const decoded = decodeURIComponent(raw);
    if (
      hasUnsafeRedirectChars(decoded) ||
      decoded.startsWith('//') ||
      decoded.startsWith('/api/')
    ) {
      return '/';
    }
    const resolved = new URL(raw, baseOrigin);
    if (
      resolved.origin !== baseOrigin ||
      resolved.pathname.startsWith('//') ||
      resolved.pathname.startsWith('/api/')
    ) {
      return '/';
    }
    return resolved.pathname + resolved.search + resolved.hash;
  } catch {
    return '/';
  }
}

async function readCoverFile(request: NextRequest, file: string): Promise<NextResponse> {
  const clean = basename(file);
  if (clean !== file || !/^[a-z0-9-]+\.webp$/i.test(clean)) {
    return NextResponse.json(
      {
        code: 'NOT_FOUND',
        message: 'Афиша не найдена.',
        requestId: 'demo-request',
        retryable: false,
      },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  try {
    const filePath = join(process.cwd(), 'public', 'demo-covers', clean);
    const bytes = await readFile(/*turbopackIgnore: true*/ filePath);
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return NextResponse.redirect(new URL(`/demo-covers/${clean}`, request.url), 307);
  }
}

async function readJsonBody<T>(request: NextRequest): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    return {} as T;
  }
}

function isProtectedPath(path: string[], method: string): boolean {
  const fullPath = '/' + path.join('/');
  if (fullPath === '/auth/logout' && method === 'POST') return true;
  if (path[0] === 'orders') return true;
  if (path[0] === 'organizations') return true;
  if (fullPath === '/invitations/accept') return true;
  if (path[0] === 'ops') return true;
  if (fullPath === '/check-in') return true;
  if (path[0] === 'offline-check-in') return true;
  if (path[0] === 'waitlist') return true;
  if (path[0] === 'recommendations' && path[1] !== 'interests') {
    return true;
  }
  return false;
}

function shouldAllocateSession(path: string[], method: string): boolean {
  const fullPath = '/' + path.join('/');
  if (fullPath === '/auth/session' || fullPath === '/auth/login') return true;
  if (fullPath === '/analytics/events') return true;
  if (!['GET', 'HEAD'].includes(method)) return true;
  return isProtectedPath(path, method);
}

function appendAudit(
  state: DemoState,
  organizationId: string,
  action: string,
  targetId: string,
  details: Record<string, unknown> = {},
): void {
  const entries = state.auditByOrg[organizationId] ?? [];
  entries.unshift({
    id: randomUUID(),
    organizationId,
    actorSubject: DEMO_ACTOR_ID,
    action,
    targetId,
    details,
    createdAt: new Date().toISOString(),
  });
  state.auditByOrg[organizationId] = entries.slice(0, 50);
}

function ticketAdmissionDecision(
  state: DemoState,
  organizationId: string,
  eventId: string,
  credential: string,
  offlineSession?: { expiresAt: string; hashes: string[] },
): {
  result: Schemas['CheckInResponse']['result'];
  admittedAt: string | null;
  reason: Schemas['OfflineResult']['reason'];
} {
  const credentialHash = sha256Hex(credential);
  if (offlineSession) {
    if (Date.now() >= Date.parse(offlineSession.expiresAt)) {
      return { result: 'WINDOW_CLOSED', admittedAt: null, reason: 'SNAPSHOT_EXPIRED' };
    }
    if (!offlineSession.hashes.includes(credentialHash)) {
      return { result: 'INVALID_TICKET', admittedAt: null, reason: 'NOT_IN_SNAPSHOT' };
    }
  }

  for (const order of state.orders) {
    const ticket = order.tickets?.find((t) => t.code === credential || t.qrHash === credentialHash);
    if (!ticket) continue;

    if (order.saleId !== eventId || order.organizationId !== organizationId) {
      return { result: 'WRONG_EVENT', admittedAt: null, reason: null };
    }
    if (order.state === 'REFUNDED') {
      return { result: 'REFUNDED', admittedAt: null, reason: null };
    }
    if (order.refund && ['FENCING', 'PENDING', 'REQUIRES_REVIEW'].includes(order.refund.state)) {
      return { result: 'REFUND_PENDING', admittedAt: null, reason: null };
    }
    if (order.state !== 'CONFIRMED') {
      return { result: 'INVALID_TICKET', admittedAt: null, reason: null };
    }
    const existingAdmit = state.checkedInTickets[ticket.id];
    if (existingAdmit) {
      return { result: 'ALREADY_USED', admittedAt: existingAdmit, reason: null };
    }
    const admittedAt = new Date().toISOString();
    state.checkedInTickets[ticket.id] = admittedAt;
    return { result: 'ADMITTED', admittedAt, reason: null };
  }

  return { result: 'INVALID_TICKET', admittedAt: null, reason: null };
}

function buildWaitlistSummary(state: DemoState, eventId: string): Schemas['WaitlistSummary'] {
  const entries = state.waitlistEntries.filter((e) => e.saleId === eventId);
  const counts: Record<string, number> = {
    WAITING: 0,
    OFFERED: 0,
    PURCHASED: 0,
    CANCELLED: 0,
    CLOSED: 0,
  };
  for (const entry of entries) {
    counts[entry.state] = (counts[entry.state] ?? 0) + 1;
  }
  return {
    enabled: state.waitlistEnabledByEvent[eventId] ?? true,
    counts,
    entries: entries.slice(0, 20).map((e) => ({
      id: e.id,
      categoryId: e.categoryId,
      state: e.state,
      createdAt: e.createdAt,
    })),
  };
}

function formatErrorResponse(ctx: ReplyContext, error: unknown): NextResponse {
  if (error instanceof SearchInputError || error instanceof DemoValidationError) {
    return problem(
      ctx,
      error instanceof DemoValidationError ? error.code : 'VALIDATION_FAILED',
      error.message,
      422,
      error instanceof DemoValidationError ? error.fieldErrors : undefined,
    );
  }
  if (
    error &&
    typeof error === 'object' &&
    'issues' in error &&
    Array.isArray((error as { issues: unknown[] }).issues)
  ) {
    const firstIssue = (error as { issues: Array<{ message?: string }> }).issues[0];
    return problem(
      ctx,
      'VALIDATION_FAILED',
      firstIssue?.message ?? 'Проверьте корректность данных.',
      422,
    );
  }
  return problem(ctx, 'INTERNAL_ERROR', 'Внутренняя ошибка демо-сервера.', 500);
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
  const method = request.method.toUpperCase();
  const url = new URL(request.url);
  const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(method);

  const allocate = shouldAllocateSession(path, method);
  const resolved = resolveDemoSession(request.cookies.get(DEMO_COOKIE_NAME)?.value, allocate);
  const ctx: ReplyContext = {
    request,
    state: resolved.state,
    sid: resolved.sid,
    forceCookie: resolved.isNew,
  };

  try {
    // 1. Streaming/polling updates finish immediately in serverless demo mode.
    if (path.at(-1) === 'updates') {
      return reply(ctx, null, 204);
    }

    // 2. Enforce same-origin Origin / Referer on all mutating requests (except /auth/login).
    if (isMutating && fullPath !== '/auth/login' && !isSameOriginMutation(request, url)) {
      return problem(ctx, 'CSRF_FAILED', 'Недопустимый источник запроса.', 403);
    }

    // 3. Enforce authentication on protected routes.
    if (isProtectedPath(path, method) && ctx.state.guest) {
      return problem(ctx, 'UNAUTHENTICATED', 'Войдите в аккаунт.', 401);
    }

    // 4. Enforce CSRF token on mutating requests (except /auth/login and unauthenticated analytics collector).
    if (
      isMutating &&
      fullPath !== '/auth/login' &&
      fullPath !== '/analytics/events' &&
      !csrfTokensMatch(request.headers.get('x-csrf-token'), ctx.state.csrfToken)
    ) {
      return problem(ctx, 'CSRF_FAILED', 'Обновите страницу и повторите действие.', 403);
    }

    // Analytics context & collector
    if (fullPath === '/analytics/context' && method === 'GET') {
      return reply(ctx, { enabled: true, serverTime: Date.now() });
    }
    if (fullPath === '/analytics/events' && method === 'POST') {
      const raw = await readJsonBody<unknown>(request);
      const parsed = analyticsBatchSchema.parse(raw);
      appendBrowserAnalyticsEvents(ctx.state, parsed.events);
      return reply(ctx, { accepted: parsed.events.length }, 202, ctx.state);
    }
    if (fullPath === '/analytics/search-quality' && method === 'GET') {
      const nowToday = new Date().toISOString().slice(0, 10);
      const from = url.searchParams.get('from') ?? nowToday;
      const to = url.searchParams.get('to') ?? from;
      const parsedPeriod = analyticsPeriodSchema.parse({ from, to });
      return reply(ctx, {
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
        period: parsedPeriod,
      });
    }

    // Auth
    if (fullPath === '/auth/session' && method === 'GET') {
      return reply(ctx, demoActorSession(ctx.state));
    }
    if (fullPath === '/auth/login' && (method === 'GET' || method === 'POST')) {
      const baseOrigin = getEffectiveOrigin(request, url);
      const safeReturn = sanitizeReturnTo(url.searchParams.get('returnTo'), baseOrigin);
      const nextState: DemoState = { ...ctx.state, guest: false };
      const newSid = rotateDemoSession(ctx.sid, nextState);
      const response = NextResponse.redirect(new URL(safeReturn, baseOrigin), 303);
      response.headers.set('Cache-Control', 'no-store');
      setSessionCookie(response, request, newSid);
      return response;
    }
    if (fullPath === '/auth/logout' && method === 'POST') {
      const nextState: DemoState = { ...ctx.state, guest: true };
      const newSid = rotateDemoSession(ctx.sid, nextState);
      const response = NextResponse.json({ logoutUrl: '/' }, { status: 200 });
      response.headers.set('Cache-Control', 'no-store');
      setSessionCookie(response, request, newSid);
      return response;
    }

    // Public covers
    if (path[0] === 'covers' && path[1] && path.length === 2 && method === 'GET') {
      const coverId = path[1];
      if (!isUuid(coverId)) {
        return problem(ctx, 'NOT_FOUND', 'Афиша не найдена.', 404);
      }
      if (Object.hasOwn(ctx.state.covers, coverId)) {
        const storedCover = ctx.state.covers[coverId]!;
        if (!storedCover.isPublic) {
          return problem(ctx, 'NOT_FOUND', 'Афиша не найдена.', 404);
        }
        return new NextResponse(Buffer.from(storedCover.bytes), {
          status: 200,
          headers: {
            'Content-Type': storedCover.mimeType,
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
      if (Object.hasOwn(DEMO_COVER_FILES, coverId)) {
        return readCoverFile(request, DEMO_COVER_FILES[coverId]!);
      }
      return problem(ctx, 'NOT_FOUND', 'Афиша не найдена.', 404);
    }

    // Catalog & Search
    if (fullPath === '/events' && method === 'GET') {
      const searchObj = Object.fromEntries(url.searchParams.entries());
      return reply(ctx, queryDemoPublicEventPage(searchObj, ctx.state));
    }
    if (fullPath === '/search/events' && method === 'GET') {
      const searchObj = Object.fromEntries(url.searchParams.entries());
      return reply(ctx, queryDemoSearch(searchObj, ctx.state));
    }
    if (fullPath === '/search/suggest' && method === 'GET') {
      const qRaw = url.searchParams.get('q') ?? '';
      if (qRaw.length > 160) {
        return problem(ctx, 'VALIDATION_FAILED', 'Слишком длинный запрос.', 422);
      }
      const q = qRaw.trim().toLocaleLowerCase('ru');
      const suggestions = getDemoPublicEvents(ctx.state)
        .filter((e) => !q || `${e.title} ${e.city}`.toLocaleLowerCase('ru').includes(q))
        .slice(0, 6)
        .map((e) => ({ id: e.id, title: e.title, city: e.city }));
      return reply(ctx, { suggestions, limited: false });
    }

    // Public Event Detail, Similar, Waitlist
    if (path[0] === 'events' && path[1]) {
      const eventId = path[1];
      if (!isUuid(eventId)) {
        return problem(ctx, 'NOT_FOUND', 'Мероприятие не найдено.', 404);
      }
      if (path[2] === 'similar' && path.length === 3 && method === 'GET') {
        const rawLimit = url.searchParams.get('limit');
        const limit = rawLimit ? Number(rawLimit) : 6;
        if (rawLimit !== null && (!Number.isSafeInteger(limit) || limit < 1 || limit > 12)) {
          return problem(ctx, 'VALIDATION_FAILED', 'Некорректный лимит рекомендаций.', 422);
        }
        const similar = buildDemoSimilarFromState(eventId, ctx.state, limit);
        if (!similar) return problem(ctx, 'NOT_FOUND', 'Мероприятие не найдено.', 404);
        return reply(ctx, similar);
      }
      if (path[2] === 'waitlist' && path.length === 3 && method === 'GET') {
        const draft = ctx.state.drafts.find(
          (d) =>
            d.id === eventId && d.publication?.state === 'PUBLISHED' && d.configuration !== null,
        );
        const sale = buildPublicSaleForEvent(eventId, ctx.state);
        if (!draft?.configuration || !sale) {
          return problem(ctx, 'NOT_FOUND', 'Мероприятие не найдено.', 404);
        }
        return reply(ctx, {
          enabled: ctx.state.waitlistEnabledByEvent[eventId] ?? true,
          state: sale.state,
          categories: draft.configuration.categories.map((c) => ({ id: c.id, name: c.name })),
        });
      }
      if (path.length === 2 && method === 'GET') {
        const event = getDemoEventById(eventId, ctx.state);
        if (!event) return problem(ctx, 'NOT_FOUND', 'Мероприятие не найдено.', 404);
        return reply(ctx, event);
      }
    }

    // Public Sale
    if (path[0] === 'sales' && path[1] && path.length === 2 && method === 'GET') {
      const saleId = path[1];
      if (!isUuid(saleId)) {
        return problem(ctx, 'NOT_FOUND', 'Продажа не найдена.', 404);
      }
      const sale = buildPublicSaleForEvent(saleId, ctx.state);
      if (!sale) return problem(ctx, 'NOT_FOUND', 'Продажа не найдена.', 404);
      return reply(ctx, sale);
    }

    // Waitlist (Buyer)
    if (fullPath === '/waitlist') {
      const nowIso = new Date().toISOString();
      if (method === 'GET') {
        return reply(ctx, {
          entries: ctx.state.waitlistEntries.map((e) => ({ ...e, serverNow: nowIso })),
        });
      }
      if (method === 'POST') {
        const body = await readJsonBody<{ saleId?: unknown; categoryId?: unknown }>(request);
        if (
          !isUuid(body.saleId) ||
          typeof body.categoryId !== 'string' ||
          !body.categoryId.trim()
        ) {
          return problem(ctx, 'VALIDATION_FAILED', 'Укажите мероприятие и категорию.', 422);
        }
        const saleId = body.saleId;
        const categoryId = body.categoryId.trim();
        const draft = ctx.state.drafts.find(
          (d) =>
            d.id === saleId && d.publication?.state === 'PUBLISHED' && d.configuration !== null,
        );
        if (!draft?.configuration) {
          return problem(ctx, 'NOT_FOUND', 'Мероприятие не найдено.', 404);
        }
        if (!(ctx.state.waitlistEnabledByEvent[saleId] ?? true)) {
          return problem(ctx, 'WAITLIST_DISABLED', 'Лист ожидания отключён.', 409);
        }
        if (!draft.configuration.categories.some((c) => c.id === categoryId)) {
          return problem(ctx, 'VALIDATION_FAILED', 'Категория не найдена.', 422);
        }
        const activeStates = new Set(['WAITING', 'RESERVING', 'OFFERED', 'CANCELLING']);
        if (
          ctx.state.waitlistEntries.some((e) => e.saleId === saleId && activeStates.has(e.state))
        ) {
          return problem(
            ctx,
            'ALREADY_IN_WAITLIST',
            'Вы уже подписаны на лист ожидания этого мероприятия.',
            409,
          );
        }
        const position =
          ctx.state.waitlistEntries.filter(
            (e) => e.saleId === saleId && e.categoryId === categoryId && e.state === 'WAITING',
          ).length + 1;
        const entry = {
          id: randomUUID(),
          saleId,
          title: draft.title,
          categoryId,
          state: 'WAITING' as const,
          orderId: null,
          expiresAt: null,
          position,
          createdAt: nowIso,
        };
        ctx.state.waitlistEntries.unshift(entry);
        return reply(ctx, { ...entry, serverNow: nowIso }, 200, ctx.state);
      }
    }
    if (path[0] === 'waitlist' && path[1]) {
      const entryId = path[1];
      if (!isUuid(entryId)) {
        return problem(ctx, 'NOT_FOUND', 'Подписка не найдена.', 404);
      }
      const entry = ctx.state.waitlistEntries.find((e) => e.id === entryId);
      if (!entry) return problem(ctx, 'NOT_FOUND', 'Подписка не найдена.', 404);
      const nowIso = new Date().toISOString();
      if (path.length === 2 && method === 'GET') {
        return reply(ctx, { ...entry, serverNow: nowIso });
      }
      if (path[2] === 'cancel' && path.length === 3 && method === 'POST') {
        if (['WAITING', 'RESERVING', 'OFFERED', 'CANCELLING'].includes(entry.state)) {
          entry.state = 'CANCELLED';
          entry.position = null;
          entry.expiresAt = null;
        }
        return reply(ctx, { ...entry, serverNow: nowIso }, 200, ctx.state);
      }
    }

    // Orders, Payments & Tickets
    if (fullPath === '/orders') {
      expireHeldOrders(ctx.state);
      if (method === 'POST') {
        const body = await readJsonBody<{ saleId?: unknown; seatIds?: unknown }>(request);
        if (!isUuid(body.saleId)) {
          return problem(ctx, 'VALIDATION_FAILED', 'Укажите корректное мероприятие.', 422);
        }
        const saleId = body.saleId;
        if (
          !Array.isArray(body.seatIds) ||
          body.seatIds.length === 0 ||
          body.seatIds.length > MAX_SEATS_PER_ORDER ||
          !body.seatIds.every((id): id is string => typeof id === 'string')
        ) {
          return problem(
            ctx,
            'VALIDATION_FAILED',
            `Выберите от 1 до ${MAX_SEATS_PER_ORDER} мест.`,
            422,
          );
        }
        const requested = body.seatIds;
        if (new Set(requested).size !== requested.length) {
          return problem(ctx, 'VALIDATION_FAILED', 'Места в заказе не должны повторяться.', 422);
        }

        const idemHeader = request.headers.get('idempotency-key');
        const fingerprint = JSON.stringify({ saleId, seatIds: [...requested].sort() });
        const cacheKey = idemHeader ? `POST:/orders:${idemHeader}` : null;
        if (cacheKey && Object.hasOwn(ctx.state.idempotencyCache, cacheKey)) {
          const cached = ctx.state.idempotencyCache[cacheKey]!;
          if (cached.fingerprint !== fingerprint) {
            return problem(
              ctx,
              'IDEMPOTENCY_CONFLICT',
              'Ключ идемпотентности уже использован для другого заказа.',
              409,
            );
          }
          return reply(ctx, cached.body, cached.status);
        }

        const draft = ctx.state.drafts.find((d) => d.id === saleId);
        const sale = buildPublicSaleForEvent(saleId, ctx.state);
        if (!draft || !sale) {
          return problem(ctx, 'NOT_FOUND', 'Мероприятие не найдено.', 404);
        }
        if (sale.state !== 'OPEN') {
          return problem(
            ctx,
            'SALE_CLOSED',
            'Продажи для этого мероприятия сейчас недоступны.',
            409,
          );
        }
        const seatById = new Map(sale.seats.map((s) => [s.seatId, s]));
        const items: StoredOrderItem[] = [];
        for (const seatId of requested) {
          const seat = seatById.get(seatId);
          if (!seat || seat.state !== 'AVAILABLE') {
            return problem(
              ctx,
              'SEAT_UNAVAILABLE',
              'Одно из мест уже занято. Обновите схему зала.',
              409,
            );
          }
          items.push({
            seatId: seat.seatId,
            categoryName: seat.categoryName,
            row: seat.row,
            number: seat.number,
            priceMinor: seat.priceMinor,
          });
        }
        const totalMinor = items.reduce((sum, item) => sum + item.priceMinor, 0);
        const now = Date.now();
        const stored: StoredOrder = {
          id: randomUUID(),
          saleId,
          organizationId: draft.organizationId,
          title: draft.title,
          state: 'HELD',
          seatIds: [...requested],
          items,
          totalMinor,
          createdAt: new Date(now).toISOString(),
          expiresAt: new Date(now + HOLD_DURATION_MS).toISOString(),
          refund: null,
        };
        ctx.state.orders.push(stored);
        const orderBody = toPublicOrder(stored);
        if (cacheKey) {
          recordIdempotency(ctx.state, cacheKey, fingerprint, 201, orderBody);
        }
        return reply(ctx, orderBody, 201, ctx.state);
      }

      if (method === 'GET') {
        const saleIdFilter = url.searchParams.get('saleId');
        if (saleIdFilter !== null && saleIdFilter !== '' && !isUuid(saleIdFilter)) {
          return problem(ctx, 'VALIDATION_FAILED', 'Некорректный фильтр мероприятия.', 422);
        }
        const rawPage = url.searchParams.get('page');
        const page = rawPage ? Number(rawPage) : 1;
        if (!Number.isSafeInteger(page) || page < 1 || page > 1000) {
          return problem(ctx, 'VALIDATION_FAILED', 'Некорректный номер страницы.', 422);
        }
        const rawPageSize = url.searchParams.get('pageSize');
        const pageSize = rawPageSize ? Number(rawPageSize) : 20;
        if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 50) {
          return problem(ctx, 'VALIDATION_FAILED', 'Некорректный размер страницы.', 422);
        }

        const filtered = ctx.state.orders
          .filter((o) => !saleIdFilter || o.saleId === saleIdFilter)
          .slice()
          .reverse();
        const items = filtered.slice((page - 1) * pageSize, page * pageSize).map(toPublicOrder);
        return reply(ctx, {
          items,
          total: filtered.length,
          page,
          pageSize,
          serverNow: new Date().toISOString(),
        });
      }
    }

    if (path[0] === 'orders' && path[1]) {
      expireHeldOrders(ctx.state);
      const orderId = path[1];
      if (!isUuid(orderId)) {
        return problem(ctx, 'NOT_FOUND', 'Заказ не найден.', 404);
      }
      const stored = ctx.state.orders.find((o) => o.id === orderId);
      if (!stored) return problem(ctx, 'NOT_FOUND', 'Заказ не найден.', 404);

      if (path.length === 2 && method === 'GET') {
        return reply(ctx, toPublicOrder(stored));
      }
      if (path[2] === 'cancel' && path.length === 3 && method === 'POST') {
        if (stored.state !== 'HELD') {
          return problem(
            ctx,
            'INVALID_ORDER_STATE',
            'Отменить можно только неоплаченную бронь.',
            409,
          );
        }
        stored.state = 'CANCELLED';
        stored.paymentState = 'CANCELLED';
        return reply(ctx, toPublicOrder(stored), 200, ctx.state);
      }
      if (path[2] === 'payment-attempt' && path.length === 3 && method === 'POST') {
        const idemHeader = request.headers.get('idempotency-key');
        const cacheKey = idemHeader ? `POST:/orders/payment-attempt:${idemHeader}` : null;
        if (cacheKey && Object.hasOwn(ctx.state.idempotencyCache, cacheKey)) {
          const cached = ctx.state.idempotencyCache[cacheKey]!;
          if (cached.fingerprint !== orderId) {
            return problem(
              ctx,
              'IDEMPOTENCY_CONFLICT',
              'Ключ идемпотентности использован для другого заказа.',
              409,
            );
          }
          return reply(ctx, cached.body, cached.status);
        }
        if (stored.state !== 'HELD') {
          return problem(
            ctx,
            'ORDER_NOT_HELD',
            'Оплата возможна только для действующей брони.',
            409,
          );
        }
        stored.attemptId = stored.attemptId ?? randomUUID();
        stored.paymentState = stored.paymentState ?? 'CREATED';
        const attemptBody = { attemptId: stored.attemptId, orderId };
        if (cacheKey) {
          recordIdempotency(ctx.state, cacheKey, orderId, 202, attemptBody);
        }
        return reply(ctx, attemptBody, 202, ctx.state);
      }
      if (path[2] === 'payment-status' && path.length === 3 && method === 'GET') {
        if (!stored.attemptId) {
          return problem(ctx, 'NOT_FOUND', 'Попытка оплаты не создана.', 404);
        }
        const paymentState =
          stored.state === 'CONFIRMED' ? 'SUCCEEDED' : (stored.paymentState ?? 'CREATED');
        const bookingState: Schemas['PaymentStatus']['bookingState'] =
          stored.state === 'REFUNDED'
            ? 'REFUNDED'
            : stored.refund && ['FENCING', 'PENDING'].includes(stored.refund.state)
              ? 'REFUND_PENDING'
              : stored.refund?.state === 'REQUIRES_REVIEW'
                ? 'REQUIRES_REVIEW'
                : stored.state === 'CONFIRMED'
                  ? 'CONFIRMED'
                  : 'PENDING';
        const refundState: Schemas['PaymentStatus']['refundState'] =
          stored.refund?.state === 'SUCCEEDED'
            ? 'SUCCEEDED'
            : stored.refund?.state === 'REQUIRES_REVIEW'
              ? 'REQUIRES_REVIEW'
              : stored.refund && ['FENCING', 'PENDING'].includes(stored.refund.state)
                ? 'PENDING'
                : null;
        const canPay =
          stored.state === 'HELD' && ['CREATED', 'REQUIRES_ACTION'].includes(paymentState);

        return reply(ctx, {
          attemptId: stored.attemptId,
          orderId,
          provider: 'fake',
          state: paymentState,
          bookingState,
          amountMinor: stored.totalMinor,
          currency: 'EUR',
          refundState,
          reviewCode: null,
          canPay,
          clientSecret: null,
          publishableKey: null,
        });
      }
      if (
        path[2] === 'payment-attempt' &&
        path[3] === 'fake-confirm' &&
        path.length === 4 &&
        method === 'POST'
      ) {
        if (stored.state !== 'HELD') {
          return problem(
            ctx,
            'ORDER_NOT_HELD',
            'Подтвердить оплату можно только для действующей брони.',
            409,
          );
        }
        if (!stored.attemptId) {
          return problem(ctx, 'NOT_FOUND', 'Попытка оплаты не создана.', 404);
        }
        const body = await readJsonBody<{ outcome?: unknown }>(request);
        const outcome = body.outcome ?? 'success';
        if (outcome !== 'success' && outcome !== 'decline' && outcome !== 'processing') {
          return problem(ctx, 'VALIDATION_FAILED', 'Некорректный исход оплаты.', 422);
        }
        if (outcome === 'success') {
          stored.state = 'CONFIRMED';
          stored.paymentState = 'SUCCEEDED';
          stored.confirmedAt = new Date().toISOString();
          stored.tickets = stored.tickets ?? issueOrderTickets(stored.id, stored.items);
        } else if (outcome === 'processing') {
          stored.paymentState = 'PROCESSING';
        } else {
          stored.paymentState = 'CREATED';
        }
        return reply(ctx, { accepted: true }, 202, ctx.state);
      }
      if (path[2] === 'tickets') {
        const ticketsAllowed =
          stored.state === 'CONFIRMED' && (!stored.refund || stored.refund.state === 'REJECTED');
        if (!ticketsAllowed) {
          return problem(ctx, 'NOT_FOUND', 'Билеты недоступны для этого заказа.', 404);
        }
        stored.tickets = stored.tickets ?? issueOrderTickets(stored.id, stored.items);
        if (path.length === 3 && method === 'GET') {
          return reply(ctx, {
            tickets: stored.tickets.map(({ id, row, number, categoryName }) => ({
              id,
              row,
              number,
              categoryName,
            })),
          });
        }
        const ticketId = path[3];
        if (!ticketId || !isUuid(ticketId)) {
          return problem(ctx, 'NOT_FOUND', 'Билет не найден.', 404);
        }
        const ticket = stored.tickets.find((t) => t.id === ticketId);
        if (!ticket) return problem(ctx, 'NOT_FOUND', 'Билет не найден.', 404);

        if (path[4] === 'code' && path.length === 5 && method === 'GET') {
          return reply(ctx, { code: ticket.code });
        }
        if (path[4] === 'qr' && path.length === 5 && method === 'GET') {
          const svg = renderTicketQrSvg(ticket.code);
          return new NextResponse(svg, {
            status: 200,
            headers: {
              'Content-Type': 'image/svg+xml',
              'Cache-Control': 'no-store',
              'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
              'X-Content-Type-Options': 'nosniff',
              'Cross-Origin-Resource-Policy': 'same-origin',
            },
          });
        }
      }
    }

    // Recommendations
    if (fullPath === '/recommendations/interests' && method === 'GET') {
      return reply(ctx, { interests: DEMO_INTERESTS });
    }
    if (path[0] === 'recommendations') {
      const actorHeader = request.headers.get('x-eventflow-actor');
      if (actorHeader && actorHeader !== DEMO_ACTOR_ID) {
        return problem(ctx, 'ACCOUNT_CHANGED', 'Аккаунт изменился. Обновите страницу.', 401);
      }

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

      if (fullPath === '/recommendations/profile') {
        if (method === 'PUT') {
          const body = await readJsonBody<{ revision?: unknown; interests?: unknown }>(request);
          if (!Array.isArray(body.interests) || body.interests.length > 8) {
            return problem(ctx, 'VALIDATION_FAILED', 'Выберите до 8 интересов.', 422);
          }
          const validInterestIds = new Set(DEMO_INTERESTS.map((i) => i.id));
          const uniqueInterests: string[] = [];
          for (const rawItem of body.interests) {
            if (typeof rawItem !== 'string' || !validInterestIds.has(rawItem)) {
              return problem(ctx, 'VALIDATION_FAILED', 'Неизвестная тема интересов.', 422);
            }
            if (!uniqueInterests.includes(rawItem)) uniqueInterests.push(rawItem);
          }
          if (typeof body.revision === 'number' && body.revision !== ctx.state.revision) {
            return problem(
              ctx,
              'PROFILE_CHANGED',
              'Настройки изменились. Загрузите их заново.',
              409,
            );
          }
          ctx.state.interests = uniqueInterests;
          ctx.state.revision += 1;
          return reply(ctx, profilePayload(ctx.state), 200, ctx.state);
        }
        if (method === 'GET') {
          return reply(ctx, profilePayload(ctx.state));
        }
      }

      if (path[1] === 'favorites' && path[2] && path.length === 3) {
        const favId = path[2];
        if (!isUuid(favId)) {
          return problem(ctx, 'NOT_FOUND', 'Мероприятие не найдено.', 404);
        }
        if (method === 'PUT') {
          if (!getDemoEventById(favId, ctx.state)) {
            return problem(ctx, 'NOT_FOUND', 'Мероприятие не найдено.', 404);
          }
          ctx.state.favorites = capFavoritesNewest(ctx.state.favorites, favId);
          ctx.state.revision += 1;
          return reply(ctx, profilePayload(ctx.state), 200, ctx.state);
        }
        if (method === 'DELETE') {
          ctx.state.favorites = ctx.state.favorites.filter((id) => id !== favId);
          ctx.state.revision += 1;
          return reply(ctx, profilePayload(ctx.state), 200, ctx.state);
        }
      }

      if (
        (fullPath === '/recommendations/me' || fullPath === '/recommendations') &&
        method === 'GET'
      ) {
        return reply(ctx, buildPersonalRecommendations(ctx.state, url.searchParams));
      }
    }

    // Invitations accept (top-level)
    if (fullPath === '/invitations/accept' && method === 'POST') {
      const body = await readJsonBody<{ token?: unknown }>(request);
      const token = typeof body.token === 'string' ? body.token.trim() : '';
      if (!token) {
        return problem(ctx, 'VALIDATION_FAILED', 'Укажите токен приглашения.', 422);
      }
      for (const [orgId, invites] of Object.entries(ctx.state.invitationsByOrg)) {
        const inv = invites.find((i) => i.token === token);
        if (!inv) continue;
        if (inv.acceptedAt || inv.revokedAt || Date.parse(inv.expiresAt) <= Date.now()) {
          return problem(
            ctx,
            'INVITATION_EXPIRED',
            'Приглашение уже использовано, отозвано или истекло.',
            409,
          );
        }
        if (inv.email.toLowerCase() !== 'owner@eventflow.test') {
          return problem(
            ctx,
            'INVITATION_EMAIL_MISMATCH',
            'Войдите с email, на который выдано приглашение.',
            403,
          );
        }
        const members = ctx.state.membersByOrg[orgId] ?? [];
        if (members.some((m) => m.userSubject === DEMO_ACTOR_ID)) {
          return problem(ctx, 'ALREADY_MEMBER', 'Вы уже состоите в организации.', 409);
        }
        const nowIso = new Date().toISOString();
        inv.acceptedAt = nowIso;
        members.push({
          userSubject: DEMO_ACTOR_ID,
          email: 'owner@eventflow.test',
          role: inv.role,
          assignments: [],
        });
        ctx.state.membersByOrg[orgId] = members;
        appendAudit(ctx.state, orgId, 'invitation.accepted', inv.id, { role: inv.role });
        return reply(ctx, { organizationId: orgId, role: inv.role }, 200, ctx.state);
      }
      return problem(ctx, 'INVITATION_INVALID', 'Приглашение не найдено.', 404);
    }

    // Organizations & Organizer Studio
    if (fullPath === '/organizations') {
      if (method === 'GET') {
        return reply(ctx, { organizations: ctx.state.organizations });
      }
      if (method === 'POST') {
        if (ctx.state.organizations.length >= MAX_ORGANIZATIONS_IN_DEMO) {
          return problem(
            ctx,
            'ORGANIZATION_LIMIT',
            'Достигнут лимит организаций в демо-сессии.',
            409,
          );
        }
        const raw = await readJsonBody<unknown>(request);
        const name = validateOrganizationName(raw);
        const org: Schemas['Organization'] = {
          id: randomUUID(),
          name,
          role: 'OWNER',
        };
        ctx.state.organizations.push(org);
        ctx.state.membersByOrg[org.id] = [
          {
            userSubject: DEMO_ACTOR_ID,
            email: 'owner@eventflow.test',
            role: 'OWNER',
            assignments: [],
          },
        ];
        ctx.state.invitationsByOrg[org.id] = [];
        ctx.state.auditByOrg[org.id] = [];
        appendAudit(ctx.state, org.id, 'organization.created', org.id, { name });
        return reply(ctx, org, 201, ctx.state);
      }
    }

    if (path[0] === 'organizations' && path[1]) {
      const orgId = path[1];
      if (!isUuid(orgId)) {
        return problem(ctx, 'NOT_FOUND', 'Организация не найдена.', 404);
      }
      const org = ctx.state.organizations.find((o) => o.id === orgId);
      if (!org) {
        return problem(ctx, 'NOT_FOUND', 'Организация не найдена.', 404);
      }

      if (path.length === 2) {
        if (method === 'GET') return reply(ctx, org);
        if (method === 'PATCH') {
          const raw = await readJsonBody<unknown>(request);
          const nextName = validateOrganizationName(raw);
          org.name = nextName;
          appendAudit(ctx.state, orgId, 'organization.renamed', orgId, { name: nextName });
          return reply(ctx, org, 200, ctx.state);
        }
      }

      if (path[2] === 'events' && path.length === 3) {
        if (method === 'GET') {
          return reply(ctx, { events: getDemoDrafts(ctx.state, orgId) });
        }
        if (method === 'POST') {
          const raw = await readJsonBody<unknown>(request);
          const { title, description } = validateDraftInput(raw);
          const draft: StoredDraft = {
            id: randomUUID(),
            organizationId: orgId,
            title,
            description,
            createdAt: new Date().toISOString(),
            revision: 1,
            configuration: null,
            coverId: null,
            publication: null,
          };
          ctx.state.drafts.unshift(draft);
          appendAudit(ctx.state, orgId, 'draft.created', draft.id);
          return reply(ctx, draft, 201, ctx.state);
        }
      }

      if (path[2] === 'events' && path[3]) {
        const eventId = path[3];
        if (!isUuid(eventId)) {
          return problem(ctx, 'NOT_FOUND', 'Мероприятие не найдено.', 404);
        }
        const draft = ctx.state.drafts.find((d) => d.id === eventId && d.organizationId === orgId);
        if (!draft) {
          return problem(ctx, 'NOT_FOUND', 'Мероприятие не найдено.', 404);
        }

        if (path.length === 4) {
          if (method === 'GET') return reply(ctx, draft);
          if (method === 'PATCH') {
            const raw = await readJsonBody<unknown>(request);
            const { title, description } = validateDraftInput(raw);
            if (draft.publication && draft.title !== title) {
              return problem(
                ctx,
                'SALE_FROZEN',
                'Название зафиксировано при публикации. Можно изменить описание и афишу.',
                409,
              );
            }
            draft.title = title;
            draft.description = description;
            draft.revision += 1;
            appendAudit(ctx.state, orgId, 'draft.updated', eventId);
            return reply(ctx, draft, 200, ctx.state);
          }
        }

        if (path[4] === 'configuration' && path.length === 5 && method === 'PUT') {
          if (draft.publication) {
            return problem(
              ctx,
              'SALE_FROZEN',
              'Расписание, места и цены зафиксированы при публикации.',
              409,
            );
          }
          const raw = await readJsonBody<{ revision?: unknown; configuration?: unknown }>(request);
          if (typeof raw.revision === 'number' && raw.revision !== draft.revision) {
            return problem(
              ctx,
              'DRAFT_CHANGED',
              'Черновик уже изменён. Обновите страницу и повторите правки.',
              409,
            );
          }
          draft.configuration = validateEventConfiguration(raw.configuration);
          draft.revision += 1;
          appendAudit(ctx.state, orgId, 'draft.configured', eventId, {
            revision: draft.revision,
          });
          return reply(ctx, draft, 200, ctx.state);
        }

        if (path[4] === 'cover' && path.length === 5) {
          if (method === 'GET') {
            if (!draft.coverId) {
              return problem(ctx, 'NOT_FOUND', 'Афиша не загружена.', 404);
            }
            if (Object.hasOwn(ctx.state.covers, draft.coverId)) {
              const cover = ctx.state.covers[draft.coverId]!;
              return new NextResponse(Buffer.from(cover.bytes), {
                status: 200,
                headers: {
                  'Content-Type': cover.mimeType,
                  'Cache-Control': 'no-store',
                  'X-Content-Type-Options': 'nosniff',
                },
              });
            }
            if (Object.hasOwn(DEMO_COVER_FILES, draft.coverId)) {
              return readCoverFile(request, DEMO_COVER_FILES[draft.coverId]!);
            }
            return problem(ctx, 'NOT_FOUND', 'Афиша не найдена.', 404);
          }
          if (method === 'POST') {
            let formData: FormData;
            try {
              formData = await request.formData();
            } catch {
              return problem(ctx, 'FILE_REQUIRED', 'Выберите файл афиши.', 422);
            }
            const file = formData.get('file');
            if (!(file instanceof Blob) || file.size === 0) {
              return problem(ctx, 'FILE_REQUIRED', 'Выберите файл афиши.', 422);
            }
            if (file.size > 5 * 1024 * 1024) {
              return problem(ctx, 'IMAGE_TOO_LARGE', 'Афиша должна быть не больше 5 MiB.', 413);
            }
            const bytes = new Uint8Array(await file.arrayBuffer());
            const mimeType = detectCoverImageMime(bytes);
            if (!mimeType) {
              return problem(
                ctx,
                'INVALID_IMAGE',
                'Загрузите статичную афишу JPEG, PNG или WebP.',
                415,
              );
            }
            const coverId = randomUUID();
            ctx.state.covers[coverId] = {
              bytes,
              mimeType,
              isPublic: draft.publication?.state === 'PUBLISHED',
            };
            draft.coverId = coverId;
            draft.revision += 1;
            appendAudit(ctx.state, orgId, 'cover.approved', eventId, { assetId: coverId });
            return reply(ctx, { ...draft, coverStatus: 'APPROVED' }, 200, ctx.state);
          }
        }

        if (path[4] === 'publication' && path.length === 5 && method === 'POST') {
          if (draft.publication) {
            return reply(ctx, draft.publication, 201);
          }
          if (!draft.configuration) {
            return problem(
              ctx,
              'CONFIGURATION_REQUIRED',
              'Сначала заполните настройки продажи: расписание, цены и схему мест.',
              409,
            );
          }
          const raw = await readJsonBody<{ revision?: unknown }>(request);
          if (typeof raw.revision === 'number' && raw.revision !== draft.revision) {
            return problem(
              ctx,
              'DRAFT_CHANGED',
              'Черновик уже изменён. Обновите страницу и повторите публикацию.',
              409,
            );
          }
          const nowIso = new Date().toISOString();
          draft.publication = {
            eventId,
            version: 1,
            state: 'PUBLISHED',
            snapshotHash: sha256Hex(JSON.stringify({ id: eventId, rev: draft.revision })),
            requestedAt: nowIso,
            publishedAt: nowIso,
            desiredPaused: false,
            acknowledgedPaused: false,
            commandVersion: 1,
            acknowledgedVersion: 1,
            attempt: 1,
            failureCode: null,
          };
          if (draft.coverId && Object.hasOwn(ctx.state.covers, draft.coverId)) {
            ctx.state.covers[draft.coverId]!.isPublic = true;
          }
          appendAudit(ctx.state, orgId, 'event.published', eventId);
          return reply(ctx, draft.publication, 201, ctx.state);
        }

        if (
          path[4] === 'publication' &&
          path[5] === 'retry' &&
          path.length === 6 &&
          method === 'POST'
        ) {
          if (!draft.publication) {
            return problem(ctx, 'NOT_FOUND', 'Публикация не найдена.', 404);
          }
          const body = await readJsonBody<{ expectedAttempt?: unknown }>(request);
          if (
            typeof body.expectedAttempt === 'number' &&
            body.expectedAttempt !== draft.publication.attempt
          ) {
            return problem(ctx, 'PUBLICATION_CHANGED', 'Статус публикации изменился.', 409);
          }
          if (draft.publication.state !== 'PUBLISHED') {
            draft.publication = {
              ...draft.publication,
              state: 'PUBLISHED',
              publishedAt: new Date().toISOString(),
              attempt: draft.publication.attempt + 1,
              failureCode: null,
            };
            if (draft.coverId && Object.hasOwn(ctx.state.covers, draft.coverId)) {
              ctx.state.covers[draft.coverId]!.isPublic = true;
            }
          }
          return reply(ctx, draft.publication, 201, ctx.state);
        }

        if (path[4] === 'availability' && path.length === 5 && method === 'PUT') {
          if (draft.publication?.state !== 'PUBLISHED') {
            return problem(ctx, 'NOT_PUBLISHED', 'Дождитесь подтверждения публикации.', 409);
          }
          const body = await readJsonBody<{ paused?: unknown; expectedVersion?: unknown }>(request);
          if (typeof body.paused !== 'boolean') {
            return problem(ctx, 'VALIDATION_FAILED', 'Укажите новое состояние продаж.', 422);
          }
          if (
            typeof body.expectedVersion === 'number' &&
            body.expectedVersion !== draft.publication.commandVersion
          ) {
            return problem(
              ctx,
              'COMMAND_CHANGED',
              'Состояние продаж уже изменено. Обновите страницу.',
              409,
            );
          }
          if (draft.publication.desiredPaused !== body.paused) {
            const nextVersion = draft.publication.commandVersion + 1;
            draft.publication = {
              ...draft.publication,
              desiredPaused: body.paused,
              acknowledgedPaused: body.paused,
              commandVersion: nextVersion,
              acknowledgedVersion: nextVersion,
            };
          }
          return reply(ctx, draft.publication, 200, ctx.state);
        }

        if (path[4] === 'waitlist' && path.length === 5) {
          if (method === 'GET') {
            return reply(ctx, buildWaitlistSummary(ctx.state, eventId));
          }
          if (method === 'PUT') {
            const body = await readJsonBody<{ enabled?: unknown }>(request);
            if (typeof body.enabled !== 'boolean') {
              return problem(ctx, 'VALIDATION_FAILED', 'Укажите enabled: true/false.', 422);
            }
            ctx.state.waitlistEnabledByEvent[eventId] = body.enabled;
            if (!body.enabled) {
              for (const entry of ctx.state.waitlistEntries) {
                if (
                  entry.saleId === eventId &&
                  ['WAITING', 'RESERVING', 'OFFERED'].includes(entry.state)
                ) {
                  entry.state = 'CLOSED';
                  entry.position = null;
                  entry.expiresAt = null;
                }
              }
            }
            return reply(ctx, buildWaitlistSummary(ctx.state, eventId), 200, ctx.state);
          }
        }

        if (path[4] === 'orders') {
          expireHeldOrders(ctx.state);
          if (path.length === 5 && method === 'GET') {
            const rawPage = url.searchParams.get('page');
            const page = rawPage ? Number(rawPage) : 1;
            if (!Number.isSafeInteger(page) || page < 1 || page > 1000) {
              return problem(ctx, 'VALIDATION_FAILED', 'Некорректный номер страницы.', 422);
            }
            const pageSize = 20;
            const nowMs = Date.now();
            const refundDeadline = draft.configuration?.startsAt ?? draft.createdAt;
            const matching = ctx.state.orders
              .filter(
                (o) => o.saleId === eventId && (o.state === 'CONFIRMED' || o.state === 'REFUNDED'),
              )
              .slice()
              .reverse();
            const pages = Math.max(1, Math.ceil(matching.length / pageSize));
            const sliced = matching.slice((page - 1) * pageSize, page * pageSize);
            const orders: Schemas['OrganizerOrder'][] = sliced.map((o) => ({
              ...toPublicOrder(o),
              refundDeadline,
              canRequestRefund:
                o.state === 'CONFIRMED' &&
                (!o.refund || o.refund.state === 'REJECTED') &&
                nowMs < Date.parse(refundDeadline),
            }));
            return reply(ctx, {
              orders,
              total: matching.length,
              page,
              pageSize,
              pages,
              serverNow: new Date(nowMs).toISOString(),
            });
          }

          if (path[5] && path[6] === 'refund' && path.length === 7 && method === 'POST') {
            const orderId = path[5];
            if (!isUuid(orderId)) {
              return problem(ctx, 'NOT_FOUND', 'Заказ не найден.', 404);
            }
            const order = ctx.state.orders.find((o) => o.id === orderId && o.saleId === eventId);
            if (!order) {
              return problem(ctx, 'NOT_FOUND', 'Заказ не найден.', 404);
            }
            const bodyRaw = await readJsonBody<unknown>(request);
            const parsedRefund = organizerRefundInput.parse(bodyRaw);
            const idemHeader = request.headers.get('idempotency-key');
            const fingerprint = `${orderId}:${parsedRefund.reason}`;
            const cacheKey = idemHeader ? `POST:/refund:${orderId}:${idemHeader}` : null;
            if (cacheKey && Object.hasOwn(ctx.state.idempotencyCache, cacheKey)) {
              const cached = ctx.state.idempotencyCache[cacheKey]!;
              if (cached.fingerprint !== fingerprint) {
                return problem(
                  ctx,
                  'IDEMPOTENCY_CONFLICT',
                  'Ключ возврата использован с другой причиной.',
                  409,
                );
              }
              return reply(ctx, cached.body, cached.status);
            }

            if (order.state !== 'CONFIRMED' || order.refund?.state === 'SUCCEEDED') {
              return problem(ctx, 'ALREADY_REFUNDED', 'Оплата по заказу уже возвращена.', 409);
            }

            const nowIso = new Date().toISOString();
            const refundDeadline = draft.configuration?.startsAt ?? draft.createdAt;
            const anyTicketUsed = (order.tickets ?? []).some((t) =>
              Boolean(ctx.state.checkedInTickets[t.id]),
            );
            const windowClosed = Date.now() >= Date.parse(refundDeadline);

            const refund: Schemas['OrderRefund'] =
              anyTicketUsed || windowClosed
                ? {
                    id: randomUUID(),
                    orderId,
                    reason: parsedRefund.reason,
                    state: 'REJECTED',
                    code: anyTicketUsed ? 'TICKETS_USED' : 'REFUND_WINDOW_CLOSED',
                    createdAt: nowIso,
                    updatedAt: nowIso,
                    completedAt: nowIso,
                  }
                : {
                    id: randomUUID(),
                    orderId,
                    reason: parsedRefund.reason,
                    state: 'SUCCEEDED',
                    code: null,
                    createdAt: nowIso,
                    updatedAt: nowIso,
                    completedAt: nowIso,
                  };

            order.refund = refund;
            if (refund.state === 'SUCCEEDED') {
              order.state = 'REFUNDED';
              order.paymentState = 'CANCELLED';
            }
            if (cacheKey) {
              recordIdempotency(ctx.state, cacheKey, fingerprint, 202, refund);
            }
            return reply(ctx, refund, 202, ctx.state);
          }
        }
      }

      if (path[2] === 'statistics' && path.length === 3 && method === 'GET') {
        const stats = buildOrgSalesStatistics(ctx.state, orgId, url.searchParams);
        if (!stats) {
          return problem(ctx, 'NOT_FOUND', 'Опубликованное мероприятие не найдено.', 404);
        }
        return reply(ctx, stats);
      }

      if (
        path[2] === 'analytics' &&
        path[3] === 'waitlist' &&
        path.length === 4 &&
        method === 'GET'
      ) {
        const today = new Date().toISOString().slice(0, 10);
        const from = url.searchParams.get('from') ?? today;
        const to = url.searchParams.get('to') ?? today;
        const eventId = url.searchParams.get('eventId') || undefined;
        const parsedPeriod = analyticsPeriodSchema.parse({
          from,
          to,
          ...(eventId ? { eventId } : {}),
        });
        const orgEventIds = new Set(
          ctx.state.drafts.filter((d) => d.organizationId === orgId).map((d) => d.id),
        );
        if (eventId && !orgEventIds.has(eventId)) {
          return problem(ctx, 'NOT_FOUND', 'Мероприятие не найдено.', 404);
        }
        const entries = ctx.state.waitlistEntries.filter(
          (e) =>
            orgEventIds.has(e.saleId) &&
            (!eventId || e.saleId === eventId) &&
            e.createdAt.slice(0, 10) >= from &&
            e.createdAt.slice(0, 10) <= to,
        );
        const joined = entries.length;
        const offered = entries.filter(
          (e) => e.state === 'OFFERED' || e.state === 'PURCHASED',
        ).length;
        const purchased = entries.filter((e) => e.state === 'PURCHASED').length;
        const expired = entries.filter((e) => e.state === 'EXPIRED').length;
        const cancelled = entries.filter((e) => e.state === 'CANCELLED').length;
        const closed = entries.filter((e) => e.state === 'CLOSED').length;
        const skipped = entries.filter((e) => e.state === 'SKIPPED').length;
        return reply(ctx, {
          joined,
          offered,
          purchased,
          expired,
          cancelled,
          closed,
          skipped,
          conversion: joined > 0 ? Number((purchased / joined).toFixed(3)) : null,
          offerConversion: offered > 0 ? Number((purchased / offered).toFixed(3)) : null,
          period: parsedPeriod,
          status: {
            sequence: '1240',
            pending: 0,
            updatedAt: new Date().toISOString(),
            stale: false,
          },
          generatedAt: new Date().toISOString(),
          timeZone: 'UTC',
        });
      }

      if (path[2] === 'analytics' && path.length === 3 && method === 'GET') {
        const analytics = buildOrgProductAnalytics(ctx.state, orgId, url.searchParams);
        if (!analytics) {
          return problem(ctx, 'NOT_FOUND', 'Мероприятие не найдено.', 404);
        }
        return reply(ctx, analytics);
      }

      // Members & Assignments
      if (path[2] === 'members') {
        const members = ctx.state.membersByOrg[orgId] ?? [];
        if (path.length === 3 && method === 'GET') {
          return reply(ctx, { members });
        }
        if (path[3]) {
          const userSubject = path[3];
          const memberIdx = members.findIndex((m) => m.userSubject === userSubject);
          if (memberIdx === -1) {
            return problem(ctx, 'NOT_FOUND', 'Участник не найден.', 404);
          }
          const member = members[memberIdx]!;
          if (path.length === 4 && method === 'PATCH') {
            const body = await readJsonBody<{ role?: unknown }>(request);
            if (body.role !== 'OWNER' && body.role !== 'MANAGER' && body.role !== 'STAFF') {
              return problem(ctx, 'VALIDATION_FAILED', 'Укажите корректную роль.', 422);
            }
            const ownerCount = members.filter((m) => m.role === 'OWNER').length;
            if (member.role === 'OWNER' && body.role !== 'OWNER' && ownerCount <= 1) {
              return problem(
                ctx,
                'LAST_OWNER',
                'В организации должен остаться хотя бы один владелец.',
                409,
              );
            }
            member.role = body.role;
            if (body.role !== 'STAFF') member.assignments = [];
            appendAudit(ctx.state, orgId, 'membership.role_changed', userSubject, {
              role: body.role,
            });
            return reply(ctx, { userSubject, role: member.role }, 200, ctx.state);
          }
          if (path.length === 4 && method === 'DELETE') {
            const ownerCount = members.filter((m) => m.role === 'OWNER').length;
            if (member.role === 'OWNER' && ownerCount <= 1) {
              return problem(
                ctx,
                'LAST_OWNER',
                'В организации должен остаться хотя бы один владелец.',
                409,
              );
            }
            members.splice(memberIdx, 1);
            ctx.state.membersByOrg[orgId] = members;
            appendAudit(ctx.state, orgId, 'membership.removed', userSubject);
            return reply(ctx, { userSubject, role: null }, 200, ctx.state);
          }
          if (path[4] === 'events' && path[5] && path.length === 6 && method === 'PUT') {
            const eventId = path[5];
            if (
              !isUuid(eventId) ||
              !ctx.state.drafts.some((d) => d.id === eventId && d.organizationId === orgId)
            ) {
              return problem(ctx, 'NOT_FOUND', 'Мероприятие не найдено.', 404);
            }
            if (member.role !== 'STAFF') {
              return problem(
                ctx,
                'NOT_CHECK_IN_STAFF',
                'Назначение требуется только сотруднику входа.',
                409,
              );
            }
            const body = await readJsonBody<{ assigned?: unknown }>(request);
            if (typeof body.assigned !== 'boolean') {
              return problem(ctx, 'VALIDATION_FAILED', 'Укажите assigned: true/false.', 422);
            }
            if (body.assigned) {
              if (!member.assignments.some((a) => a.eventId === eventId)) {
                member.assignments.push({ eventId });
              }
            } else {
              member.assignments = member.assignments.filter((a) => a.eventId !== eventId);
            }
            appendAudit(
              ctx.state,
              orgId,
              body.assigned ? 'staff.assigned' : 'staff.unassigned',
              userSubject,
              { eventId },
            );
            return reply(ctx, { assigned: body.assigned }, 200, ctx.state);
          }
        }
      }

      // Invitations
      if (path[2] === 'invitations') {
        const invitations = ctx.state.invitationsByOrg[orgId] ?? [];
        if (path.length === 3 && method === 'GET') {
          return reply(ctx, {
            invitations: invitations.map((inv) => ({
              id: inv.id,
              email: inv.email,
              role: inv.role,
              expiresAt: inv.expiresAt,
              acceptedAt: inv.acceptedAt,
              revokedAt: inv.revokedAt,
            })),
          });
        }
        if (path.length === 3 && method === 'POST') {
          const body = await readJsonBody<{ email?: unknown; role?: unknown }>(request);
          const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
          if (!isValidEmail(email)) {
            return problem(ctx, 'VALIDATION_FAILED', 'Укажите корректный email.', 422);
          }
          if (body.role !== 'MANAGER' && body.role !== 'STAFF') {
            return problem(ctx, 'VALIDATION_FAILED', 'Укажите роль MANAGER или STAFF.', 422);
          }
          const members = ctx.state.membersByOrg[orgId] ?? [];
          if (members.some((m) => m.email.toLowerCase() === email)) {
            return problem(ctx, 'ALREADY_MEMBER', 'Пользователь уже состоит в организации.', 409);
          }
          if (
            invitations.some(
              (i) =>
                i.email.toLowerCase() === email &&
                !i.acceptedAt &&
                !i.revokedAt &&
                Date.parse(i.expiresAt) > Date.now(),
            )
          ) {
            return problem(ctx, 'INVITATION_EXISTS', 'Активное приглашение уже существует.', 409);
          }
          const id = randomUUID();
          const token = randomBytes(24).toString('base64url');
          const expiresAt = new Date(Date.now() + INVITATION_TTL_MS).toISOString();
          const record: StoredInvitation = {
            id,
            email,
            role: body.role,
            expiresAt,
            acceptedAt: null,
            revokedAt: null,
            token,
          };
          invitations.unshift(record);
          ctx.state.invitationsByOrg[orgId] = invitations;
          appendAudit(ctx.state, orgId, 'invitation.created', id, { role: body.role });
          return reply(ctx, { id, token, expiresAt }, 201, ctx.state);
        }
        if (path[3] && path.length === 4 && method === 'DELETE') {
          const invId = path[3];
          if (!isUuid(invId)) {
            return problem(ctx, 'NOT_FOUND', 'Приглашение не найдено.', 404);
          }
          const inv = invitations.find((i) => i.id === invId);
          if (!inv) {
            return problem(ctx, 'NOT_FOUND', 'Приглашение не найдено.', 404);
          }
          if (inv.acceptedAt) {
            return problem(
              ctx,
              'INVITATION_ACCEPTED',
              'Участник уже принял приглашение. Управляйте его ролью.',
              409,
            );
          }
          inv.revokedAt = new Date().toISOString();
          appendAudit(ctx.state, orgId, 'invitation.revoked', invId);
          return reply(ctx, { revoked: true }, 200, ctx.state);
        }
      }

      if (path[2] === 'audit' && path.length === 3 && method === 'GET') {
        return reply(ctx, { entries: ctx.state.auditByOrg[orgId] ?? [] });
      }
    }

    // Online Check-In
    if (fullPath === '/check-in' && method === 'POST') {
      const parsed = checkInInput.parse(await readJsonBody<unknown>(request));
      if (!ctx.state.organizations.some((o) => o.id === parsed.organizationId)) {
        return problem(ctx, 'NOT_FOUND', 'Организация не найдена.', 404);
      }
      if (
        !ctx.state.drafts.some(
          (d) =>
            d.id === parsed.eventId &&
            d.organizationId === parsed.organizationId &&
            d.publication?.state === 'PUBLISHED',
        )
      ) {
        return problem(ctx, 'NOT_FOUND', 'Мероприятие не найдено.', 404);
      }
      const reqHash = sha256Hex(
        JSON.stringify([parsed.organizationId, parsed.eventId, sha256Hex(parsed.credential)]),
      );
      if (Object.hasOwn(ctx.state.checkInRequests, parsed.requestId)) {
        const prev = ctx.state.checkInRequests[parsed.requestId]!;
        if (prev.requestHash !== reqHash) {
          return problem(
            ctx,
            'IDEMPOTENCY_CONFLICT',
            'Запрос уже использован для другой проверки.',
            409,
          );
        }
        return reply(ctx, { result: prev.result, admittedAt: prev.admittedAt });
      }
      const decision = ticketAdmissionDecision(
        ctx.state,
        parsed.organizationId,
        parsed.eventId,
        parsed.credential,
      );
      ctx.state.checkInRequests[parsed.requestId] = {
        requestHash: reqHash,
        result: decision.result,
        admittedAt: decision.admittedAt,
        reason: null,
      };
      return reply(
        ctx,
        { result: decision.result, admittedAt: decision.admittedAt },
        200,
        ctx.state,
      );
    }

    // Offline Check-In (Gate PWA)
    if (fullPath === '/offline-check-in/keys' && method === 'GET') {
      const keyPair = getDemoOfflineKeyPair();
      return reply(ctx, {
        keys: [{ id: keyPair.keyId, jwk: keyPair.jwk }],
      });
    }
    if (fullPath === '/offline-check-in/sessions' && method === 'POST') {
      const parsed = offlinePrepareSchema.parse(await readJsonBody<unknown>(request));
      if (!ctx.state.organizations.some((o) => o.id === parsed.organizationId)) {
        return problem(ctx, 'NOT_FOUND', 'Организация не найдена.', 404);
      }
      const draft = ctx.state.drafts.find(
        (d) =>
          d.id === parsed.eventId &&
          d.organizationId === parsed.organizationId &&
          d.publication?.state === 'PUBLISHED' &&
          d.configuration !== null,
      );
      if (!draft?.configuration) {
        return problem(ctx, 'NOT_FOUND', 'Опубликованное мероприятие не найдено.', 404);
      }

      const hashes = new Set<string>();
      for (const order of ctx.state.orders) {
        if (
          order.saleId !== parsed.eventId ||
          order.organizationId !== parsed.organizationId ||
          order.state !== 'CONFIRMED' ||
          (order.refund && order.refund.state !== 'REJECTED')
        ) {
          continue;
        }
        order.tickets = order.tickets ?? issueOrderTickets(order.id, order.items);
        for (const ticket of order.tickets) {
          if (!ctx.state.checkedInTickets[ticket.id]) {
            hashes.add(ticket.qrHash);
          }
        }
      }

      const now = Date.now();
      const cfgStart = Date.parse(draft.configuration.admissionStartsAt);
      const cfgEnd = Date.parse(draft.configuration.admissionEndsAt);
      const admissionStartsAt = new Date(Math.min(cfgStart, now - 60_000)).toISOString();
      const admissionEndsAt = new Date(
        Math.max(cfgEnd, now + OFFLINE_WINDOW_MIN_EXTENSION_MS),
      ).toISOString();
      const issuedAt = new Date(now).toISOString();
      const expiresAt = new Date(
        Math.min(now + OFFLINE_SESSION_TTL_MS, Date.parse(admissionEndsAt)),
      ).toISOString();

      const manifest = offlineManifestSchema.parse({
        version: 1,
        sessionId: randomUUID(),
        deviceId: parsed.deviceId,
        actorSubject: DEMO_ACTOR_ID,
        organizationId: parsed.organizationId,
        eventId: parsed.eventId,
        issuedAt,
        expiresAt,
        admissionStartsAt,
        admissionEndsAt,
        hashes: [...hashes].sort(),
      });

      ctx.state.offlineSessions[manifest.sessionId] = {
        sessionId: manifest.sessionId,
        deviceId: manifest.deviceId,
        actorSubject: DEMO_ACTOR_ID,
        organizationId: manifest.organizationId,
        eventId: manifest.eventId,
        issuedAt: manifest.issuedAt,
        expiresAt: manifest.expiresAt,
        hashes: manifest.hashes,
      };
      const bundle = signOfflineManifestBundle(manifest);
      return reply(ctx, bundle, 200, ctx.state);
    }
    if (fullPath === '/offline-check-in/sync' && method === 'POST') {
      const parsed = offlineSyncSchema.parse(await readJsonBody<unknown>(request));
      if (!Object.hasOwn(ctx.state.offlineSessions, parsed.sessionId)) {
        return problem(ctx, 'FORBIDDEN', 'Сессия недоступна.', 403);
      }
      const session = ctx.state.offlineSessions[parsed.sessionId]!;
      if (session.actorSubject !== DEMO_ACTOR_ID || session.deviceId !== parsed.deviceId) {
        return problem(ctx, 'FORBIDDEN', 'Сессия недоступна.', 403);
      }

      const results: Schemas['OfflineResult'][] = [];
      for (const op of parsed.operations) {
        const reqHash = sha256Hex(
          JSON.stringify([
            DEMO_ACTOR_ID,
            session.organizationId,
            session.eventId,
            sha256Hex(op.credential),
            session.sessionId,
            parsed.deviceId,
            op.capturedAt,
          ]),
        );
        if (Object.hasOwn(ctx.state.checkInRequests, op.requestId)) {
          const prev = ctx.state.checkInRequests[op.requestId]!;
          if (prev.requestHash !== reqHash) {
            return problem(
              ctx,
              'IDEMPOTENCY_CONFLICT',
              'Запрос уже использован для другой проверки.',
              409,
            );
          }
          results.push({
            requestId: op.requestId,
            result: prev.result,
            admittedAt: prev.admittedAt,
            reason: prev.reason,
          });
          continue;
        }
        const decision = ticketAdmissionDecision(
          ctx.state,
          session.organizationId,
          session.eventId,
          op.credential,
          session,
        );
        ctx.state.checkInRequests[op.requestId] = {
          requestHash: reqHash,
          result: decision.result,
          admittedAt: decision.admittedAt,
          reason: decision.reason,
        };
        results.push({
          requestId: op.requestId,
          result: decision.result,
          admittedAt: decision.admittedAt,
          reason: decision.reason,
        });
      }

      return reply(ctx, { results }, 200, ctx.state);
    }

    // Operator Console (/api/v1/ops/*)
    if (fullPath === '/ops/access' && method === 'GET') {
      return reply(ctx, { canRecover: true });
    }
    if (fullPath === '/ops/issues' && method === 'GET') {
      const rawQuery = Object.fromEntries(url.searchParams.entries());
      opsQuerySchema.parse(rawQuery);
      const services: OpsService[] = ['payments', 'catalog', 'tickets'];
      return reply(ctx, {
        sources: services.map((service) => ({
          service,
          available: true,
          ...queryOpsServicePage(ctx.state.opsIssues, service, rawQuery),
        })),
      });
    }
    if (path[0] === 'ops' && path[1] === 'issues' && path[2]) {
      const service = path[2];
      if (service !== 'payments' && service !== 'catalog' && service !== 'tickets') {
        return problem(ctx, 'VALIDATION_FAILED', 'Неизвестный источник.', 422);
      }
      if (path.length === 3 && method === 'GET') {
        const rawQuery = Object.fromEntries(url.searchParams.entries());
        return reply(ctx, queryOpsServicePage(ctx.state.opsIssues, service, rawQuery));
      }
      if (path[3] && path[4]) {
        const parsedKind = opsKind.parse(path[3]);
        const id = path[4];
        if (!/^[A-Za-z0-9_-]{1,255}$/.test(id)) {
          return problem(ctx, 'VALIDATION_FAILED', 'Некорректный идентификатор записи.', 422);
        }
        const entry = ctx.state.opsIssues.find(
          (item) =>
            item.service === service && item.issue.kind === parsedKind && item.issue.id === id,
        );
        if (!entry) {
          return problem(ctx, 'NOT_FOUND', 'Запись не найдена.', 404);
        }

        if (path.length === 5 && method === 'GET') {
          return reply(ctx, buildOpsDetail(entry, ctx.state.orders));
        }

        if (path[5] === 'recover' && path.length === 6 && method === 'POST') {
          const idemKey = request.headers.get('idempotency-key');
          if (!isUuid(idemKey)) {
            return problem(ctx, 'VALIDATION_FAILED', 'Требуется корректный Idempotency-Key.', 422);
          }
          const data = opsRecoverySchema.parse(await readJsonBody<unknown>(request));
          if (
            (service === 'payments' && !['payment', 'refund'].includes(parsedKind)) ||
            (service !== 'payments' && parsedKind !== 'mail')
          ) {
            return problem(
              ctx,
              'NO_RECOVERY_ACTION',
              'Для этой записи нет команды восстановления.',
              422,
            );
          }

          const fingerprint = JSON.stringify({
            service,
            kind: parsedKind,
            id,
            reason: data.reason,
            version: data.version,
          });
          const cacheKey = `POST:/ops/recover:${idemKey.toLowerCase()}`;
          if (Object.hasOwn(ctx.state.idempotencyCache, cacheKey)) {
            const cached = ctx.state.idempotencyCache[cacheKey]!;
            if (cached.fingerprint !== fingerprint) {
              return problem(
                ctx,
                'IDEMPOTENCY_CONFLICT',
                'Ключ использован для другого действия.',
                409,
              );
            }
            return reply(ctx, cached.body, cached.status);
          }

          const currentVersion = opsIssueVersion(entry);
          if (data.version !== currentVersion) {
            return problem(ctx, 'STALE_OPERATION', 'Запись изменилась. Обновите карточку.', 409);
          }
          if (!isOpsIssueRecoverable(entry)) {
            return problem(ctx, 'NOT_RECOVERABLE', 'Сверка сейчас не требуется.', 409);
          }

          const nowIso = new Date().toISOString();
          entry.issue = {
            ...entry.issue,
            state: parsedKind === 'mail' ? 'SENT' : 'SUCCEEDED',
            code: null,
          };
          entry.facts = {
            ...entry.facts,
            attempts: entry.facts.attempts + 1,
            ...(parsedKind === 'payment' ? { bookingState: 'CONFIRMED' } : {}),
            nextRunAt: null,
          };
          entry.actions.unshift({
            key: idemKey.toLowerCase(),
            actor: DEMO_ACTOR_ID,
            actorType: 'HUMAN',
            reason: data.reason,
            createdAt: nowIso,
            traceId: null,
          });

          const detail = buildOpsDetail(entry, ctx.state.orders);
          const responseBody = { accepted: true, ...detail };
          recordIdempotency(ctx.state, cacheKey, fingerprint, 202, responseBody);
          return reply(ctx, responseBody, 202, ctx.state);
        }
      }
    }

    return problem(ctx, 'NOT_FOUND', 'Демо-метод не найден.', 404);
  } catch (error) {
    return formatErrorResponse(ctx, error);
  }
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const HEAD = handle;
