import 'server-only';
import crypto from 'crypto';

const BACKEND_API_URL =
  process.env.BACKEND_INTERNAL_URL ||
  process.env.BACKEND_API_URL ||
  'http://backend:4000/api/v1';

function isValidUuid(id: string | null | undefined): boolean {
  if (!id) return false;
  const regex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return regex.test(id);
}

export type ForwardBackendRequestOptions = {
  path: string;
  method: 'GET' | 'HEAD' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
  body?: unknown | FormData;
  query?: URLSearchParams;
  idempotencyKey?: string;
  requestId?: string;
  token?: string;
  headers?: Record<string, string>;
};

/**
 * Node's fetch transparently decompresses upstream responses but may retain the
 * original content-encoding/content-length headers. Returning that Response
 * directly from a Next.js route makes the browser try to decompress the body a
 * second time. In addition, forwarding content-length alongside a streaming
 * ReadableStream causes a Transfer-Encoding: chunked + Content-Length collision
 * (RFC 7230 violation / HPE_INVALID_TRANSFER_ENCODING / net::ERR_FAILED in Chrome).
 * Rebuild the response and forward only representation-safe headers.
 */
async function createBridgeResponse(upstream: Response): Promise<Response> {
  const headers = new Headers();

  for (const name of ['content-type', 'content-disposition', 'cache-control', 'location', 'retry-after', 'x-request-id']) {
    const value = upstream.headers.get(name);
    if (value) {
      headers.set(name, value);
    }
  }

  const setCookies = upstream.headers.getSetCookie ? upstream.headers.getSetCookie() : [];
  for (const cookie of setCookies) {
    headers.append('set-cookie', cookie);
  }

  const body =
    upstream.status === 204 || upstream.status === 205 || upstream.status === 304
      ? null
      : upstream.body;

  return new Response(body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}

export async function forwardBackendRequest(
  options: ForwardBackendRequestOptions,
): Promise<Response> {
  const { path, method, body, query, idempotencyKey, requestId: incomingRequestId, token } = options;

  const requestId = isValidUuid(incomingRequestId) ? incomingRequestId! : crypto.randomUUID();

  const makeAttempt = async () => {
    const url = new URL(BACKEND_API_URL + (path.startsWith('/') ? path : '/' + path));
    if (query) {
      query.forEach((val, key) => {
        url.searchParams.append(key, val);
      });
    }

    const acceptsBody = method !== 'GET' && method !== 'HEAD';
    const isMultipart = acceptsBody && body instanceof FormData;
    const incomingHeaders = options.headers || {};
    const headers: Record<string, string> = {
      ...(!isMultipart && acceptsBody && body !== undefined && { 'Content-Type': 'application/json' }),
      ...incomingHeaders,
      'X-Request-ID': requestId,
    };

    if (isMultipart) {
      delete headers['content-type'];
      delete headers['Content-Type'];
    }

    if (idempotencyKey) {
      headers['idempotency-key'] = idempotencyKey;
    }

    if (token) {
      headers['Authorization'] = 'Bearer ' + token;
    }

    const isDownload = path.includes('/download') || path.includes('/export') || path.includes('/reports');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), isDownload ? 180000 : 35000);

    try {
      const fetchOptions: RequestInit = {
        method,
        headers,
        signal: controller.signal,
        cache: 'no-store',
      };

      if (body !== undefined && acceptsBody) {
        fetchOptions.body =
          isMultipart
            ? (body as FormData)
            : typeof body === 'string'
            ? body
            : JSON.stringify(body);
      }

      const res = await fetch(url.toString(), fetchOptions);
      return { res, timeout };
    } catch (err) {
      clearTimeout(timeout);
      throw err;
    }
  };

  try {
    const { res, timeout } = await makeAttempt();
    clearTimeout(timeout);
    return await createBridgeResponse(res);
  } catch (err: unknown) {
    if ((err as { name?: string }).name === 'AbortError') {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Backend request timed out.',
          code: 'TIMEOUT',
        }),
        {
          status: 504,
          headers: { 'Content-Type': 'application/json', 'X-Request-ID': requestId },
        },
      );
    }

    return new Response(
      JSON.stringify({
        success: false,
        message: (err as Error).message || 'Backend service unavailable.',
        code: 'SERVICE_UNAVAILABLE',
      }),
      {
        status: 503,
        headers: { 'Content-Type': 'application/json', 'X-Request-ID': requestId },
      },
    );
  }
}
