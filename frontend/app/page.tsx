'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import { loadPersistentSession, probeServerSessionWithRetry } from '@/lib/persistentSession';

function getDefaultPath(role: any): string {
  const roleStr = typeof role === 'object' ? String(role?.code || role?.role || role?.name || '') : String(role || '');
  const normalizedKey = roleStr.trim().toUpperCase().replace(/[\s-]+/g, '_');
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
    'EMPLOYEE': '/employee/payslips',
  };
  return map[normalizedKey] || '/sales/dashboard';
}

export default function Home() {
  const router = useRouter();
  const { isAuthenticated, user, role, accessToken, login } = useAuthStore();

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      const persisted = await loadPersistentSession();
      const effectiveToken = accessToken || persisted?.accessToken || null;
      const effectiveUser = user || persisted?.user || null;
      const effectiveRefresh = persisted?.refreshToken || null;

      if (
        effectiveToken &&
        !effectiveToken.startsWith('demo-token-') &&
        (isAuthenticated || effectiveUser)
      ) {
        if (!accessToken || !user) {
          const targetRole = String(effectiveUser?.roleCode || effectiveUser?.role || role || persisted?.role || '');
          login(targetRole, effectiveUser || { role: targetRole }, effectiveToken, effectiveRefresh);
        }
        const targetRole = effectiveUser?.roleCode || effectiveUser?.role || role || persisted?.role || '';
        if (!cancelled) router.replace(getDefaultPath(targetRole));
        return;
      }

      // Recover 30-day session from httpOnly cookie or IndexedDB refresh token (handles Android APK WebView restart)
      const probe = await probeServerSessionWithRetry({
        accessToken: effectiveToken,
        refreshToken: effectiveRefresh,
      });

      if (cancelled) return;

      if (probe.status === 'authenticated' && probe.accessToken) {
        const restoredUser = probe.user || effectiveUser || {};
        const rawRole = typeof restoredUser.role === 'object'
          ? (restoredUser.role?.code || restoredUser.role?.name || '')
          : String(restoredUser.roleCode || restoredUser.role || role || persisted?.role || '');
        login(rawRole, { ...restoredUser, roleCode: rawRole }, probe.accessToken, probe.refreshToken);
        router.replace(getDefaultPath(rawRole));
        return;
      }

      router.replace('/login');
    }

    bootstrap();
    return () => { cancelled = true; };
  }, [isAuthenticated, accessToken, user, role, router, login]);

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#EFF6FF',
        fontFamily: "'Outfit', sans-serif",
        gap: '12px',
      }}
    >
      <div
        style={{
          width: 36,
          height: 36,
          border: '3px solid #3B82F6',
          borderTopColor: 'transparent',
          borderRadius: '50%',
          animation: 'spin 0.75s linear infinite',
        }}
      />
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      <span style={{ color: '#1E293B', fontWeight: 600, fontSize: '14px' }}>
        Loading Himalaya Cloud…
      </span>
    </div>
  );
}
