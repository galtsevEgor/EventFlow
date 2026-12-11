import { api } from '../api';
import { GateSyncError } from './sync';

const GATE_REQUEST_TIMEOUT_MS = 25_000;

export async function gateRequest(
  path: 'keys' | 'sessions' | 'sync',
  csrf: string,
  body?: unknown,
) {
  const response = await fetch('/api/v1/offline-check-in/' + path, {
    method: body ? 'POST' : 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(GATE_REQUEST_TIMEOUT_MS),
  });
  const text = await response.text();
  let parsed: { message?: unknown; code?: unknown } | null = null;
  if (text) {
    try {
      const value: unknown = JSON.parse(text);
      if (value && typeof value === 'object') {
        parsed = value as { message?: unknown; code?: unknown };
      }
    } catch {
      // Server returned non-JSON body (e.g. proxy HTML/text); handle via HTTP status below.
    }
  }
  if (!response.ok) {
    const message =
      typeof parsed?.message === 'string' && parsed.message.trim()
        ? parsed.message
        : response.status === 401
          ? 'Сессия истекла. Войдите снова.'
          : response.status === 403
            ? 'Недостаточно прав или устарела защита запроса. Обновите страницу.'
            : 'Синхронизация временно недоступна.';
    throw new GateSyncError(
      response.status,
      message,
      typeof parsed?.code === 'string' ? parsed.code : undefined,
    );
  }
  if (!parsed) {
    throw new GateSyncError(response.status, 'Сервер вернул некорректный ответ.');
  }
  return parsed as unknown;
}

export async function gateSession() {
  return api.getSession();
}
