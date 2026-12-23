import { join } from 'node:path';
import type { NextConfig } from 'next';

// Rewrites are fixed at build time.
const api = process.env.API_INTERNAL_URL || 'http://127.0.0.1:3001';

const config: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  outputFileTracingRoot: join(import.meta.dirname, '../..'),
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${api}/v1/:path*` },
      { source: '/e/:path*', destination: `${api}/e/:path*` },
    ];
  },
};

export default config;
