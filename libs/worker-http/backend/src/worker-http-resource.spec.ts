import '@angular/compiler';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ApplicationRef, signal } from '@angular/core';
import { HttpContext, HttpContextToken, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { workerHttpResource } from './worker-http-resource';
import { WORKER_HTTP_TIMEOUT, WORKER_TARGET } from './worker-http-tokens';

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
});
