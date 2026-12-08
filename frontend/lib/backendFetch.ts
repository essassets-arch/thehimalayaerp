/**
 * backendFetch — thin wrapper around fetch that automatically injects
 * the Authorization Bearer token from the in-memory auth store.
 *
 * This is the ONLY place in the frontend that reads authStore.accessToken
 * for attaching to /api/backend/* requests.
 */

import { useAuthStore } from '@/store/authStore';

type BackendFetchInit = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
  body?: unknown | FormData;
  idempotencyKey?: string;
  requestId?: string;
  cacheTtlMs?: number;
};

const pendingReads = new Map<string, Promise<unknown>>();
const readCache = new Map<string, { data: unknown; expiresAt: number }>();

function getAuthHeaders(extra: BackendFetchInit): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!(extra.body instanceof FormData)) headers['Content-Type'] = 'application/json';

  // Grab the in-memory access token, or fall back to localStorage/sessionStorage on refresh
  let token = useAuthStore.getState().accessToken;
  if (!token && typeof window !== 'undefined') {
    try {
      token =
        window.localStorage.getItem('token') ||
        window.localStorage.getItem('himalaya_token') ||
        window.sessionStorage.getItem('token');
      if (!token) {
        const rawAuth = window.localStorage.getItem('auth-storage');
        if (rawAuth) {
          const parsed = JSON.parse(rawAuth);
          token = parsed?.state?.accessToken || null;
        }
      }
    } catch {}
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  if (extra.idempotencyKey) {
    headers['idempotency-key'] = extra.idempotencyKey;
  }
  if (extra.requestId) {
    headers['x-request-id'] = extra.requestId;
  }

  return headers;
}

async function performBackendFetch<T = unknown>(
  url: string,
  opts: BackendFetchInit = {},
): Promise<T> {
  const targetUrl = (url.startsWith('/') && !url.startsWith('/api/backend'))
    ? `/api/backend${url}`
    : url;
  const method = opts.method || 'GET';
  const headers = getAuthHeaders(opts);
  headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
  headers['Pragma'] = 'no-cache';

  const fetchOpts: RequestInit = { method, headers, cache: 'no-store', credentials: 'include' };
  if (opts.body !== undefined && method !== 'GET') {
    fetchOpts.body =
      opts.body instanceof FormData
        ? opts.body
        : typeof opts.body === 'string'
        ? opts.body
        : JSON.stringify(opts.body);
  }

  let res = await fetch(targetUrl, fetchOpts);

  // Development backend restarts can briefly interrupt the Next.js bridge.
  // Retry only safe read requests and keep write operations single-attempt.
  if (method === 'GET') {
    const retryDelays = [300, 700];
    for (const delay of retryDelays) {
      if (![502, 503, 504].includes(res.status)) break;
      await new Promise((resolve) => setTimeout(resolve, delay));
      res = await fetch(targetUrl, fetchOpts);
    }
  }

  // If 401 — check whether the session was explicitly revoked before attempting silent refresh
  let sessionConfirmedValid = false;
  if (res.status === 401) {
    let forceRevoked = false;
    let revokedMsg = '';
    try {
      const cloned = res.clone();
      const bodyJson = await cloned.json();
      const errCode = bodyJson?.error?.code || bodyJson?.code || '';
      revokedMsg = bodyJson?.error?.message || bodyJson?.message || '';
      if (errCode === 'SESSION_REVOKED' || errCode === 'ACCOUNT_DISABLED') {
        forceRevoked = true;
      }
    } catch {
      // ignore non-JSON body
    }

    if (forceRevoked) {
      readCache.clear();
      pendingReads.clear();
      useAuthStore.getState().logout?.();
      if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
        const query = revokedMsg
          ? `/login?reason=session_revoked&msg=${encodeURIComponent(revokedMsg)}`
          : '/login?reason=session_revoked';
        window.location.href = query;
      }
    } else {
      const refreshStatus = await tryRefreshTokenDetailed();
      if (refreshStatus === 'refreshed') {
        sessionConfirmedValid = true;
        const retryHeaders = getAuthHeaders(opts);
        const retryOpts: RequestInit = { method, headers: retryHeaders, cache: 'no-store', credentials: 'include' };
        if (opts.body !== undefined && method !== 'GET') {
          retryOpts.body = opts.body instanceof FormData ? opts.body : JSON.stringify(opts.body);
        }
        res = await fetch(targetUrl, retryOpts);
      } else if (refreshStatus === 'transient_error') {
        // Never wipe a saved 30-day login during a brief server restart or network blip
        const err = new Error('Temporary connection interruption. Please retry in a moment.') as Error & { status?: number };
        err.status = 503;
        throw err;
      }
    }
  }

  // Only force logout if BOTH the request AND the 30-day session refresh explicitly failed with 401.
  // If session refresh JUST succeeded, a 401 on a specific endpoint is a scoping/endpoint error — never auto-logout!
  if (res.status === 401 && !sessionConfirmedValid) {
    readCache.clear();
    pendingReads.clear();
    useAuthStore.getState().logout?.();
    if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
      window.location.href = '/login?reason=session_expired';
    }
  }

  const responseText = await res.text();
  let envelope: any;

  if (responseText) {
    try {
      envelope = JSON.parse(responseText);
    } catch {
      console.error('Invalid JSON returned by backend bridge', {
        url,
        status: res.status,
        response: responseText.slice(0, 1000),
      });
      const error = new Error(`Invalid JSON returned by backend bridge (${res.status})`);
      (error as any).status = res.status;
      throw error;
    }
  }

  if (!res.ok) {
    const message = Array.isArray(envelope?.message)
      ? envelope.message.join(", ")
      : envelope?.error?.message ||
        envelope?.message ||
        envelope?.error ||
        `Request failed with status ${res.status}`;

    const error = new Error(message) as Error & {
      status?: number;
      details?: unknown;
      code?: string;
      field?: string;
    };

    error.status = res.status;
    error.code = envelope?.error?.code || envelope?.code;
    error.details = envelope?.error?.details || envelope; // Attach the full envelope as details for logging
    error.field = envelope?.error?.field || envelope?.field;

    console.error(`[backendFetch] Request failed: ${method} ${targetUrl} [Status ${res.status}] -> ${message}`, {
      method,
      url: targetUrl,
      status: res.status,
      message,
      response: envelope,
      code: error.code,
      field: error.field,
    });

    throw error;
  }

  if (!responseText) {
    if (res.status === 204 || res.status === 205) {
      return undefined as T;
    }
    throw new Error(`Empty response returned by backend bridge (${res.status})`);
  }

  if (envelope && envelope.success === false) {
    throw new Error(envelope?.error?.message || envelope.message || 'Operation failed.');
  }

  return (envelope?.data ?? envelope) as T;
}

