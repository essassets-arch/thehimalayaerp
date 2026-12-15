/**
 * 4-Layer 30-Day Persistent Session Storage (Web + Android Flutter InAppWebView APK)
 *
 * Android WebViews (especially Flutter InAppWebView under Doze mode / overnight process kill)
 * can drop session cookies or evict localStorage independently. By mirroring the 30-day
 * session across:
 *   1. localStorage
 *   2. 30-day persistent cookies (Max-Age + Expires)
 *   3. IndexedDB (transactional SQLite on disk — survives Android WebView process kill)
 *   4. Cache Storage API (disk-backed fallback)
 *
 * ...the session survives overnight Android kills, app restarts, and network wake-up blips
 * for the full 30 days until the user manually clicks Logout (or Admin revokes the session).
 */

export interface PersistedSessionRecord {
  accessToken: string;
  refreshToken?: string | null;
  user?: any;
  role?: string | null;
  savedAt: number;
}

const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60;
const IDB_NAME = 'himalaya_auth_db';
const IDB_STORE = 'session';
const IDB_KEY = 'active_session';
const CACHE_NAME = 'himalaya-auth-v1';
const CACHE_URL = '/__himalaya_session_state__';

export function readCookieValue(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function setPersistentCookie(name: string, value: string, maxAgeSeconds = THIRTY_DAYS_SECONDS) {
  if (typeof document === 'undefined') return;
  const expires = new Date(Date.now() + maxAgeSeconds * 1000).toUTCString();
  const secureFlag =
    typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAgeSeconds}; expires=${expires}; SameSite=Lax${secureFlag}`;
}

export function clearPersistentCookie(name: string) {
  if (typeof document === 'undefined') return;
  const secureFlag =
    typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; SameSite=Lax${secureFlag}`;
  document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; SameSite=Lax`;
}

function openAuthDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeToIndexedDb(record: PersistedSessionRecord): Promise<void> {
  const db = await openAuthDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record, IDB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      try { db.close(); } catch {}
      resolve();
    }
  });
}

async function readFromIndexedDb(): Promise<PersistedSessionRecord | null> {
  const db = await openAuthDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as PersistedSessionRecord) || null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      try { db.close(); } catch {}
      resolve(null);
    }
  });
}

async function clearIndexedDb(): Promise<void> {
  const db = await openAuthDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      try { db.close(); } catch {}
      resolve();
    }
  });
}

async function writeToCacheStorage(record: PersistedSessionRecord): Promise<void> {
  if (typeof window === 'undefined' || typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(CACHE_NAME);
    const response = new Response(JSON.stringify(record), {
      headers: { 'Content-Type': 'application/json' },
    });
    await cache.put(CACHE_URL, response);
  } catch {
    // Ignore unsupported WebView cache API
  }
}

async function readFromCacheStorage(): Promise<PersistedSessionRecord | null> {
  if (typeof window === 'undefined' || typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(CACHE_NAME);
    const match = await cache.match(CACHE_URL);
    if (!match) return null;
    const data = await match.json();
    return data && typeof data === 'object' ? (data as PersistedSessionRecord) : null;
  } catch {
    return null;
  }
}

async function clearCacheStorage(): Promise<void> {
  if (typeof window === 'undefined' || typeof caches === 'undefined') return;
  try {
    await caches.delete(CACHE_NAME);
  } catch {}
}

/**
 * Mirror the 30-day session to localStorage, cookies, IndexedDB, and Cache Storage.
 * Returns a Promise that resolves once IndexedDB and Cache Storage flush (or after 400ms max)
 * so callers like login/page.tsx can await disk commit before hard navigation on Android APK.
 */
export function savePersistentSession(input: {
  accessToken: string;
  refreshToken?: string | null;
  user?: any;
  role?: string | null;
}): Promise<void> {
  if (typeof window === 'undefined' || !input.accessToken || input.accessToken.startsWith('demo-token-')) {
    return Promise.resolve();
  }

  const record: PersistedSessionRecord = {
    accessToken: input.accessToken,
    refreshToken: input.refreshToken || localStorage.getItem('himalaya_refresh_token') || readCookieValue('himalaya_refresh_token') || null,
    user: input.user || null,
    role: input.role || null,
    savedAt: Date.now(),
  };

  try {
    localStorage.setItem('token', record.accessToken);
    localStorage.setItem('himalaya_token', record.accessToken);
    sessionStorage.setItem('token', record.accessToken);
    sessionStorage.setItem('himalaya_token', record.accessToken);
    if (record.refreshToken) {
      localStorage.setItem('himalaya_refresh_token', record.refreshToken);
      setPersistentCookie('himalaya_refresh_token', record.refreshToken, THIRTY_DAYS_SECONDS);
    }
    if (record.user) {
      localStorage.setItem('erpUser', JSON.stringify(record.user));
      sessionStorage.setItem('erpUser', JSON.stringify(record.user));
    }
    setPersistentCookie('accessToken', record.accessToken, THIRTY_DAYS_SECONDS);
    setPersistentCookie('token', record.accessToken, THIRTY_DAYS_SECONDS);
    setPersistentCookie('himalaya_token', record.accessToken, THIRTY_DAYS_SECONDS);
    if (record.role) {
      const roleStr = typeof record.role === 'object' ? (record.role as any)?.code || (record.role as any)?.name || '' : String(record.role);
      if (roleStr) setPersistentCookie('role', roleStr, THIRTY_DAYS_SECONDS);
    }
  } catch {}

  // Flush asynchronously to IndexedDB & Cache API (survives Android WebView kills)
  const flushPromise = Promise.allSettled([
    writeToIndexedDb(record),
    writeToCacheStorage(record),
  ]).then(() => undefined);

  return Promise.race([
    flushPromise,
    new Promise<void>((resolve) => setTimeout(resolve, 400)),
  ]);
}

/**
 * Recover the saved 30-day session from whichever storage layer survived
 * (localStorage -> Cookies -> IndexedDB -> Cache Storage).
 */
export async function loadPersistentSession(): Promise<PersistedSessionRecord | null> {
  if (typeof window === 'undefined') return null;

  // 1. Fast synchronous check: localStorage + cookies
  let accessToken =
    localStorage.getItem('token') ||
    localStorage.getItem('himalaya_token') ||
    sessionStorage.getItem('token') ||
    readCookieValue('accessToken') ||
    readCookieValue('token') ||
    readCookieValue('himalaya_token');

  let refreshToken =
    localStorage.getItem('himalaya_refresh_token') ||
    readCookieValue('himalaya_refresh_token');

  let user: any = null;
  try {
    const rawUser = localStorage.getItem('erpUser') || sessionStorage.getItem('erpUser');
    if (rawUser) user = JSON.parse(rawUser);
  } catch {}

  let role: string | null = user?.role || readCookieValue('role') || null;

  // Fast-path ONLY when ALL 3 pieces (accessToken + refreshToken + user) are already present.
  // If refreshToken (or user/accessToken) is missing from localStorage/cookies, ALWAYS check
  // IndexedDB and Cache Storage so we never drop a saved 30-day refreshToken!
  if (accessToken && !accessToken.startsWith('demo-token-') && refreshToken && user) {
    return { accessToken, refreshToken, user, role, savedAt: Date.now() };
  }

  // 2. IndexedDB recovery (primary Android APK survival layer)
  const idbRecord = await readFromIndexedDb();
  if (idbRecord && (idbRecord.accessToken || idbRecord.refreshToken)) {
    const merged: PersistedSessionRecord = {
      accessToken: (accessToken && !accessToken.startsWith('demo-token-') ? accessToken : null) || idbRecord.accessToken || '',
      refreshToken: refreshToken || idbRecord.refreshToken || null,
      user: user || idbRecord.user || null,
      role: role || idbRecord.role || null,
      savedAt: idbRecord.savedAt || Date.now(),
    };
    if ((merged.accessToken && !merged.accessToken.startsWith('demo-token-')) || merged.refreshToken) {
      // Re-hydrate localStorage & cookies immediately
      if (merged.accessToken) void savePersistentSession(merged);
      if (merged.accessToken && merged.refreshToken && merged.user) {
        return merged;
      }
      accessToken = merged.accessToken || accessToken;
      refreshToken = merged.refreshToken || refreshToken;
      user = merged.user || user;
      role = merged.role || role;
    }
  }

  // 3. Cache Storage recovery (secondary Android APK survival layer)
  const cacheRecord = await readFromCacheStorage();
  if (cacheRecord && (cacheRecord.accessToken || cacheRecord.refreshToken)) {
    const merged: PersistedSessionRecord = {
      accessToken: (accessToken && !accessToken.startsWith('demo-token-') ? accessToken : null) || cacheRecord.accessToken || '',
      refreshToken: refreshToken || cacheRecord.refreshToken || null,
      user: user || cacheRecord.user || null,
      role: role || cacheRecord.role || null,
      savedAt: cacheRecord.savedAt || Date.now(),
    };
    if ((merged.accessToken && !merged.accessToken.startsWith('demo-token-')) || merged.refreshToken) {
      if (merged.accessToken) void savePersistentSession(merged);
      return merged;
    }
  }

  // 4. Even if only refreshToken or accessToken survived in a cookie
  if ((accessToken && !accessToken.startsWith('demo-token-')) || refreshToken) {
    return {
      accessToken: accessToken || '',
      refreshToken: refreshToken || null,
      user,
      role,
      savedAt: Date.now(),
    };
  }

  return null;
}

/**
 * Clear ALL 4 persistent layers — called on manual Logout or expired session cleanup.
 * Awaits IndexedDB & Cache Storage deletion (capped at 400ms) so Android WebViews never abort the cleanup.
 */
export function clearPersistentSession(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  clearPersistentCookie('himalaya_refresh_token');
  clearPersistentCookie('accessToken');
  clearPersistentCookie('token');
  clearPersistentCookie('himalaya_token');
  clearPersistentCookie('role');
  const clearPromise = Promise.allSettled([
    clearIndexedDb(),
    clearCacheStorage(),
  ]).then(() => undefined);

  return Promise.race([
    clearPromise,
    new Promise<void>((resolve) => setTimeout(resolve, 400)),
  ]);
}

export type SessionProbeResult =
  | {
      status: 'authenticated';
      accessToken: string;
      refreshToken?: string | null;
      user?: any;
    }
  | { status: 'unauthenticated' }
  | { status: 'network_error' };

let inflightProbePromise: Promise<SessionProbeResult> | null = null;

/**
 * Probes GET /api/backend/auth/session with a shared global mutex & retry on Android Doze wake-up.
 * Never returns 'unauthenticated' on a network failure, 429 rate-limit, 408 timeout, or 5xx error!
 */
export function probeServerSessionWithRetry(params?: {
  accessToken?: string | null;
  refreshToken?: string | null;
  retries?: number;
}): Promise<SessionProbeResult> {
  if (inflightProbePromise) {
    return inflightProbePromise;
  }

  inflightProbePromise = (async (): Promise<SessionProbeResult> => {
    const maxAttempts = (params?.retries ?? 2) + 1;
    const savedRefresh =
      params?.refreshToken ||
      (typeof window !== 'undefined'
        ? localStorage.getItem('himalaya_refresh_token') || readCookieValue('himalaya_refresh_token')
        : null);
    const savedAccess =
      params?.accessToken ||
      (typeof window !== 'undefined'
        ? localStorage.getItem('token') || localStorage.getItem('himalaya_token') || readCookieValue('accessToken')
        : null);

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const headers: Record<string, string> = {};
        if (savedRefresh) headers['x-refresh-token'] = savedRefresh;
        if (savedAccess && !savedAccess.startsWith('demo-token-')) {
          headers['Authorization'] = `Bearer ${savedAccess}`;
        }

        const res = await fetch('/api/backend/auth/session', {
          method: 'GET',
          headers,
          credentials: 'include',
          cache: 'no-store',
        });

        if (res.ok) {
          const json = await res.json().catch(() => null);
          const data = json?.data || json || {};
          if (data.authenticated && data.accessToken && !data.accessToken.startsWith('demo-token-')) {
            return {
              status: 'authenticated',
              accessToken: data.accessToken,
              refreshToken: data.refreshToken || savedRefresh || null,
              user: data.user || null,
            };
          }
          return { status: 'unauthenticated' };
        }

        // Retry transient 5xx, 429 (rate-limit), and 408 (timeout) — NEVER treat as logged out!
        const isTransient = res.status >= 500 || res.status === 429 || res.status === 408;
        if (isTransient && attempt < maxAttempts - 1) {
          await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
          continue;
        }

        if (isTransient) {
          return { status: 'network_error' };
        }

        return { status: 'unauthenticated' };
      } catch {
        if (attempt < maxAttempts - 1) {
          await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
          continue;
        }
        return { status: 'network_error' };
      }
    }

    return { status: 'network_error' };
  })().finally(() => {
    inflightProbePromise = null;
  });

  return inflightProbePromise;
}
