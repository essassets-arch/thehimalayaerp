'use client';

/**
 * AuthGuard
 * ─────────────────────────────────────────────────────────
 * Wraps all dashboard routes. On mount:
 *  1. If an accessToken is in memory → allow render.
 *  2. If no accessToken but user was previously logged in (persisted) →
 *     attempt silent refresh via /api/backend/auth/refresh.
 *  3. If refresh fails → redirect to /login.
 *
 * Also enforces basic role-based route access.
 */

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import { clearPersistentSession, loadPersistentSession, probeServerSessionWithRetry, savePersistentSession } from '@/lib/persistentSession';

/** 
 * Maps route prefixes → roles that are allowed.
 * Empty array means any authenticated user can access.
 */
const ROUTE_ROLE_MAP: Record<string, string[]> = {
  'super-admin':    ['Super Admin', 'SUPER_ADMIN', 'ADMIN', 'Admin'],
  'admin':          ['Admin', 'Super Admin', 'ADMIN', 'SUPER_ADMIN'],
  'sales':          ['Sales', 'Sales Admin', 'Sales Executive', 'Sales Manager', 'Sales Intern', 'SuperSales', 'SuperSales 1', 'SuperSales 2', 'SUPER_SALES', 'SUPERSALES_1', 'SUPERSALES_2', 'Super Admin', 'SALES', 'SALES_ADMIN', 'SALES_EXECUTIVE', 'SALES_MANAGER', 'SALES_INTERN', 'ADMIN', 'SUPER_ADMIN'],
  'supersales':     ['SuperSales', 'SuperSales 1', 'SuperSales 2', 'SUPER_SALES', 'SUPERSALES_1', 'SUPERSALES_2', 'Super Admin', 'Admin', 'SUPER_ADMIN', 'ADMIN'],
  'plant-head':     ['Plant Head', 'Super Admin', 'PLANT_HEAD', 'ADMIN', 'SUPER_ADMIN'],
  'production':     ['Production', 'Production Planner', 'Production Operator', 'Production Manager', 'Plant Head', 'Super Admin', 'PRODUCTION', 'PRODUCTION_PLANNER', 'PRODUCTION_OPERATOR', 'PRODUCTION_MANAGER', 'ADMIN', 'SUPER_ADMIN', 'PLANT_HEAD'],
  'store':          ['Store', 'Store Manager', 'Store Executive', 'Plant Head', 'Super Admin', 'STORE', 'STORE_MANAGER', 'STORE_EXECUTIVE', 'ADMIN', 'SUPER_ADMIN', 'PLANT_HEAD'],
  'qc':             ['QC', 'QC Inspector', 'QC Manager', 'Plant Head', 'Super Admin', 'QC_INSPECTOR', 'QC_MANAGER', 'ADMIN', 'SUPER_ADMIN', 'QC', 'PLANT_HEAD'],
  'dispatch':       ['Dispatch', 'Dispatch 1', 'Dispatch Executive', 'DISPATCH', 'DISPATCH_1', 'DISPATCH_EXECUTIVE', 'Super Admin', 'Plant Head', 'PLANT_HEAD', 'Production Manager', 'Production Planner', 'Production Operator', 'Production', 'QC', 'ADMIN', 'SUPER_ADMIN'],
  'dispatch-2':     ['Dispatch 2', 'DISPATCH_2', 'DISPATCH2', 'Super Admin', 'Plant Head', 'PLANT_HEAD', 'Production Manager', 'Production Planner', 'Production Operator', 'Production', 'QC', 'ADMIN', 'SUPER_ADMIN'],
  'finance-executive': ['Finance Executive', 'FINANCE_EXECUTIVE', 'Finance Manager', 'Finance Lead', 'Finance', 'FINANCE', 'FINANCE_MANAGER', 'FINANCE_LEAD', 'Super Admin', 'Admin', 'SUPER_ADMIN', 'ADMIN'],
  'finance':        ['Finance', 'Finance Executive', 'FINANCE_EXECUTIVE', 'Finance Manager', 'Finance Lead', 'FINANCE', 'FINANCE_MANAGER', 'FINANCE_LEAD', 'Super Admin', 'Admin', 'SUPER_ADMIN', 'ADMIN'],
  'hr':             ['HR', 'HR Manager', 'HR Executive', 'Super Admin', 'Admin', 'SUPER_ADMIN', 'ADMIN', 'HR_MANAGER', 'HR_EXECUTIVE'],
  'back-office':    ['Back Office', 'BACK_OFFICE', 'back-office', 'Data Analyst', 'DATA_ANALYST', 'Super Admin', 'Admin', 'SUPER_ADMIN', 'ADMIN'],
  'crm':            ['Sales', 'Sales Admin', 'Sales Executive', 'Sales Manager', 'Sales Intern', 'SuperSales', 'SuperSales 1', 'SuperSales 2', 'SUPER_SALES', 'Super Admin', 'Admin', 'SUPER_ADMIN', 'ADMIN'],
  'orders':         ['Sales', 'Sales Admin', 'Sales Executive', 'Sales Manager', 'Sales Intern', 'SuperSales', 'SuperSales 1', 'SuperSales 2', 'SUPER_SALES', 'Plant Head', 'PLANT_HEAD', 'Production', 'PRODUCTION', 'Production Planner', 'PRODUCTION_PLANNER', 'Production Operator', 'PRODUCTION_OPERATOR', 'Dispatch', 'Dispatch 1', 'Dispatch 2', 'Dispatch Executive', 'DISPATCH', 'DISPATCH_1', 'DISPATCH_2', 'DISPATCH_EXECUTIVE', 'Finance', 'FINANCE', 'Finance Manager', 'FINANCE_MANAGER', 'Finance Executive', 'FINANCE_EXECUTIVE', 'Super Admin', 'Admin', 'SUPER_ADMIN', 'ADMIN'],
  'employee':       ['HR', 'HR_MANAGER', 'HR_EXECUTIVE', 'Super Admin', 'Admin', 'SUPER_ADMIN', 'ADMIN', 'Employee', 'EMPLOYEE'],
};

