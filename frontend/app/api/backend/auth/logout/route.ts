import { NextResponse } from 'next/server';

const BACKEND_API_URL =
  process.env.BACKEND_INTERNAL_URL?.replace(/\/$/, '') ??
  process.env.BACKEND_API_URL?.replace(/\/$/, '') ??
  'http://127.0.0.1:4000/api/v1';

export async function POST(request: Request) {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    const incomingCookie = request.headers.get('Cookie');
    if (incomingCookie) {
      headers['Cookie'] = incomingCookie;
    }
    const authHeader = request.headers.get('authorization');
    if (authHeader) {
      headers['Authorization'] = authHeader;
    }
    const xRefresh = request.headers.get('x-refresh-token');
    if (xRefresh) {
      headers['x-refresh-token'] = xRefresh;
    }
    const forwardedFor = request.headers.get('x-forwarded-for');
    const realIp = request.headers.get('x-real-ip');
    const clientUa = request.headers.get('user-agent');
    if (forwardedFor) headers['x-forwarded-for'] = forwardedFor;
    if (realIp) headers['x-real-ip'] = realIp;
    if (clientUa) {
      headers['user-agent'] = clientUa;
      headers['x-client-user-agent'] = clientUa;
    }

    const res = await fetch(`${BACKEND_API_URL}/auth/logout`, {
      method: 'POST',
      headers,
      signal: controller.signal,
    });

    clearTimeout(timeout);

    // Always return a clean success response and expire all auth cookies
    const nextResponse = NextResponse.json({ success: true }, { status: 200 });

    const proto = request.headers.get('x-forwarded-proto') || (request.url.startsWith('https://') ? 'https' : 'http');
    const isSecure = process.env.NODE_ENV === 'production' && proto === 'https';

    const cookiesToClear = ['accessToken', 'token', 'himalaya_token', 'himalaya_refresh_token', 'refreshToken', 'role', 'erpUser'];
    cookiesToClear.forEach((name) => {
      nextResponse.cookies.set(name, '', { path: '/', expires: new Date(0), maxAge: 0, sameSite: 'lax', secure: isSecure });
      nextResponse.cookies.set(name, '', { path: '/auth/refresh', expires: new Date(0), maxAge: 0, sameSite: 'lax', secure: isSecure });
    });

    return nextResponse;
  } catch (err: unknown) {
    if ((err as { name?: string }).name === 'AbortError') {
      return NextResponse.json(
        { success: false, message: 'Backend request timed out.', code: 'TIMEOUT' },
        { status: 504 }
      );
    }
    return NextResponse.json(
      { success: false, message: (err as Error).message || 'Backend service unavailable.', code: 'SERVICE_UNAVAILABLE' },
      { status: 503 }
    );
  }
}
