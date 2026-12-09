import { NextRequest, NextResponse } from 'next/server';

const BACKEND_API_URL =
  process.env.BACKEND_INTERNAL_URL?.replace(/\/$/, '') ??
  process.env.BACKEND_API_URL?.replace(/\/$/, '') ??
  'http://127.0.0.1:4000/api/v1';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    const headers: Record<string, string> = {};
    const incomingCookie = request.headers.get('Cookie');
    if (incomingCookie) headers['Cookie'] = incomingCookie;
    const authHeader = request.headers.get('authorization');
    if (authHeader) headers['Authorization'] = authHeader;
    const xRefresh = request.headers.get('x-refresh-token');
    if (xRefresh) headers['x-refresh-token'] = xRefresh;
    const forwardedFor = request.headers.get('x-forwarded-for');
    const realIp = request.headers.get('x-real-ip');
    const clientUa = request.headers.get('user-agent');
    if (forwardedFor) headers['x-forwarded-for'] = forwardedFor;
    if (realIp) headers['x-real-ip'] = realIp;
    if (clientUa) {
      headers['user-agent'] = clientUa;
      headers['x-client-user-agent'] = clientUa;
    }

    const res = await fetch(`${BACKEND_API_URL}/auth/session`, {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: controller.signal,
    });

    clearTimeout(timeout);

    const json = await res.json().catch(() => ({ authenticated: false }));
    const nextResponse = NextResponse.json(json, { status: res.ok ? 200 : res.status });

    const proto = request.headers.get('x-forwarded-proto') || (request.url.startsWith('https://') ? 'https' : 'http');
    const isSecure = process.env.NODE_ENV === 'production' && proto === 'https';

    const data = json?.data || json || {};
    if (res.ok && data.authenticated) {
      const maxAge = 30 * 24 * 60 * 60; // 30 days
      const expires = new Date(Date.now() + maxAge * 1000);

      let refreshToken: string | undefined = data.refreshToken;
      if (!refreshToken) {
        const setCookies = res.headers.getSetCookie
          ? res.headers.getSetCookie()
          : [res.headers.get('Set-Cookie')].filter(Boolean) as string[];
        for (const sc of setCookies) {
          const m = sc.match(/(?:^|;\s*)refreshToken=([^;]+)/);
          if (m?.[1]) {
            refreshToken = decodeURIComponent(m[1]);
            break;
          }
        }
      }

      if (refreshToken) {
        nextResponse.cookies.set('refreshToken', refreshToken, {
          path: '/',
          httpOnly: true,
          secure: isSecure,
          sameSite: 'lax',
          maxAge,
          expires,
        });
        nextResponse.cookies.set('himalaya_refresh_token', refreshToken, {
          path: '/',
          httpOnly: false,
          secure: isSecure,
          sameSite: 'lax',
          maxAge,
          expires,
        });
      }
      if (data.accessToken) {
        nextResponse.cookies.set('accessToken', data.accessToken, { path: '/', httpOnly: false, secure: isSecure, sameSite: 'lax', maxAge, expires });
        nextResponse.cookies.set('token', data.accessToken, { path: '/', httpOnly: false, secure: isSecure, sameSite: 'lax', maxAge, expires });
        nextResponse.cookies.set('himalaya_token', data.accessToken, { path: '/', httpOnly: false, secure: isSecure, sameSite: 'lax', maxAge, expires });
      }
      if (data.user?.role) {
        const roleStr = typeof data.user.role === 'object'
          ? data.user.role?.code || data.user.role?.role || data.user.role?.name || ''
          : String(data.user.role);
        if (roleStr) {
          nextResponse.cookies.set('role', roleStr, { path: '/', httpOnly: false, secure: isSecure, sameSite: 'lax', maxAge, expires });
        }
      }
    }

    return nextResponse;
  } catch (err: unknown) {
    if ((err as { name?: string }).name === 'AbortError') {
      return NextResponse.json(
        { authenticated: false, code: 'TIMEOUT' },
        { status: 504 },
      );
    }
    return NextResponse.json(
      { authenticated: false, code: 'SERVICE_UNAVAILABLE' },
      { status: 503 },
    );
  }
}
