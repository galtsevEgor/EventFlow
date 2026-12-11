import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { ApiError } from '@eventflow/service-runtime';
import { createGateway } from '../../../scripts/gateway.mjs';
import { AnalyticsProxy } from '../dist/analytics/controller.js';
import { AppModule } from '../dist/app.module.js';
import { CatalogController } from '../dist/catalog.controller.js';
import { CoverProxyController } from '../dist/covers.controller.js';
import { OpsController } from '../dist/ops.controller.js';
import { orderRoute } from '../dist/orders.routes.js';
import { PublicController } from '../dist/public.controller.js';
import { SearchProxy } from '../dist/search.controller.js';
import { SwaggerController } from '../dist/swagger.controller.js';
import { upstreamUrl } from '../dist/upstream-url.js';

const id = '9CAAB5F0-598D-4C5C-A39A-D3D518C1D84C';
const request = { method: 'GET', ip: '192.0.2.10', params: { id }, header: () => undefined };
const session = { accessToken: 'fixture', user: { sub: 'operator', emailVerified: true } };
const noRateLimit = { rateLimit: async () => {} };
const hasError = (status, code) => (error) =>
  error.getStatus() === status && error.getResponse().code === code;

test('upstream URLs reject dot segments and preserve query values', () => {
  const base = 'https://catalog.example';
  for (const segment of ['.', '..', '%2E', '.%2e', '%2e%2E']) {
    const path = `/api/v1/${segment}/events`;
    assert.throws(() => upstreamUrl(base, path, path), hasError(404, 'NOT_FOUND'));
    assert.throws(() => upstreamUrl(base, '/api/v1/events', path), hasError(404, 'NOT_FOUND'));
  }
  assert.equal(
    upstreamUrl(base, '/api/v1/events', '/api/v1/events?q=..%2F').href,
    `${base}/api/v1/events?q=..%2F`,
  );
  assert.equal(orderRoute('GET', `/api/v1/orders/${id}/tickets/${id}/qr`).service, 'TICKETS');
});

test('public endpoints apply distinct client-IP rate limits before processing requests', async () => {
  const calls = [];
  const auth = {
    store: {
      async rateLimit(key) {
        calls.push(key);
        throw new ApiError(429, 'RATE_LIMITED', 'Slow down');
      },
    },
  };
  const search = new SearchProxy(auth, {});
  const catalog = new PublicController(auth);
  for (const call of [
    () => new AnalyticsProxy(auth, {}).context(request, {}),
    () => search.list({}, {}, request),
    () => search.suggest({}, {}, request),
    () => catalog.events(request, {}),
    () => catalog.sale(id, {}, request),
    () => new CoverProxyController(auth).publicCover(request, {}),
  ])
    await assert.rejects(call, hasError(429, 'RATE_LIMITED'));
  assert.deepEqual(calls, [
    'analytics-context:192.0.2.10',
    'search-events:192.0.2.10',
    'search-suggest:192.0.2.10',
    'public-events:192.0.2.10',
    'public-sales:192.0.2.10',
    'public-covers:192.0.2.10',
  ]);
});

test('cover IDs are validated and broken upstream JSON returns 503', async (context) => {
  const fetch = context.mock.method(globalThis, 'fetch', async () => new Response('{'));
  const auth = {
    config: { CATALOG_URL: 'https://catalog.example' },
    requireSession: async () => ({ session }),
  };
  const cover = new CoverProxyController(auth);
  await assert.rejects(
    () => cover.publicCover({ ...request, params: { id: 'invalid' } }, {}),
    hasError(422, 'VALIDATION_FAILED'),
  );
  assert.throws(
    () => cover.preview({ ...request, params: { id, eventId: 'invalid' } }, {}),
    hasError(422, 'VALIDATION_FAILED'),
  );
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(
    () => cover.publicCover(request, { locals: {} }),
    hasError(503, 'COVER_UNAVAILABLE'),
  );
  const path = `/api/v1/organizations/${id}`;
  await assert.rejects(
    () =>
      new CatalogController({ ...auth, store: noRateLimit }).forward(
        { ...request, path, originalUrl: path },
        { locals: {} },
      ),
    hasError(503, 'CATALOG_UNAVAILABLE'),
  );
  assert.equal(fetch.mock.callCount(), 2);
});

test('operator overview isolates source errors and closes when all sources reject the bearer', async (context) => {
  let status = [200, 401, 403];
  const hosts = ['payments.example', 'catalog.example', 'tickets.example'];
  context.mock.method(globalThis, 'fetch', async (url) => {
    const code = status[hosts.indexOf(url.hostname)];
    return Response.json(code === 200 ? { items: [], nextCursor: null } : { private: true }, {
      status: code,
    });
  });
  const ops = new OpsController(
    {
      config: {
        PAYMENTS_URL: `https://${hosts[0]}`,
        CATALOG_URL: `https://${hosts[1]}`,
        TICKETS_URL: `https://${hosts[2]}`,
      },
      requireSession: async () => ({ session }),
      store: noRateLimit,
    },
    { operator: async () => ({ subject: 'operator' }) },
  );
  assert.deepEqual(await ops.overview(request, {}), {
    sources: [
      { service: 'payments', available: true, items: [], nextCursor: null },
      { service: 'catalog', available: false, items: [], nextCursor: null },
      { service: 'tickets', available: false, items: [], nextCursor: null },
    ],
  });
  status = [401, 401, 401];
  await assert.rejects(() => ops.overview(request, {}), hasError(401, 'UNAUTHENTICATED'));
});

test('gateway sets forwarding headers from its socket and applies HTTPS response policy', async () => {
  const upstream = createServer((incoming, response) =>
    response.end(
      JSON.stringify({
        ip: incoming.headers['x-forwarded-for'],
        protocol: incoming.headers['x-forwarded-proto'],
      }),
    ),
  );
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const gateway = createGateway({
    bff: `http://127.0.0.1:${upstream.address().port}`,
    publicOrigin: 'https://eventflow.example',
  });
  try {
    await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    const result = await fetch(`http://127.0.0.1:${gateway.address().port}/api/v1/events`, {
      headers: { 'x-forwarded-for': '192.0.2.10', 'x-forwarded-proto': 'https' },
    });
    assert.deepEqual(await result.json(), { ip: '127.0.0.1', protocol: 'http' });
    assert.match(result.headers.get('strict-transport-security'), /^max-age=/);
    assert.match(result.headers.get('permissions-policy'), /camera=\(self\)/);
  } finally {
    await Promise.all(
      [upstream, gateway].map(
        (server) =>
          new Promise((resolve) => {
            server.closeAllConnections();
            server.close(resolve);
          }),
      ),
    );
  }
});

test('production docs require an explicit enable flag', (context) => {
  const { NODE_ENV, EVENTFLOW_DOCS_ENABLED } = process.env;
  context.after(() => {
    if (NODE_ENV === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = NODE_ENV;
    if (EVENTFLOW_DOCS_ENABLED === undefined) delete process.env.EVENTFLOW_DOCS_ENABLED;
    else process.env.EVENTFLOW_DOCS_ENABLED = EVENTFLOW_DOCS_ENABLED;
  });
  process.env.NODE_ENV = 'production';
  delete process.env.EVENTFLOW_DOCS_ENABLED;
  assert.equal(AppModule.configure({}).controllers.includes(SwaggerController), false);
  process.env.EVENTFLOW_DOCS_ENABLED = 'true';
  assert.equal(AppModule.configure({}).controllers.includes(SwaggerController), true);
});
