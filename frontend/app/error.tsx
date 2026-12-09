'use client';

import React, { useEffect, useState } from 'react';

function isStaleChunkError(error: Error | null | undefined): boolean {
  const msg = String(error?.message || '').toLowerCase();
  const name = String(error?.name || '').toLowerCase();
  return (
    name.includes('chunkloaderror') ||
    msg.includes('loading chunk') ||
    msg.includes('chunkloaderror') ||
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('css_chunk_load_failed') ||
    msg.includes('dynamically imported module')
  );
}

export default function GlobalRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    console.error('App-level client error caught:', error);

    // After a live deployment, stale open tabs can hit a Next.js chunk mismatch.
    // Auto-reload ONCE (with a 15s cooldown guard) while preserving the saved 30-day login.
    if (typeof window !== 'undefined' && isStaleChunkError(error)) {
      try {
        const lastReload = Number(sessionStorage.getItem('__himalaya_chunk_reload_at') || '0');
        if (Date.now() - lastReload > 15_000) {
          sessionStorage.setItem('__himalaya_chunk_reload_at', String(Date.now()));
          setReloading(true);
          window.location.reload();
        }
      } catch {
        setReloading(true);
        window.location.reload();
      }
    }
  }, [error]);

  const handleReloadPage = () => {
    if (typeof window !== 'undefined') {
      setReloading(true);
      window.location.reload();
    } else {
      reset();
    }
  };

  const handleGoHome = () => {
    // Preserve the user's saved 30-day login — NEVER clear tokens or force sign-out on a UI error!
    if (typeof window !== 'undefined') {
      window.location.href = '/';
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#EFF6FF',
        fontFamily: "'Outfit', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        padding: '24px',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '440px',
          background: '#FFFFFF',
          borderRadius: '16px',
          padding: '32px 28px',
          boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.08), 0 8px 10px -6px rgba(0, 0, 0, 0.04)',
          border: '1px solid #E2E8F0',
          textAlign: 'center',
        }}
      >
        <div
          style={{
            width: '48px',
            height: '48px',
            borderRadius: '50%',
            background: reloading ? '#EFF6FF' : '#FEF2F2',
            color: reloading ? '#2563EB' : '#DC2626',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 16px auto',
            fontSize: '22px',
          }}
        >
          {reloading ? '🔄' : '⚠️'}
        </div>

        <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#1E293B', marginBottom: '8px' }}>
          {reloading ? 'Updating to Latest Version…' : 'Page Reload Needed'}
        </h2>

        <p style={{ fontSize: '13.5px', color: '#64748B', lineHeight: 1.5, marginBottom: '24px' }}>
          {reloading
            ? 'Loading the latest update for this page. Your login remains active.'
            : 'This page encountered a temporary interruption (often after a live update). Reload to continue — your login is saved.'}
        </p>

        {!reloading && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <button
              type="button"
              onClick={handleReloadPage}
              style={{
                width: '100%',
                height: '44px',
                background: '#2563EB',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '10px',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'background 0.2s',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = '#1D4ED8')}
              onMouseLeave={(e) => (e.currentTarget.style.background = '#2563EB')}
            >
              Reload Page
            </button>

            <button
              type="button"
              onClick={handleGoHome}
              style={{
                width: '100%',
                height: '44px',
                background: '#F1F5F9',
                color: '#334155',
                border: '1px solid #CBD5E1',
                borderRadius: '10px',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'background 0.2s',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = '#E2E8F0')}
              onMouseLeave={(e) => (e.currentTarget.style.background = '#F1F5F9')}
            >
              Go to Dashboard
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
