import { ReadableStream } from 'node:stream/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AiProviderHttpError,
  AiProviderTimeoutError,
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
});
