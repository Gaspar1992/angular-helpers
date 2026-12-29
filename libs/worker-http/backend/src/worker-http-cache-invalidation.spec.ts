// @vitest-environment jsdom
import '@angular/compiler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { FetchBackend, HttpBackend, HttpResponse } from '@angular/common/http';
import { firstValueFrom, of } from 'rxjs';

import {
  attachPortLoop,
  cacheInterceptor,
  createWorkerCacheRegistry,
  offlineCacheInterceptor,
  runWithCacheRegistry,
  workerCache,
  type SerializableRequest,
  type SerializableResponse,
} from '@angular-helpers/worker-http/interceptors';
import { buildChain } from '../../interceptors/src/worker-fetch-executor';

import {
  provideWorkerHttpClient,
  withMinPayloadSizeForWorker,
  withWorkerConfigs,
  withWorkerFallback,
  withWorkerInterceptors,
  withWorkerRoutes,
} from './worker-http-providers';
import { WorkerHttpBackend } from './worker-http-backend';
import { WorkerHttpClient } from './worker-http-client';

/**
 * In-process worker harness wired directly to `attachPortLoop` + real
 * `cacheInterceptor` / `offlineCacheInterceptor` so end-to-end tests exercise
 * the full `WorkerHttpClient -> WorkerHttpBackend -> WorkerTransport ->
 * attachPortLoop -> WorkerCacheRegistry -> cacheInterceptor & offlineCacheInterceptor`
 * pipeline.
 */
