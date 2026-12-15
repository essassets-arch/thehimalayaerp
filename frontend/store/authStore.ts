import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import {
  readCookieValue,
  setPersistentCookie,
  savePersistentSession,
  loadPersistentSession,
  clearPersistentSession,
} from '@/lib/persistentSession';

type UserRole = string | null;

type AuthUser = {
  role?: string;
  [key: string]: unknown;
};

interface AuthState {
  user: AuthUser | null;
  role: UserRole;
  isAuthenticated: boolean;
  accessToken: string | null;
  login: (role: UserRole, user: AuthUser, accessToken: string, refreshToken?: string | null) => void;
  setAccessToken: (token: string | null) => void;
  logout: () => void;
}

const safeLocalStorage: StateStorage = {
  getItem: (name) => {
    const value = window.localStorage.getItem(name);
    if (!value?.trim()) {
      if (value !== null) window.localStorage.removeItem(name);
      return null;
    }

    try {
      JSON.parse(value);
      return value;
    } catch {
      console.warn(`[authStore] Removed invalid persisted state from "${name}".`);
      window.localStorage.removeItem(name);
      return null;
    }
  },
  setItem: (name, value) => window.localStorage.setItem(name, value),
  removeItem: (name) => window.localStorage.removeItem(name),
};

function getInitialAuthState(): { user: AuthUser | null; role: UserRole; isAuthenticated: boolean; accessToken: string | null } {
  if (typeof window === 'undefined') {
    return { user: null, role: null, isAuthenticated: false, accessToken: null };
  }
  try {
    const rawAuth = window.localStorage.getItem('auth-storage');
    if (rawAuth) {
      const parsed = JSON.parse(rawAuth);
      const state = parsed?.state;
      if (state?.accessToken && !state.accessToken.startsWith('demo-token-')) {
        return {
          user: state.user || null,
          role: state.role || null,
          isAuthenticated: true,
          accessToken: state.accessToken,
        };
      }
    }

    // Secondary check: token + erpUser from localStorage, sessionStorage, or 30-day persistent cookies
    const fallbackToken =
      window.localStorage.getItem('token') ||
      window.localStorage.getItem('himalaya_token') ||
      readCookieValue('accessToken') ||
      readCookieValue('token') ||
      readCookieValue('himalaya_token');
    const rawUser = window.localStorage.getItem('erpUser') || window.sessionStorage.getItem('erpUser');
    if (fallbackToken && !fallbackToken.startsWith('demo-token-')) {
      const parsedUser = rawUser ? JSON.parse(rawUser) : null;
      const rawCookieRole = readCookieValue('role');
      const cookieRole = rawCookieRole ? decodeURIComponent(rawCookieRole) : null;
      const resolvedRole = parsedUser?.role || cookieRole || null;
      return {
        user: parsedUser,
        role: resolvedRole,
        isAuthenticated: Boolean(parsedUser && resolvedRole),
        accessToken: fallbackToken,
      };
    }
  } catch {}
  return { user: null, role: null, isAuthenticated: false, accessToken: null };
}

