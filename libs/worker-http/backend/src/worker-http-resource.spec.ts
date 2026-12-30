import '@angular/compiler';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  ApplicationRef,
  EnvironmentInjector,
  PLATFORM_ID,
  createEnvironmentInjector,
  signal,
} from '@angular/core';
import { HttpContext, HttpContextToken, HttpParams, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { workerHttpResource } from './worker-http-resource';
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
});