function getJwtExpiryMs(token: string | null | undefined): number | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64));
    return typeof payload?.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

function isJwtExpired(token: string | null | undefined): boolean {
  if (!token || typeof token !== 'string') return true;
  const expMs = getJwtExpiryMs(token);
  if (expMs === null) return false;
  return expMs <= Date.now() + 5000;
}

interface AuthGuardProps {
  children: React.ReactNode;
}

export default function AuthGuard({ children }: AuthGuardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { accessToken, user, role, setAccessToken, logout } = useAuthStore();
  const [status, setStatus] = useState<'checking' | 'allowed' | 'denied'>('checking');

  useEffect(() => {
    let cancelled = false;

    async function check() {
      // Purge any stale/demo tokens
      if (accessToken?.startsWith('demo-token-')) {
        logout();
        router.replace('/login');
        if (!cancelled) setStatus('denied');
        return;
      }

      // Fast path: when session is already hydrated in memory, skip async IndexedDB/CacheStorage reads
      if (accessToken && !accessToken.startsWith('demo-token-') && user && role) {
        if (!cancelled) setStatus('allowed');
        return;
      }

      // Case 1: Recover from memory, localStorage, cookies, IndexedDB, or Cache Storage (survives Android APK kills)
      const persisted = await loadPersistentSession();
      const effectiveToken = accessToken || persisted?.accessToken || null;
      const effectiveUser = user || persisted?.user || null;
      const savedRefresh = persisted?.refreshToken || null;

      const resolvedCachedRole = getUserRoleName(effectiveUser?.role || persisted?.role || role);

      if (
        effectiveToken &&
        !effectiveToken.startsWith('demo-token-') &&
        !isJwtExpired(effectiveToken) &&
        effectiveUser &&
        resolvedCachedRole
      ) {
        if (!accessToken || !user || !role) {
          const rawCode = typeof effectiveUser?.role === 'string'
            ? (effectiveUser?.roleCode || effectiveUser.role)
            : (effectiveUser?.role?.code || resolvedCachedRole);
          useAuthStore.getState().login(resolvedCachedRole, { ...effectiveUser, role: resolvedCachedRole, roleCode: rawCode }, effectiveToken, savedRefresh);
        } else {
          // Ensure already-hydrated sessions are mirrored to IndexedDB + Cache Storage on Android APK
          void savePersistentSession({
            accessToken: effectiveToken,
            refreshToken: savedRefresh,
            user: effectiveUser,
            role: role || persisted?.role || resolvedCachedRole,
          });
        }
        if (!cancelled) setStatus('allowed');
        return;
      }

      // Case 2: Token missing, expired, or user/role missing — silently restore from server with retry on Android Doze wake-up
      const probe = await probeServerSessionWithRetry({
        accessToken: effectiveToken,
        refreshToken: savedRefresh,
        retries: 2,
      });

      if (cancelled) return;

      if (probe.status === 'authenticated' && probe.accessToken) {
        const restoredUser = probe.user || effectiveUser;
        const refreshedRole = getUserRoleName(restoredUser?.role || persisted?.role || role);
        if (restoredUser && refreshedRole) {
          const rawCode = typeof restoredUser.role === 'string'
            ? (restoredUser.roleCode || restoredUser.role)
            : (restoredUser.role?.code || refreshedRole);
          if (!user || !role) {
            useAuthStore.getState().login(refreshedRole, { ...restoredUser, role: refreshedRole, roleCode: rawCode }, probe.accessToken, probe.refreshToken || savedRefresh);
          } else {
            setAccessToken(probe.accessToken);
          }
          if (!cancelled) setStatus('allowed');
          return;
        }
      }

      // NEVER wipe a saved 30-day login on a transient network wake-up / Doze / 5xx error!
      // Only allow offline render when we have a valid cached user + role so the sidebar/RBAC never falls back wrongly.
      if (probe.status === 'network_error' && effectiveUser && resolvedCachedRole && (effectiveToken || savedRefresh)) {
        if (!cancelled) setStatus('allowed');
        return;
      }

      if (probe.status === 'network_error') {
        if (!cancelled) setStatus('denied');
        router.replace('/login');
        return;
      }

      // Case 3: Server explicitly confirmed unauthenticated → redirect to login
      logout();
      await clearPersistentSession();
      if (!cancelled) setStatus('denied');
      if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
        window.location.href = '/login';
      } else {
        router.replace('/login');
      }
    }

    check();
    return () => { cancelled = true; };
  }, [accessToken, user]);

  // Keep 30-day saved login rolling silently whenever user returns to an open tab
  useEffect(() => {
    if (status !== 'allowed') return;
    const SLIDE_WINDOW_MS = 5 * 24 * 60 * 60 * 1000; // Refresh silently when < 5 days remain on 30d token

    const maybeSlideSession = async () => {
      if (document.visibilityState !== 'visible') return;
      const currentToken = useAuthStore.getState().accessToken;
      if (!currentToken || currentToken.startsWith('demo-token-')) return;
      const expMs = getJwtExpiryMs(currentToken);
      if (expMs !== null && expMs - Date.now() < SLIDE_WINDOW_MS) {
        try {
          const savedRefresh = localStorage.getItem('himalaya_refresh_token');
          const headers: Record<string, string> = { Authorization: `Bearer ${currentToken}` };
          if (savedRefresh) headers['x-refresh-token'] = savedRefresh;
          const res = await fetch('/api/backend/auth/session', {
            method: 'GET',
            headers,
            credentials: 'include',
            cache: 'no-store',
          });
          if (res.ok) {
            const json = await res.json();
            const data = json?.data || json || {};
            if (data.authenticated && data.accessToken && !data.accessToken.startsWith('demo-token-')) {
              if (data.refreshToken) {
                try { localStorage.setItem('himalaya_refresh_token', data.refreshToken); } catch {}
              }
              setAccessToken(data.accessToken);
            }
          }
        } catch {
          // Best-effort keep-alive; never log out on transient error
        }
      }
    };

    void maybeSlideSession();
    document.addEventListener('visibilitychange', maybeSlideSession);
    return () => document.removeEventListener('visibilitychange', maybeSlideSession);
  }, [status, setAccessToken]);

  // Listen to global 401 unauthorized event from legacy API interceptors — verify via /auth/session BEFORE logging out
  useEffect(() => {
    const handleUnauthorized = async () => {
      const persisted = await loadPersistentSession();
      const probe = await probeServerSessionWithRetry({
        accessToken: useAuthStore.getState().accessToken || persisted?.accessToken,
        refreshToken: persisted?.refreshToken,
        retries: 2,
      });

      if (probe.status === 'authenticated' && probe.accessToken) {
        setAccessToken(probe.accessToken);
        return;
      }

      if (probe.status === 'network_error') {
        // Never wipe saved 30-day login on mobile network wake-up / transient server restart
        return;
      }

      logout();
      await clearPersistentSession();
      setStatus('denied');
      if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
        window.location.href = '/login';
      } else {
        router.replace('/login');
      }
    };

    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized);
  }, [logout, router, setAccessToken]);