const initialState = getInitialAuthState();

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: initialState.user,
      role: initialState.role,
      isAuthenticated: initialState.isAuthenticated,
      accessToken: initialState.accessToken,
      login: (role, user, accessToken, refreshToken) => {
        if (typeof window !== 'undefined') {
          try {
            // Clear stale client-side department caches from any previous session on this browser
            localStorage.removeItem('sales-store');
            localStorage.removeItem('supersales-store');
            localStorage.removeItem('sales-dashboard-cache');
            localStorage.removeItem('current-sales-user');
            localStorage.removeItem('himalaya-erp-store');

            // Mirror across all 4 persistent layers (localStorage + 30d cookies + IndexedDB + Cache API)
            savePersistentSession({ accessToken, refreshToken, user, role });

            // Clear previous user's notifications to guarantee strict isolation
            try {
              const { useNotificationStore } = require('@/store/notificationStore');
              useNotificationStore.getState().clearNotifications();
            } catch (err) {}
          } catch (e) {
            console.warn('[authStore] Error saving session to storage/cookies', e);
          }
        }
        set({ role, user, accessToken, isAuthenticated: true });
      },
      setAccessToken: (token) => {
        if (typeof window !== 'undefined') {
          if (token) {
            const current = useAuthStore.getState();
            savePersistentSession({
              accessToken: token,
              user: current.user,
              role: current.role,
            });
          } else {
            sessionStorage.removeItem('token');
            sessionStorage.removeItem('himalaya_token');
            localStorage.removeItem('token');
            localStorage.removeItem('himalaya_token');
            document.cookie = 'accessToken=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; SameSite=Lax';
            document.cookie = 'token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; SameSite=Lax';
            document.cookie = 'himalaya_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; SameSite=Lax';
          }
        }
        set({ accessToken: token, isAuthenticated: !!token });
      },
      logout: () => {
        if (typeof window !== 'undefined') {
          try {
            // Deactivate FCM token on logout
            try {
              const { deactivateFCMToken } = require('@/shared/firebase/messaging');
              deactivateFCMToken().catch((e: any) => console.warn('[authStore] Failed to deactivate FCM token:', e));
            } catch (err) {
              console.warn('[authStore] Could not load FCM messaging module for deactivation:', err);
            }

            // Clear in-memory notification store to prevent leakage across sessions
            try {
              const { useNotificationStore } = require('@/store/notificationStore');
              useNotificationStore.getState().clearNotifications();
            } catch (err) {}

            void clearPersistentSession();
            sessionStorage.clear();
            localStorage.removeItem('token');
            localStorage.removeItem('himalaya_token');
            localStorage.removeItem('himalaya_refresh_token');
            localStorage.removeItem('erpUser');
            localStorage.removeItem('auth-storage');
            localStorage.removeItem('sales-store');
            localStorage.removeItem('supersales-store');
            localStorage.removeItem('sales-dashboard-cache');
            localStorage.removeItem('current-sales-user');
            localStorage.removeItem('himalaya-erp-store');
            localStorage.removeItem('companyId');
            localStorage.removeItem('workspaceId');

            // Expire all auth-related cookies across both root path and auth paths
            const cookieNames = ['accessToken', 'token', 'himalaya_token', 'refreshToken', 'role', 'erpUser'];
            cookieNames.forEach((name) => {
              document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/;SameSite=Lax`;
              document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/auth/refresh;SameSite=Lax`;
              document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/;domain=${window.location.hostname};SameSite=Lax`;
            });
            document.cookie.split(';').forEach((c) => {
              const name = c.split('=')[0].trim();
              if (name) {
                document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/;SameSite=Lax`;
                document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/;domain=${window.location.hostname};SameSite=Lax`;
              }
            });
            window.dispatchEvent(new CustomEvent('auth:logout'));
          } catch (e) {
            console.warn('[authStore] Error clearing storage on logout', e);
          }
        }
        set({ role: null, user: null, accessToken: null, isAuthenticated: false });
      },
    }),
    {
      name: 'auth-storage',
      storage: createJSONStorage(() => safeLocalStorage),
      partialize: (state) => ({
        user: state.user,
        role: state.role,
        accessToken: state.accessToken,
        isAuthenticated: state.isAuthenticated,
      }),
    }
  )
);

/**
 * Reliable manual Logout across Web and Android APK WebView:
 * Revokes the current server RefreshSession (using bearer + refresh header fallback),
 * awaits IndexedDB & Cache Storage cleanup, clears cookies/storage, and redirects cleanly to /login.
 */
export async function performManualLogout(redirectPath = '/login?reason=logged_out'): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const persisted = await loadPersistentSession().catch(() => null);
    const currentAccess = useAuthStore.getState().accessToken || persisted?.accessToken || null;
    const currentRefresh =
      persisted?.refreshToken ||
      window.localStorage.getItem('himalaya_refresh_token') ||
      readCookieValue('himalaya_refresh_token') ||
      null;
    const headers: Record<string, string> = {};
    if (currentAccess) headers['Authorization'] = `Bearer ${currentAccess}`;
    if (currentRefresh) headers['x-refresh-token'] = currentRefresh;

    await fetch('/api/backend/auth/logout', {
      method: 'POST',
      headers,
      credentials: 'include',
    }).catch(() => {});
  } catch {
    // Best-effort server revocation; always complete local logout
  }

  useAuthStore.getState().logout();
  await clearPersistentSession();
  window.location.href = redirectPath;
}
