import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { injectAiAgent, provideAi, withFallbackProvider } from '@angular-helpers/ai';
import {
  AiProviderUnsupportedModalityError,
  createOllamaProvider,
  ollamaWireDriver,
} from '../index';
import {
  createWeatherTool,
  makeJsonResponse,
  makeStreamResponse,
  pngBase64,
  pngBytes,
  resolvedAnswerJsonSchema,
  standardAnswerSchema,
  wavBytes,
} from '../providers.test-utils';

describe('ollamaWireDriver', () => {
  afterEach(() => {
    vi.useRealTimers();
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

  it('covers Ollama edge branches (string/empty frames, contextWindow fallback, checkAvailability variants)', async () => {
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

  it('normalizes Standard Schema format, merged sampling options, and images for Ollama', async () => {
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
      standardAnswerSchema,
    );

    expect(result).toEqual({ answer: 'llama' });
    expect(bodies[0]['options']).toEqual({
      num_ctx: 8192,
      temperature: 0.2,
      top_p: 0.3,
      top_k: 3,
    });
    expect(bodies[0]['format']).toEqual(resolvedAnswerJsonSchema);
    expect(bodies[0]['messages']).toEqual([
      {
        role: 'user',
        content: 'What is this?',
        images: [pngBase64],
      },
    ]);
  });

  it('parses Ollama message.thinking and citations into wire chunks', () => {
    expect(
      ollamaWireDriver.parseFrame(
        {
          message: {
            role: 'assistant',
            thinking: 'Reasoning locally... ',
            content: 'Local answer.',
            citations: [{ title: 'Local KB', url: 'https://kb.local/doc' }],
          },
        },
        { model: 'qwen3' },
      ),
    ).toEqual({
      text: 'Local answer.',
      reasoning: 'Reasoning locally... ',
      citations: [{ title: 'Local KB', url: 'https://kb.local/doc' }],
    });
  });
});
