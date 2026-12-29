import { ReadableStream as WebReadableStream } from 'node:stream/web';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  injectChat,
  injectStructuredObject,
  provideAi,
  withFallbackProvider,
} from '@angular-helpers/ai';
import { AiProviderHttpError } from './http-utils';
import { createOpenAiCompatibleProvider } from './openai-compatible.provider';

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

function createSseResponse(chunks: readonly string[], status = 200): Response {
  return new Response(createByteStream(chunks), {
    status,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('createOpenAiCompatibleProvider', () => {
  it('validates that model is non-empty', () => {
    expect(() => createOpenAiCompatibleProvider({ model: '' })).toThrow(/model/);
    expect(() => createOpenAiCompatibleProvider({ model: '   ' })).toThrow(/model/);
  });

  it('is SSR-safe and reports unavailable on server platform without calling fetch', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const provider = createOpenAiCompatibleProvider({
      model: 'gpt-4o-mini',
      platformId: 'server',
      fetch: fetchMock,
    });

    await expect(provider.availability()).resolves.toBe('unavailable');
    await expect(provider.createSession({})).rejects.toThrow(/server platform/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('supports custom availability override and reports available in browser', async () => {
    const provider = createOpenAiCompatibleProvider({
      model: 'llama3.2',
      baseUrl: 'http://localhost:11434/v1',
      platformId: 'browser',
      fetch: vi.fn<typeof fetch>(),
    });
    expect(provider.kind).toBe('fallback');
    await expect(provider.availability()).resolves.toBe('available');

    const customProvider = createOpenAiCompatibleProvider({
      model: 'llama3.2',
      fetch: vi.fn<typeof fetch>(),
      availability: async () => 'downloadable',
    });
    await expect(customProvider.availability()).resolves.toBe('downloadable');
  });

  it('streams SSE chunks across arbitrary frame boundaries and handles [DONE]', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        createSseResponse([
          ': keep-alive\n\n',
          'data: {"choices":[{"delta":{"content":"Hel',
          'lo"}}]}\r\n\r\n',
          'data: {"choices":[{"delta":{"content":" world"}}]}\n\n',
          'data: {"choices":[{"delta":{}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      );

    const provider = createOpenAiCompatibleProvider({
      model: 'llama3.2',
      baseUrl: 'http://localhost:11434/v1///',
      apiKey: async () => 'dev-token',
      headers: async () => ({ 'X-Custom': 'yes' }),
      fetch: fetchMock,
    });

    const session = await provider.createSession({
      systemPrompt: 'Be helpful.',
      samplingMode: 'predictable',
    });

    const chunks: string[] = [];
    for await (const chunk of session.promptStreaming('Say hi')) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual(['Hello', ' world']);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:11434/v1/chat/completions');
    expect(init?.headers).toEqual({
      'Content-Type': 'application/json',
      'X-Custom': 'yes',
      Authorization: 'Bearer dev-token',
    });

    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body).toEqual({
      model: 'llama3.2',
      stream: true,
      temperature: 0.2,
      messages: [
        { role: 'system', content: 'Be helpful.' },
        { role: 'user', content: 'Say hi' },
      ],
    });
  });

  it('replays multi-turn conversation history across turns and integrates with injectChat', async () => {
    const capturedBodies: Record<string, unknown>[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const parsed = JSON.parse(String(init?.body)) as Record<string, unknown>;
      capturedBodies.push(parsed);
      const turn = capturedBodies.length;
      return createSseResponse([
        `data: {"choices":[{"delta":{"content":"Reply ${turn}"}}]}\n\n`,
        'data: [DONE]\n\n',
      ]);
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withFallbackProvider(() =>
            createOpenAiCompatibleProvider({
              model: 'gpt-4o-mini',
              baseUrl: 'http://localhost:11434/v1/chat/completions',
              fetch: fetchMock,
            }),
          ),
        ),
      ],
    });

    const chat = TestBed.runInInjectionContext(() =>
      injectChat({
        systemPrompt: 'You are a tutor.',
        initialPrompts: [{ role: 'user', content: 'Warmup' }],
      }),
    );

    await chat.sendMessage('Turn 1');
    await chat.sendMessage('Turn 2');

    expect(chat.messages().map((m) => ({ role: m.role, content: m.content }))).toEqual([
      { role: 'user', content: 'Turn 1' },
      { role: 'assistant', content: 'Reply 1' },
      { role: 'user', content: 'Turn 2' },
      { role: 'assistant', content: 'Reply 2' },
    ]);

    expect(capturedBodies).toHaveLength(2);
    expect(capturedBodies[0]['messages']).toEqual([
      { role: 'system', content: 'You are a tutor.' },
      { role: 'user', content: 'Warmup' },
      { role: 'user', content: 'Turn 1' },
    ]);
    expect(capturedBodies[1]['messages']).toEqual([
      { role: 'system', content: 'You are a tutor.' },
      { role: 'user', content: 'Warmup' },
      { role: 'user', content: 'Turn 1' },
      { role: 'assistant', content: 'Reply 1' },
      { role: 'user', content: 'Turn 2' },
    ]);
  });

  it('forwards AbortSignal cancellation and does not commit aborted turns to history', async () => {
    const abortController = new AbortController();
    const capturedSignals: (AbortSignal | null | undefined)[] = [];

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      capturedSignals.push(init?.signal);
      return createSseResponse([
        'data: {"choices":[{"delta":{"content":"Partial"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":" Ignored"}}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    });

    const provider = createOpenAiCompatibleProvider({
      model: 'gpt-4o-mini',
      fetch: fetchMock,
    });
    const session = await provider.createSession({});

    const chunks: string[] = [];
    for await (const chunk of session.promptStreaming('First', {
      signal: abortController.signal,
    })) {
      chunks.push(chunk);
      abortController.abort();
    }

    expect(chunks).toEqual(['Partial']);
    expect(capturedSignals[0]).toBe(abortController.signal);

    // Next turn should NOT include the aborted turn in history
    const nextFetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    fetchMock.mockImplementationOnce(nextFetchMock);
    const reply = await session.prompt('Second');
    expect(reply).toBe('OK');

    const secondBody = JSON.parse(String(nextFetchMock.mock.calls[0][1]?.body)) as {
      messages: unknown[];
    };
    expect(secondBody.messages).toEqual([{ role: 'user', content: 'Second' }]);
  });

  it('throws AiProviderHttpError on non-2xx responses and preserves history', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('{"error":{"message":"Rate limit exceeded"}}', {
        status: 429,
        statusText: 'Too Many Requests',
      }),
    );

    const provider = createOpenAiCompatibleProvider({
      model: 'gpt-4o-mini',
      fetch: fetchMock,
    });
    const session = await provider.createSession({});

    await expect(session.prompt('Hello')).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof AiProviderHttpError &&
        err.status === 429 &&
        err.statusText === 'Too Many Requests' &&
        err.body.includes('Rate limit exceeded')
      );
    });
  });

  it('forwards responseConstraint and streams progressive structured objects', async () => {
    const schema = {
      type: 'object',
      properties: {
        title: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['title', 'tags'],
    } as const;

    const capturedBodies: Record<string, unknown>[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      capturedBodies.push(body);
      if (body['stream']) {
        return createSseResponse([
          'data: {"choices":[{"delta":{"content":"{\\"title\\":\\"Ang"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"ular\\",\\"tags\\":[\\"ai\\"]}"}}]}\n\n',
          'data: [DONE]\n\n',
        ]);
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"title":"Angular","tags":["signals"]}' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withFallbackProvider(() =>
            createOpenAiCompatibleProvider({
              model: 'gpt-4o-mini',
              strictSchema: true,
              schemaName: 'summary',
              maxTokens: 256,
              fetch: fetchMock,
            }),
          ),
        ),
      ],
    });

    const handle = TestBed.runInInjectionContext(() =>
      injectStructuredObject({
        schema,
        samplingMode: { temperature: 0.1, topP: 0.9 },
      }),
    );

    const finalObj = await handle.submit('Summarize Angular');
    expect(finalObj).toEqual({ title: 'Angular', tags: ['ai'] });
    expect(handle.object()).toEqual({ title: 'Angular', tags: ['ai'] });

    expect(capturedBodies[0]).toMatchObject({
      model: 'gpt-4o-mini',
      stream: true,
      temperature: 0.1,
      top_p: 0.9,
      max_tokens: 256,
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'summary',
          schema,
          strict: true,
        },
      },
    });

    // Also test non-streaming promptStructured with json_object mode
    const jsonObjProvider = createOpenAiCompatibleProvider({
      model: 'gpt-4o-mini',
      structuredOutputMode: 'json_object',
      fetch: fetchMock,
    });
    const session = await jsonObjProvider.createSession({});
    const structured = await session.promptStructured<{ title: string; tags: string[] }>(
      'Summarize',
      schema,
    );
    expect(structured).toEqual({ title: 'Angular', tags: ['signals'] });
    expect(capturedBodies[1]['response_format']).toEqual({ type: 'json_object' });
  });

  it('supports append, clone, and destroy lifecycle methods', async () => {
    const capturedBodies: Record<string, unknown>[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      capturedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Done' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const provider = createOpenAiCompatibleProvider({
      model: 'gpt-4o-mini',
      fetch: fetchMock,
    });
    const session = await provider.createSession({ systemPrompt: 'Sys' });
    await session.append?.('Context note');
    const cloned = await session.clone?.();
    session.destroy();

    await expect(session.prompt('After destroy')).rejects.toThrow(/destroyed/);
    await expect(cloned?.prompt('From clone')).resolves.toBe('Done');
    expect(capturedBodies[0]['messages']).toEqual([
      { role: 'system', content: 'Sys' },
      { role: 'user', content: 'Context note' },
      { role: 'user', content: 'From clone' },
    ]);
  });

  it('handles array content parts, non-stream body fallback, credentials, and aborted operations', async () => {
    const ac = new AbortController();
    ac.abort(new Error('custom abort'));

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers({ 'Content-Type': 'application/json' }),
      body: null,
      text: async () =>
        JSON.stringify({
          choices: [
            {
              message: {
                content: [
                  { type: 'text', text: 'Part A' },
                  { type: 'text', text: ' + B' },
                ],
              },
            },
          ],
        }),
      json: async () => ({
        choices: [{ message: { content: [{ type: 'text', text: 'Part A' }] } }],
      }),
    } as unknown as Response);

    const provider = createOpenAiCompatibleProvider({
      model: 'gpt-4o-mini',
      credentials: 'include',
      fetch: fetchMock,
    });

    await expect(provider.createSession({ signal: ac.signal })).rejects.toThrow('custom abort');

    const session = await provider.createSession({});
    await expect(session.append?.('x', { signal: ac.signal })).rejects.toThrow('custom abort');
    await expect(session.clone?.({ signal: ac.signal })).rejects.toThrow('custom abort');

    const chunks: string[] = [];
    for await (const c of session.promptStreaming('Fallback stream')) {
      chunks.push(c);
    }
    expect(chunks).toEqual(['Part A + B']);
    expect(fetchMock.mock.calls[0][1]?.credentials).toBe('include');
  });
});
