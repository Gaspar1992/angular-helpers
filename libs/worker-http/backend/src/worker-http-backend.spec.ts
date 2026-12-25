// @vitest-environment jsdom
import '@angular/compiler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  HttpClient,
  HttpContext,
  HttpEventType,
  HttpResponse,
  type HttpDownloadProgressEvent,
  type HttpEvent,
} from '@angular/common/http';
import { firstValueFrom, lastValueFrom, toArray } from 'rxjs';

import { getRequestBodySize } from './worker-http-backend';
import {
  provideWorkerHttpClient,
  withWorkerConfigs,
  withWorkerRoutes,
  withMinPayloadSizeForWorker,
} from './worker-http-providers';
import { WORKER_TARGET } from './worker-http-tokens';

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

describe('WorkerHttpBackend', () => {
  describe('getRequestBodySize', () => {
    it('handles null and undefined', () => {
      expect(getRequestBodySize(null)).toBe(0);
      expect(getRequestBodySize(undefined)).toBe(0);
    });

    it('calculates size of strings', () => {
      expect(getRequestBodySize('hello')).toBe(5);
      // UTF-8 encoding of emoji is 4 bytes
      expect(getRequestBodySize('🌍')).toBe(4);
    });

    it('calculates size of Blob and File', () => {
      const blob = new Blob(['hello world']);
      expect(getRequestBodySize(blob)).toBe(11);

      const file = new File(['hello'], 'hello.txt');
      expect(getRequestBodySize(file)).toBe(5);
    });

    it('calculates size of ArrayBuffer and ArrayBufferView', () => {
      const buffer = new ArrayBuffer(16);
      expect(getRequestBodySize(buffer)).toBe(16);

      const view = new Uint8Array(buffer, 4, 8);
      expect(getRequestBodySize(view)).toBe(8);
    });

    it('calculates size of URLSearchParams', () => {
      const params = new URLSearchParams({ a: '1', b: '2' });
      // "a=1&b=2" is 7 characters/bytes
      expect(getRequestBodySize(params)).toBe(7);
    });

    it('calculates size of FormData', () => {
      const formData = new FormData();
      formData.append('key1', 'value1');
      formData.append('key2', new Blob(['blobval']));
      // key1 (4) + value1 (6) + key2 (4) + blobval (7) = 21
      expect(getRequestBodySize(formData)).toBe(21);
    });

    it('calculates size of plain objects (JSON)', () => {
      const obj = { name: 'Alice' };
      // JSON.stringify(obj) -> '{"name":"Alice"}' -> 16 bytes
      expect(getRequestBodySize(obj)).toBe(16);
    });

    it('returns Infinity on circular references or errors', () => {
      const obj: any = {};
      obj.self = obj;
      expect(getRequestBodySize(obj)).toBe(Infinity);
    });

    it('uses custom serializer if provided', () => {
      const mockSerializer = {
        serialize: vi.fn(() => ({ data: 'custom-serialized-string' })),
        deserialize: vi.fn(),
      };
      expect(getRequestBodySize({ a: 1 }, mockSerializer)).toBe(24); // length of 'custom-serialized-string'
      expect(mockSerializer.serialize).toHaveBeenCalledTimes(1);
    });
  });

  describe('routing and bypassing', () => {
    let workerSpy: ReturnType<typeof vi.fn>;
    let fetchSpy: any;

    beforeEach(() => {
      FakeWorker.instances = [];
      const spy = vi.fn();
      workerSpy = spy;
      const Ctor = class extends FakeWorker {
        constructor(url: string | URL, options?: unknown) {
          super(url);
          spy(url, options);
        }
      };
      (globalThis as any).Worker = Ctor;

      fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(JSON.stringify({ from: 'fetch' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    });

    afterEach(() => {
      TestBed.resetTestingModule();
      delete (globalThis as any).Worker;
      fetchSpy.mockRestore();
    });

    it('routes to worker by default when no minPayloadSize is configured', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      const response = await firstValueFrom(
        http.post<{ from: string }>('/api/data', { text: 'small' }),
      );

      expect(response).toEqual({ from: 'worker', url: '/api/data' });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(workerSpy).toHaveBeenCalledTimes(1);
    });

    it('bypasses worker when payload size is below minPayloadSize threshold', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
            withMinPayloadSizeForWorker(1024), // 1KB threshold
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      // Body is '{"text":"small"}' -> 16 bytes (< 1024)
      const response = await firstValueFrom(
        http.post<{ from: string }>('/api/data', { text: 'small' }),
      );

      expect(response).toEqual({ from: 'fetch' });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(FakeWorker.instances).toHaveLength(0); // No worker created
    });

    it('routes to worker when payload size is equal to or above minPayloadSize threshold', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
            withMinPayloadSizeForWorker(10), // 10 bytes threshold
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      // Body is '{"text":"large"}' -> 16 bytes (>= 10)
      const response = await firstValueFrom(
        http.post<{ from: string }>('/api/data', { text: 'large' }),
      );

      expect(response).toEqual({ from: 'worker', url: '/api/data' });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(workerSpy).toHaveBeenCalledTimes(1);
    });

    it('explicit WORKER_TARGET context overrides minPayloadSize threshold', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
            withMinPayloadSizeForWorker(1024), // 1KB threshold
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      const context = new HttpContext().set(WORKER_TARGET, 'api');
      const response = await firstValueFrom(
        http.post<{ from: string }>('/api/data', { text: 'small' }, { context }),
      );

      expect(response).toEqual({ from: 'worker', url: '/api/data' });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(workerSpy).toHaveBeenCalledTimes(1);
    });

    it('GET/HEAD requests without specific route bypass worker', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\/specific/, worker: 'api' }]),
            withMinPayloadSizeForWorker(1024),
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      const response = await firstValueFrom(http.get<{ from: string }>('/api/other'));
      expect(response).toEqual({ from: 'fetch' });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('GET/HEAD requests with specific route go to worker', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\/specific/, worker: 'api' }]),
            withMinPayloadSizeForWorker(1024),
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      const response = await firstValueFrom(http.get<{ from: string }>('/api/specific'));
      expect(response).toEqual({ from: 'worker', url: '/api/specific' });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(workerSpy).toHaveBeenCalledTimes(1);
    });

    it('does not re-sort routes or recompile string patterns across multiple requests', async () => {
      const configuredRoutes = [
        { pattern: '/api/public/', worker: 'public', priority: 1 },
        { pattern: '/api/secure/', worker: 'secure', priority: 10 },
        { pattern: '/api/', worker: 'public' },
      ];
      const originalOrder = [...configuredRoutes];

      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([
              { id: 'public', workerUrl: WORKER_URL },
              { id: 'secure', workerUrl: WORKER_URL },
            ]),
            withWorkerRoutes(configuredRoutes),
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      // Backend has already been constructed and pre-compiled routes at this point.
      const sortSpy = vi.spyOn(Array.prototype, 'sort');
      const OriginalRegExp = globalThis.RegExp;
      let regExpAllocations = 0;
      const SpyRegExp = new Proxy(OriginalRegExp, {
        construct(target, args, newTarget) {
          regExpAllocations++;
          return Reflect.construct(target, args, newTarget);
        },
      });
      globalThis.RegExp = SpyRegExp;

      try {
        const res1 = await firstValueFrom(http.get<{ from: string }>('/api/secure/reports'));
        const res2 = await firstValueFrom(http.get<{ from: string }>('/api/public/items'));
        const res3 = await firstValueFrom(http.get<{ from: string }>('/api/fallback'));

        expect(res1).toEqual({ from: 'worker', url: '/api/secure/reports' });
        expect(res2).toEqual({ from: 'worker', url: '/api/public/items' });
        expect(res3).toEqual({ from: 'worker', url: '/api/fallback' });
        expect(sortSpy).not.toHaveBeenCalled();
        expect(regExpAllocations).toBe(0);
        expect(configuredRoutes).toEqual(originalOrder);
      } finally {
        globalThis.RegExp = OriginalRegExp;
        sortSpy.mockRestore();
      }
    });
  });

  describe('streamed text download progress', () => {
    afterEach(() => {
      TestBed.resetTestingModule();
      delete (globalThis as any).Worker;
    });

    function installStreamingWorker(
      buildMessages: (requestId: string, payload: { url?: string } | undefined) => unknown[],
    ): void {
      class StreamingFakeWorker {
        private readonly listeners = new Map<string, Set<(event: unknown) => void>>();

        addEventListener(type: string, listener: (event: unknown) => void): void {
          if (!this.listeners.has(type)) this.listeners.set(type, new Set());
          this.listeners.get(type)!.add(listener);
        }

        removeEventListener(type: string, listener: (event: unknown) => void): void {
          this.listeners.get(type)?.delete(listener);
        }

        postMessage(data: any): void {
          const requests =
            data.type === 'batch'
              ? (data.messages || []).filter((m: any) => m.type === 'request')
              : data.type === 'request'
                ? [data]
                : [];
          for (const reqMsg of requests) {
            queueMicrotask(() => {
              const messages = buildMessages(reqMsg.requestId, reqMsg.payload);
              for (const msg of messages) {
                for (const listener of this.listeners.get('message') ?? []) {
                  listener({ data: msg });
                }
              }
            });
          }
        }

        terminate(): void {
          this.listeners.clear();
        }
      }

      (globalThis as any).Worker = StreamingFakeWorker;
    }

    it('accumulates incremental partialTextDelta chunks into cumulative HttpDownloadProgressEvent.partialText', async () => {
      installStreamingWorker((requestId, payload) => [
        { type: 'event', requestId, event: { kind: 'sent' } },
        {
          type: 'event',
          requestId,
          event: {
            kind: 'response-header',
            status: 200,
            statusText: 'OK',
            headers: { 'content-type': ['text/plain; charset=utf-8'], 'content-length': ['21'] },
            url: payload?.url ?? '',
          },
        },
        {
          type: 'event',
          requestId,
          event: {
            kind: 'download-progress',
            loaded: 7,
            total: 21,
            partialTextDelta: 'line 1\n',
          },
        },
        {
          type: 'event',
          requestId,
          event: {
            kind: 'download-progress',
            loaded: 9,
            total: 21,
            partialTextDelta: '',
          },
        },
        {
          type: 'event',
          requestId,
          event: {
            kind: 'download-progress',
            loaded: 21,
            total: 21,
            partialTextDelta: 'line 2 🌍\n',
          },
        },
        {
          type: 'batch-response',
          responses: [
            {
              type: 'response',
              requestId,
              result: {
                status: 200,
                statusText: 'OK',
                headers: { 'content-type': ['text/plain; charset=utf-8'] },
                body: 'line 1\nline 2 🌍\n',
                url: payload?.url ?? '',
              },
            },
          ],
        },
      ]);

      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      const events: HttpEvent<string>[] = await lastValueFrom(
        http
          .get('/api/stream.txt', {
            responseType: 'text',
            reportProgress: true,
            observe: 'events',
          })
          .pipe(toArray()),
      );

      const progressEvents = events.filter(
        (ev): ev is HttpDownloadProgressEvent => ev.type === HttpEventType.DownloadProgress,
      );
      expect(progressEvents).toEqual([
        { type: HttpEventType.DownloadProgress, loaded: 7, total: 21, partialText: 'line 1\n' },
        { type: HttpEventType.DownloadProgress, loaded: 9, total: 21, partialText: 'line 1\n' },
        {
          type: HttpEventType.DownloadProgress,
          loaded: 21,
          total: 21,
          partialText: 'line 1\nline 2 🌍\n',
        },
      ]);

      const finalResponse = events.find(
        (ev): ev is HttpResponse<string> => ev instanceof HttpResponse,
      );
      expect(finalResponse?.body).toBe('line 1\nline 2 🌍\n');
    });

    it('resets accumulated partialText when a worker retry emits sent or response-header', async () => {
      installStreamingWorker((requestId, payload) => [
        // Attempt 1 fails mid-stream
        { type: 'event', requestId, event: { kind: 'sent' } },
        {
          type: 'event',
          requestId,
          event: {
            kind: 'response-header',
            status: 200,
            statusText: 'OK',
            headers: {},
            url: payload?.url ?? '',
          },
        },
        {
          type: 'event',
          requestId,
          event: { kind: 'download-progress', loaded: 6, partialTextDelta: 'stale-' },
        },
        // Attempt 2 starts with 'sent'
        { type: 'event', requestId, event: { kind: 'sent' } },
        {
          type: 'event',
          requestId,
          event: { kind: 'download-progress', loaded: 5, partialTextDelta: 'retry' },
        },
        // Attempt 3 resets via 'response-header' without 'sent'
        {
          type: 'event',
          requestId,
          event: {
            kind: 'response-header',
            status: 200,
            statusText: 'OK',
            headers: {},
            url: payload?.url ?? '',
          },
        },
        {
          type: 'event',
          requestId,
          event: { kind: 'download-progress', loaded: 6, partialTextDelta: 'fresh-' },
        },
        {
          type: 'event',
          requestId,
          event: { kind: 'download-progress', loaded: 8, partialTextDelta: 'ok' },
        },
        {
          type: 'batch-response',
          responses: [
            {
              type: 'response',
              requestId,
              result: {
                status: 200,
                statusText: 'OK',
                headers: {},
                body: 'fresh-ok',
                url: payload?.url ?? '',
              },
            },
          ],
        },
      ]);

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
          .get('/api/retry-stream.txt', {
            responseType: 'text',
            reportProgress: true,
            observe: 'events',
          })
          .pipe(toArray()),
      );

      const progressTexts = events
        .filter((ev): ev is HttpDownloadProgressEvent => ev.type === HttpEventType.DownloadProgress)
        .map((ev) => ev.partialText);

      expect(progressTexts).toEqual(['stale-', 'retry', 'fresh-', 'fresh-ok']);
    });

    it('supports legacy partialText progress events without partialTextDelta', async () => {
      installStreamingWorker((requestId, payload) => [
        { type: 'event', requestId, event: { kind: 'sent' } },
        {
          type: 'event',
          requestId,
          event: { kind: 'download-progress', loaded: 6, partialText: 'legacy' },
        },
        {
          type: 'event',
          requestId,
          event: { kind: 'download-progress', loaded: 11, partialText: 'legacy-done' },
        },
        {
          type: 'batch-response',
          responses: [
            {
              type: 'response',
              requestId,
              result: {
                status: 200,
                statusText: 'OK',
                headers: {},
                body: 'legacy-done',
                url: payload?.url ?? '',
              },
            },
          ],
        },
      ]);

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
          .get('/api/legacy-stream.txt', {
            responseType: 'text',
            reportProgress: true,
            observe: 'events',
          })
          .pipe(toArray()),
      );

      const progressTexts = events
        .filter((ev): ev is HttpDownloadProgressEvent => ev.type === HttpEventType.DownloadProgress)
        .map((ev) => ev.partialText);

      expect(progressTexts).toEqual(['legacy', 'legacy-done']);
    });
  });
});
