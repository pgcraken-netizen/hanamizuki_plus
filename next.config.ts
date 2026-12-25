import type { NextConfig } from 'next';

const config: NextConfig = {
  poweredByHeader: false,
  // 帳票のひな型を、関数といっしょに配置する
  outputFileTracingIncludes: { '/api/admin/export': ['./templates/*.xlsx'] },
  // 長いほうのアドレスは Vercel のログインを求められ、従業員が開けない。画面は短いアドレスにそろえる
  // （開いたままの画面の保存を止めないよう、/api はそのまま通す）
  async redirects() {
    return [{ source: '/:path((?!api/|_next/).*)', has: [{ type: 'host', value: 'hanamizukiplus-wa-craken.vercel.app' }], destination: 'https://hanamizukiplus.vercel.app/:path', permanent: false }];
  },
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
