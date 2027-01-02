import '@angular/compiler';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DOCUMENT, PLATFORM_ID } from '@angular/core';
import {
  HttpClient,
  HttpContext,
  HttpErrorResponse,
  HttpHeaders,
  HttpRequest,
  type HttpEvent,
  type HttpHandlerFn,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BehaviorSubject, Subject, firstValueFrom, of, throwError } from 'rxjs';
import { BYPASS_TOKEN_REFRESH, withTokenRefresh } from './token-refresh.interceptor';

describe('withTokenRefresh', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('attaches bearer token from sync, Promise, and Observable getters', async () => {
    const tokenSubject = new BehaviorSubject<string | null>('obs-token-3');
    const nextHandler = vi.fn<HttpHandlerFn>().mockReturnValue(of({} as HttpEvent<unknown>));
    const req = new HttpRequest('GET', '/api/profile');

    await firstValueFrom(
      TestBed.runInInjectionContext(() =>
        withTokenRefresh({
          getToken: () => 'sync-token-1',
          refreshToken: () => 'refreshed',
        })(req, nextHandler),
      ),
    );
    await firstValueFrom(
      TestBed.runInInjectionContext(() =>
        withTokenRefresh({
          getToken: async () => 'promise-token-2',
          refreshToken: () => 'refreshed',
        })(req, nextHandler),
      ),
    );
    await firstValueFrom(
      TestBed.runInInjectionContext(() =>
        withTokenRefresh({
          getToken: () => tokenSubject.asObservable(),
          refreshToken: () => 'refreshed',
        })(req, nextHandler),
      ),
    );

    expect(nextHandler).toHaveBeenCalledTimes(3);
    expect(nextHandler.mock.calls[0][0].headers.get('Authorization')).toBe('Bearer sync-token-1');
    expect(nextHandler.mock.calls[1][0].headers.get('Authorization')).toBe(
      'Bearer promise-token-2',
    );
    expect(nextHandler.mock.calls[2][0].headers.get('Authorization')).toBe('Bearer obs-token-3');
  });

  it('coalesces concurrent 401 responses into a single refresh call and replays each request once', async () => {
    let currentToken = 'expired-token';
    const refreshSubject = new Subject<string>();
    const refreshToken = vi.fn(() => refreshSubject.asObservable());

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(
          withInterceptors([
            withTokenRefresh({
              getToken: () => currentToken,
              refreshToken,
            }),
          ]),
        ),
        provideHttpClientTesting(),
      ],
    });

    const http = TestBed.inject(HttpClient);
    const httpMock = TestBed.inject(HttpTestingController);

    const results: unknown[] = [];
    http.get('/api/users').subscribe((res) => results.push(res));
    http.get('/api/orders').subscribe((res) => results.push(res));
    http.get('/api/billing').subscribe((res) => results.push(res));

    const req1 = httpMock.expectOne('/api/users');
    const req2 = httpMock.expectOne('/api/orders');
    const req3 = httpMock.expectOne('/api/billing');

    expect(req1.request.headers.get('Authorization')).toBe('Bearer expired-token');
    expect(req2.request.headers.get('Authorization')).toBe('Bearer expired-token');
    expect(req3.request.headers.get('Authorization')).toBe('Bearer expired-token');

    req1.flush({ message: 'Unauthorized' }, { status: 401, statusText: 'Unauthorized' });
    req2.flush({ message: 'Unauthorized' }, { status: 401, statusText: 'Unauthorized' });
    req3.flush({ message: 'Unauthorized' }, { status: 401, statusText: 'Unauthorized' });

    expect(refreshToken).toHaveBeenCalledTimes(1);

    currentToken = 'fresh-token-123';
    refreshSubject.next('fresh-token-123');
    refreshSubject.complete();

    const retry1 = httpMock.expectOne('/api/users');
    const retry2 = httpMock.expectOne('/api/orders');
    const retry3 = httpMock.expectOne('/api/billing');

    expect(retry1.request.headers.get('Authorization')).toBe('Bearer fresh-token-123');
    expect(retry2.request.headers.get('Authorization')).toBe('Bearer fresh-token-123');
    expect(retry3.request.headers.get('Authorization')).toBe('Bearer fresh-token-123');

    retry1.flush({ ok: 'users' });
    retry2.flush({ ok: 'orders' });
    retry3.flush({ ok: 'billing' });

    expect(results).toEqual([{ ok: 'users' }, { ok: 'orders' }, { ok: 'billing' }]);
    expect(refreshToken).toHaveBeenCalledTimes(1);
    httpMock.verify();
  });

  it('prevents infinite retry loops by limiting each request to at most one post-refresh retry', () => {
    const refreshToken = vi.fn(() => of('still-invalid-token'));

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(
          withInterceptors([
            withTokenRefresh({
              getToken: () => 'expired-token',
              refreshToken,
            }),
          ]),
        ),
        provideHttpClientTesting(),
      ],
    });

    const http = TestBed.inject(HttpClient);
    const httpMock = TestBed.inject(HttpTestingController);

    let capturedError: HttpErrorResponse | null = null;
    http.get('/api/protected').subscribe({
      error: (err: HttpErrorResponse) => {
        capturedError = err;
      },
    });

    const initialReq = httpMock.expectOne('/api/protected');
    initialReq.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });

    expect(refreshToken).toHaveBeenCalledTimes(1);

    const retryReq = httpMock.expectOne('/api/protected');
    expect(retryReq.request.headers.get('Authorization')).toBe('Bearer still-invalid-token');
    retryReq.flush('Still Unauthorized', { status: 401, statusText: 'Unauthorized' });

    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(capturedError).toBeInstanceOf(HttpErrorResponse);
    expect(capturedError?.status).toBe(401);
    httpMock.verify();
  });

  it('skips token injection and 401 refresh handling when BYPASS_TOKEN_REFRESH is set', () => {
    const getToken = vi.fn(() => 'secret-token');
    const refreshToken = vi.fn(() => of('refreshed-token'));

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(
          withInterceptors([
            withTokenRefresh({
              getToken,
              refreshToken,
            }),
          ]),
        ),
        provideHttpClientTesting(),
      ],
    });

    const http = TestBed.inject(HttpClient);
    const httpMock = TestBed.inject(HttpTestingController);

    let receivedStatus = 0;
    http
      .post('/api/auth/refresh', {}, { context: new HttpContext().set(BYPASS_TOKEN_REFRESH, true) })
      .subscribe({
        error: (err: HttpErrorResponse) => {
          receivedStatus = err.status;
        },
      });

    const req = httpMock.expectOne('/api/auth/refresh');
    expect(req.request.headers.get('Authorization')).toBeNull();
    req.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });

    expect(getToken).not.toHaveBeenCalled();
    expect(refreshToken).not.toHaveBeenCalled();
    expect(receivedStatus).toBe(401);
    httpMock.verify();
  });

  it('enforces same-origin and allowedOrigins checks and skips disallowed origins', () => {
    const getToken = vi.fn(() => 'secret-token');
    const refreshToken = vi.fn(() => of('new-token'));

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(
          withInterceptors([
            withTokenRefresh({
              getToken,
              refreshToken,
              allowedOrigins: ['https://api.example.com'],
            }),
          ]),
        ),
        provideHttpClientTesting(),
      ],
    });

    const http = TestBed.inject(HttpClient);
    const httpMock = TestBed.inject(HttpTestingController);

    let untrustedStatus = 0;
    http.get('https://untrusted.example/data').subscribe({
      error: (err: HttpErrorResponse) => {
        untrustedStatus = err.status;
      },
    });
    const untrustedReq = httpMock.expectOne('https://untrusted.example/data');
    expect(untrustedReq.request.headers.get('Authorization')).toBeNull();
    untrustedReq.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });
    expect(untrustedStatus).toBe(401);
    expect(refreshToken).not.toHaveBeenCalled();

    let allowedResult: unknown;
    http.get('https://api.example.com/v1/items').subscribe((res) => {
      allowedResult = res;
    });
    const allowedReq = httpMock.expectOne('https://api.example.com/v1/items');
    expect(allowedReq.request.headers.get('Authorization')).toBe('Bearer secret-token');
    allowedReq.flush('Expired', { status: 401, statusText: 'Unauthorized' });

    const allowedRetry = httpMock.expectOne('https://api.example.com/v1/items');
    expect(allowedRetry.request.headers.get('Authorization')).toBe('Bearer new-token');
    allowedRetry.flush({ items: [1, 2] });

    expect(allowedResult).toEqual({ items: [1, 2] });
    expect(refreshToken).toHaveBeenCalledTimes(1);
    httpMock.verify();
  });

  it('invokes onRefreshFailure once per failed flight, propagates errors, and cleans up for subsequent refreshes', () => {
    let attempt = 0;
    const firstRefresh$ = new Subject<string>();
    const onRefreshFailure = vi.fn();
    const refreshToken = vi.fn(() => {
      attempt += 1;
      if (attempt === 1) {
        return firstRefresh$.asObservable();
      }
      return of('recovered-token');
    });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(
          withInterceptors([
            withTokenRefresh({
              getToken: () => 'expired-token',
              refreshToken,
              onRefreshFailure,
            }),
          ]),
        ),
        provideHttpClientTesting(),
      ],
    });

    const http = TestBed.inject(HttpClient);
    const httpMock = TestBed.inject(HttpTestingController);

    const errors: unknown[] = [];
    http.get('/api/a').subscribe({ error: (e) => errors.push(e) });
    http.get('/api/b').subscribe({ error: (e) => errors.push(e) });

    httpMock.expectOne('/api/a').flush('Expired', { status: 401, statusText: 'Unauthorized' });
    httpMock.expectOne('/api/b').flush('Expired', { status: 401, statusText: 'Unauthorized' });

    const refreshErr = new Error('Refresh endpoint returned 403');
    firstRefresh$.error(refreshErr);

    expect(onRefreshFailure).toHaveBeenCalledTimes(1);
    expect(onRefreshFailure).toHaveBeenCalledWith(refreshErr);
    expect(errors).toEqual([refreshErr, refreshErr]);

    // Subsequent 401 must start a fresh refresh flight (cleanup verified)
    let recovered: unknown;
    http.get('/api/c').subscribe((res) => {
      recovered = res;
    });
    httpMock.expectOne('/api/c').flush('Expired', { status: 401, statusText: 'Unauthorized' });
    const retryC = httpMock.expectOne('/api/c');
    expect(retryC.request.headers.get('Authorization')).toBe('Bearer recovered-token');
    retryC.flush({ ok: true });

    expect(recovered).toEqual({ ok: true });
    expect(refreshToken).toHaveBeenCalledTimes(2);
    httpMock.verify();
  });

  it('propagates original 401 and invokes onRefreshFailure once when refresh returns null or blank', async () => {
    const onRefreshFailure = vi.fn();
    const refreshToken = vi.fn(async () => '   ');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(
          withInterceptors([
            withTokenRefresh({
              getToken: () => 'expired-token',
              refreshToken,
              onRefreshFailure,
            }),
          ]),
        ),
        provideHttpClientTesting(),
      ],
    });

    const http = TestBed.inject(HttpClient);
    const httpMock = TestBed.inject(HttpTestingController);

    const errPromise = firstValueFrom(http.get('/api/me')).catch((err: unknown) => err);
    httpMock
      .expectOne('/api/me')
      .flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });

    const err = await errPromise;
    expect(err).toBeInstanceOf(HttpErrorResponse);
    expect((err as HttpErrorResponse).status).toBe(401);
    expect(onRefreshFailure).toHaveBeenCalledTimes(1);
    expect(onRefreshFailure).toHaveBeenCalledWith(null);
    httpMock.verify();
  });

  it('supports sync and Promise refreshToken callbacks and custom headerName/scheme', async () => {
    const interceptor = withTokenRefresh({
      getToken: () => 'old-token',
      refreshToken: async () => 'new-token',
      headerName: 'X-Auth',
      scheme: 'Token',
    });

    let calls = 0;
    const nextHandler = vi.fn<HttpHandlerFn>((req) => {
      calls += 1;
      if (calls === 1) {
        expect(req.headers.get('X-Auth')).toBe('Token old-token');
        return throwError(() => new HttpErrorResponse({ status: 401, url: req.url }));
      }
      expect(req.headers.get('X-Auth')).toBe('Token new-token');
      return of({ type: 0 } as HttpEvent<unknown>);
    });

    const req = new HttpRequest('GET', '/api/custom');
    const obs$ = TestBed.runInInjectionContext(() => interceptor(req, nextHandler));
    await firstValueFrom(obs$);
    expect(nextHandler).toHaveBeenCalledTimes(2);
  });

  it('does not overwrite an existing Authorization header or trigger refresh for it', () => {
    const getToken = vi.fn(() => 'bearer-token');
    const refreshToken = vi.fn(() => of('new-token'));
    const interceptor = withTokenRefresh({ getToken, refreshToken });
    const req = new HttpRequest('GET', '/api/basic', {
      headers: new HttpHeaders({ Authorization: 'Basic dXNlcjpwYXNz' }),
    });
    const nextHandler = vi
      .fn<HttpHandlerFn>()
      .mockReturnValue(throwError(() => new HttpErrorResponse({ status: 401, url: req.url })));

    let receivedErr: unknown;
    TestBed.runInInjectionContext(() => {
      interceptor(req, nextHandler).subscribe({ error: (e) => (receivedErr = e) });
    });

    expect(getToken).not.toHaveBeenCalled();
    expect(refreshToken).not.toHaveBeenCalled();
    expect(nextHandler).toHaveBeenCalledWith(req);
    expect(receivedErr).toBeInstanceOf(HttpErrorResponse);
  });

  it('does not trigger refresh for non-401 errors unless shouldRefresh returns true', () => {
    const refreshToken = vi.fn(() => of('new-token'));
    const interceptor = withTokenRefresh({
      getToken: () => 'valid-token',
      refreshToken,
    });
    const req = new HttpRequest('GET', '/api/forbidden');
    const nextHandler = vi
      .fn<HttpHandlerFn>()
      .mockReturnValue(throwError(() => new HttpErrorResponse({ status: 403, url: req.url })));

    let errStatus = 0;
    TestBed.runInInjectionContext(() => {
      interceptor(req, nextHandler).subscribe({
        error: (err: HttpErrorResponse) => {
          errStatus = err.status;
        },
      });
    });

    expect(errStatus).toBe(403);
    expect(refreshToken).not.toHaveBeenCalled();
  });

  it('bypasses token lookup and refresh in SSR by default (ssrPolicy: bypass)', () => {
    const getToken = vi.fn(() => {
      throw new Error('Must not touch client-only token store during SSR');
    });
    const refreshToken = vi.fn(() => of('should-not-run'));
    const interceptor = withTokenRefresh({ getToken, refreshToken });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const req = new HttpRequest('GET', '/api/ssr-safe');
    const nextHandler = vi
      .fn<HttpHandlerFn>()
      .mockReturnValue(throwError(() => new HttpErrorResponse({ status: 401, url: req.url })));

    let errStatus = 0;
    TestBed.runInInjectionContext(() => {
      interceptor(req, nextHandler).subscribe({
        error: (err: HttpErrorResponse) => {
          errStatus = err.status;
        },
      });
    });

    expect(getToken).not.toHaveBeenCalled();
    expect(refreshToken).not.toHaveBeenCalled();
    expect(nextHandler).toHaveBeenCalledWith(req);
    expect(errStatus).toBe(401);
  });

  it('supports ssrPolicy: execute with ssrOrigin and allowedOrigins without accessing browser globals', () => {
    const refreshToken = vi.fn(() => of('ssr-fresh-token'));
    const interceptor = withTokenRefresh({
      getToken: () => 'ssr-token',
      refreshToken,
      ssrPolicy: 'execute',
      ssrOrigin: 'https://app.example.com',
      allowedOrigins: ['https://api.example.com'],
    });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    let calls = 0;
    const nextHandler = vi.fn<HttpHandlerFn>((req) => {
      calls += 1;
      if (calls === 1) {
        expect(req.headers.get('Authorization')).toBe('Bearer ssr-token');
        return throwError(() => new HttpErrorResponse({ status: 401, url: req.url }));
      }
      expect(req.headers.get('Authorization')).toBe('Bearer ssr-fresh-token');
      return of({ type: 0 } as HttpEvent<unknown>);
    });

    TestBed.runInInjectionContext(() => {
      interceptor(new HttpRequest('GET', '/api/data'), nextHandler).subscribe();
    });

    expect(refreshToken).toHaveBeenCalledTimes(1);
    expect(nextHandler).toHaveBeenCalledTimes(2);
  });

  it('fails closed in SSR execute mode for relative URLs when ssrOrigin is omitted, while allowing absolute allowedOrigins', () => {
    const getToken = vi.fn(() => 'ssr-token');
    const interceptor = withTokenRefresh({
      getToken,
      refreshToken: () => of('new'),
      ssrPolicy: 'execute',
      allowedOrigins: ['https://api.example.com'],
    });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const nextHandler = vi.fn<HttpHandlerFn>().mockReturnValue(of({} as HttpEvent<unknown>));
    const relativeReq = new HttpRequest('GET', '/api/relative');
    const allowedAbsReq = new HttpRequest('GET', 'https://api.example.com/v1');

    TestBed.runInInjectionContext(() => {
      interceptor(relativeReq, nextHandler).subscribe();
      interceptor(allowedAbsReq, nextHandler).subscribe();
    });

    expect(nextHandler).toHaveBeenNthCalledWith(1, relativeReq);
    expect(nextHandler.mock.calls[1][0].headers.get('Authorization')).toBe('Bearer ssr-token');
  });

  it('fails closed when browser document origin is opaque', () => {
    const getToken = vi.fn(() => 'token');
    const interceptor = withTokenRefresh({
      getToken,
      refreshToken: () => of('new'),
    });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: { location: { origin: 'null' } } },
      ],
    });

    const req = new HttpRequest('GET', '/api/opaque');
    const nextHandler = vi.fn<HttpHandlerFn>().mockReturnValue(of({} as HttpEvent<unknown>));
    TestBed.runInInjectionContext(() => {
      interceptor(req, nextHandler).subscribe();
    });

    expect(getToken).not.toHaveBeenCalled();
    expect(nextHandler).toHaveBeenCalledWith(req);
  });

  it('isolates in-flight refresh state per EnvironmentInjector to prevent cross-request leaks', () => {
    const refreshSubjects: Subject<string>[] = [];
    const sharedInterceptor = withTokenRefresh({
      getToken: () => 'expired',
      refreshToken: () => {
        const subject = new Subject<string>();
        refreshSubjects.push(subject);
        return subject.asObservable();
      },
      ssrPolicy: 'execute',
      ssrOrigin: 'https://app.example.com',
    });

    const req = new HttpRequest('GET', '/api/profile');
    const failOnce = (): HttpHandlerFn => {
      let attempt = 0;
      return () => {
        attempt += 1;
        return attempt === 1
          ? throwError(() => new HttpErrorResponse({ status: 401, url: req.url }))
          : of({ type: 0 } as HttpEvent<unknown>);
      };
    };

    // Request 1 in Injector A
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });
    TestBed.runInInjectionContext(() => {
      sharedInterceptor(req, failOnce()).subscribe();
    });

    // Request 2 in Injector B while Injector A's refresh is still in flight
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });
    TestBed.runInInjectionContext(() => {
      sharedInterceptor(req, failOnce()).subscribe();
    });

    expect(refreshSubjects).toHaveLength(2);
    refreshSubjects[0].next('token-a');
    refreshSubjects[0].complete();
    refreshSubjects[1].next('token-b');
    refreshSubjects[1].complete();
  });
});
