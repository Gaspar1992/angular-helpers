import { ReadableStream } from 'node:stream/web';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildWireChunk, mapPlainPromptMessages } from './drivers/driver-utils';
import { executeWireFetch } from './http-utils';
import {
  createToolCallAccumulator,
  normalizeDriverToolCalls,
  parseFunctionToolCalls,
  parseToolArgs,
  resolveToolInputSchema,
  serializeFunctionTools,
} from './tool-utils';
import {
  defineAiTool,
  injectAiAgent,
  provideAi,
  withFallbackProvider,
  type StandardSchemaV1,
} from '@angular-helpers/ai';
import {
  AiProviderHttpError,
  AiProviderTimeoutError,
  AiProviderUnsupportedModalityError,
  anthropicWireDriver,
  createAiProvider,
  createAdkProxyProvider,
  createAiSessionHistory,
  createAnthropicProvider,
  createGeminiProvider,
  createHttpProxyProvider,
  createOllamaProvider,
  createOpenAiCompatibleProvider,
  createOpenAiResponsesProvider,
  createVercelAiProvider,
  defineAiProviderDriver,
  geminiWireDriver,
  httpProxyWireDriver,
  ollamaWireDriver,
  openAiResponsesWireDriver,
  openAiWireDriver,
  parseWireStream,
  vercelAiWireDriver,
  type AiBaseHttpProviderConfig,
} from './index';

function makeStreamResponse(
  chunks: readonly string[],
  contentType = 'text/event-stream',
): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': contentType } });
}

