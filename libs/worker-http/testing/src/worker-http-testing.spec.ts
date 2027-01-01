import '@angular/compiler';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ApplicationRef } from '@angular/core';
import {
  HttpBackend,
  HttpClient,
  HttpContext,
  HttpContextToken,
  HttpErrorResponse,
  HttpEventType,
  HttpHeaderResponse,
  HttpHeaders,
  HttpResponse,
  withInterceptors,
  type HttpEvent,
} from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

import {
  WORKER_HTTP_REPORT_TO_BOUNDARY,
  WorkerHttpClient,
  isWorkerHttpBackend,
  provideWorkerHttpClient,
  withTelemetry,
  withWorkerConfigs,
  withWorkerContextSerializers,
  withWorkerInterceptors,
  withWorkerRoutes,
  workerHttpMutation,
  workerHttpResource,
  type WorkerHttpErrorEvent,
  type WorkerHttpRequestEvent,
  type WorkerHttpResponseEvent,
} from '@angular-helpers/worker-http/backend';
import {
  registerInterceptor,
  workerCache,
  workerCustom,
  workerRetry,
} from '@angular-helpers/worker-http/interceptors';
import {
  WorkerHttpTestingBackend,
  WorkerHttpTestingController,
  provideWorkerHttpTesting,
} from './index';

const TRACE_ID = new HttpContextToken<string>(() => '');
const USER_META = new HttpContextToken<{ id: number; role: string } | null>(() => null);

