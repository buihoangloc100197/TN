import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

/**
 * Dev cache-epoch middleware: on the first HTML navigation after a fresh dev boot,
 * sends Clear-Site-Data: "cache" so browsers never mix new HTML with stale cached JS chunks.
 */
export function middleware(request: NextRequest) {
  const response = NextResponse.next();

  if (process.env.NODE_ENV === 'development') {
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
