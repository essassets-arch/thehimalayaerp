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

    // Forward client IP, User-Agent, Cookie, Authorization, and x-refresh-token header to NestJS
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

    const rawBody = await request.text().catch(() => '');
    const res = await fetch(`${BACKEND_API_URL}/auth/refresh`, {
      method: 'POST',
      headers,
      ...(rawBody ? { body: rawBody } : {}),
      cache: 'no-store',
      signal: controller.signal,
    });

    clearTimeout(timeout);

    const json = await res.json().catch(() => ({ success: false, message: 'Invalid response from backend' }));
    
    const nextResponse = NextResponse.json(json, { status: res.status });

    const proto = request.headers.get('x-forwarded-proto') || (request.url.startsWith('https://') ? 'https' : 'http');
    const isSecure = process.env.NODE_ENV === 'production' && proto === 'https';

    const data = json?.data || json || {};
    const newToken = data.accessToken;
    let newRefreshToken: string | undefined = data.refreshToken;
    if (!newRefreshToken) {
      const setCookies = res.headers.getSetCookie
        ? res.headers.getSetCookie()
        : [res.headers.get('Set-Cookie')].filter(Boolean) as string[];
      for (const sc of setCookies) {
        const m = sc.match(/(?:^|;\s*)refreshToken=([^;]+)/);
        if (m?.[1]) {
          newRefreshToken = decodeURIComponent(m[1]);
          break;
        }
      }
    }

    if (res.ok) {
      const maxAge = 30 * 24 * 60 * 60; // 30 days
      const expires = new Date(Date.now() + maxAge * 1000);
      if (newRefreshToken) {
        nextResponse.cookies.set('refreshToken', newRefreshToken, {
          path: '/',
          httpOnly: true,
          secure: isSecure,
          sameSite: 'lax',
          maxAge,
          expires,
        });
        nextResponse.cookies.set('himalaya_refresh_token', newRefreshToken, {
          path: '/',
          httpOnly: false,
          secure: isSecure,
          sameSite: 'lax',
          maxAge,
          expires,
        });
      }
      if (newToken) {
        nextResponse.cookies.set('accessToken', newToken, { path: '/', httpOnly: false, secure: isSecure, sameSite: 'lax', maxAge, expires });
        nextResponse.cookies.set('token', newToken, { path: '/', httpOnly: false, secure: isSecure, sameSite: 'lax', maxAge, expires });
        nextResponse.cookies.set('himalaya_token', newToken, { path: '/', httpOnly: false, secure: isSecure, sameSite: 'lax', maxAge, expires });
      }
    }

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
