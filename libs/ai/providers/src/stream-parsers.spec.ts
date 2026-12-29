import { ReadableStream as WebReadableStream } from 'node:stream/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AiProviderHttpError,
  assertOkResponse,
  createStructuredStreamingIterable,
  mapSamplingMode,
  resolveFetch,
  resolveRequestHeaders,
} from './http-utils';
import { parseNdjsonStream, parseSseStream, parseTextStream } from './stream-parsers';

function createByteStream(chunks: readonly string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new WebReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  }) as unknown as ReadableStream<Uint8Array>;
}

describe('stream-parsers', () => {
  it('parses multi-line SSE data and trailing events without final newline', async () => {
    const stream = createByteStream([
      'event: message\ndata: line1\ndata: line2\n\n',
      'data:trailing-no-space',
    ]);
    const events: string[] = [];
    for await (const ev of parseSseStream(stream)) {
      events.push(ev);
    }
    expect(events).toEqual(['line1\nline2', 'trailing-no-space']);
  });

  it('stops SSE, NDJSON, and text streams immediately when signal is already aborted', async () => {
    const ac = new AbortController();
    ac.abort();

    const sse: string[] = [];
    for await (const ev of parseSseStream(createByteStream(['data: hi\n\n']), ac.signal)) {
      sse.push(ev);
    }
    expect(sse).toEqual([]);

    const ndjson: string[] = [];
    for await (const line of parseNdjsonStream(createByteStream(['{"a":1}\n']), ac.signal)) {
      ndjson.push(line);
    }
    expect(ndjson).toEqual([]);

    const text: string[] = [];
    for await (const chunk of parseTextStream(createByteStream(['hello']), ac.signal)) {
      text.push(chunk);
    }
    expect(text).toEqual([]);
  });

  it('parses NDJSON trailing lines without final newline and text streams', async () => {
    const lines: string[] = [];
    for await (const line of parseNdjsonStream(createByteStream(['{"a":1}\n{"b":2}']))) {
      lines.push(line);
    }
    expect(lines).toEqual(['{"a":1}', '{"b":2}']);

    const chunks: string[] = [];
    for await (const chunk of parseTextStream(createByteStream(['foo', 'bar']))) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual(['foo', 'bar']);
  });
});

describe('http-utils', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    Object.defineProperty(globalThis, 'fetch', {
      value: originalFetch,
      configurable: true,
      writable: true,
    });
  });

  it('maps greedy and preset sampling modes accurately', () => {
    expect(mapSamplingMode('most-predictable')).toEqual({
      preset: 'most-predictable',
      temperature: 0,
    });
    expect(mapSamplingMode({ mode: 'greedy' })).toEqual({
      preset: 'most-predictable',
      temperature: 0,
    });
    expect(mapSamplingMode({ topP: 0.85 })).toEqual({
      preset: 'slightly-creative',
      topP: 0.85,
    });
    expect(mapSamplingMode({ mode: 'default' })).toEqual({
      preset: 'balanced',
      temperature: 0.7,
    });
  });

  it('resolves fetch safely and returns null when globalThis.fetch is absent', () => {
    const custom = vi.fn<typeof fetch>();
    expect(resolveFetch(custom)).toBe(custom);
    expect(typeof resolveFetch()).toBe('function');

    Object.defineProperty(globalThis, 'fetch', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    expect(resolveFetch()).toBeNull();
  });

  it('does not overwrite an explicit Authorization header when apiKey is also provided', async () => {
    const headers = await resolveRequestHeaders({
      headers: { authorization: 'Bearer explicit' },
      apiKey: 'fallback-key',
    });
    expect(headers).toEqual({ authorization: 'Bearer explicit' });

    const withApiKey = await resolveRequestHeaders({
      apiKey: '  my-key  ',
    });
    expect(withApiKey).toEqual({ Authorization: 'Bearer my-key' });
  });

  it('throws AiProviderHttpError even if response.text() fails', async () => {
    const badResponse = {
      ok: false,
      status: 502,
      statusText: 'Bad Gateway',
      text: vi.fn().mockRejectedValue(new Error('stream broken')),
    } as unknown as Response;

    await expect(assertOkResponse(badResponse)).rejects.toSatisfy(
      (err: unknown) => err instanceof AiProviderHttpError && err.status === 502 && err.body === '',
    );
  });

  it('stops structured streaming on abort and handles non-partial final JSON fallback', async () => {
    const ac = new AbortController();
    const partials: unknown[] = [];
    const iterable = createStructuredStreamingIterable<{ a: number }>(
      () => ({
        async *[Symbol.asyncIterator]() {
          yield '{"a":1';
          ac.abort();
          yield '}';
        },
      }),
      ac.signal,
    );

    for await (const value of iterable) {
      partials.push(value);
    }
    expect(partials).toEqual([{ a: 1 }]);
  });
});
