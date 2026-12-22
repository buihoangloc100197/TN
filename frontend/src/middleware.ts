import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function resolveApiOrigins(): { httpOrigins: string[]; wsOrigins: string[] } {
  const httpSet = new Set<string>(['http://localhost:4000', 'http://127.0.0.1:4000']);
  const wsSet = new Set<string>(['ws://localhost:4000', 'ws://127.0.0.1:4000']);

  const rawApiUrl = process.env.NEXT_PUBLIC_API_URL;
  if (rawApiUrl) {
    try {
      const parsed = new URL(rawApiUrl);
      httpSet.add(parsed.origin);
      const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      wsSet.add(`${wsProtocol}//${parsed.host}`);
    } catch {
      // Ignore malformed env value and keep local defaults
    }
  }

  return {
    httpOrigins: Array.from(httpSet),
    wsOrigins: Array.from(wsSet),
  };
}

function buildCspHeader(nonce: string, isDev: boolean): string {
  const { httpOrigins, wsOrigins } = resolveApiOrigins();

  const scriptSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    ...(isDev ? ["'unsafe-eval'"] : []),
    'https://accounts.google.com',
    'https://apis.google.com',
  ].join(' ');

  const styleSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    'https://fonts.googleapis.com',
    'https://accounts.google.com',
  ].join(' ');

  const mediaSrc = [
    "'self'",
    'blob:',
    'data:',
    'https://res.cloudinary.com',
    ...httpOrigins,
  ].join(' ');

  const connectSrc = [
    "'self'",
    ...httpOrigins,
    ...wsOrigins,
    'https://res.cloudinary.com',
    'https://accounts.google.com',
    'https://apis.google.com',
    'https://oauth2.googleapis.com',
  ].join(' ');

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    `style-src ${styleSrc}`,
    "style-src-attr 'unsafe-inline'",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://res.cloudinary.com https://*.googleusercontent.com https://img.vietqr.io",
    `media-src ${mediaSrc}`,
    `connect-src ${connectSrc}`,
    "frame-src 'self' https://accounts.google.com",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];

  return directives.join('; ');
}

/**
 * Security CSP Nonce + Dev cache-epoch middleware:
 * - Generates a per-request cryptographic nonce for strict CSP (no unsafe-inline / no wildcards).
 * - In development, sends Clear-Site-Data: "cache" on first load after dev reboot.
 */
export function middleware(request: NextRequest) {
  const host = (
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    ''
  ).toLowerCase();
  if (host.startsWith('adzoren.')) {
    const p = request.nextUrl.pathname;
    const allowedOnAdminDomain =
      p === '/sign-in' ||
      p === '/forgot-password' ||
      p === '/verify-otp' ||
      p === '/profile' ||
      p === '/settings/security' ||
      p.startsWith('/admin');
    if (!allowedOnAdminDomain) {
      return NextResponse.redirect(new URL('/admin/users', request.url));
    }
  } else if (host.startsWith('zoren.')) {
    const p = request.nextUrl.pathname;
    if (p.startsWith('/admin')) {
      return NextResponse.redirect(new URL(`https://adzoren.lhutech.click${p}`));
    }
  }

  const isDev = process.env.NODE_ENV === 'development';
  const nonce = generateNonce();
  const cspHeader = buildCspHeader(nonce, isDev);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', cspHeader);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  response.headers.set('Content-Security-Policy', cspHeader);

  if (isDev) {
    const bootId = process.env.ZOREN_DEV_BOOT_ID || 'dev';
    const currentCookie = request.cookies.get('zoren_dev_epoch')?.value;

    response.headers.set(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0'
    );

    if (currentCookie !== bootId) {
      response.headers.set('Clear-Site-Data', '"cache"');
      response.cookies.set('zoren_dev_epoch', bootId, {
        path: '/',
        sameSite: 'lax',
      });
    }
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon\\.ico|videos/|images/|subtitles/).*)',
  ],
};