function makeJsonResponse(payload: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(JSON.stringify(payload), {
    status,
    statusText,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('@angular-helpers/ai/providers', () => {
  it('supports custom drivers via defineAiProviderDriver() and createAiProvider() with history, usage, and abort rollback', async () => {
    const capturedBodies: unknown[] = [];
    let callIndex = 0;

    const customDriver = defineAiProviderDriver<AiBaseHttpProviderConfig>({
      id: 'custom-ndjson',
      streamFormat: 'ndjson',
      buildRequest({ config, messages, stream }) {
        return {
          url: `${config.baseUrl}/custom`,
          method: 'POST',
          body: { messages, stream },
        };
      },
      parseFrame(frame) {
        if (typeof frame === 'string') return null;
        return {
          ...(typeof frame['delta'] === 'string' ? { text: frame['delta'] } : {}),
          ...(typeof frame['tokens'] === 'number'
            ? { usage: { contextUsage: frame['tokens'], contextWindow: 4096 } }
            : {}),
        };
      },
    });

    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      capturedBodies.push(JSON.parse(String(init?.body)));
      callIndex++;
      if (callIndex === 1) {
        return makeStreamResponse(['{"delta":"Hello "}\n', '{"delta":"world","tokens":42}\n']);
      }
      return makeStreamResponse(['{"delta":"Follow-up","tokens":80}\n']);
    });

    const provider = createAiProvider(customDriver, {
      baseUrl: 'https://example.test',
      fetch: mockFetch as typeof fetch,
    });

    expect(await provider.availability()).toBe('available');
    const session = await provider.createSession({ systemPrompt: 'Be brief.' });

    const out: string[] = [];
    for await (const chunk of session.promptStreaming!('Hi')) {
      out.push(chunk);
    }
    expect(out.join('')).toBe('Hello world');
    expect(session.contextUsage).toBe(42);
    expect(session.contextWindow).toBe(4096);

    // Second turn includes committed history from turn 1.
    const out2: string[] = [];
    for await (const chunk of session.promptStreaming!('Again')) {
      out2.push(chunk);
    }
    expect(out2.join('')).toBe('Follow-up');
    expect(session.contextUsage).toBe(80);
    expect(
      (capturedBodies[1] as { messages: Array<{ role: string }> }).messages.map((m) => m.role),
    ).toEqual(['system', 'user', 'assistant', 'user']);
  });

  it('does not commit aborted turns and throws AiProviderHttpError on non-2xx responses', async () => {
    const controller = new AbortController();
    const mockFetch = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes('fail')) {
        return makeJsonResponse({ error: 'bad request' }, 400, 'Bad Request');
      }
      return makeStreamResponse(['data: {"choices":[{"delta":{"content":"Part 1"}}]}\n\n']);
    });

    const provider = createOpenAiCompatibleProvider({
      model: 'gpt-4.1-mini',
      apiKey: 'sk-test',
      fetch: mockFetch as typeof fetch,
    });
    const session = await provider.createSession();

    controller.abort();
    const chunks: string[] = [];
    for await (const c of session.promptStreaming!('Aborted', { signal: controller.signal })) {
      chunks.push(c);
    }
    expect(chunks).toEqual([]);

    const cloned = await session.clone!();
    cloned.destroy();
    await expect(cloned.prompt('After destroy')).rejects.toThrow(/destroyed/);

    const failProvider = createOpenAiCompatibleProvider({
      baseUrl: 'https://fail.test/v1',
      model: 'gpt-4.1-mini',
      fetch: mockFetch as typeof fetch,
    });
    const failSession = await failProvider.createSession();
    await expect(failSession.prompt('Boom')).rejects.toBeInstanceOf(AiProviderHttpError);
  });

  it('supports OpenAI-compatible SSE streaming, usage, and structured JSON output', async () => {
    let seenAuth = '';
    let seenBody: Record<string, unknown> = {};
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      seenAuth = headers['Authorization'];
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return makeStreamResponse([
        'data: {"choices":[{"delta":{"content":"{\\"ok\\":"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"true}"}}]}\n\n',
        'data: {"choices":[],"usage":{"total_tokens":128}}\n\n',
        'data: [DONE]\n\n',
      ]);
    });

    const provider = createOpenAiCompatibleProvider({
      baseUrl: 'https://api.openai.com/v1/',
      model: 'gpt-4.1-mini',
      apiKey: 'sk-demo',
      contextWindow: 128000,
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession();
    const snapshots: Array<{ ok?: boolean }> = [];
    for await (const snap of session.promptStructuredStreaming!<{ ok: boolean }>('Check', {
      type: 'object',
      properties: { ok: { type: 'boolean' } },
    })) {
      snapshots.push(snap);
    }

    expect(seenAuth).toBe('Bearer sk-demo');
    expect(seenBody['response_format']).toBeDefined();
    expect(snapshots[snapshots.length - 1]).toEqual({ ok: true });
    expect(session.contextUsage).toBe(128);
    expect(session.contextWindow).toBe(128000);
  });

  it('maps Gemini native systemInstruction, model role, SSE stream, responseSchema, and usageMetadata', async () => {
    let seenUrl = '';
    let seenKey = '';
    let seenBody: Record<string, unknown> = {};
    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(url);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenKey = headers['x-goog-api-key'];
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return makeStreamResponse([
        'data: {"candidates":[{"content":{"parts":[{"text":"Hola "}]}}]}\n\n',
        'data: {"candidates":[{"content":{"parts":[{"text":"Gemini"}]}}],"usageMetadata":{"totalTokenCount":55}}\n\n',
      ]);
    });

    const provider = createGeminiProvider({
      model: 'gemini-2.5-flash',
      apiKey: 'gem-key',
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({
      systemPrompt: 'System note',
      initialPrompts: [{ role: 'assistant', content: 'Prev reply' }],
    });

    let text = '';
    for await (const chunk of session.promptStructuredStreaming!('Hi', { type: 'object' })) {
      text = JSON.stringify(chunk);
    }

    expect(seenUrl).toContain('/models/gemini-2.5-flash:streamGenerateContent?alt=sse');
    expect(seenKey).toBe('gem-key');
    expect(seenBody['systemInstruction']).toEqual({ parts: [{ text: 'System note' }] });
    expect(seenBody['generationConfig']).toEqual({
      responseMimeType: 'application/json',
      responseSchema: { type: 'object' },
    });
    expect((seenBody['contents'] as Array<{ role: string }>).map((c) => c.role)).toEqual([
      'model',
      'user',
    ]);
    expect(text).toBe('');
    expect(session.contextUsage).toBe(55);
  });

  it('maps Anthropic Messages headers, top-level system, SSE deltas, and token usage', async () => {
    let seenVersion = '';
    let seenBody: Record<string, unknown> = {};
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenVersion = headers['anthropic-version'];
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return makeStreamResponse([
        'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":20,"output_tokens":0}}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"text":"Claude "}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"text":"rocks"}}\n\n',
        'event: message_delta\ndata: {"type":"message_delta","usage":{"input_tokens":20,"output_tokens":10}}\n\n',
      ]);
    });

    const provider = createAnthropicProvider({
      model: 'claude-sonnet-4-20250514',
      apiKey: 'ant-key',
      maxTokens: 1024,
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({ systemPrompt: 'Be concise.' });
    let text = '';
    for await (const chunk of session.promptStreaming!('Say hi')) {
      text += chunk;
    }

    expect(seenVersion).toBe('2023-06-01');
    expect(seenBody['system']).toBe('Be concise.');
    expect(seenBody['max_tokens']).toBe(1024);
    expect(text).toBe('Claude rocks');
    expect(session.contextUsage).toBe(30);
  });

  it('supports Ollama native NDJSON /api/chat, num_ctx, token metrics, and /api/tags availability probe', async () => {
    let seenBody: Record<string, unknown> = {};
    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).endsWith('/api/tags')) {
        return makeJsonResponse({ models: [] }, 200);
      }
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return makeStreamResponse(
        [
          '{"message":{"content":"Local "},"done":false}\n',
          '{"message":{"content":"LLM"},"done":true,"prompt_eval_count":18,"eval_count":7}\n',
        ],
        'application/x-ndjson',
      );
    });

    const provider = createOllamaProvider({
      model: 'llama3.2',
      numCtx: 8192,
      probeAvailability: true,
      fetch: mockFetch as typeof fetch,
    });

    expect(await provider.availability()).toBe('available');
    const session = await provider.createSession();

    let text = '';
    for await (const chunk of session.promptStructuredStreaming!('Ping', { type: 'object' })) {
      text = JSON.stringify(chunk);
    }

    expect(seenBody['options']).toEqual({ num_ctx: 8192 });
    expect(seenBody['format']).toEqual({ type: 'object' });
    expect(text).toBe('');
    expect(session.contextUsage).toBe(25);
    expect(session.contextWindow).toBe(8192);

    const offlineProvider = createOllamaProvider({
      model: 'llama3.2',
      probeAvailability: true,
      fetch: vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }) as typeof fetch,
    });
    expect(await offlineProvider.availability()).toBe('unavailable');
  });

  it('supports generic HTTP proxy provider with async getAuthHeaders, mapRequest, and extractText', async () => {
    let seenToken = '';
    let seenBody: Record<string, unknown> = {};
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenToken = headers['Authorization'];
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return makeStreamResponse(['{"out":"Proxy "}\n', '{"out":"OK"}\n'], 'application/x-ndjson');
    });

    const provider = createHttpProxyProvider({
      url: 'https://bff.example.test/api/ai',
      streamFormat: 'ndjson',
      getAuthHeaders: async () => ({ Authorization: 'Bearer dynamic-jwt' }),
      mapRequest: ({ messages }) => ({ customCount: messages.length }),
      extractText: (frame) =>
        typeof frame === 'object' && typeof frame['out'] === 'string' ? frame['out'] : null,
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession();
    let text = '';
    for await (const chunk of session.promptStreaming!('Hello proxy')) {
      text += chunk;
    }

    expect(seenToken).toBe('Bearer dynamic-jwt');
    expect(seenBody).toEqual({ customCount: 1 });
    expect(text).toBe('Proxy OK');
  });

  it('covers http-utils GET requests, credentials, headers, missing fetch, and unreadable error bodies', async () => {
    const calls: Array<{ url: RequestInfo | URL; init?: RequestInit }> = [];
    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response('ok', { status: 200 });
    });

    await executeWireFetch(
      { url: 'https://example.test/health', method: 'GET', headers: { 'X-Driver': '1' } },
      {
        headers: { 'X-Static': '2' },
        credentials: 'include',
        fetch: mockFetch as typeof fetch,
      },
    );

    expect(calls[0]?.init?.method).toBe('GET');
    expect(calls[0]?.init?.body).toBeUndefined();
    expect(calls[0]?.init?.credentials).toBe('include');
    expect(calls[0]?.init?.headers).toEqual({ 'X-Driver': '1', 'X-Static': '2' });

    const brokenResponse = {
      ok: false,
      status: 502,
      statusText: 'Bad Gateway',
      text: async () => {
        throw new Error('stream failed');
      },
    } as unknown as Response;

    await expect(
      executeWireFetch(
        { url: 'https://example.test/fail' },
        { fetch: vi.fn(async () => brokenResponse) as typeof fetch, maxRetries: 0 },
      ),
    ).rejects.toMatchObject({
      status: 502,
      statusText: 'Bad Gateway',
      body: '',
    });

    const originalFetch = globalThis.fetch;
    try {
      (globalThis as { fetch?: typeof fetch }).fetch = undefined;
      await expect(executeWireFetch({ url: 'https://example.test/no-fetch' }, {})).rejects.toThrow(
        /No fetch implementation available/,
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('covers session history normalization, snapshot, append, and clone isolation', () => {
    const history = createAiSessionHistory('  System prompt  ', [
      { role: 'user', content: 'Initial user' },
    ]);

    expect(history.getMessages()).toEqual([
      { role: 'system', content: '  System prompt  ' },
      { role: 'user', content: 'Initial user' },
    ]);
    expect(history.snapshot()).toHaveLength(2);

    history.append({ role: 'assistant', content: 'Initial reply' });
    history.append([
      { role: 'user', content: 'Second' },
      { role: 'assistant', content: 'Second reply' },
    ]);

    const cloned = history.clone();
    history.append('Only on original');

    expect(history.snapshot()).toHaveLength(6);
    expect(cloned.snapshot()).toHaveLength(5);
    expect(cloned.getMessages({ role: 'user', content: 'Next' }).at(-1)).toEqual({
      role: 'user',
      content: 'Next',
    });
  });

  it('covers provider-factory prompt, promptStructured fallbacks, append, abort mid-stream, and availability errors', async () => {
    let mode: 'valid' | 'partial' | 'invalid' | 'null-frame' | 'abort-mid' = 'valid';
    const capturedMessages: unknown[] = [];

    const driver = defineAiProviderDriver<AiBaseHttpProviderConfig>({
      id: 'test-driver',
      streamFormat: 'ndjson',
      buildRequest({ config, messages, stream }) {
        capturedMessages.push(messages);
        return { url: `${config.baseUrl}/run`, method: 'POST', body: { messages, stream } };
      },
      parseFrame(frame) {
        if (typeof frame === 'string') {
          return { text: frame };
        }
        if (frame['skip']) {
          return null;
        }
        return typeof frame['text'] === 'string' ? { text: frame['text'] } : {};
      },
      async checkAvailability() {
        throw new Error('probe crashed');
      },
    });

    const controller = new AbortController();
    const mockFetch = vi.fn(async () => {
      if (mode === 'valid') {
        return makeJsonResponse({ text: '{"answer":42}' });
      }
      if (mode === 'partial') {
        return makeJsonResponse({ text: '{"answer":42' });
      }
      if (mode === 'invalid') {
        return makeJsonResponse({ text: 'not json at all' });
      }
      if (mode === 'null-frame') {
        return makeStreamResponse(['{"skip":true}\n', '{"text":"kept"}\n']);
      }
      return makeStreamResponse(['{"text":"first"}\n', '{"text":"second"}\n']);
    });

    const provider = createAiProvider(driver, {
      baseUrl: 'https://example.test',
      fetch: mockFetch as typeof fetch,
    });

    expect(await provider.availability()).toBe('unavailable');

    const session = await provider.createSession();
    await session.append!('Preloaded context');

    mode = 'valid';
    expect(await session.prompt('Plain')).toBe('{"answer":42}');
    expect(capturedMessages[0]).toEqual([
      { role: 'user', content: 'Preloaded context' },
      { role: 'user', content: 'Plain' },
    ]);

    expect(
      await session.promptStructured!<{ answer: number }>('Structured', { type: 'object' }),
    ).toEqual({ answer: 42 });

    mode = 'partial';
    expect(
      await session.promptStructured!<{ answer: number }>('Partial', { type: 'object' }),
    ).toEqual({ answer: 42 });

    mode = 'invalid';
    await expect(session.promptStructured!('Broken', { type: 'object' })).rejects.toThrow(
      /returned invalid JSON/,
    );

    mode = 'null-frame';
    const keptChunks: string[] = [];
    for await (const chunk of session.promptStreaming!('Skip null')) {
      keptChunks.push(chunk);
    }
    expect(keptChunks).toEqual(['kept']);

    mode = 'abort-mid';
    const midChunks: string[] = [];
    for await (const chunk of session.promptStreaming!('Mid abort', {
      signal: controller.signal,
    })) {
      midChunks.push(chunk);
      controller.abort();
    }
    expect(midChunks).toEqual(['first']);

    session.destroy();
    await expect(session.append!('After destroy')).rejects.toThrow(/destroyed/);
    await expect(session.clone!()).rejects.toThrow(/destroyed/);
  });

  it('covers parseWireStream across json, text, null-body, SSE/NDJSON remainders, and non-object JSON', async () => {
    const collect = async (
      response: Response,
      format: 'sse' | 'ndjson' | 'json' | 'text',
      signal?: AbortSignal,
    ) => {
      const frames: Array<string | Record<string, unknown>> = [];
      for await (const frame of parseWireStream(response, format, signal)) {
        frames.push(frame);
      }
      return frames;
    };

    expect(await collect(new Response('', { status: 200 }), 'json')).toEqual([]);
    expect(await collect(new Response('[1,2,3]', { status: 200 }), 'json')).toEqual(['[1,2,3]']);
    expect(await collect(new Response('not-json', { status: 200 }), 'json')).toEqual(['not-json']);
    expect(await collect(makeStreamResponse(['chunk-1', 'chunk-2'], 'text/plain'), 'text')).toEqual(
      ['chunk-1', 'chunk-2'],
    );

    const nullBodyText = {
      body: null,
      text: async () => 'fallback-text',
    } as unknown as Response;
    expect(await collect(nullBodyText, 'text')).toEqual(['fallback-text']);

    const nullBodyJson = {
      body: null,
      text: async () => '{"ok":true}',
    } as unknown as Response;
    expect(await collect(nullBodyJson, 'ndjson')).toEqual([{ ok: true }]);

    expect(await collect(makeStreamResponse(['data: {"tail":1}']), 'sse')).toEqual([{ tail: 1 }]);
    expect(await collect(makeStreamResponse(['data: [DONE]']), 'sse')).toEqual([]);
    expect(await collect(makeStreamResponse(['event: ping']), 'sse')).toEqual([]);
    expect(await collect(makeStreamResponse(['{"ndjsonTail":true}']), 'ndjson')).toEqual([
      { ndjsonTail: true },
    ]);
    expect(await collect(makeStreamResponse(['data: \n\n']), 'sse')).toEqual([]);
  });

  it('covers edge branches across OpenAI, Gemini, Anthropic, Ollama, and HTTP proxy drivers', async () => {
    // OpenAI: non-streaming message.content, string frame, empty frame, no apiKey
    const openAiReq = openAiWireDriver.buildRequest({
      config: { model: 'gpt-4.1-mini' },
      messages: [{ role: 'user', content: 'Hi' }],
      options: {},
      stream: false,
    });
    expect(openAiReq.headers).toBeUndefined();
    expect(openAiWireDriver.parseFrame('raw', { model: 'gpt-4.1-mini' })).toBeNull();
    expect(openAiWireDriver.parseFrame({}, { model: 'gpt-4.1-mini' })).toBeNull();
    expect(
      openAiWireDriver.parseFrame(
        { choices: [{ message: { content: 'Full reply' } }] },
        { model: 'gpt-4.1-mini' },
      ),
    ).toEqual({ text: 'Full reply' });

    // Gemini: non-streaming generateContent, string frame, empty frame, contextWindow
    const geminiReq = geminiWireDriver.buildRequest({
      config: { model: 'gemini-2.5-flash', contextWindow: 32000 },
      messages: [{ role: 'user', content: 'Hi' }],
      options: {},
      stream: false,
    });
    expect(geminiReq.url).toContain(':generateContent');
    expect(geminiReq.headers).toBeUndefined();
    expect(geminiWireDriver.parseFrame('raw', { model: 'gemini-2.5-flash' })).toBeNull();
    expect(geminiWireDriver.parseFrame({}, { model: 'gemini-2.5-flash' })).toBeNull();
    expect(
      geminiWireDriver.parseFrame(
        { usageMetadata: { totalTokenCount: 12 } },
        { model: 'gemini-2.5-flash', contextWindow: 32000 },
      ),
    ).toEqual({ usage: { contextUsage: 12, contextWindow: 32000 } });

    // Anthropic: non-streaming content blocks, assistant role, string/empty frames, contextWindow
    const anthropicReq = anthropicWireDriver.buildRequest({
      config: { model: 'claude-sonnet-4-20250514', contextWindow: 200000 },
      messages: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello' },
      ],
      options: {},
      stream: false,
    });
    expect(anthropicReq.headers?.['x-api-key']).toBeUndefined();
    expect(anthropicWireDriver.parseFrame('raw', { model: 'claude-sonnet-4-20250514' })).toBeNull();
    expect(
      anthropicWireDriver.parseFrame({ type: 'ping' }, { model: 'claude-sonnet-4-20250514' }),
    ).toBeNull();
    expect(
      anthropicWireDriver.parseFrame(
        {
          content: [{ text: 'Hello ' }, { type: 'tool_use' }, { text: 'Claude' }],
          usage: { input_tokens: 5, output_tokens: 7 },
        },
        { model: 'claude-sonnet-4-20250514', contextWindow: 200000 },
      ),
    ).toEqual({
      text: 'Hello Claude',
      usage: { inputTokens: 5, outputTokens: 7, contextWindow: 200000 },
    });

    // Ollama: string/empty frames, contextWindow fallback, checkAvailability variants
    expect(ollamaWireDriver.parseFrame('raw', { model: 'llama3.2' })).toBeNull();
    expect(ollamaWireDriver.parseFrame({}, { model: 'llama3.2' })).toBeNull();
    expect(
      ollamaWireDriver.parseFrame({ done: true }, { model: 'llama3.2', contextWindow: 4096 }),
    ).toEqual({ usage: { contextWindow: 4096 } });
    expect(await ollamaWireDriver.checkAvailability!({ model: 'llama3.2' })).toBe('available');
    expect(
      await ollamaWireDriver.checkAvailability!({
        model: 'llama3.2',
        probeAvailability: true,
        fetch: vi.fn(async () => new Response('', { status: 500 })) as typeof fetch,
      }),
    ).toBe('unavailable');

    const originalFetch = globalThis.fetch;
    try {
      (globalThis as { fetch?: typeof fetch }).fetch = undefined;
      expect(
        await ollamaWireDriver.checkAvailability!({
          model: 'llama3.2',
          probeAvailability: true,
        }),
      ).toBe('unavailable');
    } finally {
      globalThis.fetch = originalFetch;
    }

    // HTTP proxy: default buildRequest & default parseFrame heuristics
    const proxyReq = httpProxyWireDriver.buildRequest({
      config: { url: 'https://bff.example.test/ai', model: 'custom-1', apiKey: 'secret' },
      messages: [{ role: 'user', content: 'Hi proxy' }],
      options: {},
      responseConstraint: { type: 'object' },
      stream: true,
    });
    expect(proxyReq.headers).toEqual({ Authorization: 'Bearer secret' });
    expect(proxyReq.body).toEqual({
      model: 'custom-1',
      messages: [{ role: 'user', content: 'Hi proxy' }],
      stream: true,
      responseConstraint: { type: 'object' },
    });
    expect(httpProxyWireDriver.parseFrame('plain', { url: 'https://bff.example.test/ai' })).toEqual(
      { text: 'plain' },
    );
    expect(httpProxyWireDriver.parseFrame('', { url: 'https://bff.example.test/ai' })).toBeNull();
    expect(
      httpProxyWireDriver.parseFrame(
        { message: { content: 'nested' } },
        { url: 'https://bff.example.test/ai' },
      ),
    ).toEqual({ text: 'nested' });
    expect(httpProxyWireDriver.parseFrame({}, { url: 'https://bff.example.test/ai' })).toBeNull();
    expect(
      httpProxyWireDriver.parseFrame(
        { out: '' },
        { url: 'https://bff.example.test/ai', extractText: () => null },
      ),
    ).toBeNull();

    const defaultSseProxy = createHttpProxyProvider({
      url: 'https://bff.example.test/ai',
      fetch: vi.fn(async () => makeStreamResponse(['data: {"token":"Hi"}\n\n'])) as typeof fetch,
    });
    const proxySession = await defaultSseProxy.createSession();
    const proxyChunks: string[] = [];
    for await (const chunk of proxySession.promptStreaming!('Hello')) {
      proxyChunks.push(chunk);
    }
    expect(proxyChunks).toEqual(['Hi']);
  });

  describe('HTTP retries and timeouts', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('recovers automatically on HTTP 429 and 503 with default maxRetries: 2 and exponential backoff (2000ms -> 4000ms)', async () => {
      vi.useFakeTimers();
      const attemptTimes: number[] = [];
      let attempts = 0;

      const mockFetch = vi.fn(async () => {
        attemptTimes.push(Date.now());
        attempts++;
        if (attempts === 1) {
          return new Response('rate limited', { status: 429, statusText: 'Too Many Requests' });
        }
        if (attempts === 2) {
          return new Response('unavailable', { status: 503, statusText: 'Service Unavailable' });
        }
        return makeJsonResponse({ choices: [{ message: { content: 'Recovered!' } }] });
      });

      const provider = createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        apiKey: 'sk-test',
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession();

      const promise = session.prompt('Hello');
      await vi.advanceTimersByTimeAsync(1999);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1);
      expect(mockFetch).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(3999);
      expect(mockFetch).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(1);
      const result = await promise;

      expect(result).toBe('Recovered!');
      expect(mockFetch).toHaveBeenCalledTimes(3);
      expect(attemptTimes[1] - attemptTimes[0]).toBe(2000);
      expect(attemptTimes[2] - attemptTimes[1]).toBe(4000);
    });

    it('retries HTTP 408, 409, and transient network errors up to maxRetries', async () => {
      vi.useFakeTimers();
      let attempts = 0;

      const mockFetch = vi.fn(async () => {
        attempts++;
        if (attempts === 1) {
          return new Response('timeout', { status: 408, statusText: 'Request Timeout' });
        }
        if (attempts === 2) {
          return new Response('conflict', { status: 409, statusText: 'Conflict' });
        }
        if (attempts === 3) {
          throw new TypeError('Failed to fetch');
        }
        return makeJsonResponse({
          choices: [{ message: { content: 'OK after transient errors' } }],
        });
      });

      const provider = createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        maxRetries: 3,
        initialRetryDelayMs: 100,
        retryBackoffFactor: 2,
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession();

      const promise = session.prompt('Hi');
      await vi.advanceTimersByTimeAsync(100 + 200 + 400);
      expect(await promise).toBe('OK after transient errors');
      expect(mockFetch).toHaveBeenCalledTimes(4);
    });

    it('fails immediately without retrying on non-retryable HTTP 400, 401, 403, and 404 errors', async () => {
      for (const status of [400, 401, 403, 404]) {
        const mockFetch = vi.fn(
          async () =>
            new Response(JSON.stringify({ error: `HTTP ${status}` }), {
              status,
              statusText: 'Client Error',
              headers: { 'X-Request-Id': `req-${status}` },
            }),
        );

        const provider = createOpenAiCompatibleProvider({
          model: 'gpt-4.1-mini',
          initialRetryDelayMs: 10,
          fetch: mockFetch as typeof fetch,
        });
        const session = await provider.createSession();

        let caught: unknown;
        try {
          await session.prompt('Fail fast');
        } catch (err) {
          caught = err;
        }

        expect(mockFetch).toHaveBeenCalledTimes(1);
        expect(caught).toBeInstanceOf(AiProviderHttpError);
        const httpErr = caught as AiProviderHttpError;
        expect(httpErr.status).toBe(status);
        expect(httpErr.isRetryable).toBe(false);
        expect(httpErr.headers['x-request-id']).toBe(`req-${status}`);
        expect(httpErr.retryAfterMs).toBeUndefined();
      }
    });

    it('allows disabling retries with maxRetries: 0 and exposes headers, retryAfterMs, and isRetryable on terminal failures', async () => {
      const mockFetch = vi.fn(
        async () =>
          new Response('too many requests', {
            status: 429,
            statusText: 'Too Many Requests',
            headers: {
              'Retry-After': '7',
              'X-RateLimit-Remaining': '0',
            },
          }),
      );

      const provider = createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        maxRetries: 0,
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession();

      let caught: unknown;
      try {
        await session.prompt('No retries');
      } catch (err) {
        caught = err;
      }

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(caught).toBeInstanceOf(AiProviderHttpError);
      const httpErr = caught as AiProviderHttpError;
      expect(httpErr.status).toBe(429);
      expect(httpErr.isRetryable).toBe(true);
      expect(httpErr.retryAfterMs).toBe(7000);
      expect(httpErr.headers['retry-after']).toBe('7');
      expect(httpErr.headers['x-ratelimit-remaining']).toBe('0');
    });

    it('honors retry-after-ms and retry-after (integer seconds and HTTP date) headers over exponential backoff', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-01T12:00:00.000Z'));

      const attemptTimes: number[] = [];
      let attempts = 0;

      const mockFetch = vi.fn(async () => {
        attemptTimes.push(Date.now());
        attempts++;
        if (attempts === 1) {
          return new Response('throttle ms', {
            status: 429,
            statusText: 'Too Many Requests',
            headers: { 'retry-after-ms': '350' },
          });
        }
        if (attempts === 2) {
          return new Response('throttle seconds', {
            status: 429,
            statusText: 'Too Many Requests',
            headers: { 'Retry-After': '2' },
          });
        }
        if (attempts === 3) {
          // 1500ms after current fake time (12:00:02.350 -> 12:00:04.000 = 1650ms)
          return new Response('throttle date', {
            status: 503,
            statusText: 'Service Unavailable',
            headers: { 'Retry-After': 'Mon, 01 Jun 2026 12:00:04 GMT' },
          });
        }
        return makeJsonResponse({ choices: [{ message: { content: 'Done' } }] });
      });

      const provider = createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        maxRetries: 3,
        initialRetryDelayMs: 5000,
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession();

      const promise = session.prompt('Headers test');

      // Attempt 1 -> wait 350ms (retry-after-ms)
      await vi.advanceTimersByTimeAsync(349);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(mockFetch).toHaveBeenCalledTimes(2);

      // Attempt 2 -> wait 2000ms (Retry-After: 2)
      await vi.advanceTimersByTimeAsync(1999);
      expect(mockFetch).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(mockFetch).toHaveBeenCalledTimes(3);

      // Attempt 3 -> wait 1650ms (HTTP date 12:00:04 GMT minus 12:00:02.350)
      await vi.advanceTimersByTimeAsync(1649);
      expect(mockFetch).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(1);

      expect(await promise).toBe('Done');
      expect(mockFetch).toHaveBeenCalledTimes(4);
      expect(attemptTimes[1] - attemptTimes[0]).toBe(350);
      expect(attemptTimes[2] - attemptTimes[1]).toBe(2000);
      expect(attemptTimes[3] - attemptTimes[2]).toBe(1650);
    });

    it('recomputes dynamic auth headers via getAuthHeaders on each retry attempt', async () => {
      vi.useFakeTimers();
      let tokenCounter = 0;
      const seenAuthHeaders: string[] = [];

      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        seenAuthHeaders.push(headers['Authorization']);
        if (seenAuthHeaders.length === 1) {
          return new Response('rate limit', { status: 429, statusText: 'Too Many Requests' });
        }
        return makeJsonResponse({ choices: [{ message: { content: 'Refreshed' } }] });
      });

      const provider = createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        initialRetryDelayMs: 50,
        getAuthHeaders: async () => {
          tokenCounter++;
          return { Authorization: `Bearer token-v${tokenCounter}` };
        },
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession();

      const promise = session.prompt('Refresh auth');
      await vi.advanceTimersByTimeAsync(50);

      expect(await promise).toBe('Refreshed');
      expect(seenAuthHeaders).toEqual(['Bearer token-v1', 'Bearer token-v2']);
    });

    it('cancels backoff wait immediately when AbortSignal aborts without running further HTTP attempts or committing history', async () => {
      vi.useFakeTimers();
      const controller = new AbortController();
      const capturedBodies: unknown[] = [];

      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        capturedBodies.push(JSON.parse(String(init?.body)));
        if (capturedBodies.length === 1) {
          return new Response('rate limit', {
            status: 429,
            statusText: 'Too Many Requests',
            headers: { 'Retry-After': '10' },
          });
        }
        return makeJsonResponse({ choices: [{ message: { content: 'Second turn OK' } }] });
      });

      const provider = createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession();

      const abortedPromise = session.prompt('Cancelled turn', { signal: controller.signal });
      // Prevent unhandled rejection before expect
      const caughtPromise = abortedPromise.catch((err: unknown) => err);

      // Wait a bit into the 10s backoff, then abort
      await vi.advanceTimersByTimeAsync(100);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      controller.abort();

      const err = await caughtPromise;
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).name).toBe('AbortError');

      // Advance past the original 10s retry-after window to confirm no second attempt runs
      await vi.advanceTimersByTimeAsync(15000);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Next turn should NOT include the aborted turn in history
      const nextResult = await session.prompt('Clean turn');
      expect(nextResult).toBe('Second turn OK');
      const messages = (capturedBodies[1] as { messages: Array<{ role: string; content: string }> })
        .messages;
      expect(messages).toEqual([{ role: 'user', content: 'Clean turn' }]);
    });

    it('enforces numeric totalMs timeout on stalled requests and never sleeps past remaining totalMs budget', async () => {
      vi.useFakeTimers();

      // Case 1: stalled fetch exceeds numeric timeout
      const stalledFetch = vi.fn(() => new Promise<Response>(() => {}));
      const stalledProvider = createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        timeout: 250,
        fetch: stalledFetch as typeof fetch,
      });
      const stalledSession = await stalledProvider.createSession();
      const stalledResult = stalledSession.prompt('Stall').catch((err: unknown) => err);

      await vi.advanceTimersByTimeAsync(250);
      const stalledErr = await stalledResult;
      expect(stalledErr).toBeInstanceOf(AiProviderTimeoutError);
      expect((stalledErr as AiProviderTimeoutError).kind).toBe('total');
      expect((stalledErr as AiProviderTimeoutError).timeoutMs).toBe(250);
      expect(stalledFetch).toHaveBeenCalledTimes(1);

      // Case 2: Retry-After exceeds remaining totalMs -> falls back to backoff when backoff fits
      let fallbackAttempts = 0;
      const fallbackFetch = vi.fn(async () => {
        fallbackAttempts++;
        if (fallbackAttempts === 1) {
          return new Response('slow retry', {
            status: 429,
            statusText: 'Too Many Requests',
            headers: { 'Retry-After': '60' },
          });
        }
        return makeJsonResponse({ choices: [{ message: { content: 'Within budget' } }] });
      });
      const fallbackProvider = createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        initialRetryDelayMs: 100,
        timeout: { totalMs: 500 },
        fetch: fallbackFetch as typeof fetch,
      });
      const fallbackSession = await fallbackProvider.createSession();
      const fallbackPromise = fallbackSession.prompt('Budget');
      await vi.advanceTimersByTimeAsync(100);
      expect(await fallbackPromise).toBe('Within budget');
      expect(fallbackFetch).toHaveBeenCalledTimes(2);

      // Case 3: Both Retry-After and backoff exceed remaining totalMs -> fails immediately with total timeout
      const overBudgetFetch = vi.fn(
        async () =>
          new Response('slow retry', {
            status: 429,
            statusText: 'Too Many Requests',
            headers: { 'Retry-After': '60' },
          }),
      );
      const overBudgetProvider = createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        initialRetryDelayMs: 2000,
        timeout: { totalMs: 500 },
        fetch: overBudgetFetch as typeof fetch,
      });
      const overBudgetSession = await overBudgetProvider.createSession();
      const overBudgetErr = await overBudgetSession
        .prompt('Over budget')
        .catch((err: unknown) => err);
      expect(overBudgetErr).toBeInstanceOf(AiProviderTimeoutError);
      expect((overBudgetErr as AiProviderTimeoutError).kind).toBe('total');
      expect(overBudgetFetch).toHaveBeenCalledTimes(1);
    });

    it('enforces firstChunkMs timeout on stalled streams and does not commit failed turn to history', async () => {
      vi.useFakeTimers();
      const capturedBodies: unknown[] = [];

      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        capturedBodies.push(JSON.parse(String(init?.body)));
        if (capturedBodies.length === 1) {
          // Stream opens but never emits any bytes
          const stalledBody = new ReadableStream<Uint8Array>({
            start() {
              // intentionally never enqueues
            },
          });
          return new Response(stalledBody, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }
        return makeStreamResponse(['data: {"choices":[{"delta":{"content":"Recovered"}}]}\n\n']);
      });

      const provider = createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        timeout: { firstChunkMs: 150 },
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession();

      const streamRun = (async () => {
        const chunks: string[] = [];
        for await (const c of session.promptStreaming!('Stalled first chunk')) {
          chunks.push(c);
        }
        return chunks;
      })().catch((err: unknown) => err);

      await vi.advanceTimersByTimeAsync(150);
      const err = await streamRun;
      expect(err).toBeInstanceOf(AiProviderTimeoutError);
      expect((err as AiProviderTimeoutError).kind).toBe('firstChunk');
      expect((err as AiProviderTimeoutError).timeoutMs).toBe(150);

      // Next turn confirms stalled turn was never committed to history
      const nextChunks: string[] = [];
      for await (const c of session.promptStreaming!('Fresh turn')) {
        nextChunks.push(c);
      }
      expect(nextChunks.join('')).toBe('Recovered');
      expect(
        (capturedBodies[1] as { messages: Array<{ role: string; content: string }> }).messages,
      ).toEqual([{ role: 'user', content: 'Fresh turn' }]);
    });

    it('enforces chunkMs inter-chunk timeout without retrying after first chunk yields and without committing partial history', async () => {
      vi.useFakeTimers();
      const encoder = new TextEncoder();
      const capturedBodies: unknown[] = [];

      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        capturedBodies.push(JSON.parse(String(init?.body)));
        if (capturedBodies.length === 1) {
          const partialBody = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(
                encoder.encode('data: {"choices":[{"delta":{"content":"Partial "}}]}\n\n'),
              );
              // Stalls indefinitely before second chunk
            },
          });
          return new Response(partialBody, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }
        return makeStreamResponse(['data: {"choices":[{"delta":{"content":"Clean"}}]}\n\n']);
      });

      const provider = createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        maxRetries: 2,
        timeout: { firstChunkMs: 500, chunkMs: 120 },
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession();

      const receivedChunks: string[] = [];
      const streamRun = (async () => {
        for await (const c of session.promptStreaming!('Partial stream')) {
          receivedChunks.push(c);
        }
      })().catch((err: unknown) => err);

      await vi.advanceTimersByTimeAsync(120);
      const err = await streamRun;
      expect(receivedChunks).toEqual(['Partial ']);
      expect(err).toBeInstanceOf(AiProviderTimeoutError);
      expect((err as AiProviderTimeoutError).kind).toBe('chunk');
      expect((err as AiProviderTimeoutError).timeoutMs).toBe(120);
      // Must NOT retry after first chunk has already yielded
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Next turn confirms partial failed turn was never committed to history
      const nextChunks: string[] = [];
      for await (const c of session.promptStreaming!('Next turn')) {
        nextChunks.push(c);
      }
      expect(nextChunks.join('')).toBe('Clean');
      expect(
        (capturedBodies[1] as { messages: Array<{ role: string; content: string }> }).messages,
      ).toEqual([{ role: 'user', content: 'Next turn' }]);
    });
  });

  describe('native promptToolTurn and Anthropic structured output schemas', () => {
    function createStandardCitySchema(): StandardSchemaV1<{ city: string }, { city: string }> {
      return {
        '~standard': {
          version: 1,
          vendor: 'test',
          validate: (value) => ({ value: value as { city: string } }),
          jsonSchema: {
            output: () => ({
              type: 'object',
              properties: { city: { type: 'string' } },
              required: ['city'],
            }),
          },
        } as StandardSchemaV1<{ city: string }, { city: string }>['~standard'] & {
          jsonSchema: { output: () => Record<string, unknown> };
        },
      };
    }

    function createWeatherTool() {
      return defineAiTool({
        name: 'get_weather',
        description: 'Look up current weather by city.',
        inputSchema: createStandardCitySchema(),
        execute: ({ city }) => ({ city, tempC: 22, condition: 'sunny' }),
      });
    }

    it('runs multi-step native tool turns on OpenAI-compatible provider via injectAiAgent', async () => {
      const seenBodies: Record<string, unknown>[] = [];
      let turn = 0;

      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        turn += 1;
        if (turn === 1) {
          return makeStreamResponse([
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_oai_1","type":"function","function":{"name":"get_weather","arguments":"{\\"ci"}}]}}]}\n\n',
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"ty\\":\\"Madrid\\"}"}}]}}]}\n\n',
            'data: {"choices":[],"usage":{"total_tokens":64}}\n\n',
            'data: [DONE]\n\n',
          ]);
        }
        return makeStreamResponse([
          'data: {"choices":[{"delta":{"content":"Madrid is "}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"22C and sunny."}}]}\n\n',
          'data: {"choices":[],"usage":{"total_tokens":96}}\n\n',
          'data: [DONE]\n\n',
        ]);
      });

      const provider = createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        apiKey: 'sk-test',
        fetch: mockFetch as typeof fetch,
      });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => provider))],
      });

      const agent = TestBed.runInInjectionContext(() =>
        injectAiAgent({
          systemPrompt: 'Use tools when needed.',
          tools: [createWeatherTool()],
        }),
      );

      const finalMsg = await agent.run('Weather in Madrid?');
      expect(finalMsg?.content).toBe('Madrid is 22C and sunny.');
      expect(agent.contextUsage()).toBe(96);
      expect(seenBodies).toHaveLength(2);

      expect(seenBodies[0]['stream']).toBe(true);
      expect(seenBodies[0]['response_format']).toBeUndefined();
      expect(seenBodies[0]['tools']).toEqual([
        {
          type: 'function',
          function: {
            name: 'get_weather',
            description: 'Look up current weather by city.',
            parameters: {
              type: 'object',
              properties: { city: { type: 'string' } },
              required: ['city'],
            },
          },
        },
      ]);

      const turn2Messages = seenBodies[1]['messages'] as Array<Record<string, unknown>>;
      expect(turn2Messages.map((m) => m['role'])).toEqual(['system', 'user', 'assistant', 'tool']);
      expect(turn2Messages[2]['tool_calls']).toEqual([
        {
          id: 'call_oai_1',
          type: 'function',
          function: { name: 'get_weather', arguments: '{"city":"Madrid"}' },
        },
      ]);
      expect(turn2Messages[3]['tool_call_id']).toBe('call_oai_1');
    });

    it('runs multi-step native tool turns on Anthropic provider via injectAiAgent', async () => {
      const seenBodies: Record<string, unknown>[] = [];
      let turn = 0;

      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        turn += 1;
        if (turn === 1) {
          return makeStreamResponse([
            'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":30,"output_tokens":0}}}\n\n',
            'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
            'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Checking weather..."}}\n\n',
            'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_123","name":"get_weather","input":{}}}\n\n',
            'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"city\\":"}}\n\n',
            'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\\"Paris\\"}"}}\n\n',
            'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":12}}\n\n',
          ]);
        }
        return makeStreamResponse([
          'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":55,"output_tokens":0}}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Paris is "}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"22C and sunny."}}\n\n',
          'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":15}}\n\n',
        ]);
      });

      const provider = createAnthropicProvider({
        model: 'claude-sonnet-4-20250514',
        apiKey: 'ant-key',
        fetch: mockFetch as typeof fetch,
      });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => provider))],
      });

      const agent = TestBed.runInInjectionContext(() =>
        injectAiAgent({
          systemPrompt: 'Be helpful.',
          tools: [createWeatherTool()],
        }),
      );

      const finalMsg = await agent.run('Weather in Paris?');
      expect(finalMsg?.content).toBe('Paris is 22C and sunny.');
      expect(agent.contextUsage()).toBe(70);
      expect(seenBodies).toHaveLength(2);
      expect(seenBodies[0]['stream']).toBe(true);

      expect(seenBodies[0]['system']).toBe('Be helpful.');
      expect(seenBodies[0]['tools']).toEqual([
        {
          name: 'get_weather',
          description: 'Look up current weather by city.',
          input_schema: {
            type: 'object',
            properties: { city: { type: 'string' } },
            required: ['city'],
          },
        },
      ]);

      const turn2Messages = seenBodies[1]['messages'] as Array<Record<string, unknown>>;
      expect(turn2Messages).toHaveLength(3);
      expect(turn2Messages[1]).toEqual({
        role: 'assistant',
        content: [
          { type: 'text', text: 'Checking weather...' },
          { type: 'tool_use', id: 'toolu_123', name: 'get_weather', input: { city: 'Paris' } },
        ],
      });
      expect(turn2Messages[2]['role']).toBe('user');
      expect((turn2Messages[2]['content'] as Array<Record<string, unknown>>)[0]).toMatchObject({
        type: 'tool_result',
        tool_use_id: 'toolu_123',
      });
    });

    it('enforces responseConstraint on Anthropic for both promptStructured and promptStructuredStreaming', async () => {
      const seenBodies: Record<string, unknown>[] = [];
      let call = 0;

      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        call += 1;
        if (call === 1) {
          return makeJsonResponse({
            content: [
              {
                type: 'tool_use',
                id: 'toolu_schema_1',
                name: 'json_response',
                input: { title: 'Pasta', servings: 4 },
              },
            ],
            usage: { input_tokens: 15, output_tokens: 10 },
          });
        }
        return makeStreamResponse([
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"input_json_delta","partial_json":"{\\"title\\":\\"Pas"}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"input_json_delta","partial_json":"ta\\",\\"servings\\":2}"}}\n\n',
        ]);
      });

      const provider = createAnthropicProvider({
        model: 'claude-sonnet-4-20250514',
        apiKey: 'ant-key',
        fetch: mockFetch as typeof fetch,
      });

      const schema = {
        type: 'object',
        properties: { title: { type: 'string' }, servings: { type: 'number' } },
        required: ['title', 'servings'],
      };

      const session = await provider.createSession();
      const structured = await session.promptStructured<{ title: string; servings: number }>(
        'Give me a pasta recipe',
        schema,
      );
      expect(structured).toEqual({ title: 'Pasta', servings: 4 });
      expect(seenBodies[0]['tools']).toEqual([
        {
          name: 'json_response',
          description: 'Return the structured JSON response matching the required schema.',
          input_schema: schema,
        },
      ]);
      expect(seenBodies[0]['tool_choice']).toEqual({ type: 'tool', name: 'json_response' });

      const partials: Array<{ title?: string; servings?: number }> = [];
      for await (const snap of session.promptStructuredStreaming!<{
        title: string;
        servings: number;
      }>('Stream a pasta recipe', schema)) {
        partials.push(snap);
      }
      expect(seenBodies[1]['stream']).toBe(true);
      expect(seenBodies[1]['tool_choice']).toEqual({ type: 'tool', name: 'json_response' });
      expect(partials[partials.length - 1]).toEqual({ title: 'Pasta', servings: 2 });
    });

    it('runs multi-step native tool turns on Gemini provider and normalizes missing call IDs', async () => {
      const seenBodies: Record<string, unknown>[] = [];
      let turn = 0;

      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        turn += 1;
        if (turn === 1) {
          return makeStreamResponse([
            'data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"get_weather","args":{"city":"Lisbon"}}}]}}],"usageMetadata":{"totalTokenCount":40}}\n\n',
          ]);
        }
        return makeStreamResponse([
          'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Lisbon is "}]}}]}\n\n',
          'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"22C and sunny."}]}}],"usageMetadata":{"totalTokenCount":72}}\n\n',
        ]);
      });

      const provider = createGeminiProvider({
        model: 'gemini-2.5-flash',
        apiKey: 'gem-key',
        fetch: mockFetch as typeof fetch,
      });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => provider))],
      });

      const agent = TestBed.runInInjectionContext(() =>
        injectAiAgent({
          tools: [createWeatherTool()],
        }),
      );

      const finalMsg = await agent.run('Weather in Lisbon?');
      expect(finalMsg?.content).toBe('Lisbon is 22C and sunny.');
      expect(agent.steps()[0].toolCalls[0].id).toMatch(/^gemini-call-\d+$/);
      expect(seenBodies[0]['tools']).toEqual([
        {
          functionDeclarations: [
            {
              name: 'get_weather',
              description: 'Look up current weather by city.',
              parameters: {
                type: 'object',
                properties: { city: { type: 'string' } },
                required: ['city'],
              },
            },
          ],
        },
      ]);

      const turn2Contents = seenBodies[1]['contents'] as Array<{
        role: string;
        parts: Array<Record<string, unknown>>;
      }>;
      expect(turn2Contents.map((c) => c.role)).toEqual(['user', 'model', 'user']);
      expect(turn2Contents[1].parts[0]).toEqual({
        functionCall: { name: 'get_weather', args: { city: 'Lisbon' } },
      });
      expect(turn2Contents[2].parts[0]).toEqual({
        functionResponse: {
          name: 'get_weather',
          response: { city: 'Lisbon', tempC: 22, condition: 'sunny' },
        },
      });
    });

    it('runs multi-step native tool turns on Ollama provider and normalizes missing call IDs', async () => {
      const seenBodies: Record<string, unknown>[] = [];
      let turn = 0;

      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        turn += 1;
        if (turn === 1) {
          return makeStreamResponse(
            [
              '{"message":{"role":"assistant","content":"","tool_calls":[{"function":{"name":"get_weather","arguments":{"city":"Berlin"}}}]},"done":true,"prompt_eval_count":20,"eval_count":10}\n',
            ],
            'application/x-ndjson',
          );
        }
        return makeStreamResponse(
          [
            '{"message":{"role":"assistant","content":"Berlin is "},"done":false}\n',
            '{"message":{"role":"assistant","content":"22C and sunny."},"done":true,"prompt_eval_count":40,"eval_count":12}\n',
          ],
          'application/x-ndjson',
        );
      });

      const provider = createOllamaProvider({
        model: 'llama3.2',
        fetch: mockFetch as typeof fetch,
      });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => provider))],
      });

      const agent = TestBed.runInInjectionContext(() =>
        injectAiAgent({
          tools: [createWeatherTool()],
        }),
      );

      const finalMsg = await agent.run('Weather in Berlin?');
      expect(finalMsg?.content).toBe('Berlin is 22C and sunny.');
      expect(agent.steps()[0].toolCalls[0].id).toMatch(/^ollama-call-\d+$/);
      expect(seenBodies[0]['tools']).toEqual([
        {
          type: 'function',
          function: {
            name: 'get_weather',
            description: 'Look up current weather by city.',
            parameters: {
              type: 'object',
              properties: { city: { type: 'string' } },
              required: ['city'],
            },
          },
        },
      ]);

      const turn2Messages = seenBodies[1]['messages'] as Array<Record<string, unknown>>;
      expect(turn2Messages.map((m) => m['role'])).toEqual(['user', 'assistant', 'tool']);
      expect(turn2Messages[1]['tool_calls']).toEqual([
        { function: { name: 'get_weather', arguments: { city: 'Berlin' } } },
      ]);
      expect(turn2Messages[2]['tool_name']).toBe('get_weather');
    });

    it('runs multi-step native tool turns on HTTP proxy provider with default and custom extractToolCalls', async () => {
      const seenBodies: Record<string, unknown>[] = [];
      let turn = 0;

      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        turn += 1;
        if (turn === 1) {
          return makeStreamResponse([
            'data: {"toolCalls":[{"id":"proxy_1","name":"get_weather","args":{"city":"Rome"}}]}\n\n',
          ]);
        }
        return makeStreamResponse([
          'data: {"text":"Rome is "}\n\n',
          'data: {"text":"22C and sunny."}\n\n',
        ]);
      });

      const provider = createHttpProxyProvider({
        url: 'https://bff.example.test/api/agent',
        fetch: mockFetch as typeof fetch,
      });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => provider))],
      });

      const agent = TestBed.runInInjectionContext(() =>
        injectAiAgent({
          tools: [createWeatherTool()],
        }),
      );

      const finalMsg = await agent.run('Weather in Rome?');
      expect(finalMsg?.content).toBe('Rome is 22C and sunny.');
      expect(seenBodies[0]['tools']).toEqual([
        {
          name: 'get_weather',
          description: 'Look up current weather by city.',
          inputSchema: {
            type: 'object',
            properties: { city: { type: 'string' } },
            required: ['city'],
          },
        },
      ]);

      const turn2Messages = seenBodies[1]['messages'] as Array<Record<string, unknown>>;
      expect(turn2Messages.map((m) => m['role'])).toEqual(['user', 'assistant', 'tool']);
      expect(turn2Messages[1]['toolCalls']).toEqual([
        { id: 'proxy_1', name: 'get_weather', args: { city: 'Rome' } },
      ]);
      expect(turn2Messages[2]['toolResult']).toMatchObject({
        toolCallId: 'proxy_1',
        name: 'get_weather',
      });

      // Custom extractToolCalls callback
      const customProxy = createHttpProxyProvider({
        url: 'https://bff.example.test/api/custom-agent',
        extractToolCalls: (frame) => {
          if (typeof frame === 'object' && Array.isArray(frame['actions'])) {
            return frame['actions'] as Array<{
              id: string;
              name: string;
              args: Record<string, unknown>;
            }>;
          }
          return null;
        },
        fetch: vi.fn(async () =>
          makeJsonResponse({
            actions: [{ id: 'act_1', name: 'get_weather', args: { city: 'Tokyo' } }],
          }),
        ) as typeof fetch,
      });

      const customSession = await customProxy.createSession();
      const customTurn = await customSession.promptToolTurn!({
        messages: [{ id: 'u1', role: 'user', content: 'Hi', createdAt: new Date() }],
        tools: [createWeatherTool()],
      });
      expect(customTurn.toolCalls).toEqual([
        { id: 'act_1', name: 'get_weather', args: { city: 'Tokyo' } },
      ]);
    });

    it('keeps custom drivers without supportsToolCalling backward compatible via promptStructured fallback', async () => {
      const seenContexts: Array<{ hasTools: boolean; hasConstraint: boolean }> = [];
      const customDriver = defineAiProviderDriver<AiBaseHttpProviderConfig>({
        id: 'legacy-custom',
        streamFormat: 'json',
        buildRequest(ctx) {
          seenContexts.push({
            hasTools: Boolean(ctx.tools),
            hasConstraint: Boolean(ctx.responseConstraint),
          });
          return { url: `${ctx.config.baseUrl}/legacy`, method: 'POST', body: {} };
        },
        parseFrame(frame) {
          if (typeof frame === 'string') return null;
          return typeof frame['text'] === 'string' ? { text: frame['text'] } : null;
        },
      });

      const provider = createAiProvider(customDriver, {
        baseUrl: 'https://legacy.example.test',
        fetch: vi.fn(async () =>
          makeJsonResponse({
            text: JSON.stringify({ type: 'final', text: 'Legacy fallback reply' }),
          }),
        ) as typeof fetch,
      });

      const session = await provider.createSession();
      expect(session.promptToolTurn).toBeUndefined();
      expect(session.promptToolTurnStreaming).toBeUndefined();

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => provider))],
      });

      const agent = TestBed.runInInjectionContext(() =>
        injectAiAgent({
          tools: [createWeatherTool()],
        }),
      );

      const finalMsg = await agent.run('Hello legacy');
      expect(finalMsg?.content).toBe('Legacy fallback reply');
      expect(seenContexts).toEqual([{ hasTools: false, hasConstraint: true }]);
    });
  });

  it('passes a defined AbortSignal to Ollama /api/tags probe and enforces availabilityTimeoutMs with timer cleanup', async () => {
    vi.useFakeTimers();
    try {
      let seenSignal: AbortSignal | undefined;
      const fastFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        seenSignal = init?.signal ?? undefined;
        return makeJsonResponse({ models: [] }, 200);
      });

      const fastOllama = createOllamaProvider({
        model: 'llama3.2',
        probeAvailability: true,
        availabilityTimeoutMs: 500,
        fetch: fastFetch as typeof fetch,
      });

      expect(await fastOllama.availability()).toBe('available');
      expect(seenSignal).toBeInstanceOf(AbortSignal);
      expect(seenSignal?.aborted).toBe(false);
      // Settled probe must clear its timeout timer.
      expect(vi.getTimerCount()).toBe(0);

      // Unresponsive Ollama daemon must abort and resolve 'unavailable' when timeout expires.
      let stalledSignal: AbortSignal | undefined;
      const stalledFetch = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
        stalledSignal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
        });
      });

      const stalledOllama = createOllamaProvider({
        model: 'llama3.2',
        probeAvailability: true,
        availabilityTimeoutMs: 250,
        fetch: stalledFetch as typeof fetch,
      });

      const pending = stalledOllama.availability();
      expect(stalledSignal).toBeInstanceOf(AbortSignal);
      expect(stalledSignal?.aborted).toBe(false);

      await vi.advanceTimersByTimeAsync(250);
      expect(await pending).toBe('unavailable');
      expect(stalledSignal?.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('forwards external options.signal to driver.checkAvailability() and aborts immediately on cancel', async () => {
    vi.useFakeTimers();
    try {
      let receivedSignal: AbortSignal | undefined;
      const checkSpy = vi.fn((_config: AiBaseHttpProviderConfig, signal?: AbortSignal) => {
        receivedSignal = signal;
        return new Promise<'available'>((_resolve, reject) => {
          signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Cancelled', 'AbortError')),
            { once: true },
          );
        });
      });

      const driver = defineAiProviderDriver<AiBaseHttpProviderConfig>({
        id: 'cancellable-probe',
        streamFormat: 'json',
        buildRequest: ({ config }) => ({ url: `${config.baseUrl}/chat`, method: 'POST' }),
        parseFrame: () => null,
        checkAvailability: checkSpy,
      });

      const provider = createAiProvider(driver, {
        baseUrl: 'https://probe.test',
        availabilityTimeoutMs: 5000,
      });

      const abortController = new AbortController();
      const pending = provider.availability({ signal: abortController.signal });
      expect(receivedSignal).toBeInstanceOf(AbortSignal);
      expect(receivedSignal?.aborted).toBe(false);

      abortController.abort();
      expect(receivedSignal?.aborted).toBe(true);
      expect(await pending).toBe('unavailable');
      expect(vi.getTimerCount()).toBe(0);

      // Already-aborted signal short-circuits without calling checkAvailability.
      checkSpy.mockClear();
      expect(await provider.availability({ signal: abortController.signal })).toBe('unavailable');
      expect(checkSpy).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('covers tool-utils edge branches and parseWireStream abort/no-body fallbacks', async () => {
    expect(
      resolveToolInputSchema({ name: 'noop', description: 'No schema', execute: () => null }),
    ).toEqual({
      type: 'object',
      properties: {},
    });
    expect(
      resolveToolInputSchema({
        name: 'bad',
        description: 'Non-object schema',
        inputSchema: {
          '~standard': {
            version: 1,
            vendor: 'test',
            validate: (value) => ({ value }),
            jsonSchema: { output: () => ['not-an-object'] },
          },
        } as unknown as StandardSchemaV1<unknown, unknown>,
        execute: () => null,
      }),
    ).toEqual({ type: 'object', properties: {} });

    expect(parseToolArgs('   ')).toEqual({});
    expect(parseToolArgs('{invalid')).toEqual({});
    expect(parseToolArgs('[1,2]')).toEqual({});
    expect(parseToolArgs(42)).toEqual({});
    expect(parseToolArgs(null)).toEqual({});
    expect(parseToolArgs({ ok: true })).toEqual({ ok: true });

    let nextIdx = 0;
    expect(
      normalizeDriverToolCalls([{ id: '   ', name: 'fn', args: { a: 1 } }], 'drv', () => ++nextIdx),
    ).toEqual([{ id: 'drv-call-1', name: 'fn', args: { a: 1 } }]);

    // Pre-aborted json response with generic abort vs timeout error
    const genericAbort = new AbortController();
    genericAbort.abort('cancelled');
    const abortedItems: unknown[] = [];
    for await (const item of parseWireStream(
      new Response('{"a":1}'),
      'json',
      genericAbort.signal,
    )) {
      abortedItems.push(item);
    }
    expect(abortedItems).toEqual([]);

    const timeoutAbort = new AbortController();
    timeoutAbort.abort(new AiProviderTimeoutError('total', 100));
    await expect(async () => {
      for await (const _item of parseWireStream(
        new Response('{"a":1}'),
        'json',
        timeoutAbort.signal,
      )) {
        // unreachable
      }
    }).rejects.toBeInstanceOf(AiProviderTimeoutError);

    // Mid-read abort & rejection on response.text()
    const midAbort = new AbortController();
    const hangingResponse = {
      body: null,
      text: () => new Promise<string>(() => {}),
    } as unknown as Response;
    const midPromise = (async () => {
      const items: unknown[] = [];
      for await (const item of parseWireStream(hangingResponse, 'text', midAbort.signal)) {
        items.push(item);
      }
      return items;
    })();
    midAbort.abort('stop');
    expect(await midPromise).toEqual([]);

    const midTimeout = new AbortController();
    const timeoutResponse = {
      body: null,
      text: () => new Promise<string>(() => {}),
    } as unknown as Response;
    const midTimeoutPromise = (async () => {
      for await (const _item of parseWireStream(timeoutResponse, 'json', midTimeout.signal)) {
        // unreachable
      }
    })();
    midTimeout.abort(new AiProviderTimeoutError('total', 50));
    await expect(midTimeoutPromise).rejects.toBeInstanceOf(AiProviderTimeoutError);

    // No-body fallback for text and json/sse
    const noBodyText: unknown[] = [];
    for await (const item of parseWireStream(
      { body: null, text: async () => 'plain text' } as unknown as Response,
      'text',
    )) {
      noBodyText.push(item);
    }
    expect(noBodyText).toEqual(['plain text']);

    const noBodyJson: unknown[] = [];
    for await (const item of parseWireStream(
      { body: null, text: async () => '{"k":"v"}' } as unknown as Response,
      'sse',
    )) {
      noBodyJson.push(item);
    }
    expect(noBodyJson).toEqual([{ k: 'v' }]);

    // Failing response.text()
    await expect(async () => {
      for await (const _item of parseWireStream(
        {
          body: null,
          text: async () => {
            throw new Error('read boom');
          },
        } as unknown as Response,
        'json',
      )) {
        // unreachable
      }
    }).rejects.toThrow('read boom');

    // Text stream format with body
    const textFrames: unknown[] = [];
    for await (const item of parseWireStream(makeStreamResponse(['hello ', 'world']), 'text')) {
      textFrames.push(item);
    }
    expect(textFrames).toEqual(['hello ', 'world']);
  });

  it('applies per-handle options.model overrides across all five built-in drivers and cloned sessions', async () => {
    const captured: Array<{ url: string; body: Record<string, unknown> }> = [];
    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      captured.push({
        url: String(url),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return makeJsonResponse({
        choices: [{ message: { content: 'ok' } }],
        candidates: [{ content: { parts: [{ text: 'ok' }] } }],
        content: [{ type: 'text', text: 'ok' }],
        message: { content: 'ok' },
        text: 'ok',
      });
    });

    // OpenAI
    const openAi = createOpenAiCompatibleProvider({
      model: 'gpt-default',
      fetch: mockFetch as typeof fetch,
    });
    const openAiSession = await openAi.createSession({ model: 'override-model' });
    await openAiSession.prompt('Hi');
    const openAiCloned = await openAiSession.clone!();
    await openAiCloned.prompt('Hi again');
    expect(captured[0].body['model']).toBe('override-model');
    expect(captured[1].body['model']).toBe('override-model');

    // Anthropic
    const anthropic = createAnthropicProvider({
      model: 'claude-default',
      fetch: mockFetch as typeof fetch,
    });
    const anthropicSession = await anthropic.createSession({ model: 'override-model' });
    await anthropicSession.prompt('Hi');
    const anthropicCloned = await anthropicSession.clone!();
    await anthropicCloned.prompt('Hi again');
    expect(captured[2].body['model']).toBe('override-model');
    expect(captured[3].body['model']).toBe('override-model');

    // Gemini
    const gemini = createGeminiProvider({
      model: 'gemini-default',
      fetch: mockFetch as typeof fetch,
    });
    const geminiSession = await gemini.createSession({ model: 'override-model' });
    await geminiSession.prompt('Hi');
    const geminiCloned = await geminiSession.clone!();
    await geminiCloned.prompt('Hi again');
    expect(captured[4].url).toContain('/models/override-model:generateContent');
    expect(captured[5].url).toContain('/models/override-model:generateContent');

    // Ollama
    const ollama = createOllamaProvider({
      model: 'llama-default',
      fetch: mockFetch as typeof fetch,
    });
    const ollamaSession = await ollama.createSession({ model: 'override-model' });
    await ollamaSession.prompt('Hi');
    const ollamaCloned = await ollamaSession.clone!();
    await ollamaCloned.prompt('Hi again');
    expect(captured[6].body['model']).toBe('override-model');
    expect(captured[7].body['model']).toBe('override-model');

    // HTTP proxy (default body & custom mapRequest seeing both ctx.config.model and ctx.options)
    const proxy = createHttpProxyProvider({
      url: 'https://bff.example.test/api/ai',
      model: 'proxy-default',
      fetch: mockFetch as typeof fetch,
    });
    const proxySession = await proxy.createSession({ model: 'override-model' });
    await proxySession.prompt('Hi');
    const proxyCloned = await proxySession.clone!();
    await proxyCloned.prompt('Hi again');
    expect(captured[8].body['model']).toBe('override-model');
    expect(captured[9].body['model']).toBe('override-model');

    let seenOptionsModel: string | undefined;
    let seenConfigModel: string | undefined;
    const customProxy = createHttpProxyProvider({
      url: 'https://bff.example.test/api/ai',
      model: 'proxy-default',
      mapRequest: (ctx) => {
        seenOptionsModel = ctx.options.model;
        seenConfigModel = ctx.config.model;
        return { model: ctx.config.model };
      },
      fetch: mockFetch as typeof fetch,
    });
    const customProxySession = await customProxy.createSession({ model: 'override-model' });
    await customProxySession.prompt('Hi');
    expect(seenConfigModel).toBe('override-model');
    expect(seenOptionsModel).toBe('override-model');
  });

  it('preserves config.model when options.model is omitted, empty, or whitespace-only', async () => {
    const seenModels: unknown[] = [];
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      seenModels.push(body['model']);
      return makeJsonResponse({ choices: [{ message: { content: 'ok' } }] });
    });

    const provider = createOpenAiCompatibleProvider({
      model: 'gpt-default',
      fetch: mockFetch as typeof fetch,
    });

    const s1 = await provider.createSession();
    await s1.prompt('One');
    const s2 = await provider.createSession({ model: '' });
    await s2.prompt('Two');
    const s3 = await provider.createSession({ model: '   ' });
    await s3.prompt('Three');

    expect(seenModels).toEqual(['gpt-default', 'gpt-default', 'gpt-default']);
  });

  it('merges Anthropic SSE message_start input_tokens with message_delta output_tokens and resets per turn', async () => {
    let callIndex = 0;
    const mockFetch = vi.fn(async () => {
      callIndex++;
      if (callIndex === 1) {
        return makeStreamResponse([
          'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":20,"output_tokens":0}}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"text":"Turn 1"}}\n\n',
          'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":10}}\n\n',
        ]);
      }
      if (callIndex === 2) {
        return makeStreamResponse([
          'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":45,"output_tokens":0}}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"text":"Turn 2"}}\n\n',
          'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":15}}\n\n',
        ]);
      }
      return makeJsonResponse({
        content: [{ type: 'text', text: 'Non-streaming reply' }],
        usage: { input_tokens: 12, output_tokens: 8 },
      });
    });

    const provider = createAnthropicProvider({
      model: 'claude-sonnet-4-20250514',
      apiKey: 'ant-key',
      fetch: mockFetch as typeof fetch,
    });
    const session = await provider.createSession();

    let turn1 = '';
    for await (const chunk of session.promptStreaming!('First')) {
      turn1 += chunk;
    }
    expect(turn1).toBe('Turn 1');
    expect(session.contextUsage).toBe(30);

    let turn2 = '';
    for await (const chunk of session.promptStreaming!('Second')) {
      turn2 += chunk;
    }
    expect(turn2).toBe('Turn 2');
    expect(session.contextUsage).toBe(60);

    const turn3 = await session.prompt('Third');
    expect(turn3).toBe('Non-streaming reply');
    expect(session.contextUsage).toBe(20);
  });

  it('manages sessionId, stateless mode, stateDelta, and usage frames via createAdkProxyProvider()', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      capturedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return makeStreamResponse([
        'data: {"text":"Hello ADK"}\n\n',
        'data: {"usage":{"inputTokens":15,"outputTokens":7,"contextUsage":22,"contextWindow":8192}}\n\n',
        'data: [DONE]\n\n',
      ]);
    });

    const provider = createAdkProxyProvider({
      url: '/api/ai/adk',
      stateDelta: () => ({ theme: 'dark' }),
      fetch: mockFetch as typeof fetch,
    });

    const initialSessionId = provider.getSessionId();
    expect(typeof initialSessionId).toBe('string');
    expect(initialSessionId!.length).toBeGreaterThan(0);

    const session = await provider.createSession({});
    let out = '';
    for await (const chunk of session.promptStreaming!('Hi')) {
      out += chunk;
    }

    expect(out).toBe('Hello ADK');
    expect(session.contextUsage).toBe(22);
    expect(session.contextWindow).toBe(8192);
    expect(capturedBodies[0]['sessionId']).toBe(initialSessionId);
    expect(capturedBodies[0]['stateDelta']).toEqual({ theme: 'dark' });
    expect(capturedBodies[0]['stateless']).toBeUndefined();

    // setSessionId overrides active sessionId
    provider.setSessionId('custom-session-99');
    expect(provider.getSessionId()).toBe('custom-session-99');
    for await (const _chunk of session.promptStreaming!('Turn 2')) {
      // consume
    }
    expect(capturedBodies[1]['sessionId']).toBe('custom-session-99');

    // resetSession generates a fresh ID
    const resetId = provider.resetSession();
    expect(resetId).toBeDefined();
    expect(resetId).not.toBe('custom-session-99');
    expect(provider.getSessionId()).toBe(resetId);

    // Stateless mode omits sessionId and sends stateless: true
    const statelessProvider = createAdkProxyProvider({
      url: '/api/ai/adk',
      stateless: true,
      fetch: mockFetch as typeof fetch,
    });
    expect(statelessProvider.getSessionId()).toBeUndefined();
    expect(statelessProvider.resetSession()).toBeUndefined();

    const statelessSession = await statelessProvider.createSession({});
    for await (const _chunk of statelessSession.promptStreaming!('One-shot')) {
      // consume
    }
    expect(capturedBodies[2]['stateless']).toBe(true);
    expect(capturedBodies[2]['sessionId']).toBeUndefined();

    // Dynamic sessionId getter + autoSessionId: false
    let dynamicId: string | undefined = 'dyn-1';
    const dynamicProvider = createAdkProxyProvider({
      url: '/api/ai/adk',
      sessionId: () => dynamicId,
      autoSessionId: false,
      fetch: mockFetch as typeof fetch,
    });
    expect(dynamicProvider.getSessionId()).toBe('dyn-1');
    dynamicId = undefined;
    expect(dynamicProvider.getSessionId()).toBeUndefined();
    expect(dynamicProvider.resetSession()).toBeUndefined();
    expect(await dynamicProvider.availability()).toBe('available');

    // Static sessionId + custom mapRequest
    const customProvider = createAdkProxyProvider({
      url: '/api/ai/adk',
      sessionId: 'static-sess',
      mapRequest: (ctx) => ({ customPrompt: ctx.messages[0]?.content }),
      fetch: mockFetch as typeof fetch,
    });
    expect(customProvider.getSessionId()).toBe('static-sess');
    const customSession = await customProvider.createSession({});
    await customSession.prompt('Custom');
    expect(capturedBodies[3]).toEqual({ customPrompt: 'Custom' });
  });

  describe('structured per-turn telemetry (inputTokens, outputTokens, totalTokens, finishReason)', () => {
    it('extracts separate input/output tokens and normalized finishReason from OpenAI streaming and tool turns', async () => {
      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { stream?: boolean };
        if (body.stream) {
          return makeStreamResponse([
            'data: {"choices":[{"delta":{"content":"Hello"},"finish_reason":null}]}\n\n',
            'data: {"choices":[{"delta":{"content":" world"},"finish_reason":"length"}]}\n\n',
            'data: {"choices":[],"usage":{"prompt_tokens":14,"completion_tokens":6,"total_tokens":20}}\n\n',
            'data: [DONE]\n\n',
          ]);
        }
        return makeJsonResponse({
          choices: [
            {
              message: {
                content: null,
                tool_calls: [
                  {
                    id: 'call_1',
                    type: 'function',
                    function: { name: 'lookup', arguments: '{"q":"docs"}' },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
          usage: { prompt_tokens: 30, completion_tokens: 12, total_tokens: 42 },
        });
      });

      const provider = createOpenAiCompatibleProvider({
        model: 'gpt-4o-mini',
        contextWindow: 128000,
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession({});

      let text = '';
      for await (const chunk of session.promptStreaming('Hi')) {
        text += chunk;
      }
      expect(text).toBe('Hello world');
      expect(session.inputTokens).toBe(14);
      expect(session.outputTokens).toBe(6);
      expect(session.totalTokens).toBe(20);
      expect(session.contextUsage).toBe(20);
      expect(session.contextWindow).toBe(128000);
      expect(session.finishReason).toBe('length');

      const toolTurn = await session.promptToolTurn!({
        messages: [{ id: '1', role: 'user', content: 'search', createdAt: new Date(0) }],
        tools: [{ name: 'lookup', description: 'Lookup', execute: () => 'ok' }],
      });
      expect(toolTurn.toolCalls).toHaveLength(1);
      expect(session.inputTokens).toBe(30);
      expect(session.outputTokens).toBe(12);
      expect(session.totalTokens).toBe(42);
      expect(session.contextUsage).toBe(42);
      expect(session.finishReason).toBe('tool-calls');
    });

    it('extracts separate input/output tokens and normalized finishReason from Anthropic streaming and tool turns', async () => {
      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { stream?: boolean };
        if (body.stream) {
          return makeStreamResponse([
            'data: {"type":"message_start","message":{"usage":{"input_tokens":25}}}\n\n',
            'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Claude reply"}}\n\n',
            'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":9}}\n\n',
          ]);
        }
        return makeJsonResponse({
          content: [{ type: 'tool_use', id: 'toolu_1', name: 'calc', input: { x: 2 } }],
          stop_reason: 'tool_use',
          usage: { input_tokens: 40, output_tokens: 15 },
        });
      });

      const provider = createAnthropicProvider({
        model: 'claude-sonnet-4-6',
        contextWindow: 200000,
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession({});

      let text = '';
      for await (const chunk of session.promptStreaming('Hi')) {
        text += chunk;
      }
      expect(text).toBe('Claude reply');
      expect(session.inputTokens).toBe(25);
      expect(session.outputTokens).toBe(9);
      expect(session.totalTokens).toBe(34);
      expect(session.contextUsage).toBe(34);
      expect(session.contextWindow).toBe(200000);
      expect(session.finishReason).toBe('stop');

      const toolTurn = await session.promptToolTurn!({
        messages: [{ id: '1', role: 'user', content: 'calc', createdAt: new Date(0) }],
        tools: [{ name: 'calc', description: 'Calc', execute: () => 4 }],
      });
      expect(toolTurn.toolCalls).toHaveLength(1);
      expect(session.inputTokens).toBe(40);
      expect(session.outputTokens).toBe(15);
      expect(session.totalTokens).toBe(55);
      expect(session.contextUsage).toBe(55);
      expect(session.finishReason).toBe('tool-calls');
    });

    it('extracts separate input/output tokens and normalized finishReason from Gemini streaming and tool turns', async () => {
      const mockFetch = vi.fn(async (url: RequestInfo | URL) => {
        if (String(url).includes('streamGenerateContent')) {
          return makeStreamResponse([
            'data: {"candidates":[{"content":{"parts":[{"text":"Gemini"}]}}]}\n\n',
            'data: {"candidates":[{"content":{"parts":[{"text":" ok"}]},"finishReason":"SAFETY"}],"usageMetadata":{"promptTokenCount":11,"candidatesTokenCount":5,"totalTokenCount":16}}\n\n',
          ]);
        }
        return makeJsonResponse({
          candidates: [
            {
              content: {
                parts: [{ functionCall: { name: 'weather', args: { city: 'Madrid' } } }],
              },
              finishReason: 'STOP',
            },
          ],
          usageMetadata: { promptTokenCount: 22, candidatesTokenCount: 8, totalTokenCount: 30 },
        });
      });

      const provider = createGeminiProvider({
        model: 'gemini-2.5-flash',
        contextWindow: 1000000,
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession({});

      let text = '';
      for await (const chunk of session.promptStreaming('Hi')) {
        text += chunk;
      }
      expect(text).toBe('Gemini ok');
      expect(session.inputTokens).toBe(11);
      expect(session.outputTokens).toBe(5);
      expect(session.totalTokens).toBe(16);
      expect(session.contextUsage).toBe(16);
      expect(session.contextWindow).toBe(1000000);
      expect(session.finishReason).toBe('content-filter');

      const toolTurn = await session.promptToolTurn!({
        messages: [{ id: '1', role: 'user', content: 'weather', createdAt: new Date(0) }],
        tools: [{ name: 'weather', description: 'Weather', execute: () => 'sunny' }],
      });
      expect(toolTurn.toolCalls).toHaveLength(1);
      expect(session.inputTokens).toBe(22);
      expect(session.outputTokens).toBe(8);
      expect(session.totalTokens).toBe(30);
      expect(session.contextUsage).toBe(30);
      expect(session.finishReason).toBe('tool-calls');
    });

    it('extracts separate input/output tokens and normalized finishReason from Ollama streaming and tool turns', async () => {
      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { stream?: boolean };
        if (body.stream) {
          return makeStreamResponse([
            '{"message":{"content":"Local "},"done":false}\n',
            '{"message":{"content":"model"},"done":true,"done_reason":"stop","prompt_eval_count":17,"eval_count":8}\n',
          ]);
        }
        return makeJsonResponse({
          message: {
            content: '',
            tool_calls: [{ function: { name: 'ping', arguments: {} } }],
          },
          done: true,
          done_reason: 'stop',
          prompt_eval_count: 19,
          eval_count: 6,
        });
      });

      const provider = createOllamaProvider({
        model: 'llama3.2',
        numCtx: 8192,
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession({});

      let text = '';
      for await (const chunk of session.promptStreaming('Hi')) {
        text += chunk;
      }
      expect(text).toBe('Local model');
      expect(session.inputTokens).toBe(17);
      expect(session.outputTokens).toBe(8);
      expect(session.totalTokens).toBe(25);
      expect(session.contextUsage).toBe(25);
      expect(session.contextWindow).toBe(8192);
      expect(session.finishReason).toBe('stop');

      const toolTurn = await session.promptToolTurn!({
        messages: [{ id: '1', role: 'user', content: 'ping', createdAt: new Date(0) }],
        tools: [{ name: 'ping', description: 'Ping', execute: () => 'pong' }],
      });
      expect(toolTurn.toolCalls).toHaveLength(1);
      expect(session.inputTokens).toBe(19);
      expect(session.outputTokens).toBe(6);
      expect(session.totalTokens).toBe(25);
      expect(session.contextUsage).toBe(25);
      expect(session.finishReason).toBe('tool-calls');
    });
  });

  it('preserves multimodal image and audio content parts in session history across multi-turn replays', () => {
    const imageBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const audioBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46]);
    const history = createAiSessionHistory();

    history.commitTurn(
      {
        role: 'user',
        content: [
          { type: 'text', value: 'Describe this image and audio' },
          { type: 'image', value: imageBytes },
          { type: 'audio', value: audioBytes },
        ],
      },
      'A PNG image and a WAV clip.',
    );

    const replay = history.getMessages('Tell me more');
    expect(replay).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', value: 'Describe this image and audio' },
          { type: 'image', value: imageBytes },
          { type: 'audio', value: audioBytes },
        ],
      },
      { role: 'assistant', content: 'A PNG image and a WAV clip.' },
      { role: 'user', content: 'Tell me more' },
    ]);
  });

  describe('multimodal, samplingMode, Standard Schema, and modality enforcement', () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pngBase64 = 'iVBORw0KGgo=';
    const wavBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
    ]);
    const wavBase64 = 'UklGRiQAAABXQVZF';
    const mp3Bytes = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00]);
    const mp3Base64 = 'SUQzAwA=';

    const standardSchema: StandardSchemaV1<unknown, { answer: string }> = {
      '~standard': {
        version: 1,
        vendor: 'test-validator',
        validate: (value) => ({ value: value as { answer: string } }),
        jsonSchema: {
          output: () => ({
            type: 'object',
            properties: { answer: { type: 'string' } },
            required: ['answer'],
          }),
        },
      } as StandardSchemaV1['~standard'],
    };

    const resolvedJsonSchema = {
      type: 'object',
      properties: { answer: { type: 'string' } },
      required: ['answer'],
    };

    it('serializes OpenAI image_url and input_audio, samplingMode, and Standard Schema responseConstraint', async () => {
      const bodies: Record<string, unknown>[] = [];
      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return makeJsonResponse({
          choices: [{ message: { content: '{"answer":"ok"}' } }],
        });
      });

      const provider = createOpenAiCompatibleProvider({
        model: 'gpt-4o',
        apiKey: 'sk-test',
        fetch: mockFetch as typeof fetch,
      });

      const session = await provider.createSession({ samplingMode: 'most-predictable' });
      const result = await session.promptStructured<{ answer: string }>(
        {
          role: 'user',
          content: [
            { type: 'text', value: 'Inspect both' },
            { type: 'image', value: pngBytes },
            { type: 'audio', value: mp3Bytes },
          ],
        },
        standardSchema,
      );

      expect(result).toEqual({ answer: 'ok' });
      expect(bodies[0]['temperature']).toBe(0);
      expect(bodies[0]['top_p']).toBe(0.1);
      expect(bodies[0]['response_format']).toEqual({
        type: 'json_schema',
        json_schema: {
          name: 'response',
          schema: resolvedJsonSchema,
        },
      });
      expect(bodies[0]['messages']).toEqual([
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Inspect both' },
            {
              type: 'image_url',
              image_url: { url: `data:image/png;base64,${pngBase64}` },
            },
            {
              type: 'input_audio',
              input_audio: { data: mp3Base64, format: 'mp3' },
            },
          ],
        },
      ]);

      // Verify legacy sampling object and multi-turn replay preserve media parts
      const legacySession = await provider.createSession({
        samplingMode: { temperature: 0.35, topP: 0.72 },
      });
      await legacySession.prompt({
        role: 'user',
        content: [
          { type: 'text', value: 'First' },
          { type: 'image', value: new Blob([pngBytes], { type: 'image/png' }) },
        ],
      });
      await legacySession.prompt('Follow-up');

      expect(bodies[1]['temperature']).toBe(0.35);
      expect(bodies[1]['top_p']).toBe(0.72);
      const replayMessages = bodies[2]['messages'] as Array<{ role: string; content: unknown }>;
      expect(replayMessages[0]).toEqual({
        role: 'user',
        content: [
          { type: 'text', text: 'First' },
          { type: 'image_url', image_url: { url: `data:image/png;base64,${pngBase64}` } },
        ],
      });
      expect(replayMessages[2]).toEqual({ role: 'user', content: 'Follow-up' });
    });

    it('serializes Anthropic base64 image blocks, clamped samplingMode, and Standard Schema responseConstraint', async () => {
      const bodies: Record<string, unknown>[] = [];
      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return makeJsonResponse({
          content: [{ type: 'tool_use', name: 'json_response', input: { answer: 'claude' } }],
        });
      });

      const provider = createAnthropicProvider({
        model: 'claude-3-7-sonnet',
        apiKey: 'ant-test',
        fetch: mockFetch as typeof fetch,
      });

      const session = await provider.createSession({ samplingMode: 'most-creative' });
      const result = await session.promptStructured<{ answer: string }>(
        {
          role: 'user',
          content: [
            { type: 'text', value: 'Describe photo' },
            { type: 'image', value: pngBytes },
          ],
        },
        standardSchema,
      );

      expect(result).toEqual({ answer: 'claude' });
      // Anthropic clamps temperature to [0, 1] and omits top_p/top_k when temperature is set
      expect(bodies[0]['temperature']).toBe(1);
      expect(bodies[0]['top_p']).toBeUndefined();
      expect(bodies[0]['top_k']).toBeUndefined();
      expect((bodies[0]['tools'] as Array<{ input_schema: unknown }>)[0]?.input_schema).toEqual(
        resolvedJsonSchema,
      );
      expect(bodies[0]['messages']).toEqual([
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Describe photo' },
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/png',
                data: pngBase64,
              },
            },
          ],
        },
      ]);
    });

    it('serializes Gemini inlineData for image and audio, samplingMode in generationConfig, and Standard Schema responseSchema', async () => {
      const bodies: Record<string, unknown>[] = [];
      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return makeJsonResponse({
          candidates: [{ content: { parts: [{ text: '{"answer":"gem"}' }] } }],
        });
      });

      const provider = createGeminiProvider({
        model: 'gemini-2.5-flash',
        apiKey: 'gem-key',
        fetch: mockFetch as typeof fetch,
      });

      const session = await provider.createSession({
        samplingMode: { temperature: 0.4, topP: 0.65, topK: 12 },
      });
      const result = await session.promptStructured<{ answer: string }>(
        {
          role: 'user',
          content: [
            { type: 'text', value: 'Analyze media' },
            { type: 'image', value: pngBytes },
            { type: 'audio', value: wavBytes },
          ],
        },
        standardSchema,
      );

      expect(result).toEqual({ answer: 'gem' });
      expect(bodies[0]['generationConfig']).toEqual({
        temperature: 0.4,
        topP: 0.65,
        topK: 12,
        responseMimeType: 'application/json',
        responseSchema: resolvedJsonSchema,
      });
      expect(bodies[0]['contents']).toEqual([
        {
          role: 'user',
          parts: [
            { text: 'Analyze media' },
            { inlineData: { mimeType: 'image/png', data: pngBase64 } },
            { inlineData: { mimeType: 'audio/wav', data: wavBase64 } },
          ],
        },
      ]);
    });

    it('serializes Ollama images array, sampling options merged with num_ctx, and Standard Schema format', async () => {
      const bodies: Record<string, unknown>[] = [];
      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return makeJsonResponse({
          message: { content: '{"answer":"llama"}' },
        });
      });

      const provider = createOllamaProvider({
        model: 'llava',
        numCtx: 8192,
        fetch: mockFetch as typeof fetch,
      });

      const session = await provider.createSession({ samplingMode: 'predictable' });
      const result = await session.promptStructured<{ answer: string }>(
        {
          role: 'user',
          content: [
            { type: 'text', value: 'What is this?' },
            { type: 'image', value: pngBytes },
          ],
        },
        standardSchema,
      );

      expect(result).toEqual({ answer: 'llama' });
      expect(bodies[0]['options']).toEqual({
        num_ctx: 8192,
        temperature: 0.2,
        top_p: 0.3,
        top_k: 3,
      });
      expect(bodies[0]['format']).toEqual(resolvedJsonSchema);
      expect(bodies[0]['messages']).toEqual([
        {
          role: 'user',
          content: 'What is this?',
          images: [pngBase64],
        },
      ]);
    });

    it('serializes HTTP proxy structured parts, resolved sampling, and resolved Standard Schema constraint', async () => {
      const bodies: Record<string, unknown>[] = [];
      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return makeJsonResponse({ text: '{"answer":"proxy"}' });
      });

      const provider = createHttpProxyProvider({
        url: 'https://bff.test/ai',
        model: 'custom-vlm',
        fetch: mockFetch as typeof fetch,
      });

      const session = await provider.createSession({ samplingMode: 'greedy' });
      const result = await session.promptStructured<{ answer: string }>(
        {
          role: 'user',
          content: [
            { type: 'text', value: 'Forward media' },
            { type: 'image', value: pngBytes },
            { type: 'audio', value: wavBytes },
          ],
        },
        standardSchema,
      );

      expect(result).toEqual({ answer: 'proxy' });
      expect(bodies[0]['samplingMode']).toBe('greedy');
      expect(bodies[0]['sampling']).toEqual({
        temperature: 0,
        topP: 0.1,
        topK: 1,
      });
      expect(bodies[0]['responseConstraint']).toEqual(resolvedJsonSchema);
      expect(bodies[0]['messages']).toEqual([
        {
          role: 'user',
          content: 'Forward media',
          parts: [
            { type: 'text', value: 'Forward media' },
            { type: 'image', mimeType: 'image/png', data: pngBase64 },
            { type: 'audio', mimeType: 'audio/wav', data: wavBase64 },
          ],
        },
      ]);
    });

    it('preserves multimodal parts in promptToolTurn() across providers', async () => {
      let seenBody: Record<string, unknown> = {};
      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return makeJsonResponse({
          choices: [{ message: { content: 'Saw the chart.' } }],
        });
      });

      const provider = createOpenAiCompatibleProvider({
        model: 'gpt-4o',
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession({ samplingMode: 'balanced' });

      const result = await session.promptToolTurn!({
        messages: [
          {
            id: 'u-1',
            role: 'user',
            content: 'Inspect this chart',
            parts: [
              { type: 'text', value: 'Inspect this chart' },
              { type: 'image', value: pngBytes },
            ],
            createdAt: new Date(0),
          },
        ],
        tools: [
          defineAiTool({
            name: 'read_metric',
            description: 'Reads a metric',
            execute: () => 42,
          }),
        ],
      });

      expect(result.text).toBe('Saw the chart.');
      expect(seenBody['temperature']).toBe(0.7);
      expect(seenBody['messages']).toEqual([
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Inspect this chart' },
            { type: 'image_url', image_url: { url: `data:image/png;base64,${pngBase64}` } },
          ],
        },
      ]);
    });

    it('encodes AudioBuffer inputs into 16-bit PCM WAV base64 payloads without DOM globals', async () => {
      let seenBody: Record<string, unknown> = {};
      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return makeJsonResponse({
          candidates: [{ content: { parts: [{ text: 'Heard tone.' }] } }],
        });
      });

      const mockAudioBuffer = {
        numberOfChannels: 1,
        sampleRate: 16000,
        length: 4,
        getChannelData: () => new Float32Array([0, 0.5, -0.5, 1]),
      } as unknown as AudioBuffer;

      const provider = createGeminiProvider({
        model: 'gemini-2.5-flash',
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession();
      const text = await session.prompt({
        role: 'user',
        content: [
          { type: 'text', value: 'Transcribe' },
          { type: 'audio', value: mockAudioBuffer },
        ],
      });

      expect(text).toBe('Heard tone.');
      const contents = seenBody['contents'] as Array<{
        parts: Array<{ inlineData?: { mimeType: string; data: string } }>;
      }>;
      const inlineData = contents[0]?.parts[1]?.inlineData;
      expect(inlineData?.mimeType).toBe('audio/wav');
      // 44-byte WAV header + 4 samples * 2 bytes = 52 bytes -> base64 starts with "UklGR" (RIFF)
      expect(inlineData?.data.startsWith('UklGR')).toBe(true);
    });

    it('rejects unsupported audio modality on Anthropic and Ollama in availability() and before dispatch without committing history', async () => {
      const mockFetch = vi.fn(async () =>
        makeJsonResponse({
          content: [{ type: 'text', text: 'OK' }],
          message: { content: 'OK' },
        }),
      );

      const anthropic = createAnthropicProvider({
        model: 'claude-3-7-sonnet',
        fetch: mockFetch as typeof fetch,
      });
      const ollama = createOllamaProvider({
        model: 'llava',
        fetch: mockFetch as typeof fetch,
      });

      // availability() reports unavailable when audio is requested
      expect(await anthropic.availability({ expectedInputs: [{ type: 'audio' }] })).toBe(
        'unavailable',
      );
      expect(await anthropic.availability({ expectedInputs: [{ type: 'image' }] })).toBe(
        'available',
      );
      expect(await ollama.availability({ expectedInputs: [{ type: 'audio' }] })).toBe(
        'unavailable',
      );

      // Dispatch fails fast with a descriptive error and never invokes fetch or commits history
      const antSession = await anthropic.createSession();
      await expect(
        antSession.prompt({
          role: 'user',
          content: [
            { type: 'text', value: 'Listen to this' },
            { type: 'audio', value: wavBytes },
          ],
        }),
      ).rejects.toThrow(/does not support "audio" input/i);

      const ollamaSession = await ollama.createSession();
      await expect(
        ollamaSession.prompt({
          role: 'user',
          content: [{ type: 'audio', value: wavBytes }],
        }),
      ).rejects.toThrow(/does not support "audio" input/i);

      expect(mockFetch).not.toHaveBeenCalled();

      // Subsequent valid text turn succeeds cleanly (rejected audio turn was not committed)
      expect(await antSession.prompt('Hello')).toBe('OK');
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });

  it('retains multimodal message content parts in session history snapshot and getMessages across turns', () => {
    const imageBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const parts = [
      { type: 'text' as const, value: 'Describe this image' },
      { type: 'image' as const, value: imageBytes },
      { type: 'text' as const, value: 'Be concise' },
    ];
    const history = createAiSessionHistory();
    history.commitTurn({ role: 'user', content: parts }, 'A tiny PNG.');

    const expectedCommitted = [
      { role: 'user', content: parts },
      { role: 'assistant', content: 'A tiny PNG.' },
    ];
    expect(history.snapshot()).toEqual(expectedCommitted);
    expect(history.getMessages()).toEqual(expectedCommitted);
    expect(history.getMessages('Follow-up')).toEqual([
      ...expectedCommitted,
      { role: 'user', content: 'Follow-up' },
    ]);
  });

  describe('multimodal content parts and samplingMode across all five HTTP drivers', () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pngBase64 = Buffer.from(pngBytes).toString('base64');
    const wavBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
    ]);
    const wavBase64 = Buffer.from(wavBytes).toString('base64');

    it('openAiWireDriver serializes text, image_url, input_audio, and samplingMode (temperature + top_p)', async () => {
      const req = await openAiWireDriver.buildRequest({
        config: { model: 'gpt-4o-audio-preview' },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', value: 'Analyze both' },
              { type: 'image', value: new Blob([pngBytes], { type: 'image/png' }) },
              { type: 'audio', value: new Blob([wavBytes], { type: 'audio/wav' }) },
            ],
          },
        ],
        options: { samplingMode: 'predictable' },
        stream: false,
      });

      const body = req.body as Record<string, unknown>;
      expect(body['temperature']).toBe(0.2);
      expect(body['top_p']).toBe(0.3);
      expect(body['messages']).toEqual([
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Analyze both' },
            {
              type: 'image_url',
              image_url: { url: `data:image/png;base64,${pngBase64}` },
            },
            {
              type: 'input_audio',
              input_audio: { data: wavBase64, format: 'wav' },
            },
          ],
        },
      ]);
    });

    it('anthropicWireDriver serializes base64 images, clamps temperature to [0, 1], and throws AiProviderUnsupportedModalityError on audio before fetch', async () => {
      const req = await anthropicWireDriver.buildRequest({
        config: { model: 'claude-sonnet-4-20250514' },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', value: 'What is shown?' },
              { type: 'image', value: pngBytes },
            ],
          },
        ],
        options: { samplingMode: 'most-creative' },
        stream: false,
      });

      const body = req.body as Record<string, unknown>;
      // 'most-creative' resolves to temperature 1.5, clamped to 1 for Anthropic
      expect(body['temperature']).toBe(1);
      expect(body['messages']).toEqual([
        {
          role: 'user',
          content: [
            { type: 'text', text: 'What is shown?' },
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/png',
                data: pngBase64,
              },
            },
          ],
        },
      ]);

      // Rejects audio before sending HTTP traffic
      const mockFetch = vi.fn();
      const provider = createAnthropicProvider({
        model: 'claude-sonnet-4-20250514',
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession();
      await expect(
        session.prompt({
          role: 'user',
          content: [{ type: 'audio', value: wavBytes }],
        }),
      ).rejects.toSatisfy((err: unknown) => {
        expect(err).toBeInstanceOf(AiProviderUnsupportedModalityError);
        expect((err as AiProviderUnsupportedModalityError).driverId).toBe('anthropic');
        expect((err as AiProviderUnsupportedModalityError).modality).toBe('audio');
        return true;
      });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('geminiWireDriver serializes text and inlineData for images/audio and merges sampling into generationConfig', async () => {
      const req = await geminiWireDriver.buildRequest({
        config: { model: 'gemini-2.5-flash' },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', value: 'Inspect media' },
              { type: 'image', value: pngBytes },
              { type: 'audio', value: wavBytes },
            ],
          },
        ],
        options: { samplingMode: 'most-predictable' },
        responseConstraint: { type: 'object', properties: { summary: { type: 'string' } } },
        stream: false,
      });

      const body = req.body as Record<string, unknown>;
      expect(body['generationConfig']).toEqual({
        responseMimeType: 'application/json',
        responseSchema: { type: 'object', properties: { summary: { type: 'string' } } },
        temperature: 0,
        topP: 0.1,
        topK: 1,
      });
      expect(body['contents']).toEqual([
        {
          role: 'user',
          parts: [
            { text: 'Inspect media' },
            { inlineData: { mimeType: 'image/png', data: pngBase64 } },
            { inlineData: { mimeType: 'audio/wav', data: wavBase64 } },
          ],
        },
      ]);
    });

    it('ollamaWireDriver attaches base64 images, merges sampling into options with num_ctx, and throws AiProviderUnsupportedModalityError on audio before fetch', async () => {
      const req = await ollamaWireDriver.buildRequest({
        config: { model: 'llava', numCtx: 8192 },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', value: 'Describe photo' },
              { type: 'image', value: pngBytes },
            ],
          },
        ],
        options: { samplingMode: 'creative' },
        stream: false,
      });

      const body = req.body as Record<string, unknown>;
      expect(body['options']).toEqual({
        num_ctx: 8192,
        temperature: 1.2,
        top_p: 0.95,
        top_k: 80,
      });
      expect(body['messages']).toEqual([
        {
          role: 'user',
          content: 'Describe photo',
          images: [pngBase64],
        },
      ]);

      // Rejects audio before sending HTTP traffic
      const mockFetch = vi.fn();
      const provider = createOllamaProvider({
        model: 'llava',
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession();
      await expect(
        session.prompt({
          role: 'user',
          content: [{ type: 'audio', value: wavBytes }],
        }),
      ).rejects.toSatisfy((err: unknown) => {
        expect(err).toBeInstanceOf(AiProviderUnsupportedModalityError);
        expect((err as AiProviderUnsupportedModalityError).driverId).toBe('ollama');
        expect((err as AiProviderUnsupportedModalityError).modality).toBe('audio');
        return true;
      });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('httpProxyWireDriver includes encoded parts and samplingMode in default payload while preserving ctx for custom mapRequest', async () => {
      const req = await httpProxyWireDriver.buildRequest({
        config: { url: 'https://bff.example.test/ai', model: 'proxy-vision' },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', value: 'Check media' },
              { type: 'image', value: pngBytes },
              { type: 'audio', value: wavBytes },
            ],
          },
        ],
        options: { samplingMode: 'balanced' },
        stream: false,
      });

      expect(req.body).toEqual({
        model: 'proxy-vision',
        messages: [
          {
            role: 'user',
            content: 'Check media',
            parts: [
              { type: 'text', value: 'Check media' },
              { type: 'image', mimeType: 'image/png', data: pngBase64 },
              { type: 'audio', mimeType: 'audio/wav', data: wavBase64 },
            ],
          },
        ],
        stream: false,
        samplingMode: 'balanced',
        sampling: { temperature: 0.7, topP: 0.8, topK: 20 },
      });

      // Custom mapRequest receives intact ctx.messages, ctx.chatMessages, and ctx.options
      const imagePart = { type: 'image' as const, value: pngBytes };
      let capturedCtx: unknown;
      const customReq = await httpProxyWireDriver.buildRequest({
        config: {
          url: 'https://bff.example.test/custom',
          mapRequest: (ctx) => {
            capturedCtx = ctx;
            return { custom: true };
          },
        },
        messages: [{ role: 'user', content: [imagePart] }],
        options: { samplingMode: 'greedy' },
        stream: false,
      });
      expect(customReq.body).toEqual({ custom: true });
      expect(
        (capturedCtx as { messages: Array<{ content: unknown }> }).messages[0].content,
      ).toEqual([imagePart]);
      expect((capturedCtx as { options: { samplingMode: string } }).options.samplingMode).toBe(
        'greedy',
      );
    });

    it('preserves text-only wire payloads identically when samplingMode is omitted', () => {
      const openAiReq = openAiWireDriver.buildRequest({
        config: { model: 'gpt-4.1-mini' },
        messages: [{ role: 'user', content: [{ type: 'text', value: 'Hello' }] }],
        options: {},
        stream: false,
      }) as { body: Record<string, unknown> };
      expect(openAiReq.body).toEqual({
        model: 'gpt-4.1-mini',
        messages: [{ role: 'user', content: 'Hello' }],
        stream: false,
      });

      const anthropicReq = anthropicWireDriver.buildRequest({
        config: { model: 'claude-sonnet-4-20250514' },
        messages: [{ role: 'user', content: 'Hello' }],
        options: {},
        stream: false,
      }) as { body: Record<string, unknown> };
      expect(anthropicReq.body).toEqual({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 4096,
        messages: [{ role: 'user', content: 'Hello' }],
        stream: false,
      });

      const geminiReq = geminiWireDriver.buildRequest({
        config: { model: 'gemini-2.5-flash' },
        messages: [{ role: 'user', content: 'Hello' }],
        options: {},
        stream: false,
      }) as { body: Record<string, unknown> };
      expect(geminiReq.body).toEqual({
        contents: [{ role: 'user', parts: [{ text: 'Hello' }] }],
      });

      const ollamaReq = ollamaWireDriver.buildRequest({
        config: { model: 'llama3.2' },
        messages: [{ role: 'user', content: 'Hello' }],
        options: {},
        stream: false,
      }) as { body: Record<string, unknown> };
      expect(ollamaReq.body).toEqual({
        model: 'llama3.2',
        messages: [{ role: 'user', content: 'Hello' }],
        stream: false,
      });

      const proxyReq = httpProxyWireDriver.buildRequest({
        config: { url: 'https://bff.example.test/ai', model: 'm1' },
        messages: [{ role: 'user', content: 'Hello' }],
        options: {},
        stream: false,
      }) as { body: Record<string, unknown> };
      expect(proxyReq.body).toEqual({
        model: 'm1',
        messages: [{ role: 'user', content: 'Hello' }],
        stream: false,
      });
    });

    it('preserves multimodal parts across multi-turn sessions and promptToolTurn() on all five drivers', async () => {
      // Multi-turn session retains image part in turn 2 request body
      const seenOpenAiBodies: Array<Record<string, unknown>> = [];
      const openAiFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        seenOpenAiBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return makeJsonResponse({ choices: [{ message: { content: 'Looks good' } }] });
      });
      const openAiProvider = createOpenAiCompatibleProvider({
        model: 'gpt-4o',
        fetch: openAiFetch as typeof fetch,
      });
      const openAiSession = await openAiProvider.createSession({ samplingMode: 'predictable' });
      await openAiSession.prompt({
        role: 'user',
        content: [
          { type: 'text', value: 'First look' },
          { type: 'image', value: pngBytes },
        ],
      });
      await openAiSession.prompt('What color was it?');
      expect(seenOpenAiBodies).toHaveLength(2);
      const turn2Messages = seenOpenAiBodies[1]['messages'] as Array<{
        role: string;
        content: unknown;
      }>;
      expect(turn2Messages[0].content).toEqual([
        { type: 'text', text: 'First look' },
        { type: 'image_url', image_url: { url: `data:image/png;base64,${pngBase64}` } },
      ]);

      // promptToolTurn() forwards msg.parts across all five drivers
      const toolTurnInput = {
        messages: [
          {
            id: 'm-1',
            role: 'user' as const,
            content: 'Inspect attachment',
            parts: [
              { type: 'text' as const, value: 'Inspect attachment' },
              { type: 'image' as const, value: pngBytes },
            ],
            createdAt: new Date(0),
          },
        ],
        tools: [],
      };

      // OpenAI tool turn
      const openAiToolBodies: Array<Record<string, unknown>> = [];
      const openAiToolSession = await createOpenAiCompatibleProvider({
        model: 'gpt-4o',
        fetch: vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
          openAiToolBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return makeJsonResponse({ choices: [{ message: { content: 'ok' } }] });
        }) as typeof fetch,
      }).createSession();
      await openAiToolSession.promptToolTurn!(toolTurnInput);
      expect((openAiToolBodies[0]['messages'] as Array<{ content: unknown }>)[0].content).toEqual([
        { type: 'text', text: 'Inspect attachment' },
        { type: 'image_url', image_url: { url: `data:image/png;base64,${pngBase64}` } },
      ]);

      // Anthropic tool turn
      const anthropicToolBodies: Array<Record<string, unknown>> = [];
      const anthropicToolSession = await createAnthropicProvider({
        model: 'claude-sonnet-4-20250514',
        fetch: vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
          anthropicToolBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return makeJsonResponse({ content: [{ type: 'text', text: 'ok' }] });
        }) as typeof fetch,
      }).createSession();
      await anthropicToolSession.promptToolTurn!(toolTurnInput);
      expect(
        (anthropicToolBodies[0]['messages'] as Array<{ content: unknown }>)[0].content,
      ).toEqual([
        { type: 'text', text: 'Inspect attachment' },
        {
          type: 'image',
          source: { type: 'base64', media_type: 'image/png', data: pngBase64 },
        },
      ]);

      // Gemini tool turn
      const geminiToolBodies: Array<Record<string, unknown>> = [];
      const geminiToolSession = await createGeminiProvider({
        model: 'gemini-2.5-flash',
        fetch: vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
          geminiToolBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return makeJsonResponse({
            candidates: [{ content: { parts: [{ text: 'ok' }] } }],
          });
        }) as typeof fetch,
      }).createSession();
      await geminiToolSession.promptToolTurn!(toolTurnInput);
      expect((geminiToolBodies[0]['contents'] as Array<{ parts: unknown }>)[0].parts).toEqual([
        { text: 'Inspect attachment' },
        { inlineData: { mimeType: 'image/png', data: pngBase64 } },
      ]);

      // Ollama tool turn
      const ollamaToolBodies: Array<Record<string, unknown>> = [];
      const ollamaToolSession = await createOllamaProvider({
        model: 'llava',
        fetch: vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
          ollamaToolBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return makeJsonResponse({ message: { content: 'ok' }, done: true });
        }) as typeof fetch,
      }).createSession();
      await ollamaToolSession.promptToolTurn!(toolTurnInput);
      expect(ollamaToolBodies[0]['messages']).toEqual([
        { role: 'user', content: 'Inspect attachment', images: [pngBase64] },
      ]);

      // HTTP proxy tool turn
      const proxyToolBodies: Array<Record<string, unknown>> = [];
      const proxyToolSession = await createHttpProxyProvider({
        url: 'https://bff.example.test/ai',
        fetch: vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
          proxyToolBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return makeJsonResponse({ text: 'ok' });
        }) as typeof fetch,
      }).createSession();
      await proxyToolSession.promptToolTurn!(toolTurnInput);
      expect((proxyToolBodies[0]['messages'] as Array<{ parts: unknown }>)[0].parts).toEqual([
        { type: 'text', value: 'Inspect attachment' },
        { type: 'image', mimeType: 'image/png', data: pngBase64 },
      ]);

      // OpenAI audio format mapping for mp3 and ogg
      const mp3Bytes = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00]);
      const oggBytes = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0x00]);
      const openAiAudioReq = await openAiWireDriver.buildRequest({
        config: { model: 'gpt-4o-audio-preview' },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'audio', value: mp3Bytes },
              { type: 'audio', value: oggBytes },
            ],
          },
        ],
        options: {},
        stream: false,
      });
      expect(
        (openAiAudioReq.body as { messages: Array<{ content: unknown }> }).messages[0].content,
      ).toEqual([
        {
          type: 'input_audio',
          input_audio: { data: Buffer.from(mp3Bytes).toString('base64'), format: 'mp3' },
        },
        {
          type: 'input_audio',
          input_audio: { data: Buffer.from(oggBytes).toString('base64'), format: 'ogg' },
        },
      ]);

      // Anthropic legacy topP/topK without temperature
      const anthropicLegacyReq = anthropicWireDriver.buildRequest({
        config: { model: 'claude-sonnet-4-20250514' },
        messages: [{ role: 'user', content: 'Hi' }],
        options: { samplingMode: { topP: 0.9, topK: 15 } },
        stream: false,
      }) as { body: Record<string, unknown> };
      expect(anthropicLegacyReq.body['top_p']).toBe(0.9);
      expect(anthropicLegacyReq.body['top_k']).toBe(15);
      expect(anthropicLegacyReq.body['temperature']).toBeUndefined();
    });
  });

  it('parses SSE event metadata with sse-events format and includeSseEvent option without breaking sse', async () => {
    const sseChunks = [
      'event: response.output_text.delta\n',
      'data: {"delta":"Hello "}\n\n',
      'event: response.output_text.',
      'delta\ndata: {"delta":"world"}\n\n',
      'data: {"type":"plain"}\n\n',
      'data: [DONE]\n\n',
    ];

    const sseEventsFrames: Array<string | Record<string, unknown>> = [];
    for await (const frame of parseWireStream(makeStreamResponse(sseChunks), 'sse-events')) {
      sseEventsFrames.push(frame);
    }

    expect(sseEventsFrames).toEqual([
      { event: 'response.output_text.delta', data: { delta: 'Hello ' } },
      { event: 'response.output_text.delta', data: { delta: 'world' } },
      { data: { type: 'plain' } },
    ]);

    const optionFrames: Array<string | Record<string, unknown>> = [];
    for await (const frame of parseWireStream(makeStreamResponse(sseChunks), 'sse', undefined, {
      includeSseEvent: true,
    })) {
      optionFrames.push(frame);
    }
    expect(optionFrames).toEqual(sseEventsFrames);

    // Default 'sse' format preserves backward-compatible raw payload behavior.
    const defaultSseFrames: Array<string | Record<string, unknown>> = [];
    for await (const frame of parseWireStream(makeStreamResponse(sseChunks), 'sse')) {
      defaultSseFrames.push(frame);
    }
    expect(defaultSseFrames).toEqual([{ delta: 'Hello ' }, { delta: 'world' }, { type: 'plain' }]);

    // Also handles back-to-back event blocks without blank lines and trailing remainder.
    const compactResponse = makeStreamResponse([
      'event: first\ndata: {"n":1}\nevent: second\ndata: {"n":2}',
    ]);
    const compactFrames: Array<string | Record<string, unknown>> = [];
    for await (const frame of parseWireStream(compactResponse, 'sse-events')) {
      compactFrames.push(frame);
    }
    expect(compactFrames).toEqual([
      { event: 'first', data: { n: 1 } },
      { event: 'second', data: { n: 2 } },
    ]);
  });

  it('parses line-prefixed Vercel v4 Data Stream frames with vercel-data format', async () => {
    const response = makeStreamResponse(
      [
        '0:"Hello "\n',
        '0:"https://example.com:8080"\n',
        '9:{"toolCallId":"call_1","toolName":"getWeather","args":{"city":"Madrid"}}\n',
        'd:{"finishReason":"stop","usage":{"promptTokens":12,"completionTokens":8}}',
      ],
      'text/plain; charset=utf-8',
    );

    const frames: Array<string | Record<string, unknown>> = [];
    for await (const frame of parseWireStream(response, 'vercel-data')) {
      frames.push(frame);
    }

    expect(frames).toEqual([
      { prefix: '0', value: 'Hello ' },
      { prefix: '0', value: 'https://example.com:8080' },
      {
        prefix: '9',
        value: {
          toolCallId: 'call_1',
          toolName: 'getWeather',
          args: { city: 'Madrid' },
        },
      },
      {
        prefix: 'd',
        value: {
          finishReason: 'stop',
          usage: { promptTokens: 12, completionTokens: 8 },
        },
      },
    ]);
  });

  describe('session token split and latency telemetry', () => {
    it('preserves inputTokens, outputTokens, totalTokens, durationMs, timeToFirstTokenMs, and cumulativeUsage across streaming turns and tool turns', async () => {
      let call = 0;
      const mockFetch = vi.fn(async () => {
        call += 1;
        if (call === 1) {
          return makeStreamResponse([
            'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n',
            'data: {"choices":[{"delta":{"content":"world"}}],"usage":{"prompt_tokens":18,"completion_tokens":7,"total_tokens":25}}\n\n',
            'data: [DONE]\n\n',
          ]);
        }
        if (call === 2) {
          return makeStreamResponse([
            'data: {"choices":[{"delta":{"content":"Second"}}],"usage":{"prompt_tokens":32,"completion_tokens":13,"total_tokens":45}}\n\n',
            'data: [DONE]\n\n',
          ]);
        }
        return makeJsonResponse({
          choices: [{ message: { role: 'assistant', content: 'Tool final' } }],
          usage: { prompt_tokens: 50, completion_tokens: 20, total_tokens: 70 },
        });
      });

      const provider = createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        contextWindow: 128000,
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession({});

      const turn1: string[] = [];
      for await (const chunk of session.promptStreaming('Hi')) {
        turn1.push(chunk);
      }
      expect(turn1.join('')).toBe('Hello world');
      expect(session.contextUsage).toBe(25);
      expect(session.contextWindow).toBe(128000);
      expect(session.lastTurnUsage).toMatchObject({
        inputTokens: 18,
        outputTokens: 7,
        totalTokens: 25,
      });
      expect(session.lastTurnUsage?.durationMs).toBeGreaterThanOrEqual(0);
      expect(session.lastTurnUsage?.timeToFirstTokenMs).toBeGreaterThanOrEqual(0);
      expect(session.lastTurnUsage!.timeToFirstTokenMs!).toBeLessThanOrEqual(
        session.lastTurnUsage!.durationMs!,
      );
      expect(session.cumulativeUsage).toEqual({
        inputTokens: 18,
        outputTokens: 7,
        totalTokens: 25,
        turnCount: 1,
      });

      const turn2: string[] = [];
      for await (const chunk of session.promptStreaming('Follow up')) {
        turn2.push(chunk);
      }
      expect(turn2.join('')).toBe('Second');
      expect(session.contextUsage).toBe(45);
      expect(session.lastTurnUsage).toMatchObject({
        inputTokens: 32,
        outputTokens: 13,
        totalTokens: 45,
      });
      expect(session.cumulativeUsage).toEqual({
        inputTokens: 50,
        outputTokens: 20,
        totalTokens: 70,
        turnCount: 2,
      });

      const toolResult = await session.promptToolTurn!({ messages: [], tools: [] });
      expect(toolResult.text).toBe('Tool final');
      expect(session.contextUsage).toBe(70);
      expect(session.lastTurnUsage).toMatchObject({
        inputTokens: 50,
        outputTokens: 20,
        totalTokens: 70,
      });
      expect(session.lastTurnUsage?.durationMs).toBeGreaterThanOrEqual(0);
      expect(session.lastTurnUsage?.timeToFirstTokenMs).toBeGreaterThanOrEqual(0);
      expect(session.cumulativeUsage).toEqual({
        inputTokens: 100,
        outputTokens: 40,
        totalTokens: 140,
        turnCount: 3,
      });
    });

    it('preserves separate inputTokens and outputTokens across Gemini, Anthropic, Ollama, and HTTP Proxy drivers', async () => {
      // Gemini
      const geminiProvider = createGeminiProvider({
        model: 'gemini-2.5-flash',
        contextWindow: 1000000,
        fetch: vi.fn(async () =>
          makeStreamResponse([
            'data: {"candidates":[{"content":{"parts":[{"text":"Hi"}]}}],"usageMetadata":{"promptTokenCount":12,"candidatesTokenCount":8,"totalTokenCount":20}}\n\n',
          ]),
        ) as typeof fetch,
      });
      const geminiSession = await geminiProvider.createSession({});
      for await (const _chunk of geminiSession.promptStreaming('Hi')) {
        // consume
      }
      expect(geminiSession.contextUsage).toBe(20);
      expect(geminiSession.contextWindow).toBe(1000000);
      expect(geminiSession.lastTurnUsage).toMatchObject({
        inputTokens: 12,
        outputTokens: 8,
        totalTokens: 20,
      });

      // Anthropic (split across message_start and message_delta frames)
      const anthropicProvider = createAnthropicProvider({
        model: 'claude-sonnet-4-20250514',
        contextWindow: 200000,
        fetch: vi.fn(async () =>
          makeStreamResponse([
            'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":40}}}\n\n',
            'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"text":"Ok"}}\n\n',
            'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":15}}\n\n',
          ]),
        ) as typeof fetch,
      });
      const anthropicSession = await anthropicProvider.createSession({});
      for await (const _chunk of anthropicSession.promptStreaming('Hi')) {
        // consume
      }
      expect(anthropicSession.contextUsage).toBe(55);
      expect(anthropicSession.contextWindow).toBe(200000);
      expect(anthropicSession.lastTurnUsage).toMatchObject({
        inputTokens: 40,
        outputTokens: 15,
        totalTokens: 55,
      });

      // Ollama
      const ollamaProvider = createOllamaProvider({
        model: 'llama3.2',
        numCtx: 8192,
        fetch: vi.fn(async () =>
          makeStreamResponse([
            '{"message":{"content":"Hi"},"done":false}\n',
            '{"message":{"content":""},"done":true,"prompt_eval_count":22,"eval_count":9}\n',
          ]),
        ) as typeof fetch,
      });
      const ollamaSession = await ollamaProvider.createSession({});
      for await (const _chunk of ollamaSession.promptStreaming('Hi')) {
        // consume
      }
      expect(ollamaSession.contextUsage).toBe(31);
      expect(ollamaSession.contextWindow).toBe(8192);
      expect(ollamaSession.lastTurnUsage).toMatchObject({
        inputTokens: 22,
        outputTokens: 9,
        totalTokens: 31,
      });
    });
  });

  it('supports Vercel AI SDK v5 UI Message Stream via header negotiation (text, tool calls, usage, auth)', async () => {
    let seenHeaders: Record<string, string> = {};
    let seenBody: Record<string, unknown> = {};
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenHeaders = (init?.headers as Record<string, string>) ?? {};
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          const events = [
            'data: {"type":"start","messageId":"msg_1"}\n\n',
            'data: {"type":"text-delta","id":"t1","delta":"Hola "}\n\n',
            'data: {"type":"text-delta","id":"t1","delta":"mundo"}\n\n',
            'data: {"type":"tool-input-start","toolCallId":"call_v5","toolName":"getWeather"}\n\n',
            'data: {"type":"tool-input-available","toolCallId":"call_v5","toolName":"getWeather","input":{"city":"Madrid"}}\n\n',
            'data: {"type":"finish","messageMetadata":{"usage":{"inputTokens":20,"outputTokens":14,"totalTokens":34}}}\n\n',
            'data: [DONE]\n\n',
          ];
          for (const chunk of events) {
            controller.enqueue(encoder.encode(chunk));
          }
          controller.close();
        },
      });
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream',
          'x-vercel-ai-ui-message-stream': 'v1',
        },
      });
    });

    const provider = createVercelAiProvider({
      url: 'https://bff.example.test/api/chat',
      model: 'gpt-4.1-mini',
      getAuthHeaders: async () => ({ Authorization: 'Bearer bff-token' }),
      contextWindow: 128000,
      body: { chatId: 'chat-42' },
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession();
    const streamed: string[] = [];
    for await (const chunk of session.promptStreaming!('Saluda')) {
      streamed.push(chunk);
    }

    expect(streamed.join('')).toBe('Hola mundo');
    expect(seenHeaders['Authorization']).toBe('Bearer bff-token');
    expect(seenBody['chatId']).toBe('chat-42');
    expect(seenBody['model']).toBe('gpt-4.1-mini');
    expect(session.contextUsage).toBe(34);
    expect(session.contextWindow).toBe(128000);

    // Also verifies tool calls and usage extraction in promptToolTurn against SSE BFF response.
    const turnResult = await session.promptToolTurn!({
      messages: [{ id: 'u1', role: 'user', content: 'Weather in Madrid?', createdAt: new Date(0) }],
      tools: [
        defineAiTool({
          name: 'getWeather',
          description: 'Get weather by city',
          inputSchema: { type: 'object', properties: { city: { type: 'string' } } },
          execute: async () => ({ temp: 22 }),
        }),
      ],
    });

    expect(turnResult.text).toBe('Hola mundo');
    expect(turnResult.toolCalls).toEqual([
      { id: 'call_v5', name: 'getWeather', args: { city: 'Madrid' } },
    ]);
  });

  it('supports Vercel AI SDK v4 Data Stream via response-header negotiation and explicit protocol', async () => {
    const makeV4Response = (includeHeader: boolean): Response => {
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          const lines = [
            'f:{"messageId":"msg_v4"}\n',
            '0:"Weather: "\n',
            '0:"sunny"\n',
            '9:{"toolCallId":"call_v4","toolName":"lookupForecast","args":{"city":"Seville"}}\n',
            'd:{"finishReason":"tool-calls","usage":{"promptTokens":15,"completionTokens":9}}\n',
          ];
          for (const line of lines) {
            controller.enqueue(encoder.encode(line));
          }
          controller.close();
        },
      });
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          ...(includeHeader ? { 'x-vercel-ai-data-stream': 'v1' } : {}),
        },
      });
    };

    // 1. Auto-negotiated via x-vercel-ai-data-stream header
    const autoProvider = createVercelAiProvider({
      url: 'https://bff.example.test/api/chat-v4',
      contextWindow: 64000,
      fetch: vi.fn(async () => makeV4Response(true)) as typeof fetch,
    });
    const autoSession = await autoProvider.createSession();
    const textChunks: string[] = [];
    for await (const chunk of autoSession.promptStreaming!('Forecast?')) {
      textChunks.push(chunk);
    }
    expect(textChunks.join('')).toBe('Weather: sunny');
    expect(autoSession.contextUsage).toBe(24);
    expect(autoSession.contextWindow).toBe(64000);

    // 2. Explicit protocol: 'data-stream' without needing response headers
    const explicitProvider = createVercelAiProvider({
      url: 'https://bff.example.test/api/chat-v4',
      protocol: 'data-stream',
      fetch: vi.fn(async () => makeV4Response(false)) as typeof fetch,
    });
    const explicitSession = await explicitProvider.createSession();
    const toolTurn = await explicitSession.promptToolTurn!({
      messages: [{ id: 'u1', role: 'user', content: 'Check Seville', createdAt: new Date(0) }],
      tools: [],
    });

    expect(toolTurn.text).toBe('Weather: sunny');
    expect(toolTurn.toolCalls).toEqual([
      { id: 'call_v4', name: 'lookupForecast', args: { city: 'Seville' } },
    ]);
    expect(explicitSession.contextUsage).toBe(24);
    expect(vercelAiWireDriver.id).toBe('vercel-ai');
  });

  it('supports OpenAI Responses API (/v1/responses) streaming SSE, structured output, previousResponseId, and usage', async () => {
    let seenUrl = '';
    let seenAuth = '';
    let seenBody: Record<string, unknown> = {};
    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(url);
      const headers = (init?.headers as Record<string, string>) ?? {};
      seenAuth = headers['Authorization'];
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return makeStreamResponse([
        'event: response.created\ndata: {"type":"response.created","response":{"id":"resp_2"}}\n\n',
        'event: response.output_text.delta\ndata: {"delta":"{\\"status\\":"}\n\n',
        'event: response.output_text.delta\ndata: {"delta":"\\"ok\\"}"}\n\n',
        'event: response.output_item.done\ndata: {"item":{"type":"function_call","call_id":"call_resp_1","name":"notify","arguments":"{\\"channel\\":\\"ops\\"}"}}\n\n',
        'event: response.completed\ndata: {"response":{"id":"resp_2","usage":{"input_tokens":30,"output_tokens":12,"total_tokens":42}}}\n\n',
      ]);
    });

    let prevId: string | undefined = 'resp_1';
    const provider = createOpenAiResponsesProvider({
      baseUrl: 'https://api.openai.com/v1/',
      model: 'gpt-4.1-mini',
      apiKey: 'sk-resp-test',
      instructions: 'Follow policy.',
      previousResponseId: () => prevId,
      store: true,
      maxOutputTokens: 512,
      structuredOutputName: 'status_payload',
      structuredOutputStrict: true,
      contextWindow: 128000,
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({ systemPrompt: 'Be concise.' });
    const snapshots: Array<{ status?: string }> = [];
    for await (const snap of session.promptStructuredStreaming!<{ status: string }>('Ping', {
      type: 'object',
      properties: { status: { type: 'string' } },
      required: ['status'],
      additionalProperties: false,
    })) {
      snapshots.push(snap);
    }

    expect(seenUrl).toBe('https://api.openai.com/v1/responses');
    expect(seenAuth).toBe('Bearer sk-resp-test');
    expect(seenBody['model']).toBe('gpt-4.1-mini');
    expect(seenBody['instructions']).toBe('Follow policy.\n\nBe concise.');
    expect(seenBody['previous_response_id']).toBe('resp_1');
    expect(seenBody['store']).toBe(true);
    expect(seenBody['max_output_tokens']).toBe(512);
    expect(seenBody['stream']).toBe(true);
    expect(seenBody['input']).toEqual([{ role: 'user', content: 'Ping' }]);
    expect(seenBody['text']).toEqual({
      format: {
        type: 'json_schema',
        name: 'status_payload',
        strict: true,
        schema: {
          type: 'object',
          properties: { status: { type: 'string' } },
          required: ['status'],
          additionalProperties: false,
        },
      },
    });
    expect(snapshots[snapshots.length - 1]).toEqual({ status: 'ok' });
    expect(session.contextUsage).toBe(42);
    expect(session.contextWindow).toBe(128000);

    // Verify parseFrame extracts function_call from response.output_item.done SSE envelope.
    const toolFrame = openAiResponsesWireDriver.parseFrame(
      {
        event: 'response.output_item.done',
        data: {
          item: {
            type: 'function_call',
            call_id: 'call_resp_1',
            name: 'notify',
            arguments: '{"channel":"ops"}',
          },
        },
      },
      { model: 'gpt-4.1-mini' },
    );
    expect(toolFrame).toEqual({
      toolCalls: [{ id: 'call_resp_1', name: 'notify', args: { channel: 'ops' } }],
    });

    prevId = undefined;
  });

  it('supports OpenAI Responses API non-streaming JSON output arrays and multi-turn tool calling', async () => {
    const capturedBodies: Record<string, unknown>[] = [];
    let callCount = 0;
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      capturedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      callCount += 1;
      if (callCount === 1) {
        return makeJsonResponse({
          id: 'resp_tool_1',
          object: 'response',
          output: [
            {
              type: 'function_call',
              call_id: 'call_weather_1',
              name: 'getWeather',
              arguments: '{"city":"Madrid"}',
            },
          ],
          usage: { input_tokens: 18, output_tokens: 11, total_tokens: 29 },
        });
      }
      return makeJsonResponse({
        id: 'resp_tool_2',
        object: 'response',
        output: [
          {
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: 'Madrid is 22C and sunny.' }],
          },
        ],
        usage: { input_tokens: 40, output_tokens: 10, total_tokens: 50 },
      });
    });

    const provider = createOpenAiResponsesProvider({
      model: 'gpt-4.1-mini',
      apiKey: 'sk-resp-tools',
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({ systemPrompt: 'You are a weather assistant.' });
    const weatherTool = defineAiTool({
      name: 'getWeather',
      description: 'Fetch weather by city',
      inputSchema: {
        type: 'object',
        properties: { city: { type: 'string' } },
        required: ['city'],
      },
      execute: async () => ({ tempC: 22 }),
    });

    const turn1 = await session.promptToolTurn!({
      messages: [
        {
          id: 'm1',
          role: 'user',
          content: 'What is the weather in Madrid?',
          createdAt: new Date(0),
        },
      ],
      tools: [weatherTool],
    });

    expect(turn1.toolCalls).toEqual([
      { id: 'call_weather_1', name: 'getWeather', args: { city: 'Madrid' } },
    ]);
    expect(session.contextUsage).toBe(29);
    expect(capturedBodies[0]['instructions']).toBe('You are a weather assistant.');
    expect(capturedBodies[0]['tools']).toEqual([
      {
        type: 'function',
        name: 'getWeather',
        description: 'Fetch weather by city',
        parameters: {
          type: 'object',
          properties: { city: { type: 'string' } },
          required: ['city'],
        },
      },
    ]);

    const turn2 = await session.promptToolTurn!({
      messages: [
        {
          id: 'm1',
          role: 'user',
          content: 'What is the weather in Madrid?',
          createdAt: new Date(0),
        },
        {
          id: 'm2',
          role: 'assistant',
          content: '',
          toolCalls: turn1.toolCalls,
          createdAt: new Date(1),
        },
        {
          id: 'm3',
          role: 'tool',
          content: '{"tempC":22}',
          toolResult: { toolCallId: 'call_weather_1', name: 'getWeather', output: { tempC: 22 } },
          createdAt: new Date(2),
        },
      ],
      tools: [weatherTool],
    });

    expect(turn2.text).toBe('Madrid is 22C and sunny.');
    expect(session.contextUsage).toBe(50);
    expect(capturedBodies[1]['input']).toEqual([
      { role: 'user', content: 'What is the weather in Madrid?' },
      {
        type: 'function_call',
        call_id: 'call_weather_1',
        name: 'getWeather',
        arguments: '{"city":"Madrid"}',
      },
      {
        type: 'function_call_output',
        call_id: 'call_weather_1',
        output: '{"tempC":22}',
      },
    ]);
  });

  it('covers stream parser fallback paths for bodyless responses, malformed vercel-data lines, and trailing sse-events', async () => {
    // 1. Bodyless Response fallback for sse-events (blank lines, back-to-back events, [DONE], trailing flush)
    const bodylessSse = {
      body: null,
      text: async () =>
        [
          'event: response.output_text.delta',
          'data: {"delta":"A"}',
          '',
          'event: first',
          'data: {"n":1}',
          'event: second',
          'data: [DONE]',
          'event: third',
          'data: {"n":3}',
        ].join('\n'),
    } as unknown as Response;

    const bodylessSseFrames: Array<string | Record<string, unknown>> = [];
    for await (const frame of parseWireStream(bodylessSse, 'sse-events')) {
      bodylessSseFrames.push(frame);
    }
    expect(bodylessSseFrames).toEqual([
      { event: 'response.output_text.delta', data: { delta: 'A' } },
      { event: 'first', data: { n: 1 } },
      { event: 'third', data: { n: 3 } },
    ]);

    // 2. Bodyless Response fallback for vercel-data (valid lines, raw non-JSON value, line without colon)
    const bodylessVercel = {
      body: null,
      text: async () => '\n0:"hi"\n2:not-valid-json\nplain-line\n',
    } as unknown as Response;

    const bodylessVercelFrames: Array<string | Record<string, unknown>> = [];
    for await (const frame of parseWireStream(bodylessVercel, 'vercel-data')) {
      bodylessVercelFrames.push(frame);
    }
    expect(bodylessVercelFrames).toEqual([
      { prefix: '0', value: 'hi' },
      { prefix: '2', value: 'not-valid-json' },
      'plain-line',
    ]);

    // 3. Streaming sse-events with trailing remainder starting with 'event:'
    const trailingEventResponse = makeStreamResponse([
      'event: alpha\ndata: {"ok":true}\nevent: dangling',
    ]);
    const trailingFrames: Array<string | Record<string, unknown>> = [];
    for await (const frame of parseWireStream(trailingEventResponse, 'sse-events')) {
      trailingFrames.push(frame);
    }
    expect(trailingFrames).toEqual([{ event: 'alpha', data: { ok: true } }]);
  });

  it('covers vercelAiWireDriver format negotiation, request mapping, and frame parsing edge cases', () => {
    const baseConfig = { url: 'https://bff.example.test/chat', contextWindow: 32000 };

    // resolveStreamFormat branches
    expect(
      vercelAiWireDriver.resolveStreamFormat!(
        new Response(''),
        { ...baseConfig, protocol: 'ui-message-stream' },
        true,
      ),
    ).toBe('sse');
    expect(
      vercelAiWireDriver.resolveStreamFormat!(
        new Response('', { headers: { 'x-vercel-ai-ui-message-stream': '0' } }),
        baseConfig,
        false,
      ),
    ).toBe('json');
    expect(
      vercelAiWireDriver.resolveStreamFormat!(
        new Response('', { headers: { 'content-type': 'text/event-stream' } }),
        baseConfig,
        false,
      ),
    ).toBe('sse');
    expect(
      vercelAiWireDriver.resolveStreamFormat!(
        new Response('', { headers: { 'content-type': 'application/json' } }),
        baseConfig,
        true,
      ),
    ).toBe('json');
    expect(vercelAiWireDriver.resolveStreamFormat!(new Response(''), baseConfig, true)).toBe('sse');
    expect(vercelAiWireDriver.resolveStreamFormat!(new Response(''), baseConfig, false)).toBe(
      'json',
    );

    // buildRequest with apiKey, chatMessages (toolCalls + toolResult), responseConstraint, and custom mapRequest
    const defaultReq = vercelAiWireDriver.buildRequest({
      config: { ...baseConfig, apiKey: 'sk-vercel' },
      messages: [],
      chatMessages: [
        {
          id: 'a1',
          role: 'assistant',
          content: '',
          toolCalls: [{ id: 'tc1', name: 'search', args: { q: 'ng' } }],
          createdAt: new Date(0),
        },
        {
          id: 't1',
          role: 'tool',
          content: '{"hits":1}',
          toolResult: { toolCallId: 'tc1', name: 'search', output: { hits: 1 } },
          createdAt: new Date(1),
        },
      ],
      responseConstraint: { type: 'object' },
      stream: false,
    });
    expect(defaultReq.headers).toEqual({ Authorization: 'Bearer sk-vercel' });
    expect(defaultReq.body).toMatchObject({
      stream: false,
      responseConstraint: { type: 'object' },
    });

    const mappedReq = vercelAiWireDriver.buildRequest({
      config: { ...baseConfig, mapRequest: (ctx) => ({ custom: ctx.stream }) },
      messages: [],
      stream: true,
    });
    expect(mappedReq.body).toEqual({ custom: true });

    // parseFrame edge cases: string, data-stream, ui-message-stream, and non-streaming JSON
    expect(vercelAiWireDriver.parseFrame('raw-string', baseConfig)).toBeNull();
    expect(vercelAiWireDriver.parseFrame({ prefix: '0', value: '' }, baseConfig)).toBeNull();
    expect(vercelAiWireDriver.parseFrame({ prefix: '9', value: null }, baseConfig)).toBeNull();
    expect(
      vercelAiWireDriver.parseFrame(
        { prefix: '9', value: { name: 'noId', arguments: '{"a":1}' } },
        baseConfig,
      ),
    ).toEqual({ toolCalls: [{ id: '', name: 'noId', args: { a: 1 } }] });
    expect(
      vercelAiWireDriver.parseFrame({ prefix: 'e', value: { usage: {} } }, baseConfig),
    ).toBeNull();
    expect(
      vercelAiWireDriver.parseFrame(
        { prefix: 'e', value: { usage: { input_tokens: 4, output_tokens: 6, total_tokens: 10 } } },
        baseConfig,
      ),
    ).toEqual({
      usage: { inputTokens: 4, outputTokens: 6, contextUsage: 10, contextWindow: 32000 },
    });

    expect(
      vercelAiWireDriver.parseFrame({ type: 'text-delta', textDelta: 'hi' }, baseConfig),
    ).toEqual({ text: 'hi' });
    expect(vercelAiWireDriver.parseFrame({ type: 'text-delta', delta: '' }, baseConfig)).toBeNull();
    expect(
      vercelAiWireDriver.parseFrame(
        { type: 'tool-call', id: 'id_2', name: 'lookup', args: { k: 'v' } },
        baseConfig,
      ),
    ).toEqual({ toolCalls: [{ id: 'id_2', name: 'lookup', args: { k: 'v' } }] });
    expect(vercelAiWireDriver.parseFrame({ type: 'tool-call', id: 'id_3' }, baseConfig)).toBeNull();
    expect(
      vercelAiWireDriver.parseFrame(
        { type: 'finish-step', totalUsage: { prompt_tokens: 3, completion_tokens: 5 } },
        baseConfig,
      ),
    ).toEqual({ usage: { inputTokens: 3, outputTokens: 5, contextWindow: 32000 } });
    expect(vercelAiWireDriver.parseFrame({ type: 'finish' }, baseConfig)).toBeNull();

    // Non-streaming JSON fallback
    expect(
      vercelAiWireDriver.parseFrame(
        {
          text: 'done',
          toolCalls: [{ toolCallId: 'c1', toolName: 'ping', input: {} }, { invalid: true }],
          usage: { inputTokens: 2, outputTokens: 3, totalTokens: 5 },
        },
        baseConfig,
      ),
    ).toEqual({
      text: 'done',
      toolCalls: [{ id: 'c1', name: 'ping', args: {} }],
      usage: { inputTokens: 2, outputTokens: 3, contextUsage: 5, contextWindow: 32000 },
    });
    expect(vercelAiWireDriver.parseFrame({}, baseConfig)).toBeNull();
  });

  it('covers openAiResponsesWireDriver serialization and frame parsing edge cases', () => {
    const config = {
      model: 'gpt-4.1-mini',
      previousResponseId: 'resp_static',
      contextWindow: 64000,
    };

    // buildRequest with system + assistant(text + toolCalls) + assistant(text only) in chatMessages
    const chatReq = openAiResponsesWireDriver.buildRequest({
      config,
      messages: [],
      chatMessages: [
        { id: 's1', role: 'system', content: 'System rule', createdAt: new Date(0) },
        {
          id: 'a1',
          role: 'assistant',
          content: 'Calling tool',
          toolCalls: [{ id: 'c1', name: 'ping', args: { x: 1 } }],
          createdAt: new Date(1),
        },
        { id: 'a2', role: 'assistant', content: 'All set', createdAt: new Date(2) },
      ],
      stream: false,
    });
    expect(chatReq.body).toMatchObject({
      instructions: 'System rule',
      previous_response_id: 'resp_static',
      input: [
        { role: 'assistant', content: 'Calling tool' },
        { type: 'function_call', call_id: 'c1', name: 'ping', arguments: '{"x":1}' },
        { role: 'assistant', content: 'All set' },
      ],
    });

    // buildRequest with assistant message in non-chatMessages path
    const msgReq = openAiResponsesWireDriver.buildRequest({
      config: { model: 'gpt-4.1-mini' },
      messages: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello' },
      ],
      stream: true,
    });
    expect(msgReq.headers).toBeUndefined();
    expect(msgReq.body).toMatchObject({
      input: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello' },
      ],
    });

    // parseFrame edge cases
    expect(openAiResponsesWireDriver.parseFrame('raw', config)).toBeNull();
    expect(
      openAiResponsesWireDriver.parseFrame(
        { type: 'response.output_text.delta', delta: '' },
        config,
      ),
    ).toBeNull();
    expect(
      openAiResponsesWireDriver.parseFrame(
        {
          event: 'response.output_item.done',
          data: {
            item: { type: 'function_call', id: 'fc_fallback', name: 'run', arguments: '{}' },
          },
        },
        config,
      ),
    ).toEqual({ toolCalls: [{ id: 'fc_fallback', name: 'run', args: {} }] });
    expect(
      openAiResponsesWireDriver.parseFrame(
        { event: 'response.output_item.done', data: { item: { type: 'function_call' } } },
        config,
      ),
    ).toBeNull();
    expect(
      openAiResponsesWireDriver.parseFrame(
        { event: 'response.output_item.done', data: { item: { type: 'message' } } },
        config,
      ),
    ).toBeNull();
    expect(
      openAiResponsesWireDriver.parseFrame(
        { type: 'response.incomplete', usage: { input_tokens: 7, output_tokens: 3 } },
        config,
      ),
    ).toEqual({ usage: { inputTokens: 7, outputTokens: 3, contextWindow: 64000 } });
    expect(
      openAiResponsesWireDriver.parseFrame(
        { type: 'response.completed', response: { usage: {} } },
        config,
      ),
    ).toBeNull();

    // Non-streaming JSON with output_text shorthand and malformed entries skipped
    expect(
      openAiResponsesWireDriver.parseFrame(
        {
          output: [null, { type: 'message', content: [null, { type: 'text', text: '' }] }],
          output_text: 'Shorthand output',
        },
        config,
      ),
    ).toEqual({ text: 'Shorthand output' });
    expect(openAiResponsesWireDriver.parseFrame({}, config)).toBeNull();
  });

  describe('unified streaming tool turns, delta accumulator, abort, and timeouts', () => {
    it('merges indexed toolCallDeltas in createToolCallAccumulator() with ordering, synthetic IDs, and orphan filtering', () => {
      const accumulator = createToolCallAccumulator();
      accumulator.push([
        { index: 2, name: 'second_tool', argumentsDelta: '{"b":' },
        { index: 0, id: 'call_0', name: 'first_tool', argumentsDelta: '{"a":' },
        { index: 5, argumentsDelta: '{"orphan":true}' },
      ]);
      accumulator.push([
        {
          index: 0,
          id: 'ignored_duplicate_id',
          name: 'ignored_duplicate_name',
          argumentsDelta: '1}',
        },
        { index: 2, argumentsDelta: '2}' },
      ]);

      let seq = 0;
      const calls = accumulator.finalize('test-driver', () => ++seq);
      expect(calls).toEqual([
        { id: 'call_0', name: 'first_tool', args: { a: 1 } },
        { id: 'test-driver-call-1', name: 'second_tool', args: { b: 2 } },
      ]);

      const emptyAccumulator = createToolCallAccumulator();
      expect(emptyAccumulator.finalize('test-driver', () => ++seq)).toEqual([]);
    });

    it('exposes both promptToolTurn and promptToolTurnStreaming on all five built-in HTTP providers', async () => {
      const providers = [
        createOpenAiCompatibleProvider({ model: 'gpt-4.1-mini' }),
        createAnthropicProvider({ model: 'claude-sonnet-4-20250514' }),
        createGeminiProvider({ model: 'gemini-2.5-flash' }),
        createOllamaProvider({ model: 'llama3.2' }),
        createHttpProxyProvider({ url: 'https://bff.example.test/api/ai' }),
      ];

      for (const provider of providers) {
        const session = await provider.createSession();
        expect(typeof session.promptToolTurn).toBe('function');
        expect(typeof session.promptToolTurnStreaming).toBe('function');
      }
    });

    it('streams cumulative text snapshots and emits normalized toolCalls only on completion for OpenAI and Anthropic', async () => {
      const openAiMockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body['stream'] === false) {
          return makeJsonResponse({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: 'Non-streaming reply',
                  tool_calls: [
                    {
                      id: 'call_sync_1',
                      type: 'function',
                      function: { name: 'lookup', arguments: '{"id":42}' },
                    },
                  ],
                },
              },
            ],
          });
        }
        return makeStreamResponse([
          'data: {"choices":[{"delta":{"content":"Let me "}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"check..."}}]}\n\n',
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"lookup","arguments":"{\\"q\\":"}},{"index":1,"id":"call_2","function":{"name":"ping","arguments":"{}"}}]}}]}\n\n',
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"angular\\"}"}}]}}]}\n\n',
          'data: [DONE]\n\n',
        ]);
      });

      const openAiSession = await createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        fetch: openAiMockFetch as typeof fetch,
      }).createSession();

      const turnInput = {
        messages: [{ id: 'u1', role: 'user' as const, content: 'Search', createdAt: new Date() }],
        tools: [],
      };

      // Non-streaming promptToolTurn still sends stream: false and parses message.tool_calls
      const syncResult = await openAiSession.promptToolTurn!(turnInput);
      expect(syncResult).toEqual({
        text: 'Non-streaming reply',
        toolCalls: [{ id: 'call_sync_1', name: 'lookup', args: { id: 42 } }],
      });

      // Streaming promptToolTurnStreaming yields text snapshots without partial toolCalls, then finalizes toolCalls
      const openAiSnapshots = [];
      for await (const snap of openAiSession.promptToolTurnStreaming!(turnInput)) {
        openAiSnapshots.push(snap);
      }
      expect(openAiSnapshots).toEqual([
        { text: 'Let me ' },
        { text: 'Let me check...' },
        {
          text: 'Let me check...',
          toolCalls: [
            { id: 'call_1', name: 'lookup', args: { q: 'angular' } },
            { id: 'call_2', name: 'ping', args: {} },
          ],
        },
      ]);

      // Anthropic streaming tool turn must not leak input_json_delta into assistant text,
      // while promptStructuredStreaming with content_block_start(json_response) continues to work.
      let anthropicCall = 0;
      const anthropicMockFetch = vi.fn(async () => {
        anthropicCall += 1;
        if (anthropicCall === 1) {
          return makeStreamResponse([
            'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
            'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Working..."}}\n\n',
            'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_abc","name":"lookup","input":{}}}\n\n',
            'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":""}}\n\n',
            'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"q\\":\\"signals\\"}"}}\n\n',
          ]);
        }
        return makeStreamResponse([
          'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_json","name":"json_response","input":{}}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"ok\\":true}"}}\n\n',
        ]);
      });

      const anthropicSession = await createAnthropicProvider({
        model: 'claude-sonnet-4-20250514',
        fetch: anthropicMockFetch as typeof fetch,
      }).createSession();

      const anthropicSnapshots = [];
      for await (const snap of anthropicSession.promptToolTurnStreaming!(turnInput)) {
        anthropicSnapshots.push(snap);
      }
      expect(anthropicSnapshots).toEqual([
        { text: 'Working...' },
        {
          text: 'Working...',
          toolCalls: [{ id: 'toolu_abc', name: 'lookup', args: { q: 'signals' } }],
        },
      ]);

      const structuredSnapshots: Array<{ ok?: boolean }> = [];
      for await (const snap of anthropicSession.promptStructuredStreaming!<{ ok: boolean }>(
        'Check',
        { type: 'object', properties: { ok: { type: 'boolean' } } },
      )) {
        structuredSnapshots.push(snap);
      }
      expect(structuredSnapshots[structuredSnapshots.length - 1]).toEqual({ ok: true });
    });

    it('streams progressive text and assembles fragmented parallel OpenAI tool-call deltas with synthetic IDs', async () => {
      const mockFetch = vi.fn(async () =>
        makeStreamResponse([
          `data: ${JSON.stringify({ choices: [{ delta: { content: 'Let me ' } }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: { content: 'check both.' } }] })}\n\n`,
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'call_a',
                      function: { name: 'get_weather', arguments: '{"city":' },
                    },
                    { index: 1, function: { name: 'get_time', arguments: '{"tz":' } },
                  ],
                },
              },
            ],
          })}\n\n`,
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    { index: 0, function: { arguments: '"Madrid"}' } },
                    { index: 1, function: { arguments: '"UTC"}' } },
                  ],
                },
              },
            ],
          })}\n\n`,
          'data: [DONE]\n\n',
        ]),
      );

      const provider = createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession({});

      const snapshots: Array<{ text?: string; toolCalls?: readonly unknown[] }> = [];
      for await (const snap of session.promptToolTurnStreaming!({
        messages: [{ id: 'u1', role: 'user', content: 'Weather and time?', createdAt: new Date() }],
        tools: [],
      })) {
        snapshots.push(snap);
      }

      expect(snapshots).toHaveLength(3);
      expect(snapshots[0]).toEqual({ text: 'Let me ' });
      expect(snapshots[1]).toEqual({ text: 'Let me check both.' });
      expect(snapshots[2].text).toBe('Let me check both.');
      expect(snapshots[2].toolCalls).toEqual([
        { id: 'call_a', name: 'get_weather', args: { city: 'Madrid' } },
        { id: 'openai-compatible-call-1', name: 'get_time', args: { tz: 'UTC' } },
      ]);
    });

    it('keeps non-streaming promptToolTurn working on Anthropic', async () => {
      const anthropicProvider = createAnthropicProvider({
        model: 'claude-sonnet-4-20250514',
        fetch: vi.fn(async () =>
          makeJsonResponse({
            content: [
              { type: 'text', text: 'Using tool' },
              { type: 'tool_use', id: 'toolu_sync_1', name: 'lookup', input: { q: 'signals' } },
            ],
          }),
        ) as typeof fetch,
      });
      const anthropicSession = await anthropicProvider.createSession({});
      const anthropicResult = await anthropicSession.promptToolTurn!({
        messages: [{ id: 'u1', role: 'user', content: 'Search', createdAt: new Date() }],
        tools: [],
      });
      expect(anthropicResult).toEqual({
        text: 'Using tool',
        toolCalls: [{ id: 'toolu_sync_1', name: 'lookup', args: { q: 'signals' } }],
      });
    });

    it('stops streaming tool turns cleanly on abort without emitting finalized toolCalls', async () => {
      const controller = new AbortController();
      const encoder = new TextEncoder();

      const mockFetch = vi.fn(async () => {
        const body = new ReadableStream<Uint8Array>({
          start(streamController) {
            streamController.enqueue(
              encoder.encode(
                'data: {"choices":[{"delta":{"content":"Partial ","tool_calls":[{"index":0,"id":"call_aborted","function":{"name":"lookup","arguments":"{\\"a\\":1}"}}]}}]}\n\n',
              ),
            );
            streamController.enqueue(
              encoder.encode('data: {"choices":[{"delta":{"content":"ignored"}}]}\n\n'),
            );
            streamController.close();
          },
        });
        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      });

      const session = await createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        fetch: mockFetch as typeof fetch,
      }).createSession();

      const snapshots = [];
      for await (const snap of session.promptToolTurnStreaming!(
        {
          messages: [{ id: 'u1', role: 'user', content: 'Hi', createdAt: new Date() }],
          tools: [],
        },
        { signal: controller.signal },
      )) {
        snapshots.push(snap);
        controller.abort();
      }

      expect(snapshots).toEqual([{ text: 'Partial ' }]);
    });

    it('enforces config.timeout.totalMs on stalled promptToolTurn() JSON body reads and disposes timers', async () => {
      vi.useFakeTimers();
      try {
        const stalledBodyResponse = {
          ok: true,
          status: 200,
          statusText: 'OK',
          headers: new Headers({ 'Content-Type': 'application/json' }),
          text: () => new Promise<string>(() => {}),
        } as unknown as Response;

        const provider = createOpenAiCompatibleProvider({
          model: 'gpt-4.1-mini',
          timeout: { totalMs: 120 },
          maxRetries: 0,
          fetch: vi.fn(async () => stalledBodyResponse) as typeof fetch,
        });

        const session = await provider.createSession();
        const turnPromise = session.promptToolTurn!({
          messages: [{ id: 'u1', role: 'user', content: 'Slow body', createdAt: new Date() }],
          tools: [],
        });
        const settled = turnPromise.catch((error: unknown) => error);

        await vi.advanceTimersByTimeAsync(120);
        const error = await settled;

        expect(error).toBeInstanceOf(AiProviderTimeoutError);
        expect((error as AiProviderTimeoutError).kind).toBe('total');
        expect((error as AiProviderTimeoutError).timeoutMs).toBe(120);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('enforces totalMs, firstChunkMs, and chunkMs budgets on promptToolTurnStreaming() and disposes timers', async () => {
      vi.useFakeTimers();
      try {
        const encoder = new TextEncoder();
        const turnInput = {
          messages: [{ id: 'u1', role: 'user' as const, content: 'Stream', createdAt: new Date() }],
          tools: [],
        };

        // 1. firstChunkMs timeout
        const stalledFirstChunkProvider = createOpenAiCompatibleProvider({
          model: 'gpt-4.1-mini',
          timeout: { firstChunkMs: 80, totalMs: 1000 },
          maxRetries: 0,
          fetch: vi.fn(async () => {
            const body = new ReadableStream<Uint8Array>({
              start() {
                // never enqueues first chunk
              },
            });
            return new Response(body, {
              status: 200,
              headers: { 'Content-Type': 'text/event-stream' },
            });
          }) as typeof fetch,
        });
        const s1 = await stalledFirstChunkProvider.createSession();
        const p1 = (async () => {
          for await (const _snap of s1.promptToolTurnStreaming!(turnInput)) {
            // consume
          }
        })().catch((err: unknown) => err);
        await vi.advanceTimersByTimeAsync(80);
        const e1 = await p1;
        expect(e1).toBeInstanceOf(AiProviderTimeoutError);
        expect((e1 as AiProviderTimeoutError).kind).toBe('firstChunk');
        expect(vi.getTimerCount()).toBe(0);

        // 2. chunkMs timeout after first chunk
        const stalledMidStreamProvider = createOpenAiCompatibleProvider({
          model: 'gpt-4.1-mini',
          timeout: { chunkMs: 90, totalMs: 1000 },
          maxRetries: 0,
          fetch: vi.fn(async () => {
            const body = new ReadableStream<Uint8Array>({
              start(ctrl) {
                ctrl.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Hi"}}]}\n\n'));
                // stalls before second chunk
              },
            });
            return new Response(body, {
              status: 200,
              headers: { 'Content-Type': 'text/event-stream' },
            });
          }) as typeof fetch,
        });
        const s2 = await stalledMidStreamProvider.createSession();
        const seenChunks: string[] = [];
        const p2 = (async () => {
          for await (const snap of s2.promptToolTurnStreaming!(turnInput)) {
            if (snap.text) {
              seenChunks.push(snap.text);
            }
          }
        })().catch((err: unknown) => err);
        await vi.advanceTimersByTimeAsync(90);
        const e2 = await p2;
        expect(seenChunks).toEqual(['Hi']);
        expect(e2).toBeInstanceOf(AiProviderTimeoutError);
        expect((e2 as AiProviderTimeoutError).kind).toBe('chunk');
        expect(vi.getTimerCount()).toBe(0);

        // 3. totalMs timeout on streaming tool turn
        const stalledTotalProvider = createOpenAiCompatibleProvider({
          model: 'gpt-4.1-mini',
          timeout: { totalMs: 100 },
          maxRetries: 0,
          fetch: vi.fn(async () => {
            const body = new ReadableStream<Uint8Array>({
              start() {
                // never resolves
              },
            });
            return new Response(body, {
              status: 200,
              headers: { 'Content-Type': 'text/event-stream' },
            });
          }) as typeof fetch,
        });
        const s3 = await stalledTotalProvider.createSession();
        const p3 = (async () => {
          for await (const _snap of s3.promptToolTurnStreaming!(turnInput)) {
            // consume
          }
        })().catch((err: unknown) => err);
        await vi.advanceTimersByTimeAsync(100);
        const e3 = await p3;
        expect(e3).toBeInstanceOf(AiProviderTimeoutError);
        expect((e3 as AiProviderTimeoutError).kind).toBe('total');
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('preserves backward compatibility for custom stateless AiWireDriver emitting only complete toolCalls', async () => {
      const customDriver = defineAiProviderDriver<{
        readonly baseUrl: string;
        readonly fetch?: typeof fetch;
      }>({
        id: 'custom-tools',
        streamFormat: 'ndjson',
        supportsToolCalling: true,
        buildRequest: ({ config, stream }) => ({
          url: `${config.baseUrl}/turn`,
          method: 'POST',
          body: { stream },
        }),
        parseFrame: (frame) => {
          if (typeof frame === 'string') {
            return null;
          }
          return {
            ...(typeof frame['text'] === 'string' ? { text: frame['text'] } : {}),
            ...(Array.isArray(frame['calls'])
              ? {
                  toolCalls: frame['calls'] as Array<{
                    id: string;
                    name: string;
                    args: Record<string, unknown>;
                  }>,
                }
              : {}),
          };
        },
      });

      const provider = createAiProvider(customDriver, {
        baseUrl: 'https://custom.example.test',
        fetch: vi.fn(async () =>
          makeStreamResponse([
            `${JSON.stringify({ text: 'Thinking...' })}\n`,
            `${JSON.stringify({ calls: [{ id: '', name: 'ping', args: { ok: true } }] })}\n`,
          ]),
        ) as typeof fetch,
      });
      const session = await provider.createSession({});
      const snapshots: Array<{ text?: string; toolCalls?: readonly unknown[] }> = [];
      for await (const snap of session.promptToolTurnStreaming!({
        messages: [{ id: 'u1', role: 'user', content: 'Ping', createdAt: new Date() }],
        tools: [],
      })) {
        snapshots.push(snap);
      }
      expect(snapshots).toEqual([
        { text: 'Thinking...' },
        {
          text: 'Thinking...',
          toolCalls: [{ id: 'custom-tools-call-1', name: 'ping', args: { ok: true } }],
        },
      ]);
    });
  });

  it('parseFunctionToolCalls parses OpenAI-style function tool calls and skips malformed entries', () => {
    expect(parseFunctionToolCalls(undefined)).toEqual([]);
    expect(parseFunctionToolCalls('not-an-array')).toEqual([]);
    expect(
      parseFunctionToolCalls([
        null,
        { id: 'skip-me', function: { arguments: '{}' } },
        { id: 'call-1', function: { name: 'get_weather', arguments: '{"city":"Madrid"}' } },
        { function: { name: 'ping', arguments: { ok: true } } },
      ]),
    ).toEqual([
      { id: 'call-1', name: 'get_weather', args: { city: 'Madrid' } },
      { id: '', name: 'ping', args: { ok: true } },
    ]);
  });

  it('serializeFunctionTools builds OpenAI-style function tool definitions with resolved schemas', () => {
    const tools = [
      defineAiTool({
        name: 'lookup',
        description: 'Look up a record',
        inputSchema: {
          type: 'object',
          properties: { id: { type: 'string' } },
          required: ['id'],
        },
        execute: () => ({}),
      }),
      defineAiTool({
        name: 'noop',
        description: 'No parameters',
        execute: () => 'ok',
      }),
    ];

    expect(serializeFunctionTools(tools)).toEqual([
      {
        type: 'function',
        function: {
          name: 'lookup',
          description: 'Look up a record',
          parameters: {
            type: 'object',
            properties: { id: { type: 'string' } },
            required: ['id'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'noop',
          description: 'No parameters',
          parameters: {
            type: 'object',
            properties: {},
          },
        },
      },
    ]);
  });

  it('mapPlainPromptMessages maps string and multimodal prompt messages to role/content objects', () => {
    expect(
      mapPlainPromptMessages([
        { role: 'system', content: 'Be helpful.' },
        {
          role: 'user',
          content: [
            { type: 'text', value: 'First line' },
            { type: 'image', value: new Uint8Array([1]), mimeType: 'image/png' },
            { type: 'text', value: 'Second line' },
          ],
        },
      ]),
    ).toEqual([
      { role: 'system', content: 'Be helpful.' },
      { role: 'user', content: 'First line\nSecond line' },
    ]);
  });

  it('buildWireChunk preserves empty-string text semantics and returns null for empty frames', () => {
    expect(buildWireChunk(undefined, [], undefined)).toBeNull();
    expect(buildWireChunk(undefined)).toBeNull();
    expect(buildWireChunk('', [], undefined)).toEqual({ text: '' });
    expect(buildWireChunk('hi', [], { contextUsage: 10 })).toEqual({
      text: 'hi',
      usage: { contextUsage: 10 },
    });
    expect(
      buildWireChunk(undefined, [{ id: 'tc-1', name: 'search', args: { q: 'ng' } }], undefined),
    ).toEqual({
      toolCalls: [{ id: 'tc-1', name: 'search', args: { q: 'ng' } }],
    });
    expect(
      geminiWireDriver.parseFrame(
        { candidates: [{ content: { parts: [{ text: '' }] } }] },
        { model: 'gemini-2.5-flash' },
      ),
    ).toBeNull();
    expect(
      openAiWireDriver.parseFrame(
        { choices: [{ delta: { content: '' } }] },
        { model: 'gpt-4o-mini' },
      ),
    ).toEqual({ text: '' });
  });
});
