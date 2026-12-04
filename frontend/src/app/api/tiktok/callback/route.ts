import { NextRequest, NextResponse } from 'next/server';

const BACKEND_API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || 'https://api-zoren.lhutech.click/api/v1'
).replace(/\/+$/, '');

export async function GET(request: NextRequest) {
  const search = request.nextUrl.search || '';
  const targetUrl = `${BACKEND_API_BASE}/auth/tiktok/callback${search}`;
  return NextResponse.redirect(targetUrl, 302);
}
