import type { NextConfig } from 'next';

const isVercel = process.env.VERCEL === '1';
const isDemo = process.env.EVENTFLOW_DEMO_MODE === 'true' || isVercel;

const config: NextConfig = {
  ...(isVercel ? {} : { output: 'standalone' as const }),
  poweredByHeader: false,
  cacheMaxMemorySize: 0,
  ...(process.env.EVENTFLOW_BUILD_ID ? { deploymentId: process.env.EVENTFLOW_BUILD_ID } : {}),
  ...(isDemo
    ? {
        async rewrites() {
          return [
            { source: '/organizer', destination: '/organizer/index.html' },
            { source: '/organizer/', destination: '/organizer/index.html' },
            { source: '/organizer/ops', destination: '/organizer/index.html' },
            { source: '/organizer/gate', destination: '/organizer/index.html' },
            { source: '/organizer/gate/', destination: '/organizer/index.html' },
          ];
        },
      }
    : {}),
};

export default config;
