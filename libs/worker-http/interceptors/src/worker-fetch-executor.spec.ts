import { ReadableStream } from 'node:stream/web';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildChain, executeFetch } from './worker-fetch-executor';
import type { SerializableRequest, WorkerInterceptorFn } from './worker-interceptor.types';

describe('worker-fetch-executor', () => {
  describe('buildChain', () => {
    it('executes interceptors in order and reaches finalHandler', async () => {
      const order: string[] = [];

      const interceptor1: WorkerInterceptorFn = async (req, next) => {
        order.push('i1-start');
        const res = await next(req);
        order.push('i1-end');
        return res;
      };

      const interceptor2: WorkerInterceptorFn = async (req, next) => {
        order.push('i2-start');
        const res = await next(req);
        order.push('i2-end');
        return res;
      };

      const finalHandler = async (req: SerializableRequest) => {
        order.push('final');
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          body: { success: true },
          url: req.url,
        };
      };

      const chain = buildChain([interceptor1, interceptor2], finalHandler);
      const req: SerializableRequest = {
        id: '1',
        url: '/test',
        method: 'GET',
        headers: {},
        params: {},
        responseType: 'json',
        withCredentials: false,
      };

      const res = await chain(req);
      expect(order).toEqual(['i1-start', 'i2-start', 'final', 'i2-end', 'i1-end']);
      expect(res.status).toBe(200);
    });
  });

  describe('executeFetch', () => {
    let originalFetch: typeof globalThis.fetch;

    beforeEach(() => {
      originalFetch = globalThis.fetch;
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
      vi.restoreAllMocks();
    });

    it('translates SerializableRequest to fetch and serializes JSON response', async () => {
      const mockResponse = {
        status: 200,
        statusText: 'OK',
        url: 'https://api.example.com/items?filter=active',
        headers: new Headers({
          'content-type': 'application/json',
          'x-custom': 'val1',
        }),
        json: vi.fn().mockResolvedValue({ id: 1, name: 'Item' }),
      };

      globalThis.fetch = vi.fn().mockResolvedValue(mockResponse as any);

      const req: SerializableRequest = {
        id: 'req-1',
        url: 'https://api.example.com/items',
        method: 'POST',
        headers: { authorization: ['Bearer token'] },
        params: { filter: ['active'] },
        body: { query: 'test' },
        responseType: 'json',
        withCredentials: true,
      };

      const result = await executeFetch(req);

      expect(globalThis.fetch).toHaveBeenCalledWith(
        'https://api.example.com/items?filter=active',
        expect.objectContaining({
          method: 'POST',
          credentials: 'include',
          body: JSON.stringify({ query: 'test' }),
        }),
      );
      expect(result.status).toBe(200);
      expect(result.body).toEqual({ id: 1, name: 'Item' });
      expect(result.headers['content-type']).toEqual(['application/json']);
    });

    it('handles responseType text, arraybuffer, and blob', async () => {
      const mockText = 'raw-text';
      const mockBuffer = new ArrayBuffer(8);
      const mockBlob = new Blob(['blob-data']);

      globalThis.fetch = vi
        .fn()
        .mockResolvedValueOnce({
          status: 200,
          statusText: 'OK',
          url: '/text',
          headers: new Headers(),
          text: () => Promise.resolve(mockText),
        } as any)
        .mockResolvedValueOnce({
          status: 200,
          statusText: 'OK',
          url: '/buffer',
          headers: new Headers(),
          arrayBuffer: () => Promise.resolve(mockBuffer),
        } as any)
        .mockResolvedValueOnce({
          status: 200,
          statusText: 'OK',
          url: '/blob',
          headers: new Headers(),
          blob: () => Promise.resolve(mockBlob),
        } as any);

      const baseReq: SerializableRequest = {
        id: '1',
        url: '/test',
        method: 'GET',
        headers: {},
        params: {},
        withCredentials: false,
      };

      const textRes = await executeFetch({ ...baseReq, responseType: 'text' });
      expect(textRes.body).toBe(mockText);

      const bufferRes = await executeFetch({ ...baseReq, responseType: 'arraybuffer' });
      expect(bufferRes.body).toBe(mockBuffer);

      const blobRes = await executeFetch({ ...baseReq, responseType: 'blob' });
      expect(blobRes.body).toBe(mockBlob);
    });

    it('handles 204 No Content, empty 200, XSSI prefix, non-2xx JSON/text, and 2xx malformed JSON', async () => {
      const baseReq: SerializableRequest = {
        url: 'https://api.example.com/items',
        method: 'GET',
        headers: {},
        params: {},
        body: null,
        responseType: 'json',
        withCredentials: false,
        context: {},
      };

      // 204 No Content -> null, ok: true
      globalThis.fetch = vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 204, statusText: 'No Content' }))
        // Empty 200 -> null, ok: true
        .mockResolvedValueOnce(new Response('', { status: 200, statusText: 'OK' }))
        // XSSI prefix -> stripped and parsed
        .mockResolvedValueOnce(
          new Response(')]}\',\n{"ok":true}', { status: 200, statusText: 'OK' }),
        )
        // Non-2xx with JSON body -> parsed JSON, ok: false
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ code: 'NOT_FOUND' }), {
            status: 404,
            statusText: 'Not Found',
            headers: { 'content-type': 'application/json' },
          }),
        )
        // Non-2xx with plain-text body -> plain text, ok: false (no SyntaxError thrown)
        .mockResolvedValueOnce(
          new Response('Internal Server Error', {
            status: 500,
            statusText: 'Internal Server Error',
          }),
        )
        // 2xx with malformed JSON -> ok: false, body: { error: SyntaxError, text }
        .mockResolvedValueOnce(new Response('{invalid-json', { status: 200, statusText: 'OK' }));

      const res204 = await executeFetch(baseReq);
      expect(res204.status).toBe(204);
      expect(res204.body).toBeNull();
      expect(res204.ok).toBe(true);

      const resEmpty200 = await executeFetch(baseReq);
      expect(resEmpty200.status).toBe(200);
      expect(resEmpty200.body).toBeNull();
      expect(resEmpty200.ok).toBe(true);

      const resXssi = await executeFetch(baseReq);
      expect(resXssi.body).toEqual({ ok: true });
      expect(resXssi.ok).toBe(true);

      const res404 = await executeFetch(baseReq);
      expect(res404.status).toBe(404);
      expect(res404.body).toEqual({ code: 'NOT_FOUND' });
      expect(res404.ok).toBe(false);

      const res500 = await executeFetch(baseReq);
      expect(res500.status).toBe(500);
      expect(res500.body).toBe('Internal Server Error');
      expect(res500.ok).toBe(false);

      const resBadJson = await executeFetch(baseReq);
      expect(resBadJson.status).toBe(200);
      expect(resBadJson.ok).toBe(false);
      expect(resBadJson.body).toEqual({
        error: expect.any(SyntaxError),
        text: '{invalid-json',
      });
    });

    it('passes Blob, ArrayBuffer, Uint8Array, FormData, and URLSearchParams intact with proper Content-Type', async () => {
      const fetchMock = vi.fn().mockImplementation(async () => new Response('ok', { status: 200 }));
      globalThis.fetch = fetchMock;

      const baseReq: Omit<SerializableRequest, 'body'> = {
        url: 'https://api.example.com/upload',
        method: 'POST',
        headers: {},
        params: {},
        responseType: 'text',
        withCredentials: false,
        context: {},
      };

      // 1. Blob
      const blob = new Blob(['binary-blob'], { type: 'image/png' });
      await executeFetch({ ...baseReq, body: blob });
      const blobInit = fetchMock.mock.calls[0][1] as RequestInit;
      expect(blobInit.body).toBe(blob);
      expect((blobInit.headers as Headers).get('content-type')).toBe('image/png');

      // 2. ArrayBuffer
      const buffer = new Uint8Array([10, 20, 30]).buffer;
      await executeFetch({ ...baseReq, body: buffer });
      const bufferInit = fetchMock.mock.calls[1][1] as RequestInit;
      expect(bufferInit.body).toBe(buffer);
      expect((bufferInit.headers as Headers).has('content-type')).toBe(false);

      // 3. Uint8Array (ArrayBufferView)
      const view = new Uint8Array([1, 2, 3, 4]);
      await executeFetch({ ...baseReq, body: view });
      const viewInit = fetchMock.mock.calls[2][1] as RequestInit;
      expect(viewInit.body).toBe(view);
      expect((viewInit.headers as Headers).has('content-type')).toBe(false);

      // 4. Serialized FormData descriptor
      const fileBlob = new File(['file-contents'], 'report.txt', { type: 'text/plain' });
      await executeFetch({
        ...baseReq,
        body: {
          __workerHttpBodyType: 'form-data',
          entries: [
            { name: 'field', value: 'val' },
            { name: 'file', value: fileBlob, filename: 'report.txt' },
          ],
        },
      });
      const formInit = fetchMock.mock.calls[3][1] as RequestInit;
      expect(formInit.body).toBeInstanceOf(FormData);
      const reconstructedForm = formInit.body as FormData;
      expect(reconstructedForm.get('field')).toBe('val');
      expect(reconstructedForm.get('file')).toBeInstanceOf(Blob);
      expect((formInit.headers as Headers).has('content-type')).toBe(false);

      // 5. Serialized URLSearchParams descriptor
      await executeFetch({
        ...baseReq,
        body: {
          __workerHttpBodyType: 'url-search-params',
          value: 'foo=bar&baz=1',
        },
      });
      const paramsInit = fetchMock.mock.calls[4][1] as RequestInit;
      expect(paramsInit.body).toBeInstanceOf(URLSearchParams);
      expect((paramsInit.body as URLSearchParams).toString()).toBe('foo=bar&baz=1');
      expect((paramsInit.headers as Headers).get('content-type')).toBe(
        'application/x-www-form-urlencoded;charset=UTF-8',
      );
    });

    it('emits sent, response-header, and download-progress events when reportProgress is true', async () => {
      const encoder = new TextEncoder();
      const chunk1 = encoder.encode('{"part":');
      const chunk2 = encoder.encode('"done"}');
      const totalBytes = chunk1.byteLength + chunk2.byteLength;

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(chunk1);
          controller.enqueue(chunk2);
          controller.close();
        },
      });

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(stream, {
          status: 200,
          statusText: 'OK',
          headers: {
            'content-type': 'application/json',
            'content-length': String(totalBytes),
          },
        }),
      );

      const events: unknown[] = [];
      const req: SerializableRequest = {
        url: 'https://api.example.com/stream',
        method: 'GET',
        headers: {},
        params: {},
        body: null,
        responseType: 'json',
        withCredentials: false,
        reportProgress: true,
        context: {},
      };

      const res = await executeFetch(req, undefined, (ev) => events.push(ev));

      expect(events).toEqual([
        { kind: 'sent' },
        {
          kind: 'response-header',
          status: 200,
          statusText: 'OK',
          headers: expect.objectContaining({
            'content-length': [String(totalBytes)],
          }),
          url: '',
        },
        { kind: 'download-progress', loaded: chunk1.byteLength, total: totalBytes },
        { kind: 'download-progress', loaded: totalBytes, total: totalBytes },
      ]);
      expect(res.status).toBe(200);
      expect(res.ok).toBe(true);
      expect(res.body).toEqual({ part: 'done' });
    });

    it('cancels active ReadableStream reader when AbortSignal fires mid-stream', async () => {
      const cancelSpy = vi.fn();
      let enqueueFirst!: () => void;
      const firstChunkDelivered = new Promise<void>((resolve) => {
        enqueueFirst = resolve;
      });

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3]));
        },
        pull() {
          enqueueFirst();
          return new Promise(() => undefined); // never resolves until cancelled
        },
        cancel() {
          cancelSpy();
        },
      });

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(stream, {
          status: 200,
          statusText: 'OK',
        }),
      );

      const controller = new AbortController();
      const events: unknown[] = [];
      const req: SerializableRequest = {
        url: 'https://api.example.com/slow-stream',
        method: 'GET',
        headers: {},
        params: {},
        body: null,
        responseType: 'arraybuffer',
        withCredentials: false,
        reportProgress: true,
        context: {},
      };

      const fetchPromise = executeFetch(req, controller.signal, (ev) => events.push(ev));
      await firstChunkDelivered;
      controller.abort(new Error('user cancelled'));

      await expect(fetchPromise).rejects.toThrow('user cancelled');
      expect(cancelSpy).toHaveBeenCalledTimes(1);
    });

    it('emits incremental partialTextDelta without combined Uint8Array allocation for streamed text responses', async () => {
      const encoder = new TextEncoder();
      const chunk1 = encoder.encode('line-1\n');
      const chunk2 = encoder.encode('line-2\n');
      const chunk3 = encoder.encode('line-3');
      const totalBytes = chunk1.byteLength + chunk2.byteLength + chunk3.byteLength;

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(chunk1);
          controller.enqueue(chunk2);
          controller.enqueue(chunk3);
          controller.close();
        },
      });

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(stream, {
          status: 200,
          statusText: 'OK',
          headers: {
            'content-type': 'text/plain; charset=utf-8',
            'content-length': String(totalBytes),
          },
        }),
      );

      const events: unknown[] = [];
      const req: SerializableRequest = {
        url: 'https://api.example.com/logs',
        method: 'GET',
        headers: {},
        params: {},
        body: null,
        responseType: 'text',
        withCredentials: false,
        reportProgress: true,
        context: {},
      };

      const OriginalUint8Array = globalThis.Uint8Array;
      let combinedAllocations = 0;
      const SpyUint8Array = new Proxy(OriginalUint8Array, {
        construct(target, args, newTarget) {
          if (args.length === 1 && args[0] === totalBytes) {
            combinedAllocations++;
          }
          return Reflect.construct(target, args, newTarget);
        },
      });
      globalThis.Uint8Array = SpyUint8Array;

      try {
        const res = await executeFetch(req, undefined, (ev) => events.push(ev));

        expect(combinedAllocations).toBe(0);
        expect(events).toEqual([
          { kind: 'sent' },
          {
            kind: 'response-header',
            status: 200,
            statusText: 'OK',
            headers: expect.objectContaining({
              'content-length': [String(totalBytes)],
            }),
            url: '',
          },
          {
            kind: 'download-progress',
            loaded: chunk1.byteLength,
            total: totalBytes,
            partialTextDelta: 'line-1\n',
          },
          {
            kind: 'download-progress',
            loaded: chunk1.byteLength + chunk2.byteLength,
            total: totalBytes,
            partialTextDelta: 'line-2\n',
          },
          {
            kind: 'download-progress',
            loaded: totalBytes,
            total: totalBytes,
            partialTextDelta: 'line-3',
          },
        ]);
        expect(res.status).toBe(200);
        expect(res.ok).toBe(true);
        expect(res.body).toBe('line-1\nline-2\nline-3');
      } finally {
        globalThis.Uint8Array = OriginalUint8Array;
      }
    });

    it('decodes multi-byte UTF-8 sequences split across stream chunk boundaries cleanly', async () => {
      const fullText = 'Hello 🌍🚀 World';
      const encoded = new TextEncoder().encode(fullText);
      // Split right in the middle of the 4-byte 🌍 emoji (bytes 6..9)
      const splitIndex = 8;
      const chunk1 = encoded.slice(0, splitIndex);
      const chunk2 = encoded.slice(splitIndex, splitIndex + 4);
      const chunk3 = encoded.slice(splitIndex + 4);

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(chunk1);
          controller.enqueue(chunk2);
          controller.enqueue(chunk3);
          controller.close();
        },
      });

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(stream, {
          status: 200,
          statusText: 'OK',
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        }),
      );

      const progressEvents: Array<{ partialTextDelta?: string; partialText?: string }> = [];
      const req: SerializableRequest = {
        url: 'https://api.example.com/utf8',
        method: 'GET',
        headers: {},
        params: {},
        body: null,
        responseType: 'text',
        withCredentials: false,
        reportProgress: true,
        context: {},
      };

      const res = await executeFetch(req, undefined, (ev) => {
        if (ev.kind === 'download-progress') {
          progressEvents.push(ev);
        }
      });

      expect(progressEvents).toHaveLength(3);
      for (const ev of progressEvents) {
        expect(ev.partialText).toBeUndefined();
        expect(ev.partialTextDelta).not.toContain('\uFFFD');
      }
      expect(progressEvents.map((e) => e.partialTextDelta).join('')).toBe(fullText);
      expect(res.body).toBe(fullText);
    });

    it('scales total emitted partialTextDelta bytes linearly O(N) with response size', async () => {
      const chunkCount = 64;
      const chunkSize = 1024;
      const chunkBytes = new TextEncoder().encode('a'.repeat(chunkSize));
      const totalBytes = chunkCount * chunkSize;

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (let i = 0; i < chunkCount; i++) {
            controller.enqueue(chunkBytes);
          }
          controller.close();
        },
      });

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(stream, {
          status: 200,
          statusText: 'OK',
          headers: { 'content-length': String(totalBytes) },
        }),
      );

      let totalEmittedChars = 0;
      const req: SerializableRequest = {
        url: 'https://api.example.com/linear-stream',
        method: 'GET',
        headers: {},
        params: {},
        body: null,
        responseType: 'text',
        withCredentials: false,
        reportProgress: true,
        context: {},
      };

      const res = await executeFetch(req, undefined, (ev) => {
        if (ev.kind === 'download-progress') {
          expect(ev.partialText).toBeUndefined();
          totalEmittedChars += ev.partialTextDelta?.length ?? 0;
        }
      });

      // Linear O(N): total emitted chars equals totalBytes (quadratic would be ~32.5x larger)
      expect(totalEmittedChars).toBe(totalBytes);
      expect((res.body as string).length).toBe(totalBytes);
    });
  });
});
