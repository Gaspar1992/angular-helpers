// @vitest-environment jsdom
import '@angular/compiler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  ApplicationRef,
  EnvironmentInjector,
  PLATFORM_ID,
  createEnvironmentInjector,
} from '@angular/core';
import {
  HttpBackend,
  HttpContext,
  HttpContextToken,
  HttpErrorResponse,
  HttpHeaders,
  HttpParams,
  provideHttpClient,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import {
  InMemoryQueueStore,
  attachPortLoop,
  cacheInterceptor,
  createWorkerCacheRegistry,
  offlineSyncQueueInterceptor,
  runWithCacheRegistry,
  type SerializableRequest,
  type SerializableResponse,
} from '@angular-helpers/worker-http/interceptors';
import { buildChain } from '../../interceptors/src/worker-fetch-executor';

import {
  WORKER_HTTP_CONTEXT,
  WORKER_HTTP_SIGNAL,
  WORKER_HTTP_TIMEOUT,
  WORKER_TARGET,
  WorkerHttpBackend,
  WorkerHttpClient,
  provideWorkerHttpClient,
  withWorkerConfigs,
  withWorkerRoutes,
  workerHttpMutation,
  workerHttpResource,
  type WorkerHttpCacheInvalidationEvent,
  type WorkerHttpMutation,
  type WorkerHttpMutationOptions,
  type WorkerHttpMutationRequest,
  type WorkerHttpOfflineQueuedResponse,
} from './index';

const CUSTOM_FLAG = new HttpContextToken<string>(() => 'default');
const SECOND_FLAG = new HttpContextToken<number>(() => 0);
const WORKER_URL = new URL('https://example.test/mutation.worker.js');

function createWiredWorkerClass(
  networkHandler: (req: SerializableRequest) => Promise<SerializableResponse>,
  options?: {
    includeOfflineSync?: boolean;
    queueStore?: InMemoryQueueStore;
  },
) {
  class WiredWorker {
    private readonly mainListeners = new Map<string, Set<(event: unknown) => void>>();
    private readonly workerListeners = new Map<string, Set<(event: unknown) => void>>();
    private readonly dispose: () => void;

    constructor(
      public readonly scriptUrl: string | URL,
      public readonly opts?: unknown,
    ) {
      const registry = createWorkerCacheRegistry();
      const interceptors = runWithCacheRegistry(registry, () => [
        cacheInterceptor({ ttl: 60_000 }),
        ...(options?.includeOfflineSync
          ? [offlineSyncQueueInterceptor({ store: options.queueStore ?? new InMemoryQueueStore() })]
          : []),
      ]);
      const chain = buildChain(interceptors, (req) => networkHandler(req));

      const workerSidePort = {
        addEventListener: (type: string, listener: (e: unknown) => void) => {
          if (!this.workerListeners.has(type)) this.workerListeners.set(type, new Set());
          this.workerListeners.get(type)!.add(listener);
        },
        removeEventListener: (type: string, listener: (e: unknown) => void) => {
          this.workerListeners.get(type)?.delete(listener);
        },
        postMessage: (data: unknown) => {
          queueMicrotask(() => {
            for (const listener of this.mainListeners.get('message') ?? []) {
              listener({ data });
            }
          });
        },
      };

      this.dispose = attachPortLoop(workerSidePort, chain, registry);
    }

    addEventListener(type: string, listener: (event: unknown) => void): void {
      if (!this.mainListeners.has(type)) this.mainListeners.set(type, new Set());
      this.mainListeners.get(type)!.add(listener);
    }

    removeEventListener(type: string, listener: (event: unknown) => void): void {
      this.mainListeners.get(type)?.delete(listener);
    }

    postMessage(data: unknown): void {
      queueMicrotask(() => {
        for (const listener of this.workerListeners.get('message') ?? []) {
          listener({ data });
        }
      });
    }

    terminate(): void {
      this.dispose();
    }
  }

  return { WiredWorker };
}

describe('workerHttpMutation (unit)', () => {
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), WorkerHttpClient],
    });
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    try {
      httpTesting.verify();
    } finally {
      TestBed.resetTestingModule();
    }
  });

  it('sends declarative POST/PATCH/DELETE requests with headers, params, body, and default POST method', async () => {
    const createMutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<{ name: string }, { id: number; name: string }>((input) => ({
        url: '/api/items',
        body: input,
        headers: new HttpHeaders({ 'X-Custom': '1' }),
        params: new HttpParams().set('draft', 'true'),
      })),
    );

    expect(createMutation.status()).toBe('idle');
    expect(createMutation.isPending()).toBe(false);
    expect(createMutation.isQueued()).toBe(false);

    const pending = createMutation.mutate({ name: 'Widget' });
    expect(createMutation.status()).toBe('pending');
    expect(createMutation.isPending()).toBe(true);

    const req = httpTesting.expectOne('/api/items?draft=true');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ name: 'Widget' });
    expect(req.request.headers.get('X-Custom')).toBe('1');
    expect(req.request.context.get(WORKER_TARGET)).toBeNull();
    expect(req.request.context.get(WORKER_HTTP_SIGNAL)).toBeInstanceOf(AbortSignal);

    req.flush({ id: 10, name: 'Widget' });
    const result = await pending;

    expect(result).toEqual({ id: 10, name: 'Widget' });
    expect(createMutation.status()).toBe('success');
    expect(createMutation.isPending()).toBe(false);
    expect(createMutation.value()).toEqual({ id: 10, name: 'Widget' });
    expect(createMutation.error()).toBeUndefined();
    expect(createMutation.isQueued()).toBe(false);

    const patchMutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<{ id: number; title: string }, { id: number; title: string }>((input) => ({
        method: 'PATCH',
        url: `/api/items/${input.id}`,
        body: { title: input.title },
      })),
    );

    const patchPromise = patchMutation.mutateAsync({ id: 10, title: 'Updated' });
    const patchReq = httpTesting.expectOne('/api/items/10');
    expect(patchReq.request.method).toBe('PATCH');
    expect(patchReq.request.body).toEqual({ title: 'Updated' });
    patchReq.flush({ id: 10, title: 'Updated' });

    await expect(patchPromise).resolves.toEqual({ id: 10, title: 'Updated' });
  });

  it('supports void input mutations without arguments', async () => {
    const logoutMutation: WorkerHttpMutation<void, { ok: boolean }> = TestBed.runInInjectionContext(
      () =>
        workerHttpMutation<void, { ok: boolean }>(() => ({
          method: 'POST',
          url: '/api/logout',
        })),
    );

    const p = logoutMutation.mutateAsync();
    const req = httpTesting.expectOne('/api/logout');
    req.flush({ ok: true });
    await expect(p).resolves.toEqual({ ok: true });
  });

  it('merges worker routing, timeout, context, and workerContext without mutating caller HttpContext', async () => {
    const baseContext = new HttpContext()
      .set(CUSTOM_FLAG, 'base')
      .set(SECOND_FLAG, 42)
      .set(WORKER_HTTP_CONTEXT, { fromBaseToken: true, shared: 'base' });
    const reqContext = new HttpContext()
      .set(CUSTOM_FLAG, 'request')
      .set(WORKER_HTTP_CONTEXT, { fromReqToken: true });
    const baseWorkerCtx = { traceId: 't-base', shared: 'base-opt' };
    const reqWorkerCtx = { traceId: 't-req', extra: 123 };

    const options: WorkerHttpMutationOptions<{ ok: boolean }, HttpErrorResponse, { id: string }> = {
      worker: 'worker-default',
      timeout: 5000,
      context: baseContext,
      workerContext: baseWorkerCtx,
    };

    const mutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<{ id: string }, { ok: boolean }>(
        (input): WorkerHttpMutationRequest => ({
          method: 'PUT',
          url: `/api/items/${input.id}`,
          body: input,
          worker: 'worker-override',
          timeout: 1500,
          context: reqContext,
          workerContext: reqWorkerCtx,
        }),
        options,
      ),
    );

    const promise = mutation.mutate({ id: '99' });
    const req = httpTesting.expectOne('/api/items/99');

    expect(req.request.context).not.toBe(baseContext);
    expect(req.request.context).not.toBe(reqContext);
    expect(req.request.context.get(WORKER_TARGET)).toBe('worker-override');
    expect(req.request.context.get(WORKER_HTTP_TIMEOUT)).toBe(1500);
    expect(req.request.context.get(WORKER_HTTP_SIGNAL)).toBeInstanceOf(AbortSignal);
    expect(req.request.context.get(CUSTOM_FLAG)).toBe('request');
    expect(req.request.context.get(SECOND_FLAG)).toBe(42);
    expect(req.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({
      fromBaseToken: true,
      shared: 'base-opt',
      fromReqToken: true,
      traceId: 't-req',
      extra: 123,
    });

    // Caller contexts and workerContext objects must remain untouched
    expect(baseContext.has(WORKER_TARGET)).toBe(false);
    expect(baseContext.has(WORKER_HTTP_TIMEOUT)).toBe(false);
    expect(baseContext.has(WORKER_HTTP_SIGNAL)).toBe(false);
    expect(baseContext.get(CUSTOM_FLAG)).toBe('base');
    expect(baseContext.get(WORKER_HTTP_CONTEXT)).toEqual({
      fromBaseToken: true,
      shared: 'base',
    });

    expect(reqContext.has(WORKER_TARGET)).toBe(false);
    expect(reqContext.has(WORKER_HTTP_TIMEOUT)).toBe(false);
    expect(reqContext.has(WORKER_HTTP_SIGNAL)).toBe(false);
    expect(reqContext.has(SECOND_FLAG)).toBe(false);
    expect(reqContext.get(WORKER_HTTP_CONTEXT)).toEqual({ fromReqToken: true });
    expect(baseWorkerCtx).toEqual({ traceId: 't-base', shared: 'base-opt' });
    expect(reqWorkerCtx).toEqual({ traceId: 't-req', extra: 123 });

    req.flush({ ok: true });
    await expect(promise).resolves.toEqual({ ok: true });
  });

  it('aborts in-flight AbortSignal and cancels HTTP request on superseding calls', async () => {
    const mutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<number, { n: number }>((n) => ({
        method: 'POST',
        url: `/api/work/${n}`,
      })),
    );

    const p1 = mutation.mutate(1);
    const req1 = httpTesting.expectOne('/api/work/1');
    const signal1 = req1.request.context.get(WORKER_HTTP_SIGNAL)!;
    expect(signal1.aborted).toBe(false);

    const p2 = mutation.mutate(2);
    expect(signal1.aborted).toBe(true);
    expect(req1.cancelled).toBe(true);

    const req2 = httpTesting.expectOne('/api/work/2');
    const signal2 = req2.request.context.get(WORKER_HTTP_SIGNAL)!;
    expect(signal2.aborted).toBe(false);

    req2.flush({ n: 2 });

    await expect(p1).resolves.toBeUndefined();
    await expect(p2).resolves.toEqual({ n: 2 });
    expect(mutation.value()).toEqual({ n: 2 });
    expect(mutation.status()).toBe('success');
  });

  it('aborts in-flight AbortSignal and cancels HTTP request on reset()', async () => {
    const mutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<string, { saved: boolean }>(
        (name) => ({
          method: 'POST',
          url: '/api/save',
          body: { name },
        }),
        { initialValue: { saved: false } },
      ),
    );

    const pending = mutation.mutate('alpha');
    const req = httpTesting.expectOne('/api/save');
    const abortSignal = req.request.context.get(WORKER_HTTP_SIGNAL)!;
    expect(abortSignal.aborted).toBe(false);

    mutation.reset();

    expect(abortSignal.aborted).toBe(true);
    expect(req.cancelled).toBe(true);
    expect(mutation.status()).toBe('idle');
    expect(mutation.isPending()).toBe(false);
    expect(mutation.value()).toEqual({ saved: false });
    expect(mutation.error()).toBeUndefined();
    expect(mutation.isQueued()).toBe(false);

    await expect(pending).resolves.toBeUndefined();
  });

  it('aborts in-flight AbortSignal and cancels HTTP request on DestroyRef teardown', async () => {
    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    const mutation = workerHttpMutation<string, { ok: boolean }>(
      (id) => ({
        method: 'DELETE',
        url: `/api/items/${id}`,
      }),
      { injector: childInjector },
    );

    const pending = mutation.mutate('42');
    const req = httpTesting.expectOne('/api/items/42');
    const abortSignal = req.request.context.get(WORKER_HTTP_SIGNAL)!;
    expect(abortSignal.aborted).toBe(false);

    childInjector.destroy();

    expect(abortSignal.aborted).toBe(true);
    expect(req.cancelled).toBe(true);
    await expect(pending).resolves.toBeUndefined();
  });

  it('passes onMutate rollback context to onError and onSettled, and rejects mutateAsync while mutate resolves undefined', async () => {
    let items = ['a', 'b'];
    const onMutate = vi.fn(async (nextItem: string) => {
      const snapshot = [...items];
      items = [...items, nextItem];
      return { previousItems: snapshot };
    });
    const onSuccess = vi.fn();
    const onError = vi.fn(
      (
        _error: HttpErrorResponse,
        _input: string,
        context: { previousItems: string[] } | undefined,
      ) => {
        if (context) {
          items = context.previousItems;
        }
      },
    );
    const onSettled = vi.fn();

    const mutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<string, { added: string }, HttpErrorResponse, { previousItems: string[] }>(
        (item) => ({
          method: 'POST',
          url: '/api/list',
          body: { item },
        }),
        { onMutate, onSuccess, onError, onSettled },
      ),
    );

    // 1. mutate() resolves to undefined on HTTP error and rolls back state
    const p1 = mutation.mutate('c');
    await new Promise((r) => setTimeout(r, 0));
    expect(items).toEqual(['a', 'b', 'c']);

    const req1 = httpTesting.expectOne('/api/list');
    req1.flush({ message: 'Server error' }, { status: 500, statusText: 'Internal Server Error' });

    await expect(p1).resolves.toBeUndefined();
    expect(items).toEqual(['a', 'b']);
    expect(mutation.status()).toBe('error');
    expect(mutation.error()).toBeInstanceOf(HttpErrorResponse);
    expect(mutation.error()?.status).toBe(500);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(expect.any(HttpErrorResponse), 'c', {
      previousItems: ['a', 'b'],
    });
    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(onSettled).toHaveBeenCalledWith(undefined, expect.any(HttpErrorResponse), 'c', {
      previousItems: ['a', 'b'],
    });

    // 2. mutateAsync() rejects with the HttpErrorResponse on HTTP failure
    const p2 = mutation.mutateAsync('d');
    await new Promise((r) => setTimeout(r, 0));
    expect(items).toEqual(['a', 'b', 'd']);

    const req2 = httpTesting.expectOne('/api/list');
    req2.flush({ message: 'Bad request' }, { status: 400, statusText: 'Bad Request' });

    await expect(p2).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(items).toEqual(['a', 'b']);
    expect(mutation.error()?.status).toBe(400);
  });

  it('rejects mutateAsync when onMutate throws', async () => {
    const boom = new Error('optimistic snapshot failed');
    const onError = vi.fn();

    const mutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<string, { ok: boolean }>(
        () => ({
          method: 'POST',
          url: '/api/never-sent',
        }),
        {
          onMutate: () => {
            throw boom;
          },
          onError,
        },
      ),
    );

    await expect(mutation.mutateAsync('x')).rejects.toBe(boom);
    httpTesting.expectNone('/api/never-sent');
    expect(mutation.status()).toBe('error');
    expect(onError).toHaveBeenCalledWith(boom, 'x', undefined);
  });

  it('detects synthetic HTTP 202 offline-queued responses, sets isQueued without error, and respects invalidateCacheOnQueued', async () => {
    const workerClient = TestBed.inject(WorkerHttpClient);
    const invalidateSpy = vi
      .spyOn(workerClient, 'invalidateCache')
      .mockResolvedValue({ evicted: 1 });
    const onSuccess = vi.fn();
    const onError = vi.fn();

    const defaultMutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<{ title: string }, { id: number } | WorkerHttpOfflineQueuedResponse>(
        (body) => ({
          method: 'POST',
          url: '/api/notes',
          body,
        }),
        {
          invalidateCache: { tags: ['notes'] },
          onSuccess,
          onError,
        },
      ),
    );

    const queuedPayload: WorkerHttpOfflineQueuedResponse = {
      queued: true,
      queueId: 'offline-q-123',
      message: 'Queued offline',
    };

    const p1 = defaultMutation.mutateAsync({ title: 'Offline note' });
    const req1 = httpTesting.expectOne('/api/notes');
    req1.flush(queuedPayload, {
      status: 202,
      statusText: 'Accepted (Enqueued Offline)',
      headers: { 'x-offline-queued-id': 'offline-q-123' },
    });

    await expect(p1).resolves.toEqual(queuedPayload);
    expect(defaultMutation.status()).toBe('success');
    expect(defaultMutation.error()).toBeUndefined();
    expect(defaultMutation.isQueued()).toBe(true);
    expect(defaultMutation.value()).toEqual(queuedPayload);
    expect(onError).not.toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalledTimes(1);
    // Default invalidateCacheOnQueued is false
    expect(invalidateSpy).not.toHaveBeenCalled();

    // Subsequent normal 200 response clears isQueued and triggers invalidation
    const p2 = defaultMutation.mutateAsync({ title: 'Online note' });
    expect(defaultMutation.isQueued()).toBe(false);
    const req2 = httpTesting.expectOne('/api/notes');
    req2.flush({ id: 5 }, { status: 200, statusText: 'OK' });

    await expect(p2).resolves.toEqual({ id: 5 });
    expect(defaultMutation.isQueued()).toBe(false);
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({ tags: ['notes'] }, undefined);

    // Explicit invalidateCacheOnQueued: true invalidates even on synthetic 202
    invalidateSpy.mockClear();
    const eagerMutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<{ title: string }, WorkerHttpOfflineQueuedResponse>(
        (body) => ({
          method: 'POST',
          url: '/api/notes',
          body,
        }),
        {
          invalidateCache: { urlPrefix: '/api/notes' },
          invalidateCacheOptions: { worker: 'api' },
          invalidateCacheOnQueued: true,
        },
      ),
    );

    const p3 = eagerMutation.mutateAsync({ title: 'Queued with invalidate' });
    const req3 = httpTesting.expectOne('/api/notes');
    req3.flush(queuedPayload, { status: 202, statusText: 'Accepted (Enqueued Offline)' });

    await expect(p3).resolves.toEqual(queuedPayload);
    expect(eagerMutation.isQueued()).toBe(true);
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({ urlPrefix: '/api/notes' }, { worker: 'api' });

    eagerMutation.reset();
    expect(eagerMutation.isQueued()).toBe(false);
  });

  it('supports array and callback invalidateCache specifications', async () => {
    const workerClient = TestBed.inject(WorkerHttpClient);
    const invalidateSpy = vi
      .spyOn(workerClient, 'invalidateCache')
      .mockResolvedValue({ evicted: 1 });

    const arrayMutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<void, { ok: boolean }>(() => ({ method: 'POST', url: '/api/batch' }), {
        invalidateCache: [{ tags: ['a'] }, { urlPrefix: '/api/b' }],
        invalidateCacheOptions: { worker: 'read' },
      }),
    );

    const p1 = arrayMutation.mutateAsync();
    httpTesting.expectOne('/api/batch').flush({ ok: true });
    await p1;

    expect(invalidateSpy).toHaveBeenCalledTimes(2);
    expect(invalidateSpy).toHaveBeenNthCalledWith(1, { tags: ['a'] }, { worker: 'read' });
    expect(invalidateSpy).toHaveBeenNthCalledWith(2, { urlPrefix: '/api/b' }, { worker: 'read' });

    invalidateSpy.mockClear();

    const callbackMutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<{ id: number; skip?: boolean }, { id: number }>(
        (input) => ({ method: 'PATCH', url: `/api/users/${input.id}`, body: input }),
        {
          invalidateCache: (value, input) =>
            input.skip ? null : [{ url: `/api/users/${value.id}` }, { tags: ['users'] }],
        },
      ),
    );

    const p2 = callbackMutation.mutateAsync({ id: 7 });
    httpTesting.expectOne('/api/users/7').flush({ id: 7 });
    await p2;

    expect(invalidateSpy).toHaveBeenCalledTimes(2);
    expect(invalidateSpy).toHaveBeenNthCalledWith(1, { url: '/api/users/7' }, undefined);
    expect(invalidateSpy).toHaveBeenNthCalledWith(2, { tags: ['users'] }, undefined);

    invalidateSpy.mockClear();

    const p3 = callbackMutation.mutateAsync({ id: 8, skip: true });
    httpTesting.expectOne('/api/users/8').flush({ id: 8 });
    await p3;

    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it('normalizes invalidateCache batches: collapses all:true, merges pure tag-only filters, deduplicates identical filters, and preserves combined AND filters', async () => {
    const workerClient = TestBed.inject(WorkerHttpClient);
    const invalidateSpy = vi
      .spyOn(workerClient, 'invalidateCache')
      .mockResolvedValue({ evicted: 1 });

    // 1. Multiple pure tag-only filters merge into one filter with deduplicated tags
    const tagBatchMutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<void, { ok: boolean }>(() => ({ method: 'POST', url: '/api/tags' }), {
        invalidateCache: [
          { tags: ['users'] },
          { tags: ['sidebar', 'users'] },
          { tags: ['counts'] },
        ],
      }),
    );

    const p1 = tagBatchMutation.mutateAsync();
    httpTesting.expectOne('/api/tags').flush({ ok: true });
    await p1;

    expect(invalidateSpy).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({ tags: ['users', 'sidebar', 'counts'] }, undefined);

    invalidateSpy.mockClear();

    // 2. Any batch containing { all: true } collapses to [{ all: true }]
    const allBatchMutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<void, { ok: boolean }>(() => ({ method: 'POST', url: '/api/all' }), {
        invalidateCache: [{ urlPrefix: '/api/users' }, { all: true }, { tags: ['sidebar'] }],
      }),
    );

    const p2 = allBatchMutation.mutateAsync();
    httpTesting.expectOne('/api/all').flush({ ok: true });
    await p2;

    expect(invalidateSpy).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({ all: true }, undefined);

    invalidateSpy.mockClear();

    // 3. Deduplicates identical filters and does NOT merge combined URL+tag filters with pure tag-only filters
    const mixedBatchMutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<void, { ok: boolean }>(() => ({ method: 'POST', url: '/api/mixed' }), {
        invalidateCache: [
          { urlPrefix: '/api/users', tags: ['users', 'admin'] },
          { urlPrefix: '/api/users', tags: ['admin', 'users'] },
          { tags: ['sidebar'] },
          { url: '/api/profile' },
          { url: '/api/profile' },
          { tags: ['counts'] },
          { urlPattern: '^/api/items/\\d+$', urlPatternFlags: 'i' },
          { urlPattern: '^/api/items/\\d+$', urlPatternFlags: 'i' },
        ],
      }),
    );

    const p3 = mixedBatchMutation.mutateAsync();
    httpTesting.expectOne('/api/mixed').flush({ ok: true });
    await p3;

    expect(invalidateSpy).toHaveBeenCalledTimes(4);
    expect(invalidateSpy).toHaveBeenNthCalledWith(
      1,
      { urlPrefix: '/api/users', tags: ['users', 'admin'] },
      undefined,
    );
    expect(invalidateSpy).toHaveBeenNthCalledWith(2, { tags: ['sidebar', 'counts'] }, undefined);
    expect(invalidateSpy).toHaveBeenNthCalledWith(3, { url: '/api/profile' }, undefined);
    expect(invalidateSpy).toHaveBeenNthCalledWith(
      4,
      { urlPattern: '^/api/items/\\d+$', urlPatternFlags: 'i' },
      undefined,
    );
  });

  it('works without WorkerHttpClient provided (bare HttpClient fallback)', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    httpTesting = TestBed.inject(HttpTestingController);

    const mutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<{ msg: string }, { echoed: string }>((body) => ({
        method: 'POST',
        url: '/api/echo',
        body,
        worker: 'api',
        timeout: 3000,
      })),
    );

    const p = mutation.mutateAsync({ msg: 'hi' });
    const req = httpTesting.expectOne('/api/echo');
    expect(req.request.context.get(WORKER_TARGET)).toBe('api');
    expect(req.request.context.get(WORKER_HTTP_TIMEOUT)).toBe(3000);
    expect(req.request.context.get(WORKER_HTTP_SIGNAL)).toBeInstanceOf(AbortSignal);
    req.flush({ echoed: 'hi' });

    await expect(p).resolves.toEqual({ echoed: 'hi' });
  });

  it('skips execution on SSR when browserOnly is true', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);

    const mutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<void, { ok: boolean }>(() => ({ method: 'POST', url: '/api/ssr-skip' }), {
        browserOnly: true,
      }),
    );

    await expect(mutation.mutate()).resolves.toBeUndefined();
    httpTesting.expectNone('/api/ssr-skip');
    expect(mutation.status()).toBe('idle');
  });

  it('tracks variables() across mutate/mutateAsync and clears on reset()', async () => {
    const mutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<{ id: number; name: string }, { ok: boolean }>((input) => ({
        method: 'POST',
        url: `/api/items/${input.id}`,
        body: input,
      })),
    );

    expect(mutation.variables()).toBeUndefined();

    const p1 = mutation.mutate({ id: 1, name: 'first' });
    expect(mutation.variables()).toEqual({ id: 1, name: 'first' });
    httpTesting.expectOne('/api/items/1').flush({ ok: true });
    await p1;
    expect(mutation.variables()).toEqual({ id: 1, name: 'first' });

    const p2 = mutation.mutateAsync({ id: 2, name: 'second' });
    expect(mutation.variables()).toEqual({ id: 2, name: 'second' });
    mutation.reset();
    expect(mutation.variables()).toBeUndefined();
    httpTesting.expectOne('/api/items/2');
    await expect(p2).resolves.toBeUndefined();
    expect(mutation.variables()).toBeUndefined();
  });

  it('runs per-call callbacks after factory callbacks for both mutate and mutateAsync', async () => {
    const order: string[] = [];
    const mutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<{ name: string }, { id: number }>(
        (input) => ({
          method: 'POST',
          url: '/api/items',
          body: input,
        }),
        {
          onMutate: (input) => ({ draftName: input.name }),
          onSuccess: (val, input, ctx) => {
            order.push(`factory:success:${val.id}:${input.name}:${ctx?.draftName}`);
          },
          onError: (_err, input, ctx) => {
            order.push(`factory:error:${input.name}:${ctx?.draftName}`);
          },
          onSettled: (val, err, input, ctx) => {
            order.push(
              `factory:settled:${val?.id ?? 'none'}:${err ? 'err' : 'none'}:${input.name}:${ctx?.draftName}`,
            );
          },
        },
      ),
    );

    // Success via mutate
    const p1 = mutation.mutate(
      { name: 'alpha' },
      {
        onSuccess: (val, input, ctx) => {
          const draftName: string | undefined = ctx?.draftName;
          order.push(`call:success:${val.id}:${input.name}:${draftName}`);
        },
        onSettled: (val, err, input, ctx) => {
          order.push(
            `call:settled:${val?.id ?? 'none'}:${err ? 'err' : 'none'}:${input.name}:${ctx?.draftName}`,
          );
        },
      },
    );
    httpTesting.expectOne('/api/items').flush({ id: 1 });
    await p1;

    expect(order).toEqual([
      'factory:success:1:alpha:alpha',
      'call:success:1:alpha:alpha',
      'factory:settled:1:none:alpha:alpha',
      'call:settled:1:none:alpha:alpha',
    ]);

    // Error via mutateAsync (callbacks run before rejection settles)
    order.length = 0;
    const p2 = mutation.mutateAsync(
      { name: 'beta' },
      {
        onError: (_err, input, ctx) => {
          order.push(`call:error:${input.name}:${ctx?.draftName}`);
        },
        onSettled: (val, err, input, ctx) => {
          order.push(
            `call:settled:${val?.id ?? 'none'}:${err ? 'err' : 'none'}:${input.name}:${ctx?.draftName}`,
          );
        },
      },
    );
    httpTesting
      .expectOne('/api/items')
      .flush({ message: 'bad' }, { status: 400, statusText: 'Bad Request' });

    await expect(p2).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(order).toEqual([
      'factory:error:beta:beta',
      'call:error:beta:beta',
      'factory:settled:none:err:beta:beta',
      'call:settled:none:err:beta:beta',
    ]);
  });

  it('exposes isQueued() as true inside call-site onSuccess for synthetic HTTP 202 offline-queued responses', async () => {
    let queuedInFactoryOnSuccess: boolean | undefined;
    let queuedInCallOnSuccess: boolean | undefined;

    const mutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<{ text: string }, WorkerHttpOfflineQueuedResponse>(
        (body) => ({
          method: 'POST',
          url: '/api/messages',
          body,
        }),
        {
          onSuccess: () => {
            queuedInFactoryOnSuccess = mutation.isQueued();
          },
        },
      ),
    );

    const pending = mutation.mutateAsync(
      { text: 'queued-msg' },
      {
        onSuccess: (value, input) => {
          queuedInCallOnSuccess = mutation.isQueued();
          expect(value.queued).toBe(true);
          expect(input).toEqual({ text: 'queued-msg' });
        },
      },
    );

    httpTesting
      .expectOne('/api/messages')
      .flush({ queued: true, queueId: 'queue-123' }, { status: 202, statusText: 'Accepted' });

    await pending;
    expect(queuedInFactoryOnSuccess).toBe(true);
    expect(queuedInCallOnSuccess).toBe(true);
  });

  it('suppresses call-site callbacks on superseded, reset, and destroyed workerHttpMutation calls', async () => {
    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    const mutation = workerHttpMutation<number, { id: number }>(
      (id) => ({ method: 'POST', url: `/api/items/${id}` }),
      { injector: childInjector },
    );

    const cb1 = vi.fn();
    const cb2 = vi.fn();
    const cb3 = vi.fn();
    const cb4 = vi.fn();

    // Superseded call
    const p1 = mutation.mutate(1, { onSuccess: cb1, onSettled: cb1 });
    const req1 = httpTesting.expectOne('/api/items/1');
    const p2 = mutation.mutate(2, { onSuccess: cb2 });
    const req2 = httpTesting.expectOne('/api/items/2');

    expect(req1.cancelled).toBe(true);
    expect(await p1).toBeUndefined();
    expect(cb1).not.toHaveBeenCalled();

    req2.flush({ id: 2 });
    expect(await p2).toEqual({ id: 2 });
    expect(cb2).toHaveBeenCalledWith({ id: 2 }, 2, undefined);

    // Reset call
    const p3 = mutation.mutate(3, { onSuccess: cb3, onSettled: cb3 });
    const req3 = httpTesting.expectOne('/api/items/3');
    mutation.reset();
    expect(req3.cancelled).toBe(true);
    expect(await p3).toBeUndefined();
    expect(cb3).not.toHaveBeenCalled();

    // Destroyed call
    const p4 = mutation.mutate(4, { onError: cb4, onSettled: cb4 });
    const req4 = httpTesting.expectOne('/api/items/4');
    childInjector.destroy();
    expect(req4.cancelled).toBe(true);
    expect(await p4).toBeUndefined();
    expect(cb4).not.toHaveBeenCalled();
  });
});

