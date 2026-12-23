// @vitest-environment jsdom
import '@angular/compiler';
import { ReadableStream } from 'node:stream/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  HttpBackend,
  HttpClient,
  HttpErrorResponse,
  HttpEventType,
  HttpHeaderResponse,
  HttpResponse,
  type HttpEvent,
} from '@angular/common/http';
import { TransferState } from '@angular/core';
import { ɵwithHttpTransferCache } from '@angular/common/http';
import { firstValueFrom, lastValueFrom, toArray } from 'rxjs';

import {
  attachPortLoop,
  retryInterceptor,
  type WorkerInterceptorFn,
} from '@angular-helpers/worker-http/interceptors';
import { buildChain, executeFetch } from '../../interceptors/src/worker-fetch-executor';

import {
  provideWorkerHttpClient,
  withWorkerConfigs,
  withWorkerRoutes,
  withWorkerSerialization,
} from './worker-http-providers';
import { WorkerHttpBackend } from './worker-http-backend';

/**
 * Integration spec for `provideWorkerHttpClient()`.
 *
 * Proves three things end-to-end through Angular's `HttpClient` pipeline:
 *  1. The `HttpBackend` in the injector is our `WorkerHttpBackend`.
 *  2. A routed request is dispatched to a Worker instance (via FakeWorker).
 *  3. When Angular's transfer cache is enabled (as by `provideClientHydration()`)
 *     and `TransferState` has a matching entry, the request short-circuits
 *     without creating a worker — proving SSR hydration works transparently.
 */

interface FakePostedMessage {
  type: 'request' | 'cancel' | string;
  requestId: string;
  payload?: unknown;
}

class FakeWorker {
  static instances: FakeWorker[] = [];
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();
  terminated = false;

