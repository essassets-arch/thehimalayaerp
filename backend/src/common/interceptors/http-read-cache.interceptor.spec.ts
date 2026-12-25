import { of } from 'rxjs';
import { lastValueFrom } from 'rxjs';
import { HttpReadCacheInterceptor } from './http-read-cache.interceptor';

function makeContext(method: string, url: string, userId = 'u1') {
  return {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => ({
        method,
        originalUrl: url,
        url,
        headers: {},
        user: { sub: userId, role: 'SUPER_ADMIN', companyId: 'comp-1' },
      }),
      getResponse: () => ({ headersSent: false }),
    }),
  } as any;
}

describe('HttpReadCacheInterceptor', () => {
  beforeEach(() => {
    HttpReadCacheInterceptor.clearAll();
  });

  it('caches GET responses and does not wipe cache on telemetry/heartbeat writes', async () => {
    const interceptor = new HttpReadCacheInterceptor();
    let getCalls = 0;

    const first = await lastValueFrom(
      interceptor.intercept(makeContext('GET', '/api/v1/super-admin/dashboard-stats'), {
        handle: () => {
          getCalls += 1;
          return of({ ok: true, count: getCalls });
        },
      }),
    );
    expect(first).toEqual({ ok: true, count: 1 });

    // Background heartbeat / location ping must NOT clear cached GET reads
    await lastValueFrom(
      interceptor.intercept(makeContext('POST', '/api/v1/location/heartbeat'), {
        handle: () => of({ ok: true }),
      }),
    );
    await lastValueFrom(
      interceptor.intercept(makeContext('POST', '/api/v1/location/location-update'), {
        handle: () => of({ ok: true }),
      }),
    );
    await lastValueFrom(
      interceptor.intercept(makeContext('POST', '/api/v1/notifications/read-all'), {
        handle: () => of({ ok: true }),
      }),
    );

    const second = await lastValueFrom(
      interceptor.intercept(makeContext('GET', '/api/v1/super-admin/dashboard-stats'), {
        handle: () => {
          getCalls += 1;
          return of({ ok: true, count: getCalls });
        },
      }),
    );
    expect(getCalls).toBe(1);
    expect(second).toEqual({ ok: true, count: 1 });
  });

  it('invalidates cached GET responses immediately after business mutations', async () => {
    const interceptor = new HttpReadCacheInterceptor();
    let getCalls = 0;

    await lastValueFrom(
      interceptor.intercept(makeContext('GET', '/api/v1/sales/orders'), {
        handle: () => {
          getCalls += 1;
          return of({ items: [getCalls] });
        },
      }),
    );

    await lastValueFrom(
      interceptor.intercept(makeContext('POST', '/api/v1/sales/orders'), {
        handle: () => of({ id: 'ord-2' }),
      }),
    );

    const refreshed = await lastValueFrom(
      interceptor.intercept(makeContext('GET', '/api/v1/sales/orders'), {
        handle: () => {
          getCalls += 1;
          return of({ items: [getCalls] });
        },
      }),
    );
    expect(getCalls).toBe(2);
    expect(refreshed).toEqual({ items: [2] });
  });

  it('never caches /production/incoming-orders or Cache-Control: no-store responses', async () => {
    const interceptor = new HttpReadCacheInterceptor();
    let incomingCalls = 0;

    await lastValueFrom(
      interceptor.intercept(makeContext('GET', '/api/v1/production/incoming-orders'), {
        handle: () => {
          incomingCalls += 1;
          return of({ pending: [incomingCalls] });
        },
      }),
    );
    const secondIncoming = await lastValueFrom(
      interceptor.intercept(makeContext('GET', '/api/v1/production/incoming-orders'), {
        handle: () => {
          incomingCalls += 1;
          return of({ pending: [incomingCalls] });
        },
      }),
    );
    expect(incomingCalls).toBe(2);
    expect(secondIncoming).toEqual({ pending: [2] });

    let noStoreCalls = 0;
    const makeNoStoreContext = () =>
      ({
        getType: () => 'http',
        switchToHttp: () => ({
          getRequest: () => ({
            method: 'GET',
            originalUrl: '/api/v1/production/dashboard',
            url: '/api/v1/production/dashboard',
            headers: {},
            user: { sub: 'u1', role: 'PRODUCTION_PLANNER', companyId: 'comp-1' },
          }),
          getResponse: () => ({
            headersSent: false,
            getHeader: (name: string) =>
              name.toLowerCase() === 'cache-control' ? 'no-store, no-cache' : undefined,
          }),
        }),
      }) as any;

    await lastValueFrom(
      interceptor.intercept(makeNoStoreContext(), {
        handle: () => {
          noStoreCalls += 1;
          return of({ fresh: noStoreCalls });
        },
      }),
    );
    const secondNoStore = await lastValueFrom(
      interceptor.intercept(makeNoStoreContext(), {
        handle: () => {
          noStoreCalls += 1;
          return of({ fresh: noStoreCalls });
        },
      }),
    );
    expect(noStoreCalls).toBe(2);
    expect(secondNoStore).toEqual({ fresh: 2 });
  });
});
