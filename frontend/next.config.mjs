import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

/** @type {(phase: string) => import('next').NextConfig} */
export default function createNextConfig(phase) {
  const isDev = phase === PHASE_DEVELOPMENT_SERVER;

  const securityHeaders = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    ...(!isDev
      ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]
      : []),
  ];

  const staticSecurityHeaders = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
  ];

  return {
    // Tách thư mục build dev (.next-dev) khỏi production (.next) để next build không bao giờ làm hỏng dev server
    distDir: isDev ? '.next-dev' : '.next',
    poweredByHeader: false,
    reactStrictMode: true,
    env: {
      // Tạo mã boot mới mỗi lần dev server khởi chạy để middleware tự động làm mới cache trình duyệt
      ZOREN_DEV_BOOT_ID: isDev ? String(Date.now()) : 'prod',
    },
    images: {
      unoptimized: true,
    },
    async headers() {
      if (isDev) {
        return [
          {
            // Áp dụng X-Content-Type-Options: nosniff cho toàn bộ tài nguyên tĩnh (JS, CSS, media, font)
            source: '/:path*',
            headers: staticSecurityHeaders,
          },
          {
            // Trong dev mode, chunk JS/CSS dùng tên cố định nên tuyệt đối không được cache immutable
            source: '/_next/static/:path*',
            headers: [
              { key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, max-age=0' },
              { key: 'Pragma', value: 'no-cache' },
              ...staticSecurityHeaders,
            ],
          },
          {
            source: '/((?!_next/static|_next/image|favicon.ico|videos/|images/|subtitles/).*)',
            headers: [
              { key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0' },
              { key: 'Pragma', value: 'no-cache' },
              { key: 'Expires', value: '0' },
              ...securityHeaders,
            ],
          },
        ];
      }

      return [
        {
          // Áp dụng X-Content-Type-Options: nosniff cho toàn bộ tài nguyên tĩnh (JS, CSS, media, font)
          source: '/:path*',
          headers: staticSecurityHeaders,
        },
        {
          // Production dùng hash theo từng lần build nên cache immutable an toàn
          source: '/_next/static/:path*',
          headers: [
            { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
            ...staticSecurityHeaders,
          ],
        },
        {
          // Ép trình duyệt luôn tải HTML/RSC mới nhất khi nhấn F5 hoặc reload trang
          source: '/((?!_next/static|_next/image|favicon.ico|videos/|images/|subtitles/).*)',
          headers: [
            { key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0' },
            { key: 'Pragma', value: 'no-cache' },
            { key: 'Expires', value: '0' },
            ...securityHeaders,
          ],
        },
      ];
    },
  };
}