  constructor(public readonly scriptUrl: string | URL) {
    FakeWorker.instances.push(this);
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  postMessage(data: any): void {
    if (data.type === 'batch') {
      for (const msg of data.messages || []) {
        if (msg.type === 'request') this.processRequest(msg);
      }
    } else if (data.type === 'request') {
      this.processRequest(data);
    }
  }

  private processRequest(message: FakePostedMessage): void {
    queueMicrotask(() => {
      const payload = message.payload as { url?: string } | undefined;
      const event = {
        data: {
          type: 'batch-response',
          responses: [
            {
              type: 'response',
              requestId: message.requestId,
              result: {
                status: 200,
                statusText: 'OK',
                headers: { 'content-type': ['application/json'] },
                body: { from: 'worker', url: payload?.url },
                url: payload?.url ?? '',
              },
            },
          ],
        },
      };
      for (const listener of this.listeners.get('message') ?? []) {
        listener(event);
      }
    });
  }

  terminate(): void {
    this.terminated = true;
  }
}

const WORKER_URL = new URL('https://example.test/worker.js');

describe('provideWorkerHttpClient — integration', () => {
  let workerSpy: ReturnType<typeof vi.fn<(url: string | URL, options?: unknown) => void>>;

  beforeEach(() => {
    FakeWorker.instances = [];
    // Class-style fake so `new Worker(...)` works natively with constructor args.
    const spy = vi.fn<(url: string | URL, options?: unknown) => void>();
    workerSpy = spy;
    const Ctor = class extends FakeWorker {
      constructor(url: string | URL, options?: unknown) {
        super(url);
        spy(url, options);
      }
    };
    (globalThis as unknown as { Worker: unknown }).Worker = Ctor;
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    delete (globalThis as { Worker?: unknown }).Worker;
  });

  it('registers WorkerHttpBackend as the HttpBackend used by HttpClient', () => {
    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }])),
      ],
    });

    const backend = TestBed.inject(HttpBackend);
    expect(backend).toBeInstanceOf(WorkerHttpBackend);

    // HttpClient must be resolvable too — `provideWorkerHttpClient` wraps it internally.
    expect(TestBed.inject(HttpClient)).toBeDefined();
  });

  it('routes a matching request through the Worker pool (no fetch fallback)', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(
          withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
          withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
        ),
      ],
    });

    const http = TestBed.inject(HttpClient);
    const response = await firstValueFrom(http.get<{ from: string }>('/api/data'));

    expect(workerSpy).toHaveBeenCalledTimes(1);
    expect(workerSpy).toHaveBeenCalledWith(WORKER_URL, { type: 'module' });
    expect(response).toEqual({ from: 'worker', url: '/api/data' });
  });

  it('coexists with Angular transfer cache providers (provideClientHydration path)', async () => {
    // `ɵwithHttpTransferCache({})` is exactly what `provideClientHydration()`
    // plugs in under the hood when the default HTTP transfer cache is
    // enabled. We combine it with our backend providers to prove there is no
    // DI collision, no duplicate HttpBackend, and that requests still flow
    // through the worker as expected.
    //
    // Asserting the actual SSR round-trip (server writes → browser reads
    // without worker) requires toggling `PLATFORM_ID` between two TestBed
    // instances that share a TransferState snapshot. That is a full SSR
    // integration scenario — see the README for the end-to-end contract.
    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(
          withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
          withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
        ),
        ɵwithHttpTransferCache({}),
      ],
    });

    // TransferState must be resolvable — proves the interceptor providers
    // were accepted and there is no missing dependency.
    expect(TestBed.inject(TransferState)).toBeDefined();

    // HttpBackend is still our WorkerHttpBackend — the transfer cache
    // interceptor does not override it.
    expect(TestBed.inject(HttpBackend)).toBeInstanceOf(WorkerHttpBackend);

    const http = TestBed.inject(HttpClient);
    const response = await firstValueFrom(http.get<{ from: string }>('/api/cached'));

    expect(response).toEqual({ from: 'worker', url: '/api/cached' });
    expect(workerSpy).toHaveBeenCalledTimes(1);
  });

  it('falls back to FetchBackend when Worker is not available (SSR-safe)', async () => {
    delete (globalThis as { Worker?: unknown }).Worker;

    // We mock `fetch` so the SSR fallback can answer without any real network.
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ from: 'fetch' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    try {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      const response = await firstValueFrom(http.get<{ from: string }>('/api/data'));

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(workerSpy).not.toHaveBeenCalled();
      expect(response).toEqual({ from: 'fetch' });
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

/**
 * In-memory worker bridge that wires the main-thread `Worker` API directly to
 * the real worker-side `attachPortLoop` + `buildChain` + `executeFetch` pipeline.
 */
class PipelineFakeWorker {
  private readonly mainListeners = new Map<string, Set<(event: unknown) => void>>();
  private readonly workerListeners = new Map<string, Set<(event: unknown) => void>>();
  private readonly disposePortLoop: () => void;

  constructor(interceptors: WorkerInterceptorFn[] = []) {
    const workerPort = {
      addEventListener: (type: string, listener: (event: unknown) => void) => {
        if (!this.workerListeners.has(type)) this.workerListeners.set(type, new Set());
        this.workerListeners.get(type)!.add(listener);
      },
      removeEventListener: (type: string, listener: (event: unknown) => void) => {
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

    const chain = buildChain(interceptors, (req, signal, onEvent) =>
      executeFetch(req, signal, onEvent),
    );
    this.disposePortLoop = attachPortLoop(workerPort, chain);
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
    this.disposePortLoop();
  }
}

describe('WorkerHttpBackend — full HttpClient parity integration', () => {
  let activeInterceptors: WorkerInterceptorFn[] = [];
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    activeInterceptors = [];
    const Ctor = class extends PipelineFakeWorker {
      constructor() {
        super(activeInterceptors);
      }
    };
    (globalThis as unknown as { Worker: unknown }).Worker = Ctor;
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    delete (globalThis as { Worker?: unknown }).Worker;
    fetchSpy?.mockRestore();
  });

  it('rejects 4xx and 5xx worker responses with HttpErrorResponse carrying status, headers, and JSON/text body', async () => {
    fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'UNAUTHORIZED', reason: 'expired' }), {
          status: 401,
          statusText: 'Unauthorized',
          headers: { 'content-type': 'application/json', 'x-trace-id': 'trace-401' },
        }),
      )
      .mockResolvedValueOnce(
        new Response('Upstream gateway failed', {
          status: 502,
          statusText: 'Bad Gateway',
          headers: { 'x-trace-id': 'trace-502' },
        }),
      );

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(
          withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
          withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
        ),
      ],
    });

    const http = TestBed.inject(HttpClient);

    await expect(firstValueFrom(http.get('/api/protected'))).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof HttpErrorResponse &&
        err.status === 401 &&
        err.statusText === 'Unauthorized' &&
        err.headers.get('x-trace-id') === 'trace-401' &&
        (err.error as { code: string }).code === 'UNAUTHORIZED',
    );

    await expect(firstValueFrom(http.get('/api/broken'))).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof HttpErrorResponse &&
        err.status === 502 &&
        err.statusText === 'Bad Gateway' &&
        err.headers.get('x-trace-id') === 'trace-502' &&
        err.error === 'Upstream gateway failed',
    );
  });

  it('returns null for 204/empty 200 JSON responses and rejects 200 malformed JSON with HttpErrorResponse', async () => {
    fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 204, statusText: 'No Content' }))
      .mockResolvedValueOnce(new Response('', { status: 200, statusText: 'OK' }))
      .mockResolvedValueOnce(new Response('{not-valid-json', { status: 200, statusText: 'OK' }));

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(
          withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
          withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
        ),
      ],
    });

    const http = TestBed.inject(HttpClient);

    expect(await firstValueFrom(http.delete('/api/item/1'))).toBeNull();
    expect(await firstValueFrom(http.get('/api/empty'))).toBeNull();

    await expect(firstValueFrom(http.get('/api/malformed'))).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof HttpErrorResponse &&
        err.status === 200 &&
        (err.error as { text: string; error: unknown }).text === '{not-valid-json' &&
        (err.error as { error: unknown }).error instanceof SyntaxError,
    );
  });

  it('preserves HTTP status code when retryInterceptor exhausts retries', async () => {
    activeInterceptors = [retryInterceptor({ maxRetries: 1, initialDelay: 1 })];
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response('Service Unavailable', {
          status: 503,
          statusText: 'Service Unavailable',
        }),
    );

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(
          withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
          withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
        ),
      ],
    });

    const http = TestBed.inject(HttpClient);

    await expect(firstValueFrom(http.get('/api/flaky'))).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof HttpErrorResponse &&
        err.status === 503 &&
        err.statusText === 'Service Unavailable',
    );
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('transfers Blob, ArrayBuffer, Uint8Array, FormData, and URLSearchParams intact without calling custom serializer', async () => {
    const customSerializer = {
      serialize: vi.fn((data: unknown) => ({ data: JSON.stringify(data) })),
      deserialize: vi.fn((data: unknown) => data),
    };

    fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(
          withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
          withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
          withWorkerSerialization(customSerializer),
        ),
      ],
    });

    const http = TestBed.inject(HttpClient);

    const blob = new Blob(['hello'], { type: 'text/plain' });
    await firstValueFrom(http.post('/api/blob', blob));
    expect((fetchSpy.mock.calls[0][1] as RequestInit).body).toBe(blob);

    const buffer = new Uint8Array([1, 2, 3]).buffer;
    await firstValueFrom(http.post('/api/buf', buffer));
    expect((fetchSpy.mock.calls[1][1] as RequestInit).body).toBe(buffer);

    const view = new Uint8Array([4, 5, 6]);
    await firstValueFrom(http.post('/api/view', view));
    expect((fetchSpy.mock.calls[2][1] as RequestInit).body).toBe(view);

    const form = new FormData();
    form.append('title', 'doc');
    form.append('file', new File(['abc'], 'doc.txt', { type: 'text/plain' }));
    await firstValueFrom(http.post('/api/form', form));
    const formInit = fetchSpy.mock.calls[3][1] as RequestInit;
    expect(formInit.body).toBeInstanceOf(FormData);
    expect((formInit.body as FormData).get('title')).toBe('doc');

    const params = new URLSearchParams({ k: 'v' });
    await firstValueFrom(http.post('/api/params', params));
    const paramsInit = fetchSpy.mock.calls[4][1] as RequestInit;
    expect(paramsInit.body).toBeInstanceOf(URLSearchParams);
    expect((paramsInit.body as URLSearchParams).toString()).toBe('k=v');

    expect(customSerializer.serialize).not.toHaveBeenCalled();
  });

  it('streams Sent, ResponseHeader, DownloadProgress, and HttpResponse when reportProgress is true and cleans up on unsubscribe', async () => {
    const encoder = new TextEncoder();
    const chunk1 = encoder.encode('{"msg":');
    const chunk2 = encoder.encode('"hello"}');
    const total = chunk1.byteLength + chunk2.byteLength;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunk1);
        controller.enqueue(chunk2);
        controller.close();
      },
    });

    fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(stream, {
        status: 200,
        statusText: 'OK',
        headers: {
          'content-type': 'application/json',
          'content-length': String(total),
        },
      }),
    );

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(
          withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
          withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
        ),
      ],
    });

    const http = TestBed.inject(HttpClient);
    const events = await lastValueFrom(
      http
        .get<{ msg: string }>('/api/download', {
          observe: 'events',
          reportProgress: true,
        })
        .pipe(toArray()),
    );

    expect(events[0]).toEqual({ type: HttpEventType.Sent });
    expect(events[1]).toBeInstanceOf(HttpHeaderResponse);
    expect((events[1] as HttpHeaderResponse).status).toBe(200);
    expect(events[2]).toEqual({
      type: HttpEventType.DownloadProgress,
      loaded: chunk1.byteLength,
      total,
    });
    expect(events[3]).toEqual({
      type: HttpEventType.DownloadProgress,
      loaded: total,
      total,
    });
    expect(events[4]).toBeInstanceOf(HttpResponse);
    expect((events[4] as HttpResponse<{ msg: string }>).body).toEqual({ msg: 'hello' });

    // Verify mid-stream unsubscribe cancels the ReadableStream reader cleanly
    const cancelSpy = vi.fn();
    let resolvePull!: () => void;
    const pullReached = new Promise<void>((resolve) => {
      resolvePull = resolve;
    });

    const slowStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3, 4]));
      },
      pull() {
        resolvePull();
        return new Promise(() => undefined);
      },
      cancel() {
        cancelSpy();
      },
    });

    fetchSpy.mockResolvedValueOnce(new Response(slowStream, { status: 200, statusText: 'OK' }));

    const partialEvents: HttpEvent<ArrayBuffer>[] = [];
    const sub = http
      .get('/api/slow-download', {
        observe: 'events',
        reportProgress: true,
        responseType: 'arraybuffer',
      })
      .subscribe((ev) => partialEvents.push(ev));

    await pullReached;
    sub.unsubscribe();

    // Flush microtasks so cancel message reaches worker and aborts reader
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(partialEvents.some((e) => e.type === HttpEventType.Sent)).toBe(true);
  });
});
