// @vitest-environment jsdom
import '@angular/compiler';
import { ReadableStream } from 'node:stream/web';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  HttpClient,
  HttpContext,
  HttpContextToken,
  HttpErrorResponse,
  HttpEventType,
  HttpHeaderResponse,
  HttpResponse,
  type HttpDownloadProgressEvent,
  type HttpEvent,
} from '@angular/common/http';
import { firstValueFrom, lastValueFrom, toArray } from 'rxjs';

import {
  registerInterceptor,
  workerCache,
  workerCustom,
  workerHmacSigning,
  workerLogging,
  workerRetry,
} from '@angular-helpers/worker-http/interceptors';
import { __clearCustomRegistry } from '../../interceptors/src/configurable-pipeline';

import { getRequestBodySize, isRequestBodyBelowThreshold } from './worker-http-backend';
import {
  provideWorkerHttpClient,
  withTelemetry,
  withWorkerConfigs,
  withWorkerContextSerializers,
  withWorkerInterceptors,
  withWorkerRoutes,
  withMinPayloadSizeForWorker,
} from './worker-http-providers';
import { WORKER_HTTP_CONTEXT, WORKER_HTTP_SIGNAL, WORKER_TARGET } from './worker-http-tokens';

interface FakePostedMessage {
  type: 'request' | 'cancel' | string;
  requestId: string;
  payload?: unknown;
}

class FakeWorker {
  static instances: FakeWorker[] = [];
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();
  readonly postedMessages: unknown[] = [];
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
    this.postedMessages.push(data);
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

