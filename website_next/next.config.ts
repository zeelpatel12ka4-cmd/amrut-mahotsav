import type { NextConfig } from 'next';

const apiInternalOrigin = (process.env.API_INTERNAL_URL || 'http://localhost:4000').replace(/\/$/, '');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Same-origin proxy lets HttpOnly cookies work without storing JWTs in sessionStorage!
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${apiInternalOrigin}/api/v1/:path*`,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
    ];
  },
};

export default nextConfig;
