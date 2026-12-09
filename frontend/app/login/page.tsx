'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import { loadPersistentSession, probeServerSessionWithRetry, savePersistentSession } from '@/lib/persistentSession';
import { KeyRound, Mail, ShieldCheck, Eye, EyeOff, Lock } from 'lucide-react';

function extractRoleString(rawRole: any): string {
  if (!rawRole) return '';
  if (typeof rawRole === 'string') return rawRole.trim();
  if (typeof rawRole === 'object') {
    return String(rawRole.code || rawRole.role || rawRole.name || '').trim();
  }
  return String(rawRole).trim();
}

function isJwtExpired(token: string | null | undefined): boolean {
  if (!token || typeof token !== 'string') return true;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64));
    if (typeof payload?.exp === 'number') {
      return payload.exp * 1000 <= Date.now() + 5000;
    }
    return false;
  } catch {
    return false;
  }
}

function getDefaultPath(role: any): string | null {
  const roleStr = extractRoleString(role);
  const normalizedKey = roleStr.toUpperCase().replace(/[\s-]+/g, '_');
  if (!normalizedKey) return null;

  const map: Record<string, string> = {
    'SALES': '/sales/dashboard',
    'SALES_ADMIN': '/sales/dashboard',
    'SALES_EXECUTIVE': '/sales/dashboard',
    'SALES_MANAGER': '/sales/dashboard',
    'SALES_INTERN': '/sales/dashboard',
    'SUPER_SALES': '/supersales/dashboard',
    'SUPERSALES': '/supersales/dashboard',
    'SUPERSALES_1': '/supersales/dashboard',
    'SUPERSALES_2': '/supersales/dashboard',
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

/** Map backend role codes to friendly display strings */
function toFriendlyRole(code: any, email?: string): string {
  const normalizedCode = extractRoleString(code).toUpperCase().replace(/[\s-]+/g, '_');
  const acronymRoles: Record<string, string> = {
    HR: 'HR',
    HR_MANAGER: 'HR',
    HR_EXECUTIVE: 'HR',
    QC: 'QC',
    QC_INSPECTOR: 'QC Inspector',
    QC_MANAGER: 'QC',
    SUPER_SALES: 'SuperSales',
    SUPERSALES: 'SuperSales',
    SUPERSALES_1: 'SuperSales',
    SUPERSALES_2: 'SuperSales',
    SUPER_SALES_1: 'SuperSales',
    SUPER_SALES_2: 'SuperSales',
    SALES_EXECUTIVE: 'Sales Executive',
    SALES_MANAGER: 'Sales Manager',
    SALES_ADMIN: 'Sales Admin',
    DISPATCH_EXECUTIVE: 'Dispatch 1',
    DISPATCH_1: 'Dispatch 1',
    DISPATCH_2: 'Dispatch 2',
    DISPATCH2: 'Dispatch 2',
    FINANCE_EXECUTIVE: 'Finance Executive',
    FINANCE_MANAGER: 'Finance Manager',
    FINANCE_LEAD: 'Finance Lead',
    BACK_OFFICE: 'Back Office',
    DATA_ANALYST: 'Back Office',
    PRODUCTION_PLANNER: 'Production Planner',
    PRODUCTION_OPERATOR: 'Production Operator',
    PRODUCTION_MANAGER: 'Production Manager',
    PLANT_HEAD: 'Plant Head',
    STORE_MANAGER: 'Store Manager',
    STORE_EXECUTIVE: 'Store',
    SUPER_ADMIN: 'Super Admin',
    ADMIN: 'Admin',
  };

  return acronymRoles[normalizedCode] || normalizedCode
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function LoginPage() {
  const { login, isAuthenticated, user, role, accessToken } = useAuthStore();
  const router = useRouter();

  const [checkingSession, setCheckingSession] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sessionRevokedNotice, setSessionRevokedNotice] = useState<string>('');

  // Show notice when redirected from an admin-terminated session
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const reason = params.get('reason');
    const customMsg = params.get('msg');
    if (reason === 'session_revoked') {
      setSessionRevokedNotice(
        customMsg || 'Your session was terminated by an administrator. Please sign in again.',
      );
    } else if (reason === 'session_expired') {
      setSessionRevokedNotice('Your session has expired. Please sign in again to continue.');
    }
  }, []);

  // If already logged in (or 30-day refresh cookie is still valid), automatically navigate to the user's dashboard
  useEffect(() => {
    let cancelled = false;

    async function restoreOrStay() {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const reason = params.get('reason');
        // Only skip auto-restore when explicitly logged out by user or revoked by admin.
        // If someone landed here from an old ?reason=session_expired link, still try recovering a valid 30d session first.
        if (reason === 'logged_out' || reason === 'session_revoked') {
          try {
            useAuthStore.getState().logout?.();
            localStorage.removeItem('token');
            localStorage.removeItem('himalaya_token');
            localStorage.removeItem('erpUser');
            localStorage.removeItem('auth-storage');
            sessionStorage.clear();
          } catch {}
          if (!cancelled) setCheckingSession(false);
          return;
        }
      }

      // Recover saved 30-day session from localStorage, cookies, IndexedDB, or Cache Storage (survives Android APK kills)
      const persisted = await loadPersistentSession();
      const effectiveToken = accessToken || persisted?.accessToken || null;
      const effectiveUser = user || persisted?.user || null;
      const savedRefresh = persisted?.refreshToken || null;

      const fastRawRoleCode = extractRoleString(effectiveUser?.roleCode || effectiveUser?.role || role || persisted?.role || '');
      const fastFriendlyRole = toFriendlyRole(fastRawRoleCode, effectiveUser?.email);
      const fastTargetPath = getDefaultPath(fastRawRoleCode || fastFriendlyRole);

      if (effectiveToken && !effectiveToken.startsWith('demo-token-') && !isJwtExpired(effectiveToken) && effectiveUser && fastTargetPath) {
        if (!accessToken || !user) {
          login(
            fastFriendlyRole,
            { ...effectiveUser, role: fastFriendlyRole, roleCode: fastRawRoleCode },
            effectiveToken,
            savedRefresh,
          );
        }
        if (!cancelled) router.replace(fastTargetPath);
        return;
      }

      // Non-throwing 30-day session restore check via GET /auth/session with retry on Android Doze network wake-up
      const probe = await probeServerSessionWithRetry({
        accessToken: effectiveToken,
        refreshToken: savedRefresh,
        retries: 2,
      });

      if (cancelled) return;

      if (probe.status === 'authenticated' && probe.accessToken) {
        const restoredUser = probe.user || effectiveUser;
        if (restoredUser) {
          const rawRoleCode = extractRoleString(restoredUser.roleCode || restoredUser.role || persisted?.role);
          const friendlyRole = toFriendlyRole(rawRoleCode, restoredUser.email);
          const restoredTargetPath = getDefaultPath(rawRoleCode || friendlyRole);
          if (restoredTargetPath) {
            login(
              friendlyRole,
              { ...restoredUser, role: friendlyRole, roleCode: rawRoleCode },
              probe.accessToken,
              probe.refreshToken || savedRefresh,
            );
            router.replace(restoredTargetPath);
            return;
          }
        }
      }

      if (!cancelled) setCheckingSession(false);
    }

    restoreOrStay();
    return () => { cancelled = true; };
  }, [isAuthenticated, accessToken, user, role, router, login]);

  const executeLogin = async (loginEmail: string, loginPass: string) => {
    setLoading(true);
    setError('');

    try {
      const cleanEmail = (loginEmail || '').trim();
      const res = await fetch('/api/backend/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: cleanEmail, identifier: cleanEmail, password: loginPass }),
      });

      const json = await res.json().catch(() => null);

      if (!res.ok) {
        if (res.status === 504 || res.status === 503) {
          throw new Error('Backend service is unavailable. Please try again shortly.');
        }

        const errObj = json?.error && typeof json.error === 'object' ? json.error : json || {};
        const serverMessage =
          (typeof errObj.message === 'string' && errObj.message) ||
          (typeof json?.message === 'string' && json.message) ||
          'Invalid email or password. Please try again.';
        throw new Error(serverMessage);
      }

      const data = json?.data || json || {};
      const receivedToken = data.accessToken;
      const receivedUser = data.user;
      if (!receivedToken || !receivedUser) {
        throw new Error('Unexpected response from server. Missing access token.');
      }

      const rawRoleCode = extractRoleString(receivedUser.role);
      const friendlyRole = toFriendlyRole(rawRoleCode, receivedUser.email);
      const redirectPath = getDefaultPath(rawRoleCode || friendlyRole);
      if (!redirectPath) {
        throw new Error('Your account role is not configured for a dashboard. Please contact an administrator.');
      }

      const normalizedUser = { ...receivedUser, role: friendlyRole, roleCode: rawRoleCode };
      login(
        friendlyRole,
        normalizedUser,
        receivedToken,
        data.refreshToken || null,
      );

      // Await IndexedDB + Cache Storage disk commit BEFORE hard navigation
      // so Android Flutter InAppWebView never aborts the SQLite write on page unload.
      await savePersistentSession({
        accessToken: receivedToken,
        refreshToken: data.refreshToken || null,
        user: normalizedUser,
        role: friendlyRole,
      });

      window.location.href = redirectPath;
    } catch (err: any) {
      setError(err.message || 'Login failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError('Please fill in both email and password fields.');
      return;
    }
    await executeLogin(cleanEmail, password);
  };

  if (checkingSession) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#EFF6FF',
        fontFamily: "'Outfit', sans-serif",
        gap: '12px'
      }}>
        <div style={{
          width: 36,
          height: 36,
          border: '3px solid #3B82F6',
          borderTopColor: 'transparent',
          borderRadius: '50%',
          animation: 'spin 0.75s linear infinite',
        }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        <span style={{ color: '#1E293B', fontWeight: 600, fontSize: '14px' }}>Checking session…</span>
      </div>
    );
  }

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800;900&display=swap');

        * { box-sizing: border-box; margin: 0; padding: 0; }

        html, body {
          width: 100%;
          min-height: 100%;
          overflow-x: hidden;
          background: #EFF6FF;
        }

        .login-root {
          min-height: 100vh;
          min-height: 100dvh;
          width: 100%;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          background: linear-gradient(145deg, #EFF6FF 0%, #F0F9FF 40%, #E0F2FE 70%, #EEF2FF 100%);
          padding: 24px 16px;
          font-family: 'Outfit', sans-serif;
          position: relative;
          overflow-y: auto;
          overflow-x: hidden;
          -webkit-overflow-scrolling: touch;
          box-sizing: border-box;
        }

        .login-root::before {
          content: '';
          position: fixed;
          top: -120px;
          right: -120px;
          width: 450px;
          height: 450px;
          background: radial-gradient(circle, rgba(59,174,235,0.14) 0%, transparent 70%);
          border-radius: 50%;
          pointer-events: none;
          z-index: 0;
        }
        .login-root::after {
          content: '';
          position: fixed;
          bottom: -100px;
          left: -100px;
          width: 400px;
          height: 400px;
          background: radial-gradient(circle, rgba(99,102,241,0.12) 0%, transparent 70%);
          border-radius: 50%;
          pointer-events: none;
          z-index: 0;
        }

        .login-main-container {
          width: 100%;
          max-width: 420px;
          display: flex;
          flex-direction: column;
          align-items: center;
          position: relative;
          z-index: 1;
          margin: auto 0;
          box-sizing: border-box;
        }

        .login-card {
          width: 100%;
          background: #ffffff;
          border-radius: 20px;
          padding: 32px 28px;
          box-shadow:
            0 4px 6px rgba(0,0,0,0.02),
            0 12px 30px rgba(47,67,117,0.08),
            0 24px 48px rgba(47,67,117,0.05);
          border: 1px solid rgba(226,232,240,0.9);
          display: flex;
          flex-direction: column;
          gap: 20px;
          box-sizing: border-box;
        }

        .brand-wrapper {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 10px;
          text-align: center;
          width: 100%;
        }

        .logo-box {
          padding: 10px 22px;
          border-radius: 14px;
          background: linear-gradient(135deg, #EFF6FF 0%, #F0F9FF 100%);
          border: 1.5px solid #DBEAFE;
          box-shadow: 0 2px 6px rgba(47,67,117,0.04);
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .portal-title {
          font-size: 14px;
          font-weight: 600;
          color: #64748B;
          margin-top: 2px;
        }

        .login-divider {
          height: 1px;
          background: linear-gradient(90deg, transparent 0%, #E2E8F0 50%, transparent 100%);
        }

        .login-form {
          width: 100%;
          display: flex;
          flex-direction: column;
          gap: 16px;
          box-sizing: border-box;
        }

        .form-group {
          width: 100%;
          display: flex;
          flex-direction: column;
          gap: 6px;
          box-sizing: border-box;
        }

        .login-label {
          display: block;
          margin-bottom: 2px;
          font-size: 12px;
          font-weight: 700;
          line-height: 1.4;
          color: #334155;
          text-transform: uppercase;
          letter-spacing: 0.04em;
        }

        .login-input-wrap {
          position: relative;
          display: flex;
          align-items: center;
          width: 100%;
          box-sizing: border-box;
        }

        .login-input-wrap input,
        .login-card input[type="email"],
        .login-card input[type="password"],
        .login-card input[type="text"],
        #login-email,
        #login-password,
        .login-input {
          width: 100% !important;
          height: 50px !important;
          min-height: 50px !important;
          box-sizing: border-box !important;
          border: 1.5px solid #d5dfef !important;
          border-radius: 11px !important;
          background: #eaf1fc !important;
          padding: 0 18px 0 54px !important;
          padding-left: 54px !important;
          padding-right: 18px !important;
          font-size: 14.5px !important;
          font-weight: 500 !important;
          font-family: 'Outfit', sans-serif !important;
          color: #101828 !important;
          outline: none !important;
          transition:
            border-color 0.2s ease,
            box-shadow 0.2s ease,
            background 0.2s ease !important;
          box-shadow: 0 1px 2px rgba(0,0,0,0.02) !important;
        }

        .login-input::placeholder {
          color: #8294ad !important;
          font-weight: 400 !important;
        }

        .login-input:hover {
          border-color: #7b9ed8 !important;
          background: #f5f8fd !important;
        }

        .login-input:focus {
          border-color: #2563EB !important;
          background: #ffffff !important;
          box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14) !important;
        }

        .login-input-wrap input.login-input-pass,
        .login-card input[type="password"],
        #login-password,
        .login-input-pass {
          padding: 0 54px 0 54px !important;
          padding-left: 54px !important;
          padding-right: 54px !important;
        }

        .login-icon {
          position: absolute !important;
          left: 17px !important;
          top: 50% !important;
          transform: translateY(-50%) !important;
          width: 18px !important;
          height: 18px !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          color: #8294ad !important;
          pointer-events: none !important;
          z-index: 3 !important;
          transition: color 0.2s ease !important;
        }

        .login-input-wrap:focus-within .login-icon {
          color: #2563EB !important;
        }

        .pass-toggle {
          position: absolute !important;
          right: 14px !important;
          top: 50% !important;
          transform: translateY(-50%) !important;
          width: 28px !important;
          height: 28px !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          border: 0 !important;
          background: transparent !important;
          color: #8294ad !important;
          cursor: pointer !important;
          border-radius: 8px !important;
          padding: 0 !important;
          z-index: 4 !important;
          transition: all 0.2s ease !important;
        }

        .pass-toggle:hover {
          color: #101828 !important;
          background: rgba(0, 0, 0, 0.06) !important;
        }

        .pass-toggle svg {
          width: 18px !important;
          height: 18px !important;
          flex-shrink: 0 !important;
        }

        .login-btn {
          width: 100%;
          height: 48px;
          margin-top: 6px;
          padding: 12px;
          background: linear-gradient(135deg, #1E3A8A 0%, #2563EB 50%, #3BAEEB 100%);
          color: #fff;
          border: none;
          border-radius: 12px;
          font-weight: 800;
          font-size: 15px;
          font-family: 'Outfit', sans-serif;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          box-shadow: 0 4px 16px rgba(37,99,235,0.25);
          transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .login-btn:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 8px 22px rgba(37,99,235,0.35);
          filter: brightness(1.03);
        }
        .login-btn:active:not(:disabled) { transform: translateY(0); }
        .login-btn:disabled { opacity: 0.65; cursor: not-allowed; }

        .login-error {
          background: #FFF5F5;
          border: 1.5px solid #FECACA;
          border-radius: 10px;
          padding: 10px 14px;
          color: #DC2626;
          font-size: 12.5px;
          font-weight: 500;
          text-align: center;
          line-height: 1.4;
        }

        @media (max-width: 480px) {
          .login-root {
            padding: 16px 12px;
          }
          .login-card {
            padding: 24px 18px;
            border-radius: 16px;
          }
          .logo-box {
            padding: 8px 16px;
          }
          .portal-title {
            font-size: 12.5px;
          }
          .login-input {
            height: 48px !important;
            min-height: 48px !important;
            padding-left: 52px !important;
            font-size: 14px !important;
          }
          .login-input-pass {
            padding-left: 52px !important;
            padding-right: 52px !important;
          }
        }
      `}</style>

      <div className="login-root">
        <div className="login-main-container">

          {/* ── Main Credentials Card ─────────────────────────────── */}
          <div className="login-card">

            {/* Brand Logo & Subtitle */}
            <div className="brand-wrapper">
              <div className="logo-box">
                <Image
                  src="/himalaya-logo-trimmed.png"
                  alt="Himalaya"
                  width={240}
                  height={80}
                  style={{ width: '135px', height: 'auto', objectFit: 'contain' }}
                  priority
                />
              </div>
              <p className="portal-title">Enterprise Resource Planning Portal</p>
            </div>

            <div className="login-divider" />

            {/* Error Banner */}
            {error && <div className="login-error">{error}</div>}

            {/* Session Revoked / Expired Banner */}
            {sessionRevokedNotice && !error && (
              <div
                style={{
                  background: '#fffbeb',
                  border: '1px solid #fcd34d',
                  color: '#92400e',
                  borderRadius: '10px',
                  padding: '10px 12px',
                  marginBottom: '12px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  lineHeight: 1.45,
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '8px',
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: '1px' }}>
                  <rect width="18" height="11" x="3" y="11" rx="2" ry="2"/>
                  <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
                </svg>
                <span>{sessionRevokedNotice}</span>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleLoginSubmit} className="login-form">

              {/* Email / Username / Employee Code */}
              <div className="form-group">
                <label htmlFor="login-email" className="login-label">Email, Username, or Employee Code</label>
                <div className="login-input-wrap">
                  <span className="login-icon" style={{ left: '17px' }}>
                    <Mail size={18} />
                  </span>
                  <input
                    type="text"
                    id="login-email"
                    data-testid="login-email"
                    className="login-input"
                    placeholder="e.g. user@thehimalaya.cloud or username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={loading}
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    style={{
                      paddingLeft: '54px',
                      paddingRight: '18px',
                    }}
                  />
                </div>
              </div>

              {/* Password */}
              <div className="form-group">
                <label htmlFor="login-password" className="login-label">Password</label>
                <div className="login-input-wrap">
                  <span className="login-icon" style={{ left: '17px' }}>
                    <KeyRound size={18} />
                  </span>
                  <input
                    type={showPass ? 'text' : 'password'}
                    id="login-password"
                    data-testid="login-password"
                    className="login-input login-input-pass"
                    placeholder="Enter password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={loading}
                    autoComplete="current-password"
                    required
                    style={{
                      paddingLeft: '54px',
                      paddingRight: '54px',
                    }}
                  />
                  <button
                    type="button"
                    className="pass-toggle"
                    onClick={() => setShowPass(p => !p)}
                    tabIndex={-1}
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    style={{ right: '14px' }}
                  >
                    {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                id="login-submit"
                data-testid="login-submit"
                disabled={loading}
                className="login-btn"
              >
                <ShieldCheck size={18} />
                {loading ? 'Authenticating…' : 'Sign In'}
              </button>
            </form>

            <div style={{ textAlign: 'center', fontSize: '11px', color: '#94A3B8', marginTop: '2px' }}>
              🔒 Protected by Himalayan Role-Based Access Control
            </div>
          </div>

        </div>
      </div>
    </>
  );
}
