import { ReadableStream } from 'node:stream/web';
import { describe, expect, it, vi } from 'vitest';
import {
  AiProviderHttpError,
  createAiProvider,
  createAnthropicProvider,
  createGeminiProvider,
  createHttpProxyProvider,
  createOllamaProvider,
  createOpenAiCompatibleProvider,
  defineAiProviderDriver,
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
});