export function backendFetch<T = unknown>(
  url: string,
  opts: BackendFetchInit = {},
): Promise<T> {
  const method = opts.method || 'GET';
  if (method !== 'GET') {
    readCache.clear();
    return performBackendFetch<T>(url, opts);
  }

  const cacheTtlMs = opts.cacheTtlMs ?? 30_000;
  if (cacheTtlMs <= 0) {
    readCache.delete(url);
    return performBackendFetch<T>(url, opts);
  }

  const cached = readCache.get(url);
  if (cached && cached.expiresAt > Date.now()) {
    return Promise.resolve(cached.data as T);
  }
  if (cached) readCache.delete(url);

  const existing = pendingReads.get(url);
  if (existing) return existing as Promise<T>;

  const request = performBackendFetch<T>(url, opts)
    .then((data) => {
      readCache.set(url, { data, expiresAt: Date.now() + cacheTtlMs });
      return data;
    })
    .finally(() => {
      pendingReads.delete(url);
    });
  pendingReads.set(url, request);
  return request;
}

export async function ensureAccessToken(): Promise<string | null> {
  const current = useAuthStore.getState().accessToken;
  if (current) return current;
  return (await tryRefreshToken()) ? useAuthStore.getState().accessToken : null;
}

type RefreshOutcome = 'refreshed' | 'unauthorized' | 'transient_error';
let refreshingPromise: Promise<RefreshOutcome> | null = null;

async function tryRefreshTokenDetailed(): Promise<RefreshOutcome> {
  const current = useAuthStore.getState().accessToken;
  if (current?.startsWith('demo-token-')) {
    return 'unauthorized';
  }

  if (refreshingPromise) {
    return refreshingPromise;
  }

  refreshingPromise = (async (): Promise<RefreshOutcome> => {
    try {
      const savedRefresh =
        typeof window !== 'undefined'
          ? window.localStorage.getItem('himalaya_refresh_token')
          : null;
      const headers: Record<string, string> = {};
      if (savedRefresh) {
        headers['x-refresh-token'] = savedRefresh;
      }
      if (current && !current.startsWith('demo-token-')) {
        headers['Authorization'] = `Bearer ${current}`;
      }

      const res = await fetch('/api/backend/auth/session', {
        method: 'GET',
        headers,
        credentials: 'include',
        cache: 'no-store',
      });
      if (res.ok) {
        const json = await res.json();
        const data = json?.data || json || {};
        if (data.authenticated && data.accessToken) {
          const authState = useAuthStore.getState();
          if (data.refreshToken && typeof window !== 'undefined') {
            try {
              window.localStorage.setItem('himalaya_refresh_token', data.refreshToken);
            } catch {}
          }
          if (data.user && !authState.user) {
            const rawRole = typeof data.user.role === 'string' ? data.user.role : data.user.role?.code || '';
            authState.login(rawRole, { ...data.user, roleCode: rawRole }, data.accessToken, data.refreshToken);
          } else {
            authState.setAccessToken(data.accessToken);
          }
          return 'refreshed';
        }
        return 'unauthorized';
      }
      if (res.status === 401 || res.status === 403) {
        return 'unauthorized';
      }
      return 'transient_error';
    } catch {
      return 'transient_error';
    } finally {
      refreshingPromise = null;
    }
  })();

  return refreshingPromise;
}

async function tryRefreshToken(): Promise<boolean> {
  return (await tryRefreshTokenDetailed()) === 'refreshed';
}