describe('workerHttpMutation — WorkerHttpBackend integration (cache invalidation & offline queue)', () => {
  let originalWorker: unknown;
  let originalOnLineDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    originalWorker = (globalThis as Record<string, unknown>)['Worker'];
    originalOnLineDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    if (originalWorker !== undefined) {
      (globalThis as Record<string, unknown>)['Worker'] = originalWorker;
    } else {
      delete (globalThis as Record<string, unknown>)['Worker'];
    }
    if (originalOnLineDescriptor) {
      Object.defineProperty(Navigator.prototype, 'onLine', originalOnLineDescriptor);
    }
  });

  it('invalidates cache via WorkerHttpBackend.cacheInvalidations$ and reloads matching workerHttpResource instances', async () => {
    let usersListVersion = 0;
    let settingsVersion = 0;
    const users = [{ id: 1, name: 'Alice' }];

    const networkHandler = vi.fn(
      async (req: SerializableRequest): Promise<SerializableResponse> => {
        if (req.method === 'GET' && req.url === '/api/users') {
          usersListVersion += 1;
          return {
            status: 200,
            statusText: 'OK',
            headers: { 'content-type': ['application/json'] },
            body: { version: usersListVersion, items: [...users] },
            url: req.url,
            ok: true,
          };
        }
        if (req.method === 'GET' && req.url === '/api/settings') {
          settingsVersion += 1;
          return {
            status: 200,
            statusText: 'OK',
            headers: { 'content-type': ['application/json'] },
            body: { version: settingsVersion },
            url: req.url,
            ok: true,
          };
        }
        if (req.method === 'POST' && req.url === '/api/users') {
          const payload = req.body as { name: string };
          const created = { id: users.length + 1, name: payload.name };
          users.push(created);
          return {
            status: 201,
            statusText: 'Created',
            headers: { 'content-type': ['application/json'] },
            body: created,
            url: req.url,
            ok: true,
          };
        }
        return {
          status: 404,
          statusText: 'Not Found',
          headers: {},
          body: null,
          url: req.url,
          ok: false,
        };
      },
    );

    const { WiredWorker } = createWiredWorkerClass(networkHandler);
    (globalThis as Record<string, unknown>)['Worker'] = WiredWorker;

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(
          withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
          withWorkerRoutes([{ pattern: /^\/api\//, worker: 'api' }]),
        ),
      ],
    });

    const appRef = TestBed.inject(ApplicationRef);
    const backend = TestBed.inject(HttpBackend) as WorkerHttpBackend;
    const events: WorkerHttpCacheInvalidationEvent[] = [];
    const sub = backend.cacheInvalidations$.subscribe((e) => events.push(e));

    try {
      const usersResource = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ version: number; items: Array<{ id: number; name: string }> }>(
          '/api/users',
          {
            workerContext: { cacheTags: ['users'] },
          },
        ),
      );
      const settingsResource = TestBed.runInInjectionContext(() =>
        workerHttpResource<{ version: number }>('/api/settings', {
          workerContext: { cacheTags: ['settings'] },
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
      await appRef.whenStable();
      await new Promise((r) => setTimeout(r, 20));
      await appRef.whenStable();

      expect(usersResource.value()).toEqual({
        version: 1,
        items: [{ id: 1, name: 'Alice' }],
      });
      expect(settingsResource.value()).toEqual({ version: 1 });

      const created = await createUser.mutateAsync({ name: 'Bob' });
      expect(created).toEqual({ id: 2, name: 'Bob' });

      TestBed.tick();
      await appRef.whenStable();
      await new Promise((r) => setTimeout(r, 20));
      await appRef.whenStable();

      expect(events).toHaveLength(1);
      expect(events[0].filter).toEqual({ tags: ['users'] });
      expect(usersResource.value()).toEqual({
        version: 2,
        items: [
          { id: 1, name: 'Alice' },
          { id: 2, name: 'Bob' },
        ],
      });
      // Non-matching resource was not reloaded
      expect(settingsResource.value()).toEqual({ version: 1 });
    } finally {
      sub.unsubscribe();
    }
  });

  it('detects synthetic HTTP 202 response from offlineSyncQueueInterceptor while offline', async () => {
    Object.defineProperty(Navigator.prototype, 'onLine', {
      configurable: true,
      get: () => false,
    });

    const queueStore = new InMemoryQueueStore();
    const networkHandler = vi.fn(
      async (req: SerializableRequest): Promise<SerializableResponse> => ({
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': ['application/json'] },
        body: { ok: true },
        url: req.url,
        ok: true,
      }),
    );

    const { WiredWorker } = createWiredWorkerClass(networkHandler, {
      includeOfflineSync: true,
      queueStore,
    });
    (globalThis as Record<string, unknown>)['Worker'] = WiredWorker;

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(
          withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
          withWorkerRoutes([{ pattern: /^\/api\//, worker: 'api' }]),
        ),
      ],
    });

    const backend = TestBed.inject(HttpBackend) as WorkerHttpBackend;
    const events: WorkerHttpCacheInvalidationEvent[] = [];
    const sub = backend.cacheInvalidations$.subscribe((e) => events.push(e));

    try {
      const saveMutation = TestBed.runInInjectionContext(() =>
        workerHttpMutation<{ text: string }, WorkerHttpOfflineQueuedResponse>(
          (body) => ({
            method: 'POST',
            url: '/api/messages',
            body,
          }),
          {
            invalidateCache: { tags: ['messages'] },
          },
        ),
      );

      const response = await saveMutation.mutateAsync({ text: 'Hello offline' });

      expect(response.queued).toBe(true);
      expect(typeof response.queueId).toBe('string');
      expect(response.queueId.length).toBeGreaterThan(0);
      expect(saveMutation.status()).toBe('success');
      expect(saveMutation.error()).toBeUndefined();
      expect(saveMutation.isQueued()).toBe(true);
      expect(networkHandler).not.toHaveBeenCalled();
      expect(await queueStore.count()).toBe(1);
      // Cache was not invalidated by default for offline-queued writes
      expect(events).toHaveLength(0);
    } finally {
      sub.unsubscribe();
    }
  });

  it('coalesces overlapping multi-filter mutation reloads to 1 reload per matching resource and sends 1 worker RPC for tag-only batches', async () => {
    let usersGetCount = 0;
    const networkHandler = vi.fn(
      async (req: SerializableRequest): Promise<SerializableResponse> => {
        if (req.method === 'GET' && req.url === '/api/users') {
          usersGetCount += 1;
          return {
            status: 200,
            statusText: 'OK',
            headers: { 'content-type': ['application/json'] },
            body: { version: usersGetCount },
            url: req.url,
            ok: true,
          };
        }
        return {
          status: 200,
          statusText: 'OK',
          headers: { 'content-type': ['application/json'] },
          body: { ok: true },
          url: req.url,
          ok: true,
        };
      },
    );

    const { WiredWorker } = createWiredWorkerClass(networkHandler);
    const cacheInvalidateMessages: unknown[] = [];
    class SpyWiredWorker extends WiredWorker {
      override postMessage(data: any): void {
        if (data?.type === 'cache-invalidate') {
          cacheInvalidateMessages.push(data.payload);
        }
        super.postMessage(data);
      }
    }
    (globalThis as Record<string, unknown>)['Worker'] = SpyWiredWorker;

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(
          withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
          withWorkerRoutes([{ pattern: /^\/api\//, worker: 'api' }]),
        ),
      ],
    });

    const appRef = TestBed.inject(ApplicationRef);

    const usersResource = TestBed.runInInjectionContext(() =>
      workerHttpResource<{ version: number }>('/api/users', {
        workerContext: { cacheTags: ['users', 'sidebar'] },
      }),
    );

    const overlappingMutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<void, { ok: boolean }>(() => ({ method: 'POST', url: '/api/users' }), {
        invalidateCache: [
          { url: '/api/users' },
          { urlPrefix: '/api/use' },
          { urlPattern: '^/api/users$' },
          { tags: ['users'] },
        ],
      }),
    );

    const tagOnlyMutation = TestBed.runInInjectionContext(() =>
      workerHttpMutation<void, { ok: boolean }>(() => ({ method: 'POST', url: '/api/users' }), {
        invalidateCache: [{ tags: ['users'] }, { tags: ['sidebar'] }, { tags: ['counts'] }],
      }),
    );

    TestBed.tick();
    await appRef.whenStable();
    await new Promise((r) => setTimeout(r, 20));
    await appRef.whenStable();
    expect(usersResource.value()).toEqual({ version: 1 });
    expect(usersGetCount).toBe(1);

    const reloadSpy = vi.spyOn(usersResource, 'reload');

    // Overlapping 4-filter mutation must trigger at most 1 reload on usersResource
    await overlappingMutation.mutateAsync();
    TestBed.tick();
    await appRef.whenStable();
    await new Promise((r) => setTimeout(r, 20));
    await appRef.whenStable();

    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(usersGetCount).toBe(2);
    expect(usersResource.value()).toEqual({ version: 2 });

    // Tag-only 3-filter batch collapses to 1 worker cache-invalidate RPC and 1 reload
    cacheInvalidateMessages.length = 0;
    reloadSpy.mockClear();

    await tagOnlyMutation.mutateAsync();
    TestBed.tick();
    await appRef.whenStable();
    await new Promise((r) => setTimeout(r, 20));
    await appRef.whenStable();

    expect(cacheInvalidateMessages).toEqual([{ tags: ['users', 'sidebar', 'counts'] }]);
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(usersGetCount).toBe(3);
    expect(usersResource.value()).toEqual({ version: 3 });
  });
});
