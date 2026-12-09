import { NextRequest, NextResponse } from 'next/server';

const BACKEND_API_URL =
  process.env.BACKEND_INTERNAL_URL?.replace(/\/$/, '') ??
  process.env.BACKEND_API_URL?.replace(/\/$/, '') ??
  'http://127.0.0.1:4000/api/v1';

export async function POST(request: NextRequest) {
  try {
    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, message: 'Invalid JSON payload' },
        { status: 400 }
      );
    }

    // Determine the exact URL. If BACKEND_API_URL already contains /api/v1, we shouldn't append it again.
    // Given .env.local has http://localhost:4000/api/v1
    const backendUrl = `${BACKEND_API_URL}/auth/login`;

    const email = (body?.email || body?.identifier || '').trim();
    const password = body?.password || '';

    const backendPayload = {
      email,
      password,
    };

    console.log('[Backend login bridge]', {
      backendUrl,
      email,
    });

    const forwardHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const forwardedFor = request.headers.get('x-forwarded-for');
    const realIp = request.headers.get('x-real-ip');
    const clientUa = request.headers.get('user-agent');
    if (forwardedFor) forwardHeaders['x-forwarded-for'] = forwardedFor;
    if (realIp) forwardHeaders['x-real-ip'] = realIp;
    if (clientUa) {
      forwardHeaders['user-agent'] = clientUa;
      forwardHeaders['x-client-user-agent'] = clientUa;
    }

    const response = await fetch(backendUrl, {
      method: 'POST',
      headers: forwardHeaders,
      body: JSON.stringify(backendPayload),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });

    const responseText = await response.text();

    let responseBody: unknown;

    try {
      responseBody = responseText ? JSON.parse(responseText) : {};
    } catch {
      responseBody = {
        message: responseText || 'Backend returned an invalid response',
      };
    }

    const nextResponse = NextResponse.json(responseBody, {
      status: response.status,
    });

    const proto = request.headers.get('x-forwarded-proto') || (request.url.startsWith('https://') ? 'https' : 'http');
    const isSecure = process.env.NODE_ENV === 'production' && proto === 'https';

    if (response.ok && typeof responseBody === 'object' && responseBody !== null) {
      const data = (responseBody as any).data || responseBody;
      const accessToken = data.accessToken;
      let refreshToken: string | undefined = data.refreshToken;
      const user = data.user;

      // Fallback: extract refreshToken from upstream Set-Cookie if not in JSON body
      if (!refreshToken) {
        const setCookies = response.headers.getSetCookie
          ? response.headers.getSetCookie()
          : [response.headers.get('Set-Cookie')].filter(Boolean) as string[];
        for (const sc of setCookies) {
          const m = sc.match(/(?:^|;\s*)refreshToken=([^;]+)/);
          if (m?.[1]) {
            refreshToken = decodeURIComponent(m[1]);
            break;
          }
        }
      }

      const maxAge = 30 * 24 * 60 * 60; // 30 days
      const expires = new Date(Date.now() + maxAge * 1000);

      // Set ALL cookies through NextResponse.cookies so none overwrite each other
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

      if (accessToken) {
        nextResponse.cookies.set('accessToken', accessToken, { path: '/', httpOnly: false, secure: isSecure, sameSite: 'lax', maxAge, expires });
        nextResponse.cookies.set('token', accessToken, { path: '/', httpOnly: false, secure: isSecure, sameSite: 'lax', maxAge, expires });
        nextResponse.cookies.set('himalaya_token', accessToken, { path: '/', httpOnly: false, secure: isSecure, sameSite: 'lax', maxAge, expires });
        if (user?.role) {
          const roleStr = typeof user.role === 'object' ? user.role?.code || user.role?.role || user.role?.name || '' : String(user.role);
          if (roleStr) {
            nextResponse.cookies.set('role', roleStr, { path: '/', httpOnly: false, secure: isSecure, sameSite: 'lax', maxAge, expires });
          }
        }
      }
    }

    return nextResponse;
  } catch (error) {
    console.error('[Backend login bridge unavailable]', {
      backendUrl: BACKEND_API_URL,
      error:
        error instanceof Error
          ? {
              name: error.name,
              message: error.message,
              cause: error.cause,
              stack: error.stack,
            }
          : error,
    });

    const isTimeout =
      error instanceof Error &&
      (error.name === 'TimeoutError' || error.name === 'AbortError');

    return NextResponse.json(
      {
        code: isTimeout ? 'BACKEND_TIMEOUT' : 'BACKEND_UNAVAILABLE',
        message: isTimeout
          ? 'Backend service timed out.'
          : 'Backend service is unavailable.',
        backendUrl:
          process.env.NODE_ENV === 'development'
            ? BACKEND_API_URL
            : undefined,
      },
      {
        status: 503,
      },
    );
  }
}
