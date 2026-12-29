import { ReadableStream as WebReadableStream } from 'node:stream/web';
import { describe, expect, it, vi } from 'vitest';
import { AiProviderHttpError } from './http-utils';
import { createHttpProxyProvider } from './http-proxy.provider';
import type { HttpProxyRequestContext } from './providers.types';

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

describe('createHttpProxyProvider', () => {
  it('validates that endpoint is non-empty', () => {
    expect(() => createHttpProxyProvider({ endpoint: '' })).toThrow(/endpoint/);
    expect(() => createHttpProxyProvider({ endpoint: '   ' })).toThrow(/endpoint/);
  });

  it('is SSR-safe and reports unavailable on server platform without firing network calls', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const provider = createHttpProxyProvider({
      endpoint: '/api/ai/chat',
      platformId: 'server',
      fetch: fetchMock,
    });

    await expect(provider.availability()).resolves.toBe('unavailable');
    await expect(provider.createSession({})).rejects.toThrow(/server platform/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('merges custom headers and async getAuthHeaders and streams SSE responses', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        createByteStream([
          'data: {"delta":"Hello "}\n\n',
          'data: {"delta":"proxy"}\n\n',
          'data: [DONE]\n\n',
        ]),
        {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        },
      ),
    );

    const provider = createHttpProxyProvider({
      endpoint: '/api/ai/chat',
      headers: { 'X-App': 'web', Authorization: 'Bearer stale' },
      getAuthHeaders: async () => ({ Authorization: 'Bearer fresh-jwt' }),
      credentials: 'include',
      fetch: fetchMock,
    });

    const session = await provider.createSession({
      systemPrompt: 'Answer briefly.',
      samplingMode: 'balanced',
    });

    const chunks: string[] = [];
    for await (const chunk of session.promptStreaming('Hi')) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual(['Hello ', 'proxy']);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/ai/chat');
    expect(init?.credentials).toBe('include');
    expect(init?.headers).toEqual({
      'Content-Type': 'application/json',
      'X-App': 'web',
      Authorization: 'Bearer fresh-jwt',
    });

    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body).toEqual({
      messages: [
        { role: 'system', content: 'Answer briefly.' },
        { role: 'user', content: 'Hi' },
      ],
      stream: true,
      systemPrompt: 'Answer briefly.',
      samplingMode: 'balanced',
    });
  });

  it('auto-detects and streams NDJSON responses with custom mapRequest and extractText', async () => {
    let capturedContext: HttpProxyRequestContext | null = null;
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        createByteStream(['{"chunk":"One"}\n{"ch', 'unk":" Two"}\n\n{"chunk":" Three"}\n']),
        {
          status: 200,
          headers: { 'Content-Type': 'application/x-ndjson' },
        },
      ),
    );

    const provider = createHttpProxyProvider({
      endpoint: '/api/ai/ndjson',
      mapRequest: (ctx) => {
        capturedContext = ctx;
        return {
          turns: ctx.messages,
          preset: ctx.sampling?.preset,
          streaming: ctx.stream,
        };
      },
      extractText: (payload) => {
        if (payload && typeof payload === 'object') {
          const val = (payload as Record<string, unknown>)['chunk'];
          return typeof val === 'string' ? val : undefined;
        }
        return undefined;
      },
      fetch: fetchMock,
    });

    const session = await provider.createSession({ samplingMode: 'creative' });
    const chunks: string[] = [];
    for await (const chunk of session.promptStreaming('Count')) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual(['One', ' Two', ' Three']);
    expect(capturedContext?.sampling?.preset).toBe('creative');
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as Record<string, unknown>;
    expect(body['preset']).toBe('creative');
    expect(body['streaming']).toBe(true);
  });

  it('streams plain-text chunks and replays multi-turn history across turns', async () => {
    const capturedBodies: Record<string, unknown>[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      capturedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      const turn = capturedBodies.length;
      return new Response(createByteStream([`Answer `, `#${turn}`]), {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      });
    });

    const provider = createHttpProxyProvider({
      endpoint: '/api/ai/text',
      fetch: fetchMock,
    });
    const session = await provider.createSession({
      initialPrompts: [
        { role: 'user', content: 'Seed Q' },
        { role: 'assistant', content: 'Seed A' },
      ],
    });

    let first = '';
    for await (const chunk of session.promptStreaming('Q1')) {
      first += chunk;
    }
    expect(first).toBe('Answer #1');

    let second = '';
    for await (const chunk of session.promptStreaming('Q2')) {
      second += chunk;
    }
    expect(second).toBe('Answer #2');

    expect(capturedBodies[1]['messages']).toEqual([
      { role: 'user', content: 'Seed Q' },
      { role: 'assistant', content: 'Seed A' },
      { role: 'user', content: 'Q1' },
      { role: 'assistant', content: 'Answer #1' },
      { role: 'user', content: 'Q2' },
    ]);
  });

  it('supports promptStructured and promptStructuredStreaming with NDJSON and responseConstraint', async () => {
    const schema = {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        score: { type: 'number' },
      },
      required: ['summary', 'score'],
    } as const;

    const capturedBodies: Record<string, unknown>[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      capturedBodies.push(body);
      if (body['stream']) {
        return new Response(
          createByteStream([
            '{"text":"{\\"summary\\":\\"Gr"}\n',
            '{"text":"eat\\",\\"score\\":95}"}\n',
          ]),
          {
            status: 200,
            headers: { 'Content-Type': 'application/x-ndjson' },
          },
        );
      }
      return new Response(JSON.stringify({ summary: 'Direct', score: 100 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const provider = createHttpProxyProvider({
      endpoint: '/api/ai/structured',
      fetch: fetchMock,
    });
    const session = await provider.createSession({});

    const partials: unknown[] = [];
    for await (const partial of session.promptStructuredStreaming!('Evaluate', schema)) {
      partials.push(partial);
    }

    expect(partials).toEqual([{ summary: 'Gr' }, { summary: 'Great', score: 95 }]);
    expect(capturedBodies[0]['responseConstraint']).toEqual(schema);

    const direct = await session.promptStructured<{ summary: string; score: number }>(
      'Evaluate again',
      schema,
    );
    expect(direct).toEqual({ summary: 'Direct', score: 100 });
    expect(capturedBodies[1]['responseConstraint']).toEqual(schema);
  });

  it('respects AbortSignal cancellation and throws AiProviderHttpError on HTTP failures', async () => {
    const abortController = new AbortController();
    abortController.abort();

    const fetchMock = vi.fn<typeof fetch>();
    const provider = createHttpProxyProvider({
      endpoint: '/api/ai',
      fetch: fetchMock,
    });
    const session = await provider.createSession({});

    await expect(session.prompt('Cancelled', { signal: abortController.signal })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(
      new Response('Unauthorized', { status: 401, statusText: 'Unauthorized' }),
    );
    await expect(session.prompt('Retry')).rejects.toSatisfy(
      (err: unknown) => err instanceof AiProviderHttpError && err.status === 401,
    );
  });

  it('supports append, clone, and destroy on HTTP proxy sessions', async () => {
    const capturedBodies: Record<string, unknown>[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      capturedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify({ content: 'Cloned reply' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const provider = createHttpProxyProvider({
      endpoint: '/api/ai',
      fetch: fetchMock,
    });
    const session = await provider.createSession({});
    await session.append?.('Preloaded context');
    const cloned = await session.clone?.();
    session.destroy();

    await expect(session.prompt('Destroyed')).rejects.toThrow(/destroyed/);
    await expect(cloned?.prompt('Hello')).resolves.toBe('Cloned reply');
    expect(capturedBodies[0]['messages']).toEqual([
      { role: 'user', content: 'Preloaded context' },
      { role: 'user', content: 'Hello' },
    ]);
  });

  it('handles JSON responses on streaming calls, OpenAI-shaped payloads, string mapRequest, and custom availability', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: 'Wrapped reply' } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          createByteStream([
            'data: {"choices":[{"delta":{"content":"Delta"}}]}\n\ndata: plain-text\n\n',
          ]),
          {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          },
        ),
      );

    const provider = createHttpProxyProvider({
      endpoint: '/api/ai',
      streamFormat: 'auto',
      mapRequest: () => '{"custom":true}',
      availability: async () => 'available',
      fetch: fetchMock,
    });

    await expect(provider.availability()).resolves.toBe('available');

    const ac = new AbortController();
    ac.abort();
    await expect(provider.createSession({ signal: ac.signal })).rejects.toThrow();

    const session = await provider.createSession({});
    await expect(session.append?.('note', { signal: ac.signal })).rejects.toThrow();
    await expect(session.clone?.({ signal: ac.signal })).rejects.toThrow();

    const jsonChunks: string[] = [];
    for await (const chunk of session.promptStreaming('First')) {
      jsonChunks.push(chunk);
    }
    expect(jsonChunks).toEqual(['Wrapped reply']);

    const sseChunks: string[] = [];
    for await (const chunk of session.promptStreaming('Second')) {
      sseChunks.push(chunk);
    }
    expect(sseChunks).toEqual(['Delta', 'plain-text']);
  });
});
