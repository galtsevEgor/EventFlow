import { cache } from 'react';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { createApiClient, unwrap } from '@eventflow/api-client';
import { isDemoMode } from './demo/data';
import {
  DEMO_COOKIE_NAME,
  getDemoEventById,
  parseDemoStateCookie,
  queryDemoPublicEventPage,
} from './demo/store';

const CATALOG_REQUEST_TIMEOUT_MS = 5_000;

export type Search = Record<string, string | string[] | undefined>;
export const filterKeys = [
  'q',
  'city',
  'from',
  'to',
  'page',
  'pageSize',
  'sort',
  'minPrice',
  'maxPrice',
] as const;

export function hasActiveFilters(search: Search) {
  const active = (value: Search[string]) =>
    (Array.isArray(value) ? value : [value]).some((item) => Boolean(item?.trim()));
  const sort = Array.isArray(search.sort) ? search.sort : [search.sort];
  return (
    ['q', 'city', 'from', 'to', 'minPrice', 'maxPrice'].some((key) => active(search[key])) ||
    sort.some((value) => Boolean(value?.trim() && value.trim() !== 'date'))
  );
}

export function normalizePagination(search: Search): Search {
  const normalized = { ...search };
  for (const key of ['page', 'pageSize'] as const) {
    const value = normalized[key];
    if (typeof value === 'string' && !Number.isFinite(Number(value))) delete normalized[key];
  }
  return normalized;
}

function client() {
  return createApiClient(process.env.BFF_URL ?? process.env.CATALOG_URL ?? 'http://127.0.0.1:4000')
    .client;
}
async function readServerDemoState() {
  try {
    const store = await cookies();
    return parseDemoStateCookie(store.get(DEMO_COOKIE_NAME)?.value);
  } catch {
    return parseDemoStateCookie(undefined);
  }
}
export async function listEvents(search: Search) {
  for (const key of filterKeys)
    if (Array.isArray(search[key])) throw new Error('Укажите каждое значение фильтра один раз.');
  const query = normalizePagination(search);
  if (isDemoMode()) {
    return queryDemoPublicEventPage(query, await readServerDemoState());
  }
  const text = (key: string) => (typeof query[key] === 'string' ? query[key] : '');
  return unwrap(
    await client().GET('/api/v1/events', {
      cache: 'no-store',
      signal: AbortSignal.timeout(CATALOG_REQUEST_TIMEOUT_MS),
      params: {
        query: {
          q: text('q'),
          city: text('city'),
          ...(text('from') ? { from: text('from') } : {}),
          ...(text('to') ? { to: text('to') } : {}),
          page: Number(text('page') || 1),
          pageSize: Number(text('pageSize') || 12),
        },
      },
    }),
  );
}
export const getEvent = cache(async (id: string) => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  if (isDemoMode()) {
    const found = getDemoEventById(id, await readServerDemoState());
    if (!found) notFound();
    return found;
  }
  const result = await client().GET('/api/v1/events/{id}', {
    params: { path: { id } },
    cache: 'no-store',
    signal: AbortSignal.timeout(CATALOG_REQUEST_TIMEOUT_MS),
  });
  if (result.response.status === 404 || result.response.status === 422) notFound();
  return unwrap(result);
});
export function pageLink(search: Search, page: number) {
  const params = new URLSearchParams();
  for (const key of filterKeys)
    if (key !== 'page' && typeof search[key] === 'string' && search[key])
      params.set(key, search[key]);
  if (page > 1) params.set('page', String(page));
  return params.size ? `/?${params}` : '/';
}