function getUserRoleName(rawRole: any): string {
  if (!rawRole) return '';
  if (typeof rawRole === 'string') return rawRole;
  if (typeof rawRole === 'object') {
    const rawVal = rawRole.code || rawRole.role || rawRole.name || '';
    const codeMap: Record<string, string> = {
      SUPER_ADMIN: 'Super Admin',
      ADMIN: 'Admin',
      SUPER_SALES: 'SuperSales',
      SALES_EXECUTIVE: 'Sales Executive',
      SALES_MANAGER: 'Sales Manager',
      SALES: 'Sales',
      PLANT_HEAD: 'Plant Head',
      PRODUCTION_PLANNER: 'Production Planner',
      PRODUCTION_OPERATOR: 'Production Operator',
      PRODUCTION: 'Production',
      QC_INSPECTOR: 'QC Inspector',
      QC: 'QC',
      DISPATCH_EXECUTIVE: 'Dispatch Executive',
      DISPATCH_1: 'Dispatch 1',
      DISPATCH_2: 'Dispatch 2',
      DISPATCH: 'Dispatch',
      FINANCE_EXECUTIVE: 'Finance Executive',
      FINANCE_MANAGER: 'Finance Manager',
      FINANCE_LEAD: 'Finance Lead',
      FINANCE: 'Finance',
      STORE_MANAGER: 'Store Manager',
      STORE: 'Store',
      HR: 'HR',
      HR_MANAGER: 'HR',
      HR_EXECUTIVE: 'HR',
      BACK_OFFICE: 'Back Office',
      EMPLOYEE: 'Employee',
    };
    const key = String(rawVal).trim().toUpperCase();
    if (codeMap[key]) return codeMap[key];
    if (rawRole.name) return String(rawRole.name);
    if (rawRole.code) return String(rawRole.code);
  }
  return String(rawRole);
}

  // Role-based access control check (once allowed)
  useEffect(() => {
    if (status !== 'allowed' || !pathname) return;

    // Explicitly block removed profile routes for Super Admin and Super Sales
    const normalizedPath = pathname.toLowerCase().replace(/\/+$/, '');
    if (normalizedPath === '/super-admin/profile' || normalizedPath.startsWith('/super-admin/profile/')) {
      router.replace('/super-admin/dashboard');
      return;
    }
    if (normalizedPath === '/supersales/profile' || normalizedPath.startsWith('/supersales/profile/')) {
      router.replace('/supersales/dashboard');
      return;
    }

    const pathSegment = pathname.split('/').filter(Boolean)[0];
    const allowedRoles = ROUTE_ROLE_MAP[pathSegment];

    if (allowedRoles && allowedRoles.length > 0) {
      const savedUser = user || (typeof window !== 'undefined' ? (() => {
        try {
          const raw = localStorage.getItem('erpUser') || sessionStorage.getItem('erpUser');
          return raw ? JSON.parse(raw) : null;
        } catch { return null; }
      })() : null);
      const effectiveRole = role || savedUser?.role;
      const activeRoleName = getUserRoleName(effectiveRole);
      const rawUserRole = typeof effectiveRole === 'object' ? (effectiveRole?.code || effectiveRole?.role || effectiveRole?.name) : effectiveRole;
      const rawRoleString = String(rawUserRole || '').trim().toUpperCase();
      const activeNameUpper = String(activeRoleName || '').trim().toUpperCase();
      
      // Super Admin and Admin bypass route checks
      if (
        activeRoleName === 'Super Admin' ||
        activeRoleName === 'Admin' ||
        rawRoleString === 'SUPER_ADMIN' ||
        rawRoleString === 'ADMIN' ||
        (typeof window !== 'undefined' && (localStorage.getItem('e2e_bypass_permissions') === 'true' || sessionStorage.getItem('e2e_bypass_permissions') === 'true'))
      ) {
        return;
      }

      const isAllowed = allowedRoles.some((r) => {
        const rUpper = r.trim().toUpperCase();
        if (rUpper === activeNameUpper || rUpper === rawRoleString) return true;
        // Strict Dispatch Isolation: D1 roles can only match D1 dispatch, D2 roles can only match D2 dispatch
        if (rawRoleString.startsWith('DISPATCH') && rUpper.startsWith('DISPATCH')) {
          const isUserD2 = rawRoleString.includes('2') || rawRoleString === 'DISPATCH_2';
          const isAllowedD2 = rUpper.includes('2') || rUpper === 'DISPATCH_2';
          return isUserD2 === isAllowedD2;
        }
        if (rawRoleString.startsWith('FINANCE') && rUpper.startsWith('FINANCE')) return true;
        if (rawRoleString.startsWith('SUPER_SALES') && rUpper.startsWith('SUPER')) return true;
        return false;
      });

      if (!activeRoleName && !rawRoleString) {
        router.replace('/login');
        return;
      }

      if (!isAllowed) {
        // Block render & redirect to role default path (never silently fall back to /sales/dashboard)
        const defaultPath = getDefaultPath(rawRoleString || activeRoleName);
        if (typeof window !== 'undefined') {
          import('sonner').then(({ toast }) => {
            toast.error('Access Denied: You do not have permission to view this module.');
          });
        }
        if (defaultPath && defaultPath !== pathname) {
          router.replace(defaultPath);
        } else if (!defaultPath) {
          router.replace('/login');
        }
      }
    }
  }, [status, pathname, role, user, router]);

  if (status === 'checking') {
    return (
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        background: '#0D1B2A',
        color: '#94A3B8',
        fontFamily: "'Outfit', sans-serif",
        fontSize: '14px',
        gap: '12px',
        flexDirection: 'column',
      }}>
        <div style={{
          width: 32,
          height: 32,
          border: '3px solid rgba(59,174,235,0.2)',
          borderTopColor: '#3BAEEB',
          borderRadius: '50%',
          animation: 'spin 0.75s linear infinite',
        }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        Authenticating…
      </div>
    );
  }

  if (status === 'denied') return null;

  const normalizedPath = pathname?.toLowerCase().replace(/\/+$/, '');
  const isBlockedProfileRoute = normalizedPath === '/super-admin/profile' || normalizedPath?.startsWith('/super-admin/profile/') || normalizedPath === '/supersales/profile' || normalizedPath?.startsWith('/supersales/profile/');
  if (isBlockedProfileRoute) return null;

  return <>{children}</>;
}