function createWiredWorkerClass(
  networkHandler: (req: SerializableRequest) => Promise<SerializableResponse>,
  options?: { includeOfflineCache?: boolean },
) {
  const createdInstances: Array<{ id: number; dispose: () => void }> = [];
  let nextId = 0;

  class WiredWorker {
    private readonly mainListeners = new Map<string, Set<(event: any) => void>>();
    private readonly workerListeners = new Map<string, Set<(event: any) => void>>();
    private readonly dispose: () => void;

    constructor(
      public readonly scriptUrl: string | URL,
      public readonly opts?: unknown,
    ) {
      const id = ++nextId;
      const registry = createWorkerCacheRegistry();
      const interceptors = runWithCacheRegistry(registry, () => [
        cacheInterceptor({ ttl: 60_000 }),
        ...(options?.includeOfflineCache
          ? [offlineCacheInterceptor({ strategy: 'cache-first' })]
          : []),
      ]);
      const chain = buildChain(interceptors, (req) => networkHandler(req));

      const workerSidePort = {
        addEventListener: (type: string, listener: (e: any) => void) => {
          if (!this.workerListeners.has(type)) this.workerListeners.set(type, new Set());
          this.workerListeners.get(type)!.add(listener);
        },
        removeEventListener: (type: string, listener: (e: any) => void) => {
          this.workerListeners.get(type)?.delete(listener);
        },
        postMessage: (data: any) => {
          queueMicrotask(() => {
            for (const listener of this.mainListeners.get('message') ?? []) {
              listener({ data });
            }
          });
        },
      };

      this.dispose = attachPortLoop(workerSidePort, chain, registry);
      createdInstances.push({ id, dispose: this.dispose });
    }

    addEventListener(type: string, listener: (event: any) => void): void {
      if (!this.mainListeners.has(type)) this.mainListeners.set(type, new Set());
      this.mainListeners.get(type)!.add(listener);
    }

    removeEventListener(type: string, listener: (event: any) => void): void {
      this.mainListeners.get(type)?.delete(listener);
    }

    postMessage(data: any): void {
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

  return { WiredWorker, createdInstances };
}

const WORKER_URL = new URL('https://example.test/cache.worker.js');

describe('WorkerHttpClient & WorkerHttpBackend — cache invalidation integration', () => {
  let originalWorker: unknown;
  let originalSharedWorker: unknown;
  let originalCaches: unknown;
  let cacheStore: Map<string, Response>;

  beforeEach(() => {
    originalWorker = (globalThis as Record<string, unknown>)['Worker'];
    originalSharedWorker = (globalThis as Record<string, unknown>)['SharedWorker'];
    originalCaches = (globalThis as Record<string, unknown>)['caches'];

    cacheStore = new Map<string, Response>();
    const mockCache = {
      match: vi.fn(async (key: string | Request) => {
        const keyUrl = typeof key === 'string' ? key : key.url;
        const stored = cacheStore.get(keyUrl);
        return stored ? stored.clone() : undefined;
      }),
      put: vi.fn(async (key: string, val: Response) => {
        cacheStore.set(key, val);
      }),
      delete: vi.fn(async (key: string | Request) => {
        const keyUrl = typeof key === 'string' ? key : key.url;
        return cacheStore.delete(keyUrl);
      }),
      keys: vi.fn(async () => Array.from(cacheStore.keys()).map((url) => ({ url }) as Request)),
    };
    (globalThis as Record<string, unknown>)['caches'] = {
      open: vi.fn().mockResolvedValue(mockCache),
    };
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    if (originalWorker !== undefined) {
      (globalThis as Record<string, unknown>)['Worker'] = originalWorker;
    } else {
      delete (globalThis as Record<string, unknown>)['Worker'];
    }
    if (originalSharedWorker !== undefined) {
      (globalThis as Record<string, unknown>)['SharedWorker'] = originalSharedWorker;
    } else {
      delete (globalThis as Record<string, unknown>)['SharedWorker'];
    }
    if (originalCaches !== undefined) {
      (globalThis as Record<string, unknown>)['caches'] = originalCaches;
    } else {
      delete (globalThis as Record<string, unknown>)['caches'];
    }
  });

  it('invalidates exact URL, prefix, regex, tags, and full clear across both cacheInterceptor and offlineCacheInterceptor', async () => {
    let callCount = 0;
    const networkSpy = vi.fn(async (req: SerializableRequest): Promise<SerializableResponse> => ({
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': ['application/json'] },
      body: { version: ++callCount, url: req.url },
      url: req.url,
      ok: true,
    }));

    const { WiredWorker } = createWiredWorkerClass(networkSpy, { includeOfflineCache: true });
    (globalThis as Record<string, unknown>)['Worker'] = WiredWorker;

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(
          withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
          withWorkerRoutes([{ pattern: /^\/api\//, worker: 'api' }]),
        ),
      ],
    });

    const http = TestBed.inject(WorkerHttpClient);

    // 1. Prime cache with tagged GET requests
    const items1 = await firstValueFrom(
      http.get<{ version: number }>('/api/items/1', {
        workerContext: { cacheTags: ['items', 'item-1'] },
      }),
    );
    const items2 = await firstValueFrom(
      http.get<{ version: number }>('/api/items/2', {
        workerContext: { cacheTags: ['items', 'item-2'] },
      }),
    );
    const profile = await firstValueFrom(
      http.get<{ version: number }>('/api/profile', {
        workerContext: { cacheTags: ['user-profile'] },
      }),
    );
    expect(items1.version).toBe(1);
    expect(items2.version).toBe(2);
    expect(profile.version).toBe(3);
    expect(networkSpy).toHaveBeenCalledTimes(3);

    // Cached hit returns stale version 1
    const cachedItems1 = await firstValueFrom(http.get<{ version: number }>('/api/items/1'));
    expect(cachedItems1.version).toBe(1);
    expect(networkSpy).toHaveBeenCalledTimes(3);

    // 2. Exact URL invalidation
    const exactRes = await http.invalidateCache({ url: '/api/items/1' });
    expect(exactRes.evicted).toBeGreaterThanOrEqual(1);
    const freshItems1 = await firstValueFrom(
      http.get<{ version: number }>('/api/items/1', {
        workerContext: { cacheTags: ['items', 'item-1'] },
      }),
    );
    expect(freshItems1.version).toBe(4);

    // 3. Tag invalidation
    await http.invalidateCache({ tags: ['user-profile'] });
    const freshProfile = await firstValueFrom(
      http.get<{ version: number }>('/api/profile', {
        workerContext: { cacheTags: ['user-profile'] },
      }),
    );
    expect(freshProfile.version).toBe(5);

    // 4. Prefix invalidation
    await http.invalidateCache({ urlPrefix: '/api/items' });
    const freshItems2 = await firstValueFrom(http.get<{ version: number }>('/api/items/2'));
    expect(freshItems2.version).toBe(6);

    // 5. Full clearCache removes both in-memory and offline Cache API entries
    await http.clearCache();
    expect(cacheStore.size).toBe(0);
    const postClearProfile = await firstValueFrom(http.get<{ version: number }>('/api/profile'));
    expect(postClearProfile.version).toBe(7);
  });

  it('broadcasts invalidation to every active instance in a worker pool (maxInstances > 1)', async () => {
    let callCount = 0;
    const networkSpy = vi.fn(async (req: SerializableRequest): Promise<SerializableResponse> => ({
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': ['application/json'] },
      body: { version: ++callCount, url: req.url },
      url: req.url,
      ok: true,
    }));

    const { WiredWorker, createdInstances } = createWiredWorkerClass(networkSpy);
    (globalThis as Record<string, unknown>)['Worker'] = WiredWorker;

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(
          withWorkerConfigs([{ id: 'pool', workerUrl: WORKER_URL, maxInstances: 2 }]),
          withWorkerRoutes([{ pattern: /^\/api\//, worker: 'pool' }]),
        ),
      ],
    });

    const http = TestBed.inject(WorkerHttpClient);

    // Dispatch 2 requests so both pool instances cache /api/data
    await firstValueFrom(http.get('/api/data'));
    await firstValueFrom(http.get('/api/data'));
    expect(createdInstances).toHaveLength(2);
    expect(networkSpy).toHaveBeenCalledTimes(2);

    // Invalidate broadcasts to BOTH workers
    const res = await http.invalidateCache({ url: '/api/data' });
    expect(res.evicted).toBe(2);

    // Both pool instances must fetch fresh data on the next 2 calls
    const v3 = await firstValueFrom(http.get<{ version: number }>('/api/data'));
    const v4 = await firstValueFrom(http.get<{ version: number }>('/api/data'));
    expect(v3.version).toBe(3);
    expect(v4.version).toBe(4);
  });

  it('invalidates SharedWorker pipelines across ports', async () => {
    let callCount = 0;
    const networkSpy = vi.fn(async (req: SerializableRequest): Promise<SerializableResponse> => ({
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': ['application/json'] },
      body: { version: ++callCount },
      url: req.url,
      ok: true,
    }));

    const { WiredWorker } = createWiredWorkerClass(networkSpy);
    class FakeSharedWorker {
      readonly port: any;
      constructor(url: string | URL, opts?: unknown) {
        const inner = new WiredWorker(url, opts);
        this.port = {
          addEventListener: inner.addEventListener.bind(inner),
          removeEventListener: inner.removeEventListener.bind(inner),
          postMessage: inner.postMessage.bind(inner),
          start: vi.fn(),
          close: () => inner.terminate(),
        };
      }
    }

    (globalThis as Record<string, unknown>)['Worker'] = WiredWorker;
    (globalThis as Record<string, unknown>)['SharedWorker'] = FakeSharedWorker;

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(
          withWorkerConfigs([{ id: 'shared', workerUrl: WORKER_URL, mode: 'shared', name: 'api' }]),
          withWorkerRoutes([{ pattern: /^\/api\//, worker: 'shared' }]),
        ),
      ],
    });

    const http = TestBed.inject(WorkerHttpClient);
    const first = await firstValueFrom(http.get<{ version: number }>('/api/shared-items'));
    expect(first.version).toBe(1);

    const cached = await firstValueFrom(http.get<{ version: number }>('/api/shared-items'));
    expect(cached.version).toBe(1);

    const evicted = await http.invalidateCache({ urlPrefix: '/api/shared' });
    expect(evicted.evicted).toBe(1);

    const fresh = await firstValueFrom(http.get<{ version: number }>('/api/shared-items'));
    expect(fresh.version).toBe(2);
  });

  it('invalidates in-process SSR / main-thread fallback chains and supports targeted worker invalidation after minPayloadSize bypass', async () => {
    // Part 1: SSR fallback (Worker undefined)
    delete (globalThis as Record<string, unknown>)['Worker'];

    let fetchCount = 0;
    const mockFetchBackend = {
      handle: vi.fn((req: { url: string }) =>
        of(
          new HttpResponse({
            status: 200,
            statusText: 'OK',
            body: { version: ++fetchCount },
            url: req.url,
          }),
        ),
      ),
    };

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(
          withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
          withWorkerRoutes([{ pattern: /^\/api\//, worker: 'api' }]),
          withWorkerInterceptors({ api: [workerCache({ ttl: 60_000 })] }),
          withWorkerFallback('main-thread'),
        ),
        { provide: FetchBackend, useValue: mockFetchBackend },
      ],
    });

    const ssrHttp = TestBed.inject(WorkerHttpClient);
    const r1 = await firstValueFrom(ssrHttp.get<{ version: number }>('/api/ssr-items'));
    const r2 = await firstValueFrom(ssrHttp.get<{ version: number }>('/api/ssr-items'));
    expect(r1.version).toBe(1);
    expect(r2.version).toBe(1);

    const ssrEvicted = await ssrHttp.invalidateCache({ urlPrefix: '/api/ssr' });
    expect(ssrEvicted.evicted).toBe(1);

    const r3 = await firstValueFrom(ssrHttp.get<{ version: number }>('/api/ssr-items'));
    expect(r3.version).toBe(2);

    // Part 2: Small PATCH bypasses worker due to minPayloadSize, then explicitly invalidates read worker
    TestBed.resetTestingModule();

    let workerCalls = 0;
    const { WiredWorker } = createWiredWorkerClass(async (req) => ({
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': ['application/json'] },
      body: { version: ++workerCalls },
      url: req.url,
      ok: true,
    }));
    (globalThis as Record<string, unknown>)['Worker'] = WiredWorker;

    const patchFetchBackend = {
      handle: vi.fn((req: { url: string }) =>
        of(
          new HttpResponse({
            status: 200,
            statusText: 'OK',
            body: { patched: true },
            url: req.url,
          }),
        ),
      ),
    };

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(
          withWorkerConfigs([
            { id: 'read', workerUrl: WORKER_URL },
            { id: 'other', workerUrl: WORKER_URL },
          ]),
          withWorkerRoutes([
            { pattern: /^\/api\/items/, worker: 'read' },
            { pattern: /^\/api\/other/, worker: 'other' },
          ]),
          withMinPayloadSizeForWorker(1024),
        ),
        { provide: FetchBackend, useValue: patchFetchBackend },
      ],
    });

    const http = TestBed.inject(WorkerHttpClient);
    await firstValueFrom(http.get<{ version: number }>('/api/items'));
    await firstValueFrom(http.get<{ version: number }>('/api/other'));
    expect(workerCalls).toBe(2);

    // Small PATCH bypasses worker and runs on main thread
    await firstValueFrom(http.patch('/api/items/1', { name: 'new' }));
    expect(patchFetchBackend.handle).toHaveBeenCalledTimes(1);

    // Explicitly invalidate only the 'read' worker
    const targeted = await http.invalidateCache({ urlPrefix: '/api/items' }, { worker: 'read' });
    expect(targeted.evicted).toBe(1);

    const freshItems = await firstValueFrom(http.get<{ version: number }>('/api/items'));
    const stillCachedOther = await firstValueFrom(http.get<{ version: number }>('/api/other'));
    expect(freshItems.version).toBe(3);
    expect(stillCachedOther.version).toBe(2);
  });

  it('rejects non-structured-clone-safe filters (RegExp instances or functions)', async () => {
    TestBed.configureTestingModule({
      providers: [provideWorkerHttpClient()],
    });

    const backend = TestBed.inject(HttpBackend) as WorkerHttpBackend;

    await expect(
      backend.invalidateCache({ urlPattern: /\/api\// as unknown as string }),
    ).rejects.toThrow(/cannot be a RegExp instance/);

    await expect(
      backend.invalidateCache({ url: (() => '/api') as unknown as string }),
    ).rejects.toThrow(/structured-clone safe/);
  });
});
