import type { NextConfig } from 'next';
import path from 'node:path';

const here = path.resolve(import.meta.dirname);
const cache = [{ key: 'Cache-Control', value: 'public, max-age=2592000, stale-while-revalidate=86400' }];

const config: NextConfig = {
  poweredByHeader: false,
  agentRules: false,
  turbopack: { root: here },
  outputFileTracingRoot: here,
  images: { formats: ['image/avif', 'image/webp'], qualities: [70, 80], minimumCacheTTL: 2592000 },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      { source: '/img/:path*', headers: cache },
      { source: '/pieces/:path*', headers: cache },
      { source: '/media/:path*', headers: cache },
      {
        source: '/downloads/:file*.dmg',
        headers: [
          { key: 'Content-Type', value: 'application/x-apple-diskimage' },
          { key: 'Content-Disposition', value: 'attachment' },
        ],
      },
    ];
  },
};
export default config;