describe('@angular-helpers/worker-http/testing', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  describe('isWorkerHttpBackend capability guard', () => {
    it('returns true for WorkerHttpTestingBackend and false for non-worker backends', () => {
      TestBed.configureTestingModule({
        providers: [provideWorkerHttpTesting()],
      });

      const backend = TestBed.inject(HttpBackend);
      expect(backend).toBeInstanceOf(WorkerHttpTestingBackend);
      expect(isWorkerHttpBackend(backend)).toBe(true);
      expect(isWorkerHttpBackend(null)).toBe(false);
      expect(isWorkerHttpBackend(undefined)).toBe(false);
      expect(isWorkerHttpBackend({ handle: () => null } as unknown as HttpBackend)).toBe(false);
    });
  });

  describe('WorkerHttpTestingController matching and verification', () => {
    it('supports expectOne by URL, object match, and predicate', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpTesting(
            withWorkerRoutes([
              { pattern: /^\/api\/secure\//, worker: 'secure', priority: 10 },
              { pattern: /^\/api\//, worker: 'api', priority: 1 },
            ]),
          ),
        ],
      });

      const http = TestBed.inject(WorkerHttpClient);
      const controller = TestBed.inject(WorkerHttpTestingController);

      const p1 = firstValueFrom(http.get<{ ok: boolean }>('/api/users?active=true'));
      const req1 = controller.expectOne('/api/users?active=true');
      expect(req1.workerId).toBe('api');
      expect(req1.request.method).toBe('GET');
      req1.flush({ ok: true });
      await expect(p1).resolves.toEqual({ ok: true });

      const p2 = firstValueFrom(http.post<{ id: number }>('/api/secure/orders', { total: 42 }));
      const req2 = controller.expectOne({
        method: 'post',
        url: '/api/secure/orders',
        worker: 'secure',
      });
      expect(req2.request.body).toEqual({ total: 42 });
      req2.flush({ id: 7 });
      await expect(p2).resolves.toEqual({ id: 7 });

      const p3 = firstValueFrom(http.get<string>('/other/health', { worker: 'health' }));
      const req3 = controller.expectOne(
        (req, testReq) => req.url.endsWith('/health') && testReq.workerId === 'health',
      );
      req3.flush('healthy');
      await expect(p3).resolves.toBe('healthy');

      controller.expectNone('/api/unknown');
      controller.verify();
    });

    it('throws helpful errors from expectOne, expectNone, and verify', () => {
      TestBed.configureTestingModule({
        providers: [provideWorkerHttpTesting()],
      });

      const http = TestBed.inject(WorkerHttpClient);
      const controller = TestBed.inject(WorkerHttpTestingController);

      const sub1 = http.get('/api/items').subscribe();
      const sub2 = http.get('/api/items').subscribe();

      expect(() => controller.expectOne('/api/missing')).toThrow(
        /Expected one matching request.*found none.*GET \/api\/items/,
      );
      expect(() => controller.expectOne('/api/items')).toThrow(/found 2 requests/);

      // Re-open two requests to test match() and expectNone()
      const sub3 = http.get('/api/a').subscribe();
      const sub4 = http.get('/api/a').subscribe();
      expect(() => controller.expectNone('/api/a', 'duplicate /api/a')).toThrow(
        /Expected zero matching requests for criteria "duplicate \/api\/a", found 2/,
      );

      const sub5 = http.get('/api/pending').subscribe();
      expect(() => controller.verify()).toThrow(/Expected no open requests, found 1/);

      const matched = controller.match('/api/pending');
      expect(matched).toHaveLength(1);
      matched[0].flush({});
      controller.verify();

      sub1.unsubscribe();
      sub2.unsubscribe();
      sub3.unsubscribe();
      sub4.unsubscribe();
      sub5.unsubscribe();
    });

    it('respects ignoreCancelled in verify()', () => {
      TestBed.configureTestingModule({
        providers: [provideWorkerHttpTesting()],
      });

      const http = TestBed.inject(WorkerHttpClient);
      const controller = TestBed.inject(WorkerHttpTestingController);

      const sub = http.get('/api/slow').subscribe();
      sub.unsubscribe();

      expect(() => controller.verify()).toThrow(/Expected no open requests/);
      expect(() => controller.verify({ ignoreCancelled: true })).not.toThrow();
    });
  });

  describe('TestWorkerRequest helpers, metadata, errors, events, and cancellation', () => {
    it('flushes non-2xx status as HttpErrorResponse and supports error() and event()', async () => {
      TestBed.configureTestingModule({
        providers: [provideWorkerHttpTesting()],
      });

      const http = TestBed.inject(WorkerHttpClient);
      const controller = TestBed.inject(WorkerHttpTestingController);

      // Non-2xx flush
      const p404 = firstValueFrom(http.get('/api/missing'));
      const req404 = controller.expectOne('/api/missing');
      req404.flush(
        { message: 'Not Found' },
        { status: 404, statusText: 'Not Found', headers: { 'x-req-id': 'abc' } },
      );

      try {
        await p404;
        expect.unreachable('Expected 404 error');
      } catch (err) {
        expect(err).toBeInstanceOf(HttpErrorResponse);
        const httpErr = err as HttpErrorResponse;
        expect(httpErr.status).toBe(404);
        expect(httpErr.statusText).toBe('Not Found');
        expect(httpErr.error).toEqual({ message: 'Not Found' });
        expect(httpErr.headers.get('x-req-id')).toBe('abc');
      }

      // Calling flush/error/event after completion throws
      expect(() => req404.flush({})).toThrow(/already been completed/);
      expect(() => req404.error(new Error('boom'))).toThrow(/already been completed/);
      expect(() => req404.event({ type: HttpEventType.Sent })).toThrow(/already been completed/);

      // Network error()
      const pNet = firstValueFrom(http.get('/api/offline'));
      const reqNet = controller.expectOne('/api/offline');
      reqNet.error(new Error('Network down'), { status: 0, statusText: 'Unknown Error' });
      await expect(pNet).rejects.toBeInstanceOf(HttpErrorResponse);

      // Progress events via event()
      const events: HttpEvent<unknown>[] = [];
      const sub = http
        .get('/api/download', { observe: 'events', reportProgress: true })
        .subscribe((e) => events.push(e));
      const reqDownload = controller.expectOne('/api/download');
      reqDownload.event(new HttpHeaderResponse({ status: 200, headers: new HttpHeaders() }));
      reqDownload.event({ type: HttpEventType.DownloadProgress, loaded: 50, total: 100 });
      reqDownload.event(new HttpResponse({ status: 200, body: 'done' }));
      sub.unsubscribe();

      expect(events.map((e) => e.type)).toEqual([
        HttpEventType.Sent,
        HttpEventType.ResponseHeader,
        HttpEventType.DownloadProgress,
        HttpEventType.Response,
      ]);

      controller.verify();
    });

    it('exposes signal and timeout metadata and handles AbortSignal cancellation', async () => {
      TestBed.configureTestingModule({
        providers: [provideWorkerHttpTesting()],
      });

      const http = TestBed.inject(WorkerHttpClient);
      const controller = TestBed.inject(WorkerHttpTestingController);

      // In-flight abort
      const ac = new AbortController();
      const pending = firstValueFrom(
        http.get('/api/cancellable', {
          worker: 'api',
          timeout: 3000,
          signal: ac.signal,
          workerContext: { priority: 'high' },
        }),
      );

      const testReq = controller.expectOne('/api/cancellable');
      expect(testReq.workerId).toBe('api');
      expect(testReq.timeout).toBe(3000);
      expect(testReq.signal).toBe(ac.signal);
      expect(testReq.workerContext).toEqual({ priority: 'high' });
      expect(testReq.cancelled).toBe(false);

      ac.abort(new Error('user-cancelled'));
      expect(testReq.cancelled).toBe(true);
      expect(() => testReq.flush({})).toThrow(/Cannot flush a cancelled request/);
      expect(() => testReq.error(new Error('x'))).toThrow(/Cannot error a cancelled request/);
      expect(() => testReq.event({ type: HttpEventType.Sent })).toThrow(
        /Cannot send event to a cancelled request/,
      );

      try {
        await pending;
        expect.unreachable('Expected abort error');
      } catch (err) {
        expect(err).toBeInstanceOf(HttpErrorResponse);
        expect((err as HttpErrorResponse).statusText).toBe('Request Aborted');
      }

      // Pre-aborted signal
      const preAborted = new AbortController();
      preAborted.abort();
      await expect(
        firstValueFrom(http.get('/api/pre-aborted', { signal: preAborted.signal })),
      ).rejects.toMatchObject({ status: 0, statusText: 'Request Aborted' });

      controller.verify();
    });
  });

  describe('withWorkerRoutes, withWorkerContextSerializers, withTelemetry, and Angular interceptors', () => {
    it('serializes HttpContextTokens and emits telemetry lifecycle events', async () => {
      const requestEvents: WorkerHttpRequestEvent[] = [];
      const responseEvents: WorkerHttpResponseEvent[] = [];
      const errorEvents: WorkerHttpErrorEvent[] = [];
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpTesting(
            withWorkerRoutes([{ pattern: /^\/api\//, worker: 'api' }]),
            withWorkerContextSerializers([
              { token: TRACE_ID, key: 'traceId' },
              {
                token: USER_META,
                key: 'userRole',
                serialize: (meta) => meta?.role ?? 'guest',
              },
            ]),
            withTelemetry({
              onRequest: (e) => requestEvents.push(e),
              onResponse: (e) => responseEvents.push(e),
              onError: (e) => errorEvents.push(e),
            }),
            withTelemetry({
              onRequest: () => {
                throw new Error('telemetry-bug');
              },
            }),
            withInterceptors([
              (req, next) => next(req.clone({ setHeaders: { 'x-client-header': 'yes' } })),
            ]),
          ),
        ],
      });

      const http = TestBed.inject(WorkerHttpClient);
      const controller = TestBed.inject(WorkerHttpTestingController);

      const ctx = new HttpContext()
        .set(TRACE_ID, 'trace-123')
        .set(USER_META, { id: 9, role: 'admin' });

      const okPromise = firstValueFrom(
        http.get<{ ok: boolean }>('/api/profile', {
          context: ctx,
          workerContext: { cacheTags: ['profile'] },
        }),
      );

      const req = controller.expectOne('/api/profile');
      expect(req.workerId).toBe('api');
      expect(req.request.headers.get('x-client-header')).toBe('yes');
      expect(req.workerContext).toEqual({
        traceId: 'trace-123',
        userRole: 'admin',
        cacheTags: ['profile'],
      });
      req.flush({ ok: true });
      await expect(okPromise).resolves.toEqual({ ok: true });

      const errPromise = firstValueFrom(
        http.get('/unrouted/fail', {
          context: new HttpContext().set(WORKER_HTTP_REPORT_TO_BOUNDARY, true),
        }),
      );
      const failReq = controller.expectOne('/unrouted/fail');
      expect(failReq.workerId).toBeNull();
      failReq.flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
      await expect(errPromise).rejects.toBeInstanceOf(HttpErrorResponse);

      expect(requestEvents).toHaveLength(2);
      expect(requestEvents[0].workerId).toBe('api');
      expect(requestEvents[0].transport).toBe('worker');
      expect(requestEvents[1].workerId).toBeNull();
      expect(requestEvents[1].transport).toBe('fallback-fetch');
      expect(responseEvents).toHaveLength(1);
      expect(responseEvents[0].status).toBe(200);
      expect(responseEvents[0].requestId).toBe(requestEvents[0].requestId);
      expect(errorEvents).toHaveLength(1);
      expect(errorEvents[0].requestId).toBe(requestEvents[1].requestId);
      expect(consoleErrorSpy).toHaveBeenCalled();

      consoleErrorSpy.mockRestore();
      controller.verify();
    });

    it('overrides HttpBackend when registered after provideWorkerHttpClient', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: 'https://example.test/api.worker.js' }]),
            withWorkerRoutes([{ pattern: /^\/api\//, worker: 'api' }]),
          ),
          provideWorkerHttpTesting(),
        ],
      });

      const http = TestBed.inject(WorkerHttpClient);
      const controller = TestBed.inject(WorkerHttpTestingController);

      const p = firstValueFrom(http.get('/api/override'));
      const req = controller.expectOne('/api/override');
      expect(req.workerId).toBe('api');
      req.flush({ overridden: true });
      await expect(p).resolves.toEqual({ overridden: true });
      controller.verify();
    });
  });

  describe('cache invalidation assertions, workerHttpResource, and workerHttpMutation', () => {
    it('records invalidateCache and clearCache calls and supports expectCacheInvalidation', async () => {
      TestBed.configureTestingModule({
        providers: [provideWorkerHttpTesting()],
      });

      const http = TestBed.inject(WorkerHttpClient);
      const controller = TestBed.inject(WorkerHttpTestingController);

      await http.invalidateCache({ tags: ['users', 'list'] }, { worker: 'api' });
      await http.clearCache({ worker: 'api' });

      expect(controller.cacheInvalidations).toHaveLength(2);

      const first = controller.expectCacheInvalidation({ tags: ['users'], worker: 'api' });
      expect(first.type).toBe('invalidate');
      expect(first.filter.tags).toEqual(['users', 'list']);

      const second = controller.expectCacheInvalidation((r) => r.type === 'clear');
      expect(second.filter.all).toBe(true);
      expect(second.worker).toBe('api');

      expect(() => controller.expectCacheInvalidation({ urlPrefix: '/api/missing' })).toThrow(
        /Expected a cache invalidation matching/,
      );

      // Invalid filter rejects with TypeError just like production WorkerHttpBackend
      await expect(
        http.invalidateCache({ urlPattern: /foo/ as unknown as string }),
      ).rejects.toThrow(TypeError);

      controller.clearRecordedCacheInvalidations();
      expect(controller.cacheInvalidations).toHaveLength(0);
    });

    it('triggers refetchOnInvalidate on workerHttpResource when workerHttpMutation invalidates tags', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpTesting(withWorkerRoutes([{ pattern: /^\/api\//, worker: 'api' }])),
        ],
      });

      const controller = TestBed.inject(WorkerHttpTestingController);
      const appRef = TestBed.inject(ApplicationRef);

      const usersResource = TestBed.runInInjectionContext(() =>
        workerHttpResource<Array<{ id: number; name: string }>>('/api/users', {
          workerContext: { cacheTags: ['users'] },
        }),
      );

      const createUser = TestBed.runInInjectionContext(() =>
        workerHttpMutation<{ name: string }, { id: number; name: string }>(
          (input) => ({
            method: 'POST',
            url: '/api/users',
            body: input,
          }),
          {
            invalidateCache: { tags: ['users'] },
          },
        ),
      );

      TestBed.tick();

      // 1. Flush initial resource load
      const initialReq = controller.expectOne({ method: 'GET', url: '/api/users', worker: 'api' });
      expect(initialReq.workerContext).toEqual({ cacheTags: ['users'] });
      initialReq.flush([{ id: 1, name: 'Ada' }]);
      await appRef.whenStable();
      expect(usersResource.value()).toEqual([{ id: 1, name: 'Ada' }]);

      // 2. Run mutation that invalidates 'users' tag
      const mutationPromise = createUser.mutateAsync({ name: 'Grace' });
      const mutationReq = controller.expectOne({
        method: 'POST',
        url: '/api/users',
        worker: 'api',
      });
      mutationReq.flush({ id: 2, name: 'Grace' });
      await expect(mutationPromise).resolves.toEqual({ id: 2, name: 'Grace' });

      controller.expectCacheInvalidation({ tags: ['users'] });

      // 3. Resource should automatically reload due to refetchOnInvalidate
      TestBed.tick();
      const reloadReq = controller.expectOne({ method: 'GET', url: '/api/users', worker: 'api' });
      reloadReq.flush([
        { id: 1, name: 'Ada' },
        { id: 2, name: 'Grace' },
      ]);
      await appRef.whenStable();
      expect(usersResource.value()).toEqual([
        { id: 1, name: 'Ada' },
        { id: 2, name: 'Grace' },
      ]);

      controller.verify();
    });

    it('triggers refetchOnInvalidate on workerHttpResource when WorkerHttpClient.invalidateCache is called', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpTesting(withWorkerRoutes([{ pattern: /^\/api\//, worker: 'read' }])),
        ],
      });

      const http = TestBed.inject(WorkerHttpClient);
      const controller = TestBed.inject(WorkerHttpTestingController);
      const appRef = TestBed.inject(ApplicationRef);

      const itemsResource = TestBed.runInInjectionContext(() =>
        workerHttpResource<string[]>('/api/items'),
      );

      TestBed.tick();
      controller.expectOne('/api/items').flush(['v1']);
      await appRef.whenStable();
      expect(itemsResource.value()).toEqual(['v1']);

      await http.invalidateCache({ urlPrefix: '/api/items' }, { worker: 'read' });
      controller.expectCacheInvalidation({ urlPrefix: '/api/items', worker: 'read' });

      TestBed.tick();
      controller.expectOne('/api/items').flush(['v2']);
      await appRef.whenStable();
      expect(itemsResource.value()).toEqual(['v2']);

      controller.verify();
    });
  });

  describe('optional in-process worker interceptor execution', () => {
    it('skips worker interceptors by default unless executeWorkerInterceptors is true', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpTesting(
            withWorkerRoutes([{ pattern: /^\/api\//, worker: 'api' }]),
            withWorkerInterceptors([workerCache({ ttl: 60_000 })]),
          ),
        ],
      });

      const http = TestBed.inject(WorkerHttpClient);
      const controller = TestBed.inject(WorkerHttpTestingController);

      const p1 = firstValueFrom(http.get('/api/cached'));
      controller.expectOne('/api/cached').flush({ n: 1 });
      await expect(p1).resolves.toEqual({ n: 1 });

      // Without executeWorkerInterceptors: true, second request still reaches controller
      const p2 = firstValueFrom(http.get('/api/cached'));
      controller.expectOne('/api/cached').flush({ n: 2 });
      await expect(p2).resolves.toEqual({ n: 2 });

      controller.verify();
    });

    it('executes workerCache and evicts entries on invalidateCache when executeWorkerInterceptors is true', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpTesting(
            { executeWorkerInterceptors: true },
            withWorkerRoutes([{ pattern: /^\/api\//, worker: 'api' }]),
            withWorkerInterceptors([workerCache({ ttl: 60_000 })]),
          ),
        ],
      });

      const http = TestBed.inject(WorkerHttpClient);
      const controller = TestBed.inject(WorkerHttpTestingController);

      // 1. Cold request hits controller
      const p1 = firstValueFrom(
        http.get<{ v: number }>('/api/products', { workerContext: { cacheTags: ['products'] } }),
      );
      controller.expectOne('/api/products').flush({ v: 1 });
      await expect(p1).resolves.toEqual({ v: 1 });

      // 2. Warm request served directly from in-process workerCache
      const p2 = firstValueFrom(
        http.get<{ v: number }>('/api/products', { workerContext: { cacheTags: ['products'] } }),
      );
      controller.expectNone('/api/products');
      await expect(p2).resolves.toEqual({ v: 1 });

      // 3. Invalidate cache evicts the entry
      const result = await http.invalidateCache({ tags: ['products'] });
      expect(result.evicted).toBe(1);
      const invalidation = controller.expectCacheInvalidation({ tags: ['products'] });
      expect(invalidation.evicted).toBe(1);

      // 4. Subsequent request reaches controller again
      const p3 = firstValueFrom(
        http.get<{ v: number }>('/api/products', { workerContext: { cacheTags: ['products'] } }),
      );
      controller.expectOne('/api/products').flush({ v: 2 });
      await expect(p3).resolves.toEqual({ v: 2 });

      controller.verify();
    });

    it('applies custom worker interceptor mutations and retries transient errors in-process', async () => {
      registerInterceptor('test-header-injector', () => async (req, next) => {
        return next({
          ...req,
          headers: {
            ...req.headers,
            'x-worker-injected': ['true'],
          },
        });
      });

      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpTesting(
            { executeWorkerInterceptors: true },
            withWorkerRoutes([{ pattern: /^\/api\//, worker: 'api' }]),
            withWorkerInterceptors({
              '*': [workerCustom('test-header-injector')],
              api: [workerRetry({ maxRetries: 1, initialDelay: 1 })],
            }),
          ),
        ],
      });

      const http = TestBed.inject(WorkerHttpClient);
      const controller = TestBed.inject(WorkerHttpTestingController);

      const p = firstValueFrom(http.get<{ ok: boolean }>('/api/flaky'));

      // First attempt fails with 503
      const attempt1 = controller.expectOne('/api/flaky');
      expect(attempt1.request.headers.get('x-worker-injected')).toBe('true');
      attempt1.flush('unavailable', { status: 503, statusText: 'Service Unavailable' });

      // Wait for retry timer (1ms) and flush second attempt
      await vi.waitFor(() => {
        const attempt2 = controller.expectOne('/api/flaky');
        expect(attempt2.request.headers.get('x-worker-injected')).toBe('true');
        attempt2.flush({ ok: true });
      });

      await expect(p).resolves.toEqual({ ok: true });
      controller.verify();
    });

    it('handles AbortSignal cancellation, non-ok terminal responses, and unregistered custom interceptors in interceptor mode', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpTesting(
            { executeWorkerInterceptors: true },
            withWorkerRoutes([{ pattern: /^\/api\//, worker: 'api' }]),
            withWorkerInterceptors({
              '*': [workerCache({ ttl: 60_000 })],
              broken: [workerCustom('definitely-not-registered')],
            }),
          ),
        ],
      });

      const http = TestBed.inject(WorkerHttpClient);
      const controller = TestBed.inject(WorkerHttpTestingController);

      // 1. Unregistered custom interceptor surfaces error cleanly
      await expect(
        firstValueFrom(
          http.get('/other', {
            worker: 'broken',
            context: new HttpContext().set(WORKER_HTTP_REPORT_TO_BOUNDARY, true),
          }),
        ),
      ).rejects.toBeInstanceOf(HttpErrorResponse);

      // 2. Non-2xx response returned through interceptor chain
      const p400 = firstValueFrom(http.get('/api/bad'));
      controller.expectOne('/api/bad').flush({ err: 'bad' }, { status: 400, statusText: 'Bad' });
      await expect(p400).rejects.toMatchObject({ status: 400, error: { err: 'bad' } });

      // 3. AbortSignal mid-flight while interceptor chain is awaiting finalNext
      const ac = new AbortController();
      const pAbort = firstValueFrom(http.get('/api/abort-interceptor', { signal: ac.signal }));
      const reqAbort = controller.expectOne('/api/abort-interceptor');
      ac.abort();
      expect(reqAbort.cancelled).toBe(true);
      await expect(pAbort).rejects.toMatchObject({ status: 0, statusText: 'Request Aborted' });

      // 4. Network error (status: 0) during interceptor chain
      const pNet = firstValueFrom(http.get('/api/net-err'));
      controller.expectOne('/api/net-err').error(new Error('offline'));
      await expect(pNet).rejects.toMatchObject({ status: 0 });

      controller.verify();
    });

    it('validates cache invalidation filters and matches url/urlPattern/urlPatternFlags/empty matcher', async () => {
      TestBed.configureTestingModule({
        providers: [provideWorkerHttpTesting()],
      });

      const http = TestBed.inject(WorkerHttpClient);
      const controller = TestBed.inject(WorkerHttpTestingController);

      await expect(http.invalidateCache(null as unknown as Record<string, never>)).rejects.toThrow(
        TypeError,
      );
      await expect(
        http.invalidateCache({ url: (() => '/x') as unknown as string }),
      ).rejects.toThrow(TypeError);
      await expect(
        http.invalidateCache({ tags: 'not-array' as unknown as string[] }),
      ).rejects.toThrow(TypeError);

      await http.invalidateCache({
        url: '/api/items/1',
        urlPattern: '^/api/items',
        urlPatternFlags: 'i',
      });

      const matched = controller.expectCacheInvalidation({
        url: '/api/items/1',
        urlPattern: '^/api/items',
        urlPatternFlags: 'i',
      });
      expect(matched.filter.url).toBe('/api/items/1');

      // No-arg expectCacheInvalidation when empty throws clear message
      expect(() => controller.expectCacheInvalidation()).toThrow(/Expected a cache invalidation/);

      // Non-serializable workerContext triggers error cleanly
      await expect(
        firstValueFrom(
          http.get('/api/bad-ctx', {
            workerContext: { fn: () => 'nope' },
            context: new HttpContext().set(WORKER_HTTP_REPORT_TO_BOUNDARY, true),
          }),
        ),
      ).rejects.toBeInstanceOf(HttpErrorResponse);

      controller.verify();
    });
  });

  describe('Node and SSR safety without global Worker', () => {
    it('operates cleanly when globalThis.Worker is undefined', async () => {
      const originalWorker = (globalThis as Record<string, unknown>)['Worker'];
      delete (globalThis as Record<string, unknown>)['Worker'];

      try {
        TestBed.configureTestingModule({
          providers: [
            provideWorkerHttpTesting(withWorkerRoutes([{ pattern: /^\/api\//, worker: 'ssr' }])),
          ],
        });

        const http = TestBed.inject(HttpClient);
        const controller = TestBed.inject(WorkerHttpTestingController);

        const p = firstValueFrom(http.get<{ ssr: boolean }>('/api/ssr-check'));
        const req = controller.expectOne('/api/ssr-check');
        expect(req.workerId).toBe('ssr');
        req.flush({ ssr: true });
        await expect(p).resolves.toEqual({ ssr: true });
        controller.verify();
      } finally {
        if (originalWorker !== undefined) {
          (globalThis as Record<string, unknown>)['Worker'] = originalWorker;
        }
      }
    });
  });
});