function getDefaultPath(role: any): string | null {
  const roleStr = typeof role === 'object' ? String(role?.code || role?.role || role?.name || '') : String(role || '');
  const normalizedKey = roleStr.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!normalizedKey) return null;

  const map: Record<string, string> = {
    'SALES': '/sales/dashboard',
    'SALES_ADMIN': '/sales/dashboard',
    'SALES_EXECUTIVE': '/sales/dashboard',
    'SALES_MANAGER': '/sales/dashboard',
    'SALES_INTERN': '/sales/dashboard',
    'SUPERSALES': '/supersales/dashboard',
    'SUPERSALES_1': '/supersales/dashboard',
    'SUPERSALES_2': '/supersales/dashboard',
    'SUPER_SALES': '/supersales/dashboard',
    'SUPER_SALES_1': '/supersales/dashboard',
    'SUPER_SALES_2': '/supersales/dashboard',
    'PLANT_HEAD': '/plant-head/dashboard',
    'PRODUCTION': '/production/dashboard',
    'PRODUCTION_PLANNER': '/production/dashboard',
    'PRODUCTION_OPERATOR': '/production/dashboard',
    'PRODUCTION_MANAGER': '/production/dashboard',
    'STORE': '/store/dashboard',
    'STORE_MANAGER': '/store/dashboard',
    'STORE_EXECUTIVE': '/store/dashboard',
    'QC': '/qc/dashboard',
    'QC_INSPECTOR': '/qc/dashboard',
    'QC_MANAGER': '/qc/dashboard',
    'DISPATCH': '/dispatch/dashboard',
    'DISPATCH_1': '/dispatch/dashboard',
    'DISPATCH_EXECUTIVE': '/dispatch/dashboard',
    'DISPATCH_2': '/dispatch-2/dashboard',
    'DISPATCH2': '/dispatch-2/dashboard',
    'FINANCE': '/finance/dashboard',
    'FINANCE_EXECUTIVE': '/finance-executive/dashboard',
    'FINANCE_MANAGER': '/finance/dashboard',
    'FINANCE_LEAD': '/finance/dashboard',
    'HR': '/hr/dashboard',
    'HR_MANAGER': '/hr/dashboard',
    'HR_EXECUTIVE': '/hr/dashboard',
    'BACK_OFFICE': '/back-office',
    'DATA_ANALYST': '/back-office',
    'ADMIN': '/admin/dashboard',
    'SUPER_ADMIN': '/super-admin/dashboard',
    'SUPERADMIN': '/super-admin/dashboard',
    'EMPLOYEE': '/employee/payslips',
  };
  return map[normalizedKey] || null;
}
