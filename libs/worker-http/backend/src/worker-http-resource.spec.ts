import '@angular/compiler';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  ApplicationRef,
  EnvironmentInjector,
  PLATFORM_ID,
  createEnvironmentInjector,
  isSignal,
  signal,
} from '@angular/core';
import {
  HttpBackend,
  HttpContext,
  HttpContextToken,
  HttpParams,
  provideHttpClient,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Subject } from 'rxjs';

import type { WorkerHttpBackendCapabilities } from './worker-http-backend-capabilities';
import type { WorkerHttpCacheInvalidationEvent } from './worker-http-backend.types';
import {
  keepPreviousData,
  workerHttpResource,
  type WorkerHttpResourceRef,
} from './worker-http-resource';
import { withWorkerResourceDefaults } from './worker-http-providers';
import { WORKER_HTTP_CONTEXT, WORKER_HTTP_TIMEOUT, WORKER_TARGET } from './worker-http-tokens';

const CUSTOM_FLAG = new HttpContextToken<string>(() => 'default');
const SECOND_FLAG = new HttpContextToken<number>(() => 0);

describe('workerHttpResource', () => {
  let httpTesting: HttpTestingController;
  let appRef: ApplicationRef;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    appRef = TestBed.inject(ApplicationRef);
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('sets default null WORKER_TARGET for a static URL', async () => {
    const res = TestBed.runInInjectionContext(() =>
      workerHttpResource<{ ok: boolean }>('/api/health'),
    );

    TestBed.tick();

    const req = httpTesting.expectOne('/api/health');
    expect(req.request.method).toBe('GET');
    expect(req.request.context.get(WORKER_TARGET)).toBeNull();
    expect(req.request.context.get(WORKER_HTTP_TIMEOUT)).toBeNull();

    req.flush({ ok: true });
    await appRef.whenStable();
    expect(res.value()).toEqual({ ok: true });
  });

  it('sets WORKER_TARGET and WORKER_HTTP_TIMEOUT from options', async () => {
    const res = TestBed.runInInjectionContext(() =>
      workerHttpResource<string[]>('/api/users', {
        worker: 'http',
        timeout: 4500,
      }),
    );

    TestBed.tick();

    const req = httpTesting.expectOne('/api/users');
    expect(req.request.context.get(WORKER_TARGET)).toBe('http');
    expect(req.request.context.get(WORKER_HTTP_TIMEOUT)).toBe(4500);

    req.flush(['alice', 'bob']);
    await appRef.whenStable();
    expect(res.value()).toEqual(['alice', 'bob']);
  });

  it('preserves caller-supplied HttpContext tokens without mutating the original context', async () => {
    const callerContext = new HttpContext().set(CUSTOM_FLAG, 'from-options');

    const res = TestBed.runInInjectionContext(() =>
      workerHttpResource<{ id: number }>('/api/secure', {
        worker: 'crypto',
        timeout: 2000,
        context: callerContext,
      }),
    );

    TestBed.tick();

    const req = httpTesting.expectOne('/api/secure');
    expect(req.request.context).not.toBe(callerContext);
    expect(req.request.context.get(CUSTOM_FLAG)).toBe('from-options');
    expect(req.request.context.get(WORKER_TARGET)).toBe('crypto');
    expect(req.request.context.get(WORKER_HTTP_TIMEOUT)).toBe(2000);

    // Caller's HttpContext must remain untouched
    expect(callerContext.has(WORKER_TARGET)).toBe(false);
    expect(callerContext.has(WORKER_HTTP_TIMEOUT)).toBe(false);
    expect(callerContext.get(CUSTOM_FLAG)).toBe('from-options');

    req.flush({ id: 1 });
    await appRef.whenStable();
    expect(res.value()).toEqual({ id: 1 });
  });

  it('merges request-level context, worker, and timeout overrides over resource options', async () => {
    const baseContext = new HttpContext().set(CUSTOM_FLAG, 'base').set(SECOND_FLAG, 10);
    const reqContext = new HttpContext().set(CUSTOM_FLAG, 'override');

    const res = TestBed.runInInjectionContext(() =>
      workerHttpResource<{ data: string }>(
        () => ({
          url: '/api/items',
          method: 'POST',
          body: { q: 'angular' },
          worker: 'worker-b',
          timeout: 1500,
          context: reqContext,
        }),
        {
          worker: 'worker-a',
          timeout: 5000,
          context: baseContext,
        },
      ),
    );

    TestBed.tick();

    const req = httpTesting.expectOne('/api/items');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ q: 'angular' });
    expect(req.request.context.get(WORKER_TARGET)).toBe('worker-b');
    expect(req.request.context.get(WORKER_HTTP_TIMEOUT)).toBe(1500);
    expect(req.request.context.get(CUSTOM_FLAG)).toBe('override');
    expect(req.request.context.get(SECOND_FLAG)).toBe(10);

    // Neither context was mutated
    expect(baseContext.has(WORKER_TARGET)).toBe(false);
    expect(reqContext.has(WORKER_TARGET)).toBe(false);
    expect(reqContext.has(SECOND_FLAG)).toBe(false);

    req.flush({ data: 'done' });
    await appRef.whenStable();
    expect(res.value()).toEqual({ data: 'done' });
  });

  it('reacts to signal updates in reactive request factories', async () => {
    const userId = signal(1);

    const res = TestBed.runInInjectionContext(() =>
      workerHttpResource<{ id: number }>(() => `/api/users/${userId()}`, {
        worker: 'api',
      }),
    );

    TestBed.tick();
    const firstReq = httpTesting.expectOne('/api/users/1');
    expect(firstReq.request.context.get(WORKER_TARGET)).toBe('api');
    firstReq.flush({ id: 1 });
    await appRef.whenStable();
    expect(res.value()).toEqual({ id: 1 });

    userId.set(2);
    TestBed.tick();
    const secondReq = httpTesting.expectOne('/api/users/2');
    expect(secondReq.request.context.get(WORKER_TARGET)).toBe('api');
    secondReq.flush({ id: 2 });
    await appRef.whenStable();
    expect(res.value()).toEqual({ id: 2 });
  });

  it('keeps the resource idle when reactive request factory returns undefined', async () => {
    const userId = signal<number | undefined>(undefined);

    const res = TestBed.runInInjectionContext(() =>
      workerHttpResource<{ id: number }>(
        () => {
          const id = userId();
          return id !== undefined ? { url: `/api/users/${id}`, worker: 'api' } : undefined;
        },
        { defaultValue: { id: 0 } },
      ),
    );

    TestBed.tick();
    httpTesting.expectNone('/api/users/undefined');
    expect(res.status()).toBe('idle');
    expect(res.value()).toEqual({ id: 0 });

    userId.set(7);
    TestBed.tick();
    const req = httpTesting.expectOne('/api/users/7');
    expect(req.request.context.get(WORKER_TARGET)).toBe('api');
    req.flush({ id: 7 });
    await appRef.whenStable();
    expect(res.value()).toEqual({ id: 7 });
  });

  it('forwards parse option to underlying httpResource', async () => {
    const res = TestBed.runInInjectionContext(() =>
      workerHttpResource<number>('/api/count', {
        worker: 'api',
        parse: (raw) => Number((raw as { count: string }).count),
      }),
    );

    TestBed.tick();
    const req = httpTesting.expectOne('/api/count');
    req.flush({ count: '42' });
    await appRef.whenStable();
    expect(res.value()).toBe(42);
  });

  it('merges workerContext from resource options and request factory without mutating caller contexts', async () => {
    const baseWorkerCtx = { cacheTags: ['base'], traceId: 't1' };
    const reqWorkerCtx = { cacheTags: ['users'], source: 'req' };
    const baseContext = new HttpContext().set(WORKER_HTTP_CONTEXT, { fromBaseToken: true });
    const reqContext = new HttpContext().set(WORKER_HTTP_CONTEXT, { fromReqToken: true });

    const res = TestBed.runInInjectionContext(() =>
      workerHttpResource<{ ok: boolean }>(
        () => ({
          url: '/api/users',
          params: new HttpParams().set('role', 'admin'),
          context: reqContext,
          workerContext: reqWorkerCtx,
        }),
        {
          context: baseContext,
          workerContext: baseWorkerCtx,
        },
      ),
    );

    TestBed.tick();
    const req = httpTesting.expectOne('/api/users?role=admin');
    expect(req.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({
      fromBaseToken: true,
      traceId: 't1',
      fromReqToken: true,
      cacheTags: ['users'],
      source: 'req',
    });

    // Original caller contexts and objects must remain untouched
    expect(baseContext.get(WORKER_HTTP_CONTEXT)).toEqual({ fromBaseToken: true });
    expect(reqContext.get(WORKER_HTTP_CONTEXT)).toEqual({ fromReqToken: true });
    expect(baseWorkerCtx).toEqual({ cacheTags: ['base'], traceId: 't1' });
    expect(reqWorkerCtx).toEqual({ cacheTags: ['users'], source: 'req' });

    req.flush({ ok: true });
    await appRef.whenStable();
    expect(res.value()).toEqual({ ok: true });
  });

  it('reloads with one-shot cacheBypass: true on window focus and visibility restoration', async () => {
    const res = TestBed.runInInjectionContext(() =>
      workerHttpResource<{ v: number }>('/api/feed', {
        workerContext: { cacheTags: ['feed'] },
        refetchOnWindowFocus: true,
      }),
    );

    TestBed.tick();
    const first = httpTesting.expectOne('/api/feed');
    expect(first.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheTags: ['feed'] });
    first.flush({ v: 1 });
    await appRef.whenStable();
    expect(res.value()).toEqual({ v: 1 });

    // Window focus triggers one-shot cacheBypass: true
    window.dispatchEvent(new Event('focus'));
    TestBed.tick();
    const focusReq = httpTesting.expectOne('/api/feed');
    expect(focusReq.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({
      cacheTags: ['feed'],
      cacheBypass: true,
    });
    focusReq.flush({ v: 2 });
    await appRef.whenStable();
    expect(res.value()).toEqual({ v: 2 });

    // Subsequent manual reload does NOT carry cacheBypass: true
    res.reload();
    TestBed.tick();
    const manualReq = httpTesting.expectOne('/api/feed');
    expect(manualReq.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheTags: ['feed'] });
    manualReq.flush({ v: 3 });
    await appRef.whenStable();
    expect(res.value()).toEqual({ v: 3 });

    // Hidden visibilitychange must NOT reload
    const visibilityDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    try {
      Object.defineProperty(document, 'visibilityState', {
        value: 'hidden',
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));
      TestBed.tick();
      httpTesting.expectNone('/api/feed');

      // Restoring visibility to 'visible' triggers one-shot cacheBypass: true
      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));
      TestBed.tick();
      const visReq = httpTesting.expectOne('/api/feed');
      expect(visReq.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({
        cacheTags: ['feed'],
        cacheBypass: true,
      });
      visReq.flush({ v: 4 });
      await appRef.whenStable();
      expect(res.value()).toEqual({ v: 4 });
    } finally {
      if (visibilityDescriptor) {
        Object.defineProperty(document, 'visibilityState', visibilityDescriptor);
      } else {
        delete (document as unknown as Record<string, unknown>)['visibilityState'];
      }
    }
  });

  it('reloads with one-shot cacheBypass: true on browser online event when refetchOnReconnect is enabled', async () => {
    const res = TestBed.runInInjectionContext(() =>
      workerHttpResource<{ status: string }>('/api/status', {
        refetchOnReconnect: true,
      }),
    );

    TestBed.tick();
    const initial = httpTesting.expectOne('/api/status');
    expect(initial.request.context.has(WORKER_HTTP_CONTEXT)).toBe(false);
    initial.flush({ status: 'initial' });
    await appRef.whenStable();

    window.dispatchEvent(new Event('online'));
    TestBed.tick();
    const reconnectReq = httpTesting.expectOne('/api/status');
    expect(reconnectReq.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheBypass: true });
    reconnectReq.flush({ status: 'online' });
    await appRef.whenStable();
    expect(res.value()).toEqual({ status: 'online' });
  });

  it('polls on refetchInterval with one-shot cacheBypass: true and cleans up timer on destroy', async () => {
    vi.useFakeTimers();
    try {
      const parentInjector = TestBed.inject(EnvironmentInjector);
      const childInjector = createEnvironmentInjector([], parentInjector);

      const res = workerHttpResource<{ tick: number }>('/api/metrics', {
        injector: childInjector,
        refetchInterval: 1000,
      });

      TestBed.tick();
      const req1 = httpTesting.expectOne('/api/metrics');
      expect(req1.request.context.has(WORKER_HTTP_CONTEXT)).toBe(false);
      req1.flush({ tick: 1 });
      await Promise.resolve();

      vi.advanceTimersByTime(1000);
      TestBed.tick();
      const req2 = httpTesting.expectOne('/api/metrics');
      expect(req2.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheBypass: true });
      req2.flush({ tick: 2 });
      await Promise.resolve();
      expect(res.value()).toEqual({ tick: 2 });

      // Destroying the hosting injector clears the interval and stops further requests
      childInjector.destroy();
      vi.advanceTimersByTime(5000);
      TestBed.tick();
      httpTesting.expectNone('/api/metrics');
    } finally {
      vi.useRealTimers();
    }
  });

  it('removes focus and reconnect listeners when the hosting injector is destroyed', async () => {
    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    workerHttpResource<{ ok: boolean }>('/api/profile', {
      injector: childInjector,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    });

    TestBed.tick();
    httpTesting.expectOne('/api/profile').flush({ ok: true });
    await appRef.whenStable();

    childInjector.destroy();

    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    TestBed.tick();
    httpTesting.expectNone('/api/profile');
  });

  it('skips focus, reconnect, and interval reloads while reactive factory returns undefined', async () => {
    vi.useFakeTimers();
    try {
      const id = signal<string | undefined>(undefined);
      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ id: string }>(
          () => (id() ? { url: `/api/items/${id()}`, params: { expand: 'true' } } : undefined),
          {
            refetchOnWindowFocus: true,
            refetchOnReconnect: true,
            refetchInterval: 500,
          },
        ),
      );

      TestBed.tick();
      httpTesting.expectNone('/api/items/undefined');

      // Triggers while idle must not emit requests
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
      vi.advanceTimersByTime(1500);
      TestBed.tick();
      httpTesting.expectNone((r) => r.url.startsWith('/api/items'));
      expect(res.status()).toBe('idle');

      // Once active, triggers work normally
      id.set('42');
      TestBed.tick();
      const first = httpTesting.expectOne('/api/items/42?expand=true');
      first.flush({ id: '42' });
      await Promise.resolve();

      // Going back to undefined skips triggers again
      id.set(undefined);
      window.dispatchEvent(new Event('focus'));
      vi.advanceTimersByTime(1000);
      TestBed.tick();
      httpTesting.expectNone((r) => r.url.startsWith('/api/items'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('respects application-wide defaults from withWorkerResourceDefaults and allows per-resource overrides', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        ...withWorkerResourceDefaults({
          refetchOnWindowFocus: true,
          refetchOnReconnect: true,
        }).providers,
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    appRef = TestBed.inject(ApplicationRef);

    // Inherits refetchOnWindowFocus: true from defaults
    TestBed.runInInjectionContext(() => workerHttpResource('/api/defaulted'));
    // Explicitly opts out of refetchOnWindowFocus
    TestBed.runInInjectionContext(() =>
      workerHttpResource('/api/opted-out', { refetchOnWindowFocus: false }),
    );

    TestBed.tick();
    httpTesting.expectOne('/api/defaulted').flush({ ok: true });
    httpTesting.expectOne('/api/opted-out').flush({ ok: true });
    await appRef.whenStable();

    window.dispatchEvent(new Event('focus'));
    TestBed.tick();

    const defaultedReload = httpTesting.expectOne('/api/defaulted');
    expect(defaultedReload.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({
      cacheBypass: true,
    });
    defaultedReload.flush({ ok: true });
    httpTesting.expectNone('/api/opted-out');
  });

  it('skips browser listeners and polling timers when PLATFORM_ID is server', async () => {
    vi.useFakeTimers();
    try {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: PLATFORM_ID, useValue: 'server' },
        ],
      });
      httpTesting = TestBed.inject(HttpTestingController);
      appRef = TestBed.inject(ApplicationRef);

      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ ssr: boolean }>('/api/ssr', {
          refetchOnWindowFocus: true,
          refetchOnReconnect: true,
          refetchInterval: 1000,
        }),
      );

      TestBed.tick();
      const req = httpTesting.expectOne('/api/ssr');
      req.flush({ ssr: true });
      await Promise.resolve();
      expect(res.value()).toEqual({ ssr: true });

      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
      vi.advanceTimersByTime(3000);
      TestBed.tick();
      httpTesting.expectNone('/api/ssr');
    } finally {
      vi.useRealTimers();
    }
  });

  it('coalesces paired visibilitychange (visible) and window focus 4ms apart into 1 request with 0 aborts', async () => {
    vi.useFakeTimers();
    const visibilityDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    try {
      const resources = Array.from({ length: 20 }, (_, idx) =>
        TestBed.runInInjectionContext(() =>
          workerHttpResource<{ idx: number; v: number }>(`/api/panel/${idx}`, {
            refetchOnWindowFocus: true,
          }),
        ),
      );

      TestBed.tick();
      for (let idx = 0; idx < 20; idx++) {
        httpTesting.expectOne(`/api/panel/${idx}`).flush({ idx, v: 1 });
      }
      await Promise.resolve();

      // Switch away to hidden tab
      Object.defineProperty(document, 'visibilityState', {
        value: 'hidden',
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('blur'));

      // Return to tab: browser fires visibilitychange (visible) then window focus 4ms later
      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));
      TestBed.tick();

      vi.advanceTimersByTime(4);
      window.dispatchEvent(new Event('focus'));
      TestBed.tick();

      let totalRequests = 0;
      let totalCancelled = 0;
      for (let idx = 0; idx < 20; idx++) {
        const matches = httpTesting.match(`/api/panel/${idx}`);
        totalRequests += matches.length;
        for (const req of matches) {
          if (req.cancelled) {
            totalCancelled++;
          } else {
            expect(req.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheBypass: true });
            req.flush({ idx, v: 2 });
          }
        }
      }

      expect(totalRequests).toBe(20);
      expect(totalCancelled).toBe(0);

      await Promise.resolve();
      expect(resources[0].value()).toEqual({ idx: 0, v: 2 });
      expect(resources[19].value()).toEqual({ idx: 19, v: 2 });
    } finally {
      if (visibilityDescriptor) {
        Object.defineProperty(document, 'visibilityState', visibilityDescriptor);
      } else {
        delete (document as unknown as Record<string, unknown>)['visibilityState'];
      }
      vi.useRealTimers();
    }
  });

  it('coalesces reverse-ordered focus then visibilitychange and resets on blur, hidden, or settle', async () => {
    vi.useFakeTimers();
    const visibilityDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    try {
      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ v: number }>('/api/coalesce', {
          refetchOnWindowFocus: true,
        }),
      );

      TestBed.tick();
      httpTesting.expectOne('/api/coalesce').flush({ v: 1 });
      await Promise.resolve();

      // Reverse order: window focus then visibilitychange (visible) 4ms later
      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      });
      window.dispatchEvent(new Event('focus'));
      TestBed.tick();
      vi.advanceTimersByTime(4);
      document.dispatchEvent(new Event('visibilitychange'));
      TestBed.tick();

      const firstFocusReq = httpTesting.expectOne('/api/coalesce');
      expect(firstFocusReq.cancelled).toBe(false);
      expect(firstFocusReq.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheBypass: true });
      firstFocusReq.flush({ v: 2 });
      await Promise.resolve();
      expect(res.value()).toEqual({ v: 2 });

      // After the triggered request settles, a standalone window focus still refetches
      window.dispatchEvent(new Event('focus'));
      TestBed.tick();
      const settledFocusReq = httpTesting.expectOne('/api/coalesce');
      expect(settledFocusReq.cancelled).toBe(false);
      settledFocusReq.flush({ v: 3 });
      await Promise.resolve();
      expect(res.value()).toEqual({ v: 3 });

      // Blur resets coalescing state so a subsequent focus refetches
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
      TestBed.tick();
      const afterBlurReq = httpTesting.expectOne('/api/coalesce');
      expect(afterBlurReq.cancelled).toBe(false);
      afterBlurReq.flush({ v: 4 });
      await Promise.resolve();
      expect(res.value()).toEqual({ v: 4 });
    } finally {
      if (visibilityDescriptor) {
        Object.defineProperty(document, 'visibilityState', visibilityDescriptor);
      } else {
        delete (document as unknown as Record<string, unknown>)['visibilityState'];
      }
      vi.useRealTimers();
    }
  });

  it('does not abort an in-flight request when an overlapping refetchInterval tick fires', async () => {
    vi.useFakeTimers();
    try {
      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ v: number }>('/api/slow', {
          refetchInterval: 1000,
        }),
      );

      TestBed.tick();
      httpTesting.expectOne('/api/slow').flush({ v: 1 });
      await Promise.resolve();

      // First interval tick starts a slow request
      vi.advanceTimersByTime(1000);
      TestBed.tick();
      const slowReq = httpTesting.expectOne('/api/slow');
      expect(slowReq.cancelled).toBe(false);

      // Next interval tick arrives while slowReq is still in-flight
      vi.advanceTimersByTime(1000);
      TestBed.tick();
      expect(slowReq.cancelled).toBe(false);
      httpTesting.expectNone('/api/slow');

      slowReq.flush({ v: 2 });
      await Promise.resolve();
      expect(res.value()).toEqual({ v: 2 });

      // Once settled, subsequent interval tick resumes normally
      vi.advanceTimersByTime(1000);
      TestBed.tick();
      const nextReq = httpTesting.expectOne('/api/slow');
      expect(nextReq.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheBypass: true });
      nextReq.flush({ v: 3 });
      await Promise.resolve();
      expect(res.value()).toEqual({ v: 3 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('skips refetchInterval ticks while hidden by default and resumes when visible', async () => {
    vi.useFakeTimers();
    const visibilityDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    try {
      const resources = Array.from({ length: 20 }, (_, idx) =>
        TestBed.runInInjectionContext(() =>
          workerHttpResource<{ idx: number; tick: number }>(`/api/poll/${idx}`, {
            refetchInterval: 10_000,
          }),
        ),
      );

      TestBed.tick();
      for (let idx = 0; idx < 20; idx++) {
        httpTesting.expectOne(`/api/poll/${idx}`).flush({ idx, tick: 0 });
      }
      await Promise.resolve();

      // Tab becomes hidden: 30 interval ticks (5 minutes) emit 0 requests
      Object.defineProperty(document, 'visibilityState', {
        value: 'hidden',
        configurable: true,
      });
      for (let tick = 0; tick < 30; tick++) {
        vi.advanceTimersByTime(10_000);
        TestBed.tick();
      }
      httpTesting.expectNone((r) => r.url.startsWith('/api/poll/'));

      // Restoring visibility to 'visible' resumes polling on subsequent ticks
      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      });
      vi.advanceTimersByTime(10_000);
      TestBed.tick();
      for (let idx = 0; idx < 20; idx++) {
        const req = httpTesting.expectOne(`/api/poll/${idx}`);
        expect(req.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheBypass: true });
        req.flush({ idx, tick: 1 });
      }
      await Promise.resolve();
      expect(resources[0].value()).toEqual({ idx: 0, tick: 1 });
    } finally {
      if (visibilityDescriptor) {
        Object.defineProperty(document, 'visibilityState', visibilityDescriptor);
      } else {
        delete (document as unknown as Record<string, unknown>)['visibilityState'];
      }
      vi.useRealTimers();
    }
  });

  it('continues polling while hidden when refetchIntervalInBackground is true (per-resource and defaults)', async () => {
    vi.useFakeTimers();
    const visibilityDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    try {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          ...withWorkerResourceDefaults({
            refetchInterval: 10_000,
            refetchIntervalInBackground: true,
          }).providers,
        ],
      });
      httpTesting = TestBed.inject(HttpTestingController);
      appRef = TestBed.inject(ApplicationRef);

      const bgRes = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ tick: number }>('/api/bg-default'),
      );
      TestBed.runInInjectionContext(() =>
        workerHttpResource<{ tick: number }>('/api/bg-opted-out', {
          refetchIntervalInBackground: false,
        }),
      );

      TestBed.tick();
      httpTesting.expectOne('/api/bg-default').flush({ tick: 0 });
      httpTesting.expectOne('/api/bg-opted-out').flush({ tick: 0 });
      await Promise.resolve();

      Object.defineProperty(document, 'visibilityState', {
        value: 'hidden',
        configurable: true,
      });

      let bgRequestCount = 0;
      for (let tick = 1; tick <= 30; tick++) {
        vi.advanceTimersByTime(10_000);
        TestBed.tick();
        const req = httpTesting.expectOne('/api/bg-default');
        expect(req.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheBypass: true });
        bgRequestCount++;
        req.flush({ tick });
        await Promise.resolve();
      }

      expect(bgRequestCount).toBe(30);
      expect(bgRes.value()).toEqual({ tick: 30 });
      httpTesting.expectNone('/api/bg-opted-out');
    } finally {
      if (visibilityDescriptor) {
        Object.defineProperty(document, 'visibilityState', visibilityDescriptor);
      } else {
        delete (document as unknown as Record<string, unknown>)['visibilityState'];
      }
      vi.useRealTimers();
    }
  });

  it('removes blur listener as well as focus, visibilitychange, and online listeners on destroy', async () => {
    const addWindowSpy = vi.spyOn(window, 'addEventListener');
    const removeWindowSpy = vi.spyOn(window, 'removeEventListener');
    const addDocSpy = vi.spyOn(document, 'addEventListener');
    const removeDocSpy = vi.spyOn(document, 'removeEventListener');

    try {
      const parentInjector = TestBed.inject(EnvironmentInjector);
      const childInjector = createEnvironmentInjector([], parentInjector);

      workerHttpResource<{ ok: boolean }>('/api/listeners', {
        injector: childInjector,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
      });

      TestBed.tick();
      httpTesting.expectOne('/api/listeners').flush({ ok: true });
      await appRef.whenStable();

      const addedWindowEvents = addWindowSpy.mock.calls.map(([event]) => event);
      expect(addedWindowEvents).toContain('focus');
      expect(addedWindowEvents).toContain('blur');
      expect(addedWindowEvents).toContain('online');
      expect(addDocSpy.mock.calls.map(([event]) => event)).toContain('visibilitychange');

      childInjector.destroy();

      const removedWindowEvents = removeWindowSpy.mock.calls.map(([event]) => event);
      expect(removedWindowEvents).toContain('focus');
      expect(removedWindowEvents).toContain('blur');
      expect(removedWindowEvents).toContain('online');
      expect(removeDocSpy.mock.calls.map(([event]) => event)).toContain('visibilitychange');
    } finally {
      addWindowSpy.mockRestore();
      removeWindowSpy.mockRestore();
      addDocSpy.mockRestore();
      removeDocSpy.mockRestore();
    }
  });

  describe('placeholderData and keepPreviousData', () => {
    it('reports isPlaceholderData() as false when no placeholderData is configured', async () => {
      const page = signal(1);
      const res: WorkerHttpResourceRef<{ page: number } | undefined> =
        TestBed.runInInjectionContext(() =>
          workerHttpResource<{ page: number }>(() => `/api/items?page=${page()}`),
        );

      expect(res.isPlaceholderData()).toBe(false);
      TestBed.tick();
      expect(res.isPlaceholderData()).toBe(false);

      httpTesting.expectOne('/api/items?page=1').flush({ page: 1 });
      await appRef.whenStable();
      expect(res.value()).toEqual({ page: 1 });
      expect(res.isPlaceholderData()).toBe(false);

      page.set(2);
      TestBed.tick();
      expect(res.value()).toBeUndefined();
      expect(res.isPlaceholderData()).toBe(false);

      httpTesting.expectOne('/api/items?page=2').flush({ page: 2 });
      await appRef.whenStable();
      expect(res.value()).toEqual({ page: 2 });
      expect(res.isPlaceholderData()).toBe(false);
    });

    it('retains previous page data with placeholderData: keepPreviousData during reactive transitions', async () => {
      const page = signal(1);
      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource<Array<{ id: number }>>(() => `/api/items?page=${page()}`, {
          placeholderData: keepPreviousData,
        }),
      );

      TestBed.tick();
      expect(res.isLoading()).toBe(true);
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.value()).toBeUndefined();

      httpTesting.expectOne('/api/items?page=1').flush([{ id: 1 }, { id: 2 }]);
      await appRef.whenStable();
      expect(res.value()).toEqual([{ id: 1 }, { id: 2 }]);
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.hasValue()).toBe(true);

      // Transition to page 2 — previous page stays visible with isPlaceholderData() === true
      page.set(2);
      TestBed.tick();
      const page2Req = httpTesting.expectOne('/api/items?page=2');
      expect(res.isLoading()).toBe(true);
      expect(res.status()).toBe('loading');
      expect(res.isPlaceholderData()).toBe(true);
      expect(res.hasValue()).toBe(true);
      expect(res.value()).toEqual([{ id: 1 }, { id: 2 }]);

      // Page 2 resolves — swaps to fresh data and clears placeholder flag
      page2Req.flush([{ id: 3 }, { id: 4 }]);
      await appRef.whenStable();
      expect(res.isLoading()).toBe(false);
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.value()).toEqual([{ id: 3 }, { id: 4 }]);
    });

    it('retains previous data even when value() is not read before changing the reactive signal', async () => {
      const page = signal(1);
      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ page: number }>(() => `/api/unread?page=${page()}`, {
          placeholderData: keepPreviousData,
        }),
      );

      TestBed.tick();
      httpTesting.expectOne('/api/unread?page=1').flush({ page: 1 });
      await appRef.whenStable();

      // Change page without ever reading res.value() after page 1 resolved
      page.set(2);
      TestBed.tick();
      const page2Req = httpTesting.expectOne('/api/unread?page=2');
      expect(res.isPlaceholderData()).toBe(true);
      expect(res.value()).toEqual({ page: 1 });

      page2Req.flush({ page: 2 });
      await appRef.whenStable();
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.value()).toEqual({ page: 2 });
    });

    it('serves static placeholderData before initial load and transitions isPlaceholderData from true to false', async () => {
      const preview = { id: 42, title: 'Preview', loaded: false };
      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ id: number; title: string; loaded: boolean }>('/api/item/42', {
          placeholderData: preview,
        }),
      );

      TestBed.tick();
      const req = httpTesting.expectOne('/api/item/42');
      expect(res.isLoading()).toBe(true);
      expect(res.isPlaceholderData()).toBe(true);
      expect(res.hasValue()).toBe(true);
      expect(res.value()).toEqual(preview);

      req.flush({ id: 42, title: 'Real Title', loaded: true });
      await appRef.whenStable();
      expect(res.isLoading()).toBe(false);
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.value()).toEqual({ id: 42, title: 'Real Title', loaded: true });
    });

    it('supports callback placeholderData receiving undefined initially and previousData on subsequent loads', async () => {
      const receivedPrev: Array<{ id: number } | undefined> = [];
      const itemId = signal(1);
      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ id: number }>(() => `/api/detail/${itemId()}`, {
          placeholderData: (prev) => {
            receivedPrev.push(prev);
            return prev ?? { id: 0 };
          },
        }),
      );

      TestBed.tick();
      const req1 = httpTesting.expectOne('/api/detail/1');
      expect(res.isPlaceholderData()).toBe(true);
      expect(res.value()).toEqual({ id: 0 });
      expect(receivedPrev[0]).toBeUndefined();

      req1.flush({ id: 1 });
      await appRef.whenStable();
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.value()).toEqual({ id: 1 });

      itemId.set(2);
      TestBed.tick();
      const req2 = httpTesting.expectOne('/api/detail/2');
      expect(res.isPlaceholderData()).toBe(true);
      expect(res.value()).toEqual({ id: 1 });
      expect(receivedPrev[receivedPrev.length - 1]).toEqual({ id: 1 });

      req2.flush({ id: 2 });
      await appRef.whenStable();
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.value()).toEqual({ id: 2 });
    });

    it('clears placeholder state and returns undefined or defaultValue when reactive factory returns undefined', async () => {
      const itemId = signal<number | undefined>(1);
      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ id: number }>(
          () => {
            const id = itemId();
            return id !== undefined ? `/api/items/${id}` : undefined;
          },
          {
            defaultValue: { id: -1 },
            placeholderData: keepPreviousData,
          },
        ),
      );

      TestBed.tick();
      httpTesting.expectOne('/api/items/1').flush({ id: 1 });
      await appRef.whenStable();
      expect(res.value()).toEqual({ id: 1 });

      // Return undefined -> idle state, no placeholder data, defaultValue exposed
      itemId.set(undefined);
      TestBed.tick();
      expect(res.status()).toBe('idle');
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.value()).toEqual({ id: -1 });

      // Subsequent load does not leak pre-idle data
      itemId.set(2);
      TestBed.tick();
      const req2 = httpTesting.expectOne('/api/items/2');
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.value()).toEqual({ id: -1 });

      req2.flush({ id: 2 });
      await appRef.whenStable();
      expect(res.value()).toEqual({ id: 2 });
    });

    it('clears placeholder state and exposes error state without stale placeholder data on HTTP failure', async () => {
      const page = signal(1);
      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ page: number }>(() => `/api/items?page=${page()}`, {
          placeholderData: keepPreviousData,
        }),
      );

      TestBed.tick();
      httpTesting.expectOne('/api/items?page=1').flush({ page: 1 });
      await appRef.whenStable();
      expect(res.value()).toEqual({ page: 1 });

      page.set(2);
      TestBed.tick();
      const req2 = httpTesting.expectOne('/api/items?page=2');
      expect(res.isPlaceholderData()).toBe(true);
      expect(res.value()).toEqual({ page: 1 });

      req2.flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
      await appRef.whenStable();

      expect(res.status()).toBe('error');
      expect(res.error()).toBeDefined();
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.hasValue()).toBe(false);
    });

    it('applies keepPreviousData by default via withWorkerResourceDefaults unless overridden with placeholderData: undefined', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          ...withWorkerResourceDefaults({ keepPreviousData: true }).providers,
        ],
      });
      httpTesting = TestBed.inject(HttpTestingController);
      appRef = TestBed.inject(ApplicationRef);

      const page = signal(1);
      const inherited = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ page: number }>(() => `/api/default-keep?page=${page()}`),
      );
      const optedOut = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ page: number }>(() => `/api/opt-out?page=${page()}`, {
          placeholderData: undefined,
        }),
      );

      TestBed.tick();
      httpTesting.expectOne('/api/default-keep?page=1').flush({ page: 1 });
      httpTesting.expectOne('/api/opt-out?page=1').flush({ page: 1 });
      await appRef.whenStable();

      page.set(2);
      TestBed.tick();
      const inheritedReq2 = httpTesting.expectOne('/api/default-keep?page=2');
      const optedOutReq2 = httpTesting.expectOne('/api/opt-out?page=2');

      expect(inherited.isPlaceholderData()).toBe(true);
      expect(inherited.value()).toEqual({ page: 1 });

      expect(optedOut.isPlaceholderData()).toBe(false);
      expect(optedOut.value()).toBeUndefined();

      inheritedReq2.flush({ page: 2 });
      optedOutReq2.flush({ page: 2 });
      await appRef.whenStable();

      expect(inherited.isPlaceholderData()).toBe(false);
      expect(inherited.value()).toEqual({ page: 2 });
      expect(optedOut.isPlaceholderData()).toBe(false);
      expect(optedOut.value()).toEqual({ page: 2 });
    });

    it('preserves WritableSignal value, set, update, reload, asReadonly, and destroy compatibility', async () => {
      const page = signal(1);
      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ count: number }>(() => `/api/counter?page=${page()}`, {
          placeholderData: keepPreviousData,
        }),
      );

      expect(isSignal(res.value)).toBe(true);
      expect(isSignal(res.isPlaceholderData)).toBe(true);

      TestBed.tick();
      httpTesting.expectOne('/api/counter?page=1').flush({ count: 10 });
      await appRef.whenStable();
      expect(res.value()).toEqual({ count: 10 });

      // Reload retains previous value with isPlaceholderData() === true
      expect(res.reload()).toBe(true);
      TestBed.tick();
      const reloadReq = httpTesting.expectOne('/api/counter?page=1');
      expect(res.status()).toBe('reloading');
      expect(res.isPlaceholderData()).toBe(true);
      expect(res.value()).toEqual({ count: 10 });
      expect(res.asReadonly().value()).toEqual({ count: 10 });
      expect(res.value.asReadonly()()).toEqual({ count: 10 });

      reloadReq.flush({ count: 20 });
      await appRef.whenStable();
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.value()).toEqual({ count: 20 });

      // Local set and update clear placeholder state and write through to resourceRef
      res.set({ count: 25 });
      expect(res.status()).toBe('local');
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.value()).toEqual({ count: 25 });

      res.update((prev) => ({ count: (prev?.count ?? 0) + 5 }));
      expect(res.value()).toEqual({ count: 30 });

      res.value.set({ count: 35 });
      expect(res.value()).toEqual({ count: 35 });

      res.value.update((prev) => ({ count: (prev?.count ?? 0) + 1 }));
      expect(res.value()).toEqual({ count: 36 });

      res.destroy();
      expect(res.status()).toBe('idle');
      expect(res.isPlaceholderData()).toBe(false);
    });

    it('aligns snapshot() and asReadonly().snapshot() with static placeholderData during loading and reverts once resolved', async () => {
      const preview = { id: 42, title: 'Preview' };
      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ id: number; title: string }>('/api/snapshot-static', {
          placeholderData: preview,
        }),
      );
      const readonlyRes = res.asReadonly();

      TestBed.tick();
      const req = httpTesting.expectOne('/api/snapshot-static');
      expect(res.isPlaceholderData()).toBe(true);
      expect(res.snapshot()).toEqual({ status: 'loading', value: preview });
      expect(readonlyRes.snapshot()).toEqual({ status: 'loading', value: preview });

      req.flush({ id: 42, title: 'Loaded' });
      await appRef.whenStable();
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.snapshot()).toEqual({ status: 'resolved', value: { id: 42, title: 'Loaded' } });
      expect(readonlyRes.snapshot()).toEqual({
        status: 'resolved',
        value: { id: 42, title: 'Loaded' },
      });
    });

    it('aligns snapshot() and asReadonly().snapshot() with keepPreviousData during loading and reloading and reverts on resolved, local, idle, and error', async () => {
      const page = signal<number | undefined>(1);
      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ page: number }>(
          () => (page() !== undefined ? `/api/snapshot-items?page=${page()}` : undefined),
          {
            placeholderData: keepPreviousData,
          },
        ),
      );
      const readonlyRes = res.asReadonly();

      // Initial load: no previous data yet -> raw loading snapshot with undefined value
      TestBed.tick();
      const page1Req = httpTesting.expectOne('/api/snapshot-items?page=1');
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.snapshot()).toEqual({ status: 'loading', value: undefined });
      expect(readonlyRes.snapshot()).toEqual({ status: 'loading', value: undefined });

      page1Req.flush({ page: 1 });
      await appRef.whenStable();
      expect(res.snapshot()).toEqual({ status: 'resolved', value: { page: 1 } });
      expect(readonlyRes.snapshot()).toEqual({ status: 'resolved', value: { page: 1 } });

      // Reactive transition -> loading with active keepPreviousData
      page.set(2);
      TestBed.tick();
      const page2Req = httpTesting.expectOne('/api/snapshot-items?page=2');
      expect(res.isPlaceholderData()).toBe(true);
      expect(res.snapshot()).toEqual({ status: 'loading', value: { page: 1 } });
      expect(readonlyRes.snapshot()).toEqual({ status: 'loading', value: { page: 1 } });

      page2Req.flush({ page: 2 });
      await appRef.whenStable();
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.snapshot()).toEqual({ status: 'resolved', value: { page: 2 } });
      expect(readonlyRes.snapshot()).toEqual({ status: 'resolved', value: { page: 2 } });

      // Manual reload -> reloading with active keepPreviousData
      expect(res.reload()).toBe(true);
      TestBed.tick();
      const reloadReq = httpTesting.expectOne('/api/snapshot-items?page=2');
      expect(res.isPlaceholderData()).toBe(true);
      expect(res.snapshot()).toEqual({ status: 'reloading', value: { page: 2 } });
      expect(readonlyRes.snapshot()).toEqual({ status: 'reloading', value: { page: 2 } });

      reloadReq.flush({ page: 20 });
      await appRef.whenStable();
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.snapshot()).toEqual({ status: 'resolved', value: { page: 20 } });
      expect(readonlyRes.snapshot()).toEqual({ status: 'resolved', value: { page: 20 } });

      // Local write -> local snapshot
      res.set({ page: 99 });
      expect(res.snapshot()).toEqual({ status: 'local', value: { page: 99 } });
      expect(readonlyRes.snapshot()).toEqual({ status: 'local', value: { page: 99 } });

      // Idle -> raw idle snapshot
      page.set(undefined);
      TestBed.tick();
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.snapshot()).toEqual({ status: 'idle', value: undefined });
      expect(readonlyRes.snapshot()).toEqual({ status: 'idle', value: undefined });

      // Error -> raw error snapshot (no stale placeholder)
      page.set(3);
      TestBed.tick();
      const errReq = httpTesting.expectOne('/api/snapshot-items?page=3');
      errReq.flush('Boom', { status: 500, statusText: 'Internal Server Error' });
      await appRef.whenStable();

      const errSnap = res.snapshot();
      const readonlyErrSnap = readonlyRes.snapshot();
      expect(res.isPlaceholderData()).toBe(false);
      expect(errSnap.status).toBe('error');
      expect('error' in errSnap && errSnap.error).toBeDefined();
      expect(readonlyErrSnap).toBe(errSnap);
    });
  });

  describe('manual destroy() cleanup and idempotency', () => {
    function createWorkerBackendInjector(
      cacheInvalidations$: Subject<WorkerHttpCacheInvalidationEvent>,
    ): EnvironmentInjector {
      const parentInjector = TestBed.inject(EnvironmentInjector);
      const baseBackend = TestBed.inject(HttpBackend);
      const workerCapableBackend: HttpBackend & WorkerHttpBackendCapabilities = {
        handle: (req) => baseBackend.handle(req),
        cacheInvalidations$: cacheInvalidations$.asObservable(),
        resolveWorkerTarget: (_url, explicitWorker) => explicitWorker ?? 'api',
        invalidateCache: vi.fn().mockResolvedValue({ workerIds: ['api'], evictedCount: 1 }),
        clearCache: vi.fn().mockResolvedValue({ workerIds: ['api'], evictedCount: 1 }),
      };
      return createEnvironmentInjector(
        [{ provide: HttpBackend, useValue: workerCapableBackend }],
        parentInjector,
      );
    }

    it.each([
      { mode: 'non-placeholder', placeholderData: undefined },
      { mode: 'placeholderData', placeholderData: keepPreviousData },
    ])(
      'releases interval timers, browser listeners, and cacheInvalidations$ subscriptions immediately on manual destroy() in $mode mode',
      async ({ placeholderData }) => {
        vi.useFakeTimers();
        const removeWindowSpy = vi.spyOn(window, 'removeEventListener');
        const removeDocSpy = vi.spyOn(document, 'removeEventListener');
        const cacheInvalidations$ = new Subject<WorkerHttpCacheInvalidationEvent>();
        const childInjector = createWorkerBackendInjector(cacheInvalidations$);

        try {
          const res = workerHttpResource<{ tick: number }>('/api/manual-destroy', {
            injector: childInjector,
            refetchOnInvalidate: true,
            refetchOnWindowFocus: true,
            refetchOnReconnect: true,
            refetchInterval: 1000,
            ...(placeholderData !== undefined ? { placeholderData } : {}),
          });

          TestBed.tick();
          httpTesting.expectOne('/api/manual-destroy').flush({ tick: 1 });
          await Promise.resolve();
          expect(res.value()).toEqual({ tick: 1 });
          expect(cacheInvalidations$.observed).toBe(true);

          // Queue an invalidation reload microtask, then manually destroy before it flushes
          cacheInvalidations$.next({
            filter: { url: '/api/manual-destroy' },
            worker: 'api',
            evictedCount: 1,
          });
          res.destroy();

          // Subscription is immediately unsubscribed and queued microtask aborts
          expect(cacheInvalidations$.observed).toBe(false);
          await Promise.resolve();
          TestBed.tick();
          httpTesting.expectNone('/api/manual-destroy');

          const removedWindowAfterFirst = removeWindowSpy.mock.calls.map(([event]) => event);
          expect(removedWindowAfterFirst.filter((e) => e === 'focus')).toHaveLength(1);
          expect(removedWindowAfterFirst.filter((e) => e === 'blur')).toHaveLength(1);
          expect(removedWindowAfterFirst.filter((e) => e === 'online')).toHaveLength(1);
          expect(
            removeDocSpy.mock.calls.map(([event]) => event).filter((e) => e === 'visibilitychange'),
          ).toHaveLength(1);

          // Further timers, focus/reconnect events, and invalidations must not trigger requests
          vi.advanceTimersByTime(5000);
          window.dispatchEvent(new Event('focus'));
          window.dispatchEvent(new Event('online'));
          document.dispatchEvent(new Event('visibilitychange'));
          cacheInvalidations$.next({
            filter: { url: '/api/manual-destroy' },
            worker: 'api',
            evictedCount: 1,
          });
          await Promise.resolve();
          TestBed.tick();
          httpTesting.expectNone('/api/manual-destroy');

          // Repeated destroy() calls and subsequent injector destruction must be idempotent
          res.destroy();
          childInjector.destroy();

          const removedWindowAfterRepeated = removeWindowSpy.mock.calls.map(([event]) => event);
          expect(removedWindowAfterRepeated.filter((e) => e === 'focus')).toHaveLength(1);
          expect(removedWindowAfterRepeated.filter((e) => e === 'blur')).toHaveLength(1);
          expect(removedWindowAfterRepeated.filter((e) => e === 'online')).toHaveLength(1);
          expect(
            removeDocSpy.mock.calls.map(([event]) => event).filter((e) => e === 'visibilitychange'),
          ).toHaveLength(1);
        } finally {
          removeWindowSpy.mockRestore();
          removeDocSpy.mockRestore();
          vi.useRealTimers();
        }
      },
    );
  });

  describe('sub-constructors (.text, .blob, .arrayBuffer)', () => {
    it('workerHttpResource.text() sends responseType text and merges worker options and context', async () => {
      const callerContext = new HttpContext().set(CUSTOM_FLAG, 'text-flag');

      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource.text('/api/readme', {
          worker: 'text-worker',
          timeout: 3000,
          context: callerContext,
          workerContext: { cacheTags: ['docs'] },
        }),
      );

      TestBed.tick();

      const req = httpTesting.expectOne('/api/readme');
      expect(req.request.responseType).toBe('text');
      expect(req.request.context.get(WORKER_TARGET)).toBe('text-worker');
      expect(req.request.context.get(WORKER_HTTP_TIMEOUT)).toBe(3000);
      expect(req.request.context.get(CUSTOM_FLAG)).toBe('text-flag');
      expect(req.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheTags: ['docs'] });

      req.flush('# Hello Worker');
      await appRef.whenStable();
      const value: string | undefined = res.value();
      expect(value).toBe('# Hello Worker');
    });

    it('workerHttpResource.text() supports placeholderData: keepPreviousData and isPlaceholderData()', async () => {
      const docSlug = signal('intro');
      const res: WorkerHttpResourceRef<string | undefined> = TestBed.runInInjectionContext(() =>
        workerHttpResource.text(() => `/api/docs/${docSlug()}.md`, {
          placeholderData: keepPreviousData,
        }),
      );

      TestBed.tick();
      httpTesting.expectOne('/api/docs/intro.md').flush('# Intro');
      await appRef.whenStable();
      expect(res.value()).toBe('# Intro');
      expect(res.isPlaceholderData()).toBe(false);

      docSlug.set('guide');
      TestBed.tick();
      const guideReq = httpTesting.expectOne('/api/docs/guide.md');
      expect(guideReq.request.responseType).toBe('text');
      expect(res.isPlaceholderData()).toBe(true);
      expect(res.value()).toBe('# Intro');

      guideReq.flush('# Guide');
      await appRef.whenStable();
      expect(res.isPlaceholderData()).toBe(false);
      expect(res.value()).toBe('# Guide');
    });

    it('workerHttpResource.text() supports parse and defaultValue when reactive factory is undefined', async () => {
      const enabled = signal(false);

      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource.text(
          () => (enabled() ? { url: '/api/lines', worker: 'text-worker' } : undefined),
          {
            parse: (raw: string) => raw.split('\n').filter(Boolean),
            defaultValue: ['fallback'],
          },
        ),
      );

      TestBed.tick();
      httpTesting.expectNone('/api/lines');
      expect(res.status()).toBe('idle');
      const initialValue: string[] = res.value();
      expect(initialValue).toEqual(['fallback']);

      enabled.set(true);
      TestBed.tick();

      const req = httpTesting.expectOne('/api/lines');
      expect(req.request.responseType).toBe('text');
      expect(req.request.context.get(WORKER_TARGET)).toBe('text-worker');
      req.flush('alpha\nbeta\n');
      await appRef.whenStable();
      expect(res.value()).toEqual(['alpha', 'beta']);
    });

    it('workerHttpResource.text() refetches with one-shot cacheBypass on window focus', async () => {
      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource.text('/api/changelog', {
          worker: 'docs',
          workerContext: { cacheTags: ['changelog'] },
          refetchOnWindowFocus: true,
        }),
      );

      TestBed.tick();
      const firstReq = httpTesting.expectOne('/api/changelog');
      expect(firstReq.request.responseType).toBe('text');
      expect(firstReq.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({
        cacheTags: ['changelog'],
      });
      firstReq.flush('v1');
      await appRef.whenStable();
      expect(res.value()).toBe('v1');

      window.dispatchEvent(new Event('focus'));
      TestBed.tick();
      const focusReq = httpTesting.expectOne('/api/changelog');
      expect(focusReq.request.responseType).toBe('text');
      expect(focusReq.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({
        cacheTags: ['changelog'],
        cacheBypass: true,
      });
      focusReq.flush('v2');
      await appRef.whenStable();
      expect(res.value()).toBe('v2');

      res.reload();
      TestBed.tick();
      const reloadReq = httpTesting.expectOne('/api/changelog');
      expect(reloadReq.request.responseType).toBe('text');
      expect(reloadReq.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({
        cacheTags: ['changelog'],
      });
      reloadReq.flush('v3');
      await appRef.whenStable();
      expect(res.value()).toBe('v3');
    });

    it('workerHttpResource.blob() sends responseType blob, merges worker context, and supports parse/defaultValue', async () => {
      const docId = signal<string | undefined>(undefined);

      const rawRes = TestBed.runInInjectionContext(() =>
        workerHttpResource.blob('/api/avatar.png', {
          worker: 'media',
          timeout: 6000,
          workerContext: { cacheTags: ['media'] },
        }),
      );

      const parsedRes = TestBed.runInInjectionContext(() =>
        workerHttpResource.blob(
          () => {
            const id = docId();
            return id ? { url: `/api/files/${id}`, worker: 'media' } : undefined;
          },
          {
            parse: (blob: Blob) => ({ size: blob.size, type: blob.type }),
            defaultValue: { size: 0, type: 'empty' },
          },
        ),
      );

      TestBed.tick();
      const rawReq = httpTesting.expectOne('/api/avatar.png');
      expect(rawReq.request.responseType).toBe('blob');
      expect(rawReq.request.context.get(WORKER_TARGET)).toBe('media');
      expect(rawReq.request.context.get(WORKER_HTTP_TIMEOUT)).toBe(6000);
      expect(rawReq.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheTags: ['media'] });

      const pngBlob = new Blob(['png-bytes'], { type: 'image/png' });
      rawReq.flush(pngBlob);
      await appRef.whenStable();
      const blobValue: Blob | undefined = rawRes.value();
      expect(blobValue).toBeInstanceOf(Blob);
      expect(blobValue?.type).toBe('image/png');

      expect(parsedRes.status()).toBe('idle');
      expect(parsedRes.value()).toEqual({ size: 0, type: 'empty' });

      docId.set('report-1');
      TestBed.tick();
      const parsedReq = httpTesting.expectOne('/api/files/report-1');
      expect(parsedReq.request.responseType).toBe('blob');
      expect(parsedReq.request.context.get(WORKER_TARGET)).toBe('media');
      const pdfBlob = new Blob(['pdf-content'], { type: 'application/pdf' });
      parsedReq.flush(pdfBlob);
      await appRef.whenStable();
      expect(parsedRes.value()).toEqual({ size: pdfBlob.size, type: 'application/pdf' });
    });

    it('workerHttpResource.arrayBuffer() sends responseType arraybuffer, merges worker context, and supports parse/defaultValue', async () => {
      const chunkId = signal<number | undefined>(undefined);

      const rawRes = TestBed.runInInjectionContext(() =>
        workerHttpResource.arrayBuffer('/api/binary', {
          worker: 'binary-worker',
          timeout: 7000,
          workerContext: { cacheTags: ['binary'] },
        }),
      );

      const parsedRes = TestBed.runInInjectionContext(() =>
        workerHttpResource.arrayBuffer(
          () => {
            const id = chunkId();
            return id !== undefined
              ? { url: `/api/chunks/${id}`, worker: 'binary-worker' }
              : undefined;
          },
          {
            parse: (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer)),
            defaultValue: [] as number[],
          },
        ),
      );

      TestBed.tick();
      const rawReq = httpTesting.expectOne('/api/binary');
      expect(rawReq.request.responseType).toBe('arraybuffer');
      expect(rawReq.request.context.get(WORKER_TARGET)).toBe('binary-worker');
      expect(rawReq.request.context.get(WORKER_HTTP_TIMEOUT)).toBe(7000);
      expect(rawReq.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheTags: ['binary'] });

      const payload = new Uint8Array([1, 2, 3, 4]).buffer;
      rawReq.flush(payload);
      await appRef.whenStable();
      const bufferValue: ArrayBuffer | undefined = rawRes.value();
      expect(bufferValue).toBeInstanceOf(ArrayBuffer);
      expect(Array.from(new Uint8Array(bufferValue!))).toEqual([1, 2, 3, 4]);

      expect(parsedRes.status()).toBe('idle');
      expect(parsedRes.value()).toEqual([]);

      chunkId.set(9);
      TestBed.tick();
      const parsedReq = httpTesting.expectOne('/api/chunks/9');
      expect(parsedReq.request.responseType).toBe('arraybuffer');
      expect(parsedReq.request.context.get(WORKER_TARGET)).toBe('binary-worker');
      parsedReq.flush(new Uint8Array([10, 20, 30]).buffer);
      await appRef.whenStable();
      expect(parsedRes.value()).toEqual([10, 20, 30]);
    });

    it('resets pending cache bypass when a sub-constructor reactive factory transitions to undefined', async () => {
      const active = signal(true);

      const res = TestBed.runInInjectionContext(() =>
        workerHttpResource.text(() => (active() ? '/api/ephemeral-text' : undefined), {
          refetchOnWindowFocus: true,
        }),
      );

      TestBed.tick();
      httpTesting.expectOne('/api/ephemeral-text').flush('initial');
      await appRef.whenStable();
      expect(res.value()).toBe('initial');

      // Trigger focus reload while active, then immediately go idle before tick flushes
      window.dispatchEvent(new Event('focus'));
      active.set(false);
      TestBed.tick();
      httpTesting.expectNone('/api/ephemeral-text');
      expect(res.status()).toBe('idle');

      // Re-enabling must not carry over the stale cacheBypass flag
      active.set(true);
      TestBed.tick();
      const req = httpTesting.expectOne('/api/ephemeral-text');
      expect(req.request.responseType).toBe('text');
      expect(req.request.context.has(WORKER_HTTP_CONTEXT)).toBe(false);
      req.flush('re-enabled');
      await appRef.whenStable();
      expect(res.value()).toBe('re-enabled');
    });
  });
});
