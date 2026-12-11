import { z } from 'zod';
import type { components } from './schema';

export const LIVE_QUERY_RECHECK_INTERVAL_MS = 30_000;
const LIVE_QUERY_FALLBACK_INTERVAL_MS = 5_000;
const UPDATE_DEBOUNCE_MS = 100;
const STREAM_IDLE_TIMEOUT_MS = 20_000;
const RECONNECT_INITIAL_DELAY_MS = 1_000;
const RECONNECT_MAX_DELAY_MS = 10_000;
const RECONNECT_MAX_EXPONENT = 4;
const RECONNECT_JITTER_MS = 250;
const MAX_CONSECUTIVE_PRE_OPEN_FAILURES = 2;

export function liveQueryPollInterval(connected: boolean) {
  return connected ? LIVE_QUERY_RECHECK_INTERVAL_MS : LIVE_QUERY_FALLBACK_INTERVAL_MS;
}

const frame = z.strictObject({
  kind: z.enum(['ready', 'changed', 'heartbeat']),
}) satisfies z.ZodType<components['schemas']['UpdateFrame']>;
const route =
  /^\/api\/v1\/(?:(?:sales|orders|waitlist)\/[a-f0-9-]{36}\/updates|organizations\/[a-f0-9-]{36}\/events\/[a-f0-9-]{36}\/orders\/updates)$/i;
type Source = Pick<EventSource, 'addEventListener' | 'close' | 'onerror'>;
type Options = {
  onUpdate: () => void | Promise<unknown>;
  onConnection: (connected: boolean) => void;
  createSource?: (path: string) => Source;
};

function isTerminalProbeResponse(response: Response) {
  if (response.status === 204 || response.status === 404 || response.status === 405) return true;
  if (response.status >= 200 && response.status < 300) {
    const contentType = response.headers?.get?.('content-type') ?? '';
    return !contentType.toLowerCase().includes('text/event-stream');
  }
  return false;
}

function isTransientProbeResponse(response: Response) {
  return response.status >= 500 || response.status === 429;
}

export function watchUpdates(path: string, options: Options) {
  if (!route.test(path) || (!options.createSource && typeof EventSource === 'undefined')) {
    options.onConnection(false);
    return () => {};
  }
  const create = options.createSource ?? ((url: string) => new EventSource(url));
  let source: Source | undefined,
    stopped = false,
    generation = 0,
    attempt = 0,
    preOpenFailures = 0,
    sawTransientProbe = false,
    connected: boolean | undefined,
    dirty = false,
    refreshing = false;
  let retry: ReturnType<typeof setTimeout> | undefined,
    watchdog: ReturnType<typeof setTimeout> | undefined,
    debounce: ReturnType<typeof setTimeout> | undefined;

  const setConnected = (next: boolean) => {
    if (connected === next) return;
    connected = next;
    options.onConnection(next);
  };

  const halt = () => {
    stopped = true;
    generation++;
    source?.close();
    source = undefined;
    clearTimeout(retry);
    retry = undefined;
    clearTimeout(watchdog);
    watchdog = undefined;
    clearTimeout(debounce);
    debounce = undefined;
    setConnected(false);
  };

  const refresh = () => {
    dirty = true;
    if (refreshing || debounce || stopped) return;
    debounce = setTimeout(() => {
      debounce = undefined;
      if (stopped) return;
      dirty = false;
      refreshing = true;
      Promise.resolve()
        .then(() => (stopped ? undefined : options.onUpdate()))
        .catch(() => {})
        .finally(() => {
          refreshing = false;
          if (dirty && !stopped) refresh();
        });
    }, UPDATE_DEBOUNCE_MS);
  };

  const scheduleRetry = () => {
    if (stopped || retry !== undefined) return;
    const delay =
      Math.min(
        RECONNECT_MAX_DELAY_MS,
        RECONNECT_INITIAL_DELAY_MS * 2 ** Math.min(attempt++, RECONNECT_MAX_EXPONENT),
      ) + Math.floor(Math.random() * RECONNECT_JITTER_MS);
    retry = setTimeout(() => {
      retry = undefined;
      connect();
    }, delay);
  };

  const probeEndpoint = () => {
    if (typeof fetch !== 'function') return;
    Promise.resolve()
      .then(() => fetch(path, { method: 'HEAD', credentials: 'same-origin' }))
      .then((response) => {
        void response.body?.cancel?.().catch(() => {});
        if (stopped || preOpenFailures === 0) return;
        if (isTerminalProbeResponse(response)) {
          halt();
          return;
        }
        if (isTransientProbeResponse(response)) {
          sawTransientProbe = true;
          scheduleRetry();
        }
      })
      .catch(() => {});
  };

  const connect = () => {
    if (stopped) return;
    const current = ++generation;
    let opened = false;
    let ready = false;
    const lost = () => {
      if (stopped || generation !== current) return;
      generation++;
      source?.close();
      source = undefined;
      clearTimeout(watchdog);
      watchdog = undefined;
      setConnected(false);
      if (opened) {
        preOpenFailures = 0;
        sawTransientProbe = false;
        scheduleRetry();
        return;
      }
      preOpenFailures++;
      if (preOpenFailures < MAX_CONSECUTIVE_PRE_OPEN_FAILURES || sawTransientProbe) {
        scheduleRetry();
      }
      probeEndpoint();
    };
    const alive = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(lost, STREAM_IDLE_TIMEOUT_MS);
    };
    try {
      source = create(path);
      setConnected(false);
      alive();
      source.onerror = lost;
      source.addEventListener('open', () => {
        if (stopped || current !== generation) return;
        opened = true;
        preOpenFailures = 0;
        sawTransientProbe = false;
      });
      source.addEventListener('update', (event) => {
        if (stopped || current !== generation) return;
        try {
          const result = frame.parse(JSON.parse((event as MessageEvent<string>).data));
          if (!ready && result.kind !== 'ready') return lost();
          alive();
          if (result.kind === 'ready') {
            opened = true;
            ready = true;
            preOpenFailures = 0;
            sawTransientProbe = false;
            attempt = 0;
            setConnected(true);
            refresh();
          } else if (result.kind === 'changed') refresh();
        } catch {
          lost();
        }
      });
    } catch {
      lost();
    }
  };
  connect();
  return halt;
}
