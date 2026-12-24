import type { NextConfig } from 'next';

const config: NextConfig = {
  poweredByHeader: false,
  // 帳票のひな型を、関数といっしょに配置する
  outputFileTracingIncludes: { '/api/admin/export': ['./templates/*.xlsx'] },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          // 閲覧用アドレスが、地図の配信元などに伝わらないようにする
          { key: 'Referrer-Policy', value: 'same-origin' },
        ],
      },
    ];
  },
};
export default config;
