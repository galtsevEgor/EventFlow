import type { NextConfig } from 'next';

const isVercel = process.env.VERCEL === '1';
const isDemo = process.env.EVENTFLOW_DEMO_MODE === 'true';

const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://js.stripe.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.stripe.com",
  "font-src 'self' data:",
  "connect-src 'self' https://api.stripe.com https://*.stripe.com",
  "frame-src 'self' https://js.stripe.com https://hooks.stripe.com",
  "worker-src 'self' blob:",
  "media-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
];

const config: NextConfig = {
  ...(isVercel ? {} : { output: 'standalone' as const }),
  poweredByHeader: false,
  cacheMaxMemorySize: 0,
  ...(process.env.EVENTFLOW_BUILD_ID ? { deploymentId: process.env.EVENTFLOW_BUILD_ID } : {}),
  ...(isDemo
    ? {
        skipTrailingSlashRedirect: true,
        ...(isVercel ? { env: { EVENTFLOW_DEMO_MODE: 'true', SEARCH_ENABLED: 'true' } } : {}),
        async rewrites() {
          return [
            { source: '/organizer', destination: '/organizer/index.html' },
            { source: '/organizer/', destination: '/organizer/index.html' },
            { source: '/organizer/ops', destination: '/organizer/index.html' },
            { source: '/organizer/ops/', destination: '/organizer/index.html' },
            { source: '/organizer/ops/:path*', destination: '/organizer/index.html' },
            { source: '/organizer/gate', destination: '/organizer/index.html' },
            { source: '/organizer/gate/', destination: '/organizer/index.html' },
          ];
        },
      }
    : {}),
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
      {
        source: '/((?!api/v1/orders/[^/]+/tickets/[^/]+/qr).*)',
        headers: [{ key: 'Content-Security-Policy', value: contentSecurityPolicy }],
      },
    ];
  },
};

export default config;