  describe('isRequestBodyBelowThreshold', () => {
    const encoder = new TextEncoder();

    function expectExactBoundary(body: unknown, exactBytes: number): void {
      if (exactBytes > 0) {
        expect(isRequestBodyBelowThreshold(body, exactBytes - 1)).toBe(false);
      }
      expect(isRequestBodyBelowThreshold(body, exactBytes)).toBe(false);
      expect(isRequestBodyBelowThreshold(body, exactBytes + 1)).toBe(true);
    }

    it('returns false when minPayloadSize is 0, negative, or NaN', () => {
      expect(isRequestBodyBelowThreshold(null, 0)).toBe(false);
      expect(isRequestBodyBelowThreshold('a', -5)).toBe(false);
      expect(isRequestBodyBelowThreshold('a', Number.NaN)).toBe(false);
    });

    it('handles null, undefined, Blob, ArrayBuffer, and ArrayBufferView in O(1)', () => {
      expect(isRequestBodyBelowThreshold(null, 1)).toBe(true);
      expect(isRequestBodyBelowThreshold(undefined, 1)).toBe(true);

      const blob = new Blob(['hello world']);
      expectExactBoundary(blob, 11);

      const buffer = new ArrayBuffer(16);
      expectExactBoundary(buffer, 16);

      const view = new Uint8Array(buffer, 4, 8);
      expectExactBoundary(view, 8);
    });

    it('matches exact UTF-8 byte boundaries for ASCII, multi-byte UTF-8, emojis, and lone surrogates', () => {
      const samples = [
        '',
        'hello',
        'café', // 2-byte UTF-8
        '日本語', // 3-byte UTF-8
        '🌍🚀', // 4-byte surrogate pairs
        'a\uD800b', // lone high surrogate -> U+FFFD (3 bytes)
        'a\uDC00b', // lone low surrogate -> U+FFFD (3 bytes)
        '\uD800', // trailing lone high surrogate -> U+FFFD (3 bytes)
      ];

      for (const sample of samples) {
        const expected = encoder.encode(sample).byteLength;
        expect(getRequestBodySize(sample)).toBe(expected);
        expectExactBoundary(sample, expected);
      }
    });

    it('matches exact JSON.stringify UTF-8 byte boundaries across escaped chars, toJSON(), undefined fields, and nested arrays', () => {
      const shared = { tag: 'reused', count: 42 };
      const customToJson = {
        secret: 'ignored-because-toJSON',
        toJSON(key: string) {
          return { key, ok: true };
        },
      };
      const skippingToJson = {
        toJSON() {
          return undefined;
        },
      };

      const sparse: unknown[] = [];
      sparse[0] = 1;
      sparse[2] = 3;

      const payloads: unknown[] = [
        {},
        [],
        { ascii: 'hello', num: -123.45, negZero: -0, bools: [true, false, null] },
        {
          escaped: 'quote"backslash\\b\bt\tn\nf\fr\rctrl\u0000\u000b\u001f',
          emoji: '🌍🎉',
          cjk: '中文测试',
          latin: 'naïve café',
          loneHigh: 'x\uD800y',
          loneLow: 'x\uDC00y',
        },
        {
          kept: 1,
          undef: undefined,
          fn: () => 'ignored',
          sym: Symbol('ignored'),
          skippedObj: skippingToJson,
          after: 'yes',
        },
        {
          arr: [
            1,
            undefined,
            () => {},
            Symbol('s'),
            Number.NaN,
            Number.POSITIVE_INFINITY,
            Number.NEGATIVE_INFINITY,
            null,
            { nested: [true, false] },
          ],
        },
        {
          date: new Date('2026-01-02T03:04:05.678Z'),
          custom: customToJson,
          boxed: [new Number(7), new String('hi'), new Boolean(false)],
          dagA: shared,
          dagB: shared,
        },
        sparse,
        // Root object with toJSON returning primitive
        {
          toJSON() {
            return 'root-string-🌍';
          },
        },
      ];

      for (const payload of payloads) {
        const expected = encoder.encode(JSON.stringify(payload)).byteLength;
        expectExactBoundary(payload, expected);
      }

      // Root object whose toJSON() returns undefined -> 0 bytes
      expect(isRequestBodyBelowThreshold(skippingToJson, 1)).toBe(true);
    });

    it('matches exact byte boundaries for FormData and URLSearchParams', () => {
      const formData = new FormData();
      formData.append('k1', 'value1');
      formData.append('🌍', '日本語');
      formData.append('file', new Blob(['blob-data']));
      const expectedFormDataSize =
        encoder.encode('k1').byteLength +
        encoder.encode('value1').byteLength +
        encoder.encode('🌍').byteLength +
        encoder.encode('日本語').byteLength +
        encoder.encode('file').byteLength +
        9;
      expect(getRequestBodySize(formData)).toBe(expectedFormDataSize);
      expectExactBoundary(formData, expectedFormDataSize);

      const params = new URLSearchParams();
      params.append('hello world', 'a+b=c&d!*.-_~');
      params.append('emoji 🌍', 'café 日本語');
      params.append('lone', '\uD800');
      const expectedParamsSize = encoder.encode(params.toString()).byteLength;
      expect(getRequestBodySize(params)).toBe(expectedParamsSize);
      expectExactBoundary(params, expectedParamsSize);
    });

    it('returns false on circular references, BigInt, and throwing getters without throwing', () => {
      const circular: Record<string, unknown> = { a: 1 };
      circular['self'] = circular;
      expect(isRequestBodyBelowThreshold(circular, 1024)).toBe(false);

      const circularArray: unknown[] = [];
      circularArray.push(circularArray);
      expect(isRequestBodyBelowThreshold(circularArray, 1024)).toBe(false);

      expect(isRequestBodyBelowThreshold({ id: BigInt(123) }, 1024)).toBe(false);
      expect(isRequestBodyBelowThreshold(BigInt(123), 1024)).toBe(false);

      const throwingGetter = {
        get boom(): string {
          throw new Error('getter failed');
        },
      };
      expect(isRequestBodyBelowThreshold(throwingGetter, 1024)).toBe(false);

      const throwingToJson = {
        toJSON() {
          throw new Error('toJSON failed');
        },
      };
      expect(isRequestBodyBelowThreshold(throwingToJson, 1024)).toBe(false);
    });

    it('handles deeply nested objects iteratively without exceeding call stack depth', () => {
      let nested: Record<string, unknown> = { leaf: 'x' };
      for (let i = 0; i < 10_000; i++) {
        nested = { n: nested };
      }
      expect(isRequestBodyBelowThreshold(nested, 1024)).toBe(false);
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

    it('sends init-interceptors with empty specs on worker startup when no interceptors are configured', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      await firstValueFrom(http.get('/api/ping'));

      expect(FakeWorker.instances).toHaveLength(1);
      expect(FakeWorker.instances[0].postedMessages[0]).toEqual({
        type: 'init-interceptors',
        specs: [],
      });
    });

    it('sends init-interceptors with configured specs when withWorkerInterceptors is provided', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
            withWorkerInterceptors([workerLogging()]),
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      await firstValueFrom(http.get('/api/ping'));

      expect(FakeWorker.instances).toHaveLength(1);
      expect(FakeWorker.instances[0].postedMessages[0]).toEqual({
        type: 'init-interceptors',
        specs: [{ kind: 'logging' }],
      });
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

    it('does not invoke JSON.stringify or TextEncoder.encode on the main thread when evaluating minPayloadSize', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
            withMinPayloadSizeForWorker(1024),
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      const stringifySpy = vi.spyOn(JSON, 'stringify');
      const encodeSpy = vi.spyOn(TextEncoder.prototype, 'encode');

      try {
        // Large plain object exceeding 1024 bytes -> routes to worker without JSON.stringify/TextEncoder
        const largeObj = {
          items: Array.from({ length: 100 }, (_, i) => ({
            id: i,
            title: `item-${i}-payload-data`,
          })),
        };
        const objRes = await firstValueFrom(
          http.post<{ from: string }>('/api/large-obj', largeObj),
        );
        expect(objRes).toEqual({ from: 'worker', url: '/api/large-obj' });

        // Large string exceeding 1024 bytes -> O(1) fast path without TextEncoder
        const largeStr = 'x'.repeat(5000);
        const strRes = await firstValueFrom(
          http.post<{ from: string }>('/api/large-str', largeStr),
        );
        expect(strRes).toEqual({ from: 'worker', url: '/api/large-str' });

        // Large FormData exceeding 1024 bytes -> early exit without TextEncoder
        const largeForm = new FormData();
        largeForm.append('payload', 'y'.repeat(2048));
        const formRes = await firstValueFrom(
          http.post<{ from: string }>('/api/large-form', largeForm),
        );
        expect(formRes).toEqual({ from: 'worker', url: '/api/large-form' });

        // Large URLSearchParams exceeding 1024 bytes -> early exit without toString()/TextEncoder
        const largeParams = new URLSearchParams();
        largeParams.append('data', 'z'.repeat(2048));
        const paramsRes = await firstValueFrom(
          http.post<{ from: string }>('/api/large-params', largeParams),
        );
        expect(paramsRes).toEqual({ from: 'worker', url: '/api/large-params' });

        expect(stringifySpy).not.toHaveBeenCalled();
        expect(encodeSpy).not.toHaveBeenCalled();
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        stringifySpy.mockRestore();
        encodeSpy.mockRestore();
      }
    });

    it('routes circular references, BigInt, and throwing getters to worker without throwing on main thread', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
            withMinPayloadSizeForWorker(1024),
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);

      const circular: Record<string, unknown> = { ok: true };
      circular['self'] = circular;
      const resCircular = await firstValueFrom(
        http.post<{ from: string }>('/api/circular', circular),
      );
      expect(resCircular).toEqual({ from: 'worker', url: '/api/circular' });

      const resBigInt = await firstValueFrom(
        http.post<{ from: string }>('/api/bigint', { count: BigInt(99) }),
      );
      expect(resBigInt).toEqual({ from: 'worker', url: '/api/bigint' });

      const throwing = {
        get broken(): string {
          throw new Error('getter error');
        },
      };
      const resThrowing = await firstValueFrom(
        http.post<{ from: string }>('/api/throwing', throwing),
      );
      expect(resThrowing).toEqual({ from: 'worker', url: '/api/throwing' });

      expect(fetchSpy).not.toHaveBeenCalled();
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

  describe('fallback interceptor pipeline', () => {
    let fetchSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      FakeWorker.instances = [];
      vi.stubGlobal('crypto', webcrypto);
      __clearCustomRegistry();
    });

    afterEach(() => {
      TestBed.resetTestingModule();
      delete (globalThis as { Worker?: unknown }).Worker;
      fetchSpy?.mockRestore();
      __clearCustomRegistry();
    });

    it('executes withWorkerInterceptors() (retry, cache, hmac, logging) during SSR when Worker is undefined', async () => {
      delete (globalThis as { Worker?: unknown }).Worker;
      const keyMaterial = new TextEncoder().encode('ssr-secret-key-32bytes-padding!!');
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

      fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ ok: true, attempt: 2 }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        );

      const telemetryEvents: string[] = [];

      try {
        TestBed.configureTestingModule({
          providers: [
            provideWorkerHttpClient(
              withWorkerConfigs([{ id: 'secure', workerUrl: WORKER_URL }]),
              withWorkerRoutes([{ pattern: /\/api\/secure\//, worker: 'secure' }]),
              withWorkerInterceptors({
                '*': [workerLogging(), workerCache({ ttl: 60_000 })],
                secure: [
                  workerRetry({ maxRetries: 2, initialDelay: 0 }),
                  workerHmacSigning({ keyMaterial }),
                ],
              }),
              withTelemetry({
                onRequest: (e) => telemetryEvents.push(`req:${e.transport}:${e.workerId}`),
                onResponse: (e) => telemetryEvents.push(`res:${e.status}:${e.workerId}`),
                onError: () => telemetryEvents.push('err'),
              }),
            ),
          ],
        });

        const http = TestBed.inject(HttpClient);
        const first = await firstValueFrom(
          http.get<{ ok: boolean; attempt: number }>('/api/secure/profile'),
        );
        expect(first).toEqual({ ok: true, attempt: 2 });
        expect(fetchSpy).toHaveBeenCalledTimes(2);

        // Verify HMAC signature header reached fetch
        const firstCall = fetchSpy.mock.calls[0];
        const reqInit = firstCall[1] as RequestInit | undefined;
        const headers = new Headers(
          firstCall[0] instanceof Request ? firstCall[0].headers : reqInit?.headers,
        );
        expect(headers.get('x-hmac-signature')).toMatch(/^[0-9a-f]{64}$/);

        // Second identical request is served from the in-process fallback cache
        const second = await firstValueFrom(
          http.get<{ ok: boolean; attempt: number }>('/api/secure/profile'),
        );
        expect(second).toEqual({ ok: true, attempt: 2 });
        expect(fetchSpy).toHaveBeenCalledTimes(2);

        // Telemetry preserves workerId: null for SSR fallback
        expect(telemetryEvents).toEqual([
          'req:fallback-fetch:null',
          'res:200:null',
          'req:fallback-fetch:null',
          'res:200:null',
        ]);
      } finally {
        logSpy.mockRestore();
      }
    });

    it('executes wildcard withWorkerInterceptors() on unmatched routes and respects context overrides', async () => {
      (globalThis as { Worker?: unknown }).Worker = FakeWorker;
      const IS_CACHE_ENABLED = new HttpContextToken<boolean>(() => true);

      fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ v: 1 }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ v: 2 }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        );

      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
            withWorkerInterceptors([workerCache({ ttl: 60_000 })]),
            withWorkerContextSerializers([
              {
                token: IS_CACHE_ENABLED,
                key: 'cacheBypass',
                serialize: (enabled: boolean) => !enabled,
              },
            ]),
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      // Unmatched route (/other/item) falls back and populates cache
      const r1 = await firstValueFrom(http.get<{ v: number }>('/other/item'));
      const r1Cached = await firstValueFrom(http.get<{ v: number }>('/other/item'));
      expect(r1).toEqual({ v: 1 });
      expect(r1Cached).toEqual({ v: 1 });
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      // Registered HttpContextToken bypasses fallback cache
      const r2 = await firstValueFrom(
        http.get<{ v: number }>('/other/item', {
          context: new HttpContext().set(IS_CACHE_ENABLED, false),
        }),
      );
      expect(r2).toEqual({ v: 2 });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('executes worker-specific interceptors during minPayloadSize bypasses', async () => {
      (globalThis as { Worker?: unknown }).Worker = FakeWorker;
      const keyMaterial = new TextEncoder().encode('bypass-secret-key-32bytes-pad!!!');

      fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response('Temporary failure', { status: 503 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ saved: true }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        );

      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
            withMinPayloadSizeForWorker(1024),
            withWorkerInterceptors({
              api: [
                workerRetry({ maxRetries: 1, initialDelay: 0 }),
                workerHmacSigning({ keyMaterial }),
              ],
            }),
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      const res = await firstValueFrom(http.post<{ saved: boolean }>('/api/small', { a: 1 }));
      expect(res).toEqual({ saved: true });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(FakeWorker.instances).toHaveLength(0);

      const firstCall = fetchSpy.mock.calls[0];
      const reqInit = firstCall[1] as RequestInit | undefined;
      const headers = new Headers(
        firstCall[0] instanceof Request ? firstCall[0].headers : reqInit?.headers,
      );
      expect(headers.get('x-hmac-signature')).toMatch(/^[0-9a-f]{64}$/);
    });

    it('preserves HttpEvent progress streams during fallback interceptor execution', async () => {
      delete (globalThis as { Worker?: unknown }).Worker;
      const encoder = new TextEncoder();
      const chunk1 = encoder.encode('{"hello":');
      const chunk2 = encoder.encode('"ssr"}');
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
            withWorkerInterceptors([workerRetry({ maxRetries: 1, initialDelay: 0 })]),
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      const events = await lastValueFrom(
        http
          .get<{ hello: string }>('/api/stream', {
            observe: 'events',
            reportProgress: true,
          })
          .pipe(toArray()),
      );

      expect(events[0]).toEqual({ type: HttpEventType.Sent });
      expect(events.some((e) => e instanceof HttpHeaderResponse)).toBe(true);
      expect(events.some((e) => e.type === HttpEventType.DownloadProgress)).toBe(true);
      const finalEvent = events[events.length - 1];
      expect(finalEvent).toBeInstanceOf(HttpResponse);
      expect((finalEvent as HttpResponse<{ hello: string }>).body).toEqual({ hello: 'ssr' });
    });

    it('honors AbortSignal cancellation during fallback interceptor execution', async () => {
      delete (globalThis as { Worker?: unknown }).Worker;
      fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
        () => new Promise(() => undefined), // never resolves
      );

      const errorSpy = vi.fn();

      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
            withWorkerInterceptors([workerRetry({ maxRetries: 2, initialDelay: 0 })]),
            withTelemetry({ onError: errorSpy }),
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      const controller = new AbortController();

      const promise = firstValueFrom(
        http.get('/api/slow', {
          context: new HttpContext().set(WORKER_HTTP_SIGNAL, controller.signal),
        }),
      );

      controller.abort();

      await expect(promise).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof HttpErrorResponse &&
          err.status === 0 &&
          err.statusText === 'Request Aborted',
      );
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });

    it('emits a clear error for unregistered workerCustom() during fallback and runs it if registered', async () => {
      delete (globalThis as { Worker?: unknown }).Worker;
      const errorSpy = vi.fn();

      fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );

      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
            withWorkerInterceptors([workerCustom('worker-only-auth')]),
            withTelemetry({ onError: errorSpy }),
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      await expect(firstValueFrom(http.get('/api/custom'))).rejects.toThrow(
        /Cannot execute custom worker interceptor "worker-only-auth" during main-thread\/SSR fallback/,
      );
      expect(errorSpy).toHaveBeenCalledTimes(1);

      // Registering the custom interceptor on the main thread allows fallback execution
      registerInterceptor('worker-only-auth', () => async (req, next) => {
        return next({
          ...req,
          headers: { ...req.headers, 'x-custom-tag': [String(req.context['tag'] ?? 'none')] },
        });
      });

      const res = await firstValueFrom(
        http.get<{ ok: boolean }>('/api/custom', {
          context: new HttpContext().set(WORKER_HTTP_CONTEXT, { tag: 'ssr-ok' }),
        }),
      );
      expect(res).toEqual({ ok: true });
      const call = fetchSpy.mock.calls[0];
      const reqInit = call[1] as RequestInit | undefined;
      const headers = new Headers(call[0] instanceof Request ? call[0].headers : reqInit?.headers);
      expect(headers.get('x-custom-tag')).toBe('ssr-ok');
    });

    it('honors AbortSignal cancellation during direct fallback without interceptors', async () => {
      delete (globalThis as { Worker?: unknown }).Worker;
      fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(() => new Promise(() => undefined));

      const errorSpy = vi.fn();
      TestBed.configureTestingModule({
        providers: [
          provideWorkerHttpClient(
            withWorkerConfigs([{ id: 'api', workerUrl: WORKER_URL }]),
            withWorkerRoutes([{ pattern: /\/api\//, worker: 'api' }]),
            withTelemetry({ onError: errorSpy }),
          ),
        ],
      });

      const http = TestBed.inject(HttpClient);
      const controller = new AbortController();
      const promise = firstValueFrom(
        http.get('/api/direct-slow', {
          context: new HttpContext().set(WORKER_HTTP_SIGNAL, controller.signal),
        }),
      );

      controller.abort();

      await expect(promise).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof HttpErrorResponse &&
          err.status === 0 &&
          err.statusText === 'Request Aborted',
      );
      expect(errorSpy).toHaveBeenCalledTimes(1);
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
