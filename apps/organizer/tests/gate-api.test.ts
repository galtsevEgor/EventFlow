import { afterEach, describe, expect, it, vi } from 'vitest';
import { gateRequest } from '../src/gate/api';
import { GateSyncError } from '../src/gate/sync';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('gateRequest', () => {
  it('converts non-JSON error responses into GateSyncError with HTTP status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html><body>Bad Gateway</body></html>', { status: 502 })),
    );
    await expect(gateRequest('sync', 'csrf-token', { test: true })).rejects.toMatchObject({
      name: 'Error',
      status: 502,
    });
    await expect(gateRequest('sync', 'csrf-token', { test: true })).rejects.toBeInstanceOf(
      GateSyncError,
    );
  });

  it('converts empty 401/403 responses into GateSyncError with 4xx status so auto-sync pauses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 401 })),
    );
    await expect(gateRequest('keys', 'csrf-token')).rejects.toMatchObject({
      status: 401,
    });
  });

  it('preserves structured JSON error message and code', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ message: 'Forbidden', code: 'FORBIDDEN' }), {
            status: 403,
          }),
      ),
    );
    await expect(gateRequest('sync', 'csrf-token', {})).rejects.toMatchObject({
      status: 403,
      message: 'Forbidden',
      code: 'FORBIDDEN',
    });
  });
});
