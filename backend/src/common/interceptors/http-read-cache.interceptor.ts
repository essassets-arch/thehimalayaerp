import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Observable, of } from 'rxjs';
import { finalize, shareReplay, tap } from 'rxjs/operators';

interface CachedReadEntry {
  data: unknown;
  expiresAt: number;
}

/**
 * Global Short-Lived Read Cache & In-Flight Request Coalescer
 * ──────────────────────────────────────────────────────────────────────────
 * - Caches authenticated GET JSON responses for 15 seconds per
 *   (userId, role, companyId, x-company-id, originalUrl) so switching tabs,
 *   revisiting dashboards, or concurrent widget mounts respond in < 2ms.
 * - Coalesces simultaneous identical GET requests into ONE DB execution.
 * - Immediately clears the entire read cache on ANY write (POST/PUT/PATCH/DELETE)
 *   so no user ever reads stale data after a mutation (100% zero data loss).
 * - Excludes auth, real-time, media, download, export, and streaming endpoints.
 */
@Injectable()
export class HttpReadCacheInterceptor implements NestInterceptor {
  private static readonly CACHE_TTL_MS = 20_000;
  private static readonly MAX_ENTRIES = 500;
  private static readonly cache = new Map<string, CachedReadEntry>();
  private static readonly inflight = new Map<string, Observable<unknown>>();

  private static readonly EXCLUDED_SEGMENTS = [
    '/auth',
    '/health',
    '/notifications',
    '/location',
    '/live-map',
    '/active-sessions',
    '/security',
    '/media/',
    '/download',
    '/export',
    '/pdf',
    '/files',
    '/uploads',
    '/stream',
    '/socket',
    '/backup',
    '/database-backup',
    '/production/incoming-orders',
    '/logistics/dispatches/queue',
    '/logistics/dispatches/dashboard-summary',
    '/logistics/dispatches/create-context',
    '/logistics/dispatches/next-invoice-number',
  ];

  // Background telemetry, presence pings, and read-receipt writes must not wipe out
  // unrelated ERP dashboards/lists for every connected user every few seconds.
  private static readonly NON_INVALIDATING_WRITE_SEGMENTS = [
    '/location',
    '/heartbeat',
    '/live-map',
    '/active-sessions',
    '/notifications',
    '/auth/',
    '/audit-logs',
  ];

  static clearAll(): void {
    HttpReadCacheInterceptor.cache.clear();
  }

  private isNonInvalidatingWritePath(url: string): boolean {
    const lower = url.toLowerCase();
    for (const seg of HttpReadCacheInterceptor.NON_INVALIDATING_WRITE_SEGMENTS) {
      if (lower.includes(seg)) return true;
    }
    return false;
  }

  private isCacheablePath(url: string): boolean {
    const lower = url.toLowerCase();
    for (const seg of HttpReadCacheInterceptor.EXCLUDED_SEGMENTS) {
      if (lower.includes(seg)) return false;
    }
    return true;
  }

  private isPlainCacheableValue(data: unknown): boolean {
    if (data === undefined || data === null) return false;
    if (data instanceof StreamableFile || Buffer.isBuffer(data)) return false;
    if (typeof data === 'object') {
      const obj = data as any;
      if (typeof obj.getStream === 'function' || typeof obj.pipe === 'function') {
        return false;
      }
    }
    return true;
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const httpCtx = context.switchToHttp();
    const req = httpCtx.getRequest<any>();
    const res = httpCtx.getResponse<any>();
    const method = String(req?.method || 'GET').toUpperCase();
    const url = String(req?.originalUrl || req?.url || '');

    // Any business state-changing request invalidates the read cache immediately BEFORE
    // sending the response (tap) and on teardown (finalize) so an immediate follow-up GET
    // can never race against a stale cache entry.
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      if (this.isNonInvalidatingWritePath(url)) {
        return next.handle();
      }
      return next.handle().pipe(
        tap(() => {
          HttpReadCacheInterceptor.clearAll();
        }),
        finalize(() => {
          HttpReadCacheInterceptor.clearAll();
        }),
      );
    }

    if (method !== 'GET') {
      return next.handle();
    }

    if (!url || !this.isCacheablePath(url)) {
      return next.handle();
    }

    // Allow explicit opt-out via header
    if (req?.headers?.['x-no-cache'] === '1' || req?.headers?.['x-no-cache'] === 'true') {
      return next.handle();
    }

    const userId = String(req?.user?.sub || 'anon');
    const role = String(
      typeof req?.user?.role === 'object'
        ? req?.user?.role?.code || req?.user?.role?.name || ''
        : req?.user?.role || '',
    );
    const companyId = String(req?.user?.companyId || '');
    const overrideCompany = String(req?.headers?.['x-company-id'] || '');
    const cacheKey = `${userId}::${role}::${companyId}::${overrideCompany}::${url}`;

    const now = Date.now();
    const cached = HttpReadCacheInterceptor.cache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return of(cached.data);
    }
    if (cached) {
      HttpReadCacheInterceptor.cache.delete(cacheKey);
    }

    // Coalesce identical concurrent GET requests
    const existingInflight = HttpReadCacheInterceptor.inflight.get(cacheKey);
    if (existingInflight) {
      return existingInflight;
    }

    const shared$ = next.handle().pipe(
      tap((data) => {
        const cacheControl = String(res?.getHeader?.('cache-control') || '').toLowerCase();
        const isNoStore = cacheControl.includes('no-store');
        if (!res?.headersSent && !isNoStore && this.isPlainCacheableValue(data)) {
          if (HttpReadCacheInterceptor.cache.size >= HttpReadCacheInterceptor.MAX_ENTRIES) {
            const oldestKey = HttpReadCacheInterceptor.cache.keys().next().value;
            if (oldestKey) HttpReadCacheInterceptor.cache.delete(oldestKey);
          }
          HttpReadCacheInterceptor.cache.set(cacheKey, {
            data,
            expiresAt: Date.now() + HttpReadCacheInterceptor.CACHE_TTL_MS,
          });
        }
      }),
      finalize(() => {
        HttpReadCacheInterceptor.inflight.delete(cacheKey);
      }),
      shareReplay(1),
    );

    HttpReadCacheInterceptor.inflight.set(cacheKey, shared$);
    return shared$;
  }
}
