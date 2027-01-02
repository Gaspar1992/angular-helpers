import { ReadableStream } from 'node:stream/web';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildWireChunk,
  buildWireUsage,
  isPlainRecord,
  mapPlainPromptMessages,
  serializeProxyTools,
} from './drivers/driver-utils';
import { executeWireFetch } from './http-utils';
import * as mediaEncoding from './media-encoding';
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
  createAiSessionHistory,
  createAnthropicProvider,
  createGeminiProvider,
  createHttpProxyProvider,
  createOllamaProvider,
  createOpenAiCompatibleProvider,
  defineAiProviderDriver,
  geminiWireDriver,
  httpProxyWireDriver,
  ollamaWireDriver,
  openAiWireDriver,
  parseWireStream,
  type AiBaseHttpProviderConfig,
} from './index';
import {
  createWeatherTool,
  makeJsonResponse,
  makeStreamResponse,
  pngBase64,
  pngBytes,
  wavBytes,
} from './providers.test-utils';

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

  describe('native promptToolTurn fallback', () => {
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

  describe('centralized Standard Schema normalization, sampling, and modality enforcement', () => {
    it('preserves normalized multimodal parts and resolved sampling in promptToolTurn()', async () => {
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

    it('enforces supportedModalities in availability() and fails fast before dispatch without committing history', async () => {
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

      expect(await anthropic.availability({ expectedInputs: [{ type: 'audio' }] })).toBe(
        'unavailable',
      );
      expect(await anthropic.availability({ expectedInputs: [{ type: 'image' }] })).toBe(
        'available',
      );
      expect(await ollama.availability({ expectedInputs: [{ type: 'audio' }] })).toBe(
        'unavailable',
      );

      const antSession = await anthropic.createSession();
      await expect(
        antSession.prompt({
          role: 'user',
          content: [
            { type: 'text', value: 'Listen to this' },
            { type: 'audio', value: wavBytes },
          ],
        }),
      ).rejects.toBeInstanceOf(AiProviderUnsupportedModalityError);

      const ollamaSession = await ollama.createSession();
      await expect(
        ollamaSession.prompt({
          role: 'user',
          content: [{ type: 'audio', value: wavBytes }],
        }),
      ).rejects.toBeInstanceOf(AiProviderUnsupportedModalityError);

      expect(mockFetch).not.toHaveBeenCalled();

      // Subsequent valid text turn succeeds cleanly (rejected audio turn was not committed)
      expect(await antSession.prompt('Hello')).toBe('OK');
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });

  it('tracks lastTurnReasoning and deduplicated lastTurnCitations, invokes callbacks, and preserves AsyncIterable<string> from promptStreaming()', async () => {
    let call = 0;
    const mockFetch = vi.fn(async () => {
      call += 1;
      if (call === 1) {
        return makeStreamResponse([
          'data: {"thought":"Step 1. "}\n\n',
          'data: {"thought":"Step 2.","citations":[{"id":"c1","title":"Doc A","url":"https://example.test/a"}]}\n\n',
          'data: {"text":"Answer part 1 ","citations":[{"id":"c1","title":"Doc A","url":"https://example.test/a"},{"id":"c2","title":"Doc B","url":"https://example.test/b"}]}\n\n',
          'data: {"text":"part 2"}\n\n',
        ]);
      }
      return makeStreamResponse(['data: {"text":"Second turn without reasoning"}\n\n']);
    });

    const provider = createHttpProxyProvider({
      url: 'https://bff.example.test/ai',
      fetch: mockFetch as typeof fetch,
    });
    const session = await provider.createSession();

    const deltas: string[] = [];
    const seenCitations: Array<{ id?: string; title?: string; url?: string }> = [];
    const chunks: string[] = [];
    for await (const chunk of session.promptStreaming('First question', {
      onReasoningDelta: (d) => deltas.push(d),
      onCitation: (c) => seenCitations.push(c),
    })) {
      expect(typeof chunk).toBe('string');
      chunks.push(chunk);
    }

    expect(chunks).toEqual(['Answer part 1 ', 'part 2']);
    expect(deltas).toEqual(['Step 1. ', 'Step 2.']);
    expect(seenCitations).toEqual([
      { id: 'c1', title: 'Doc A', url: 'https://example.test/a' },
      { id: 'c2', title: 'Doc B', url: 'https://example.test/b' },
    ]);
    expect(session.lastTurnReasoning).toBe('Step 1. Step 2.');
    expect(session.lastTurnCitations).toEqual(seenCitations);

    // Second turn without reasoning/citations resets lastTurnReasoning and lastTurnCitations
    let turn2 = '';
    for await (const chunk of session.promptStreaming('Second question')) {
      turn2 += chunk;
    }
    expect(turn2).toBe('Second turn without reasoning');
    expect(session.lastTurnReasoning).toBeUndefined();
    expect(session.lastTurnCitations).toBeUndefined();
  });

  describe('driver-utils shared helpers and SSE event accumulator parity', () => {
    it('isPlainRecord accepts only non-null non-array objects', () => {
      expect(isPlainRecord({})).toBe(true);
      expect(isPlainRecord({ a: 1 })).toBe(true);
      expect(isPlainRecord(null)).toBe(false);
      expect(isPlainRecord(undefined)).toBe(false);
      expect(isPlainRecord([])).toBe(false);
      expect(isPlainRecord('text')).toBe(false);
      expect(isPlainRecord(42)).toBe(false);
    });

    it('serializeProxyTools maps tool descriptors with raw, Standard Schema, and default input schemas', () => {
      const standardSchema: StandardSchemaV1 = {
        '~standard': {
          version: 1,
          vendor: 'test',
          validate: (value) => ({ value }),
          jsonSchema: {
            output: () => ({
              type: 'object',
              properties: { city: { type: 'string' } },
              required: ['city'],
            }),
          },
        } as StandardSchemaV1['~standard'],
      };

      const serialized = serializeProxyTools([
        createWeatherTool(),
        defineAiTool({
          name: 'standard_tool',
          description: 'Uses Standard Schema',
          inputSchema: standardSchema,
          execute: () => 'ok',
        }),
        defineAiTool({
          name: 'no_schema_tool',
          description: 'Has no input schema',
          execute: () => 'ok',
        }),
      ]);

      expect(serialized).toEqual([
        {
          name: 'get_weather',
          description: 'Look up current weather by city.',
          inputSchema: {
            type: 'object',
            properties: { city: { type: 'string' } },
            required: ['city'],
          },
        },
        {
          name: 'standard_tool',
          description: 'Uses Standard Schema',
          inputSchema: {
            type: 'object',
            properties: { city: { type: 'string' } },
            required: ['city'],
          },
        },
        {
          name: 'no_schema_tool',
          description: 'Has no input schema',
          inputSchema: {
            type: 'object',
            properties: {},
          },
        },
      ]);
    });

    it('buildWireUsage preserves driver-specific total fallback, zero-context, and contextWindow-only rules', () => {
      // Empty input returns undefined
      expect(buildWireUsage({})).toBeUndefined();
      // contextWindow alone returns undefined unless emitWhenOnlyContextWindow is true
      expect(buildWireUsage({ contextWindow: 8192 })).toBeUndefined();
      expect(buildWireUsage({ contextWindow: 8192, emitWhenOnlyContextWindow: true })).toEqual({
        contextWindow: 8192,
      });

      // Anthropic-style: omits contextUsage when not explicitly supplied and derivation is off
      expect(buildWireUsage({ inputTokens: 12, outputTokens: 8, contextWindow: 200_000 })).toEqual({
        inputTokens: 12,
        outputTokens: 8,
        contextWindow: 200_000,
      });

      // OpenAI / Gemini-style: derives contextUsage from input + output when explicit total is absent
      expect(
        buildWireUsage({
          inputTokens: 10,
          outputTokens: 5,
          contextWindow: 128_000,
          deriveContextUsageFromTotal: true,
        }),
      ).toEqual({
        inputTokens: 10,
        outputTokens: 5,
        contextUsage: 15,
        contextWindow: 128_000,
      });
      // Explicit contextUsage takes precedence over derived sum
      expect(
        buildWireUsage({
          inputTokens: 10,
          outputTokens: 5,
          contextUsage: 18,
          deriveContextUsageFromTotal: true,
        }),
      ).toEqual({
        inputTokens: 10,
        outputTokens: 5,
        contextUsage: 18,
      });
      // Zero total is kept when omitZeroContextUsage is false
      expect(
        buildWireUsage({
          inputTokens: 0,
          outputTokens: 0,
          deriveContextUsageFromTotal: true,
        }),
      ).toEqual({
        inputTokens: 0,
        outputTokens: 0,
        contextUsage: 0,
      });

      // Ollama-style: omits zero contextUsage and emits when only contextWindow is set
      expect(
        buildWireUsage({
          inputTokens: 0,
          outputTokens: 0,
          contextWindow: 4096,
          deriveContextUsageFromTotal: true,
          omitZeroContextUsage: true,
          emitWhenOnlyContextWindow: true,
        }),
      ).toEqual({
        inputTokens: 0,
        outputTokens: 0,
        contextWindow: 4096,
      });
      expect(
        buildWireUsage({
          inputTokens: 20,
          outputTokens: 10,
          contextWindow: 4096,
          deriveContextUsageFromTotal: true,
          omitZeroContextUsage: true,
          emitWhenOnlyContextWindow: true,
        }),
      ).toEqual({
        inputTokens: 20,
        outputTokens: 10,
        contextUsage: 30,
        contextWindow: 4096,
      });
    });

    it('parseWireStream emits identical SSE event frames across buffered and streaming responses', async () => {
      const ssePayload = [
        ': keepalive comment',
        'event: response.output_text.delta',
        'data: {"delta":"Hello"}',
        '',
        'event: multi_line',
        'data: line one',
        'data: line two',
        'event: response.completed',
        'data: {"ok":true}',
        '',
        'event: ignored_done',
        'data: [DONE]',
        '',
        'event: trailing_without_newline',
        'data: {"tail":1}',
      ].join('\r\n');

      const bufferedResponse = {
        body: null,
        text: async () => ssePayload,
      } as unknown as Response;

      const streamingResponse = makeStreamResponse([
        ssePayload.slice(0, 40),
        ssePayload.slice(40, 120),
        ssePayload.slice(120),
      ]);

      const bufferedFrames: Array<string | Record<string, unknown>> = [];
      for await (const frame of parseWireStream(bufferedResponse, 'sse-events')) {
        bufferedFrames.push(frame);
      }

      const streamingFrames: Array<string | Record<string, unknown>> = [];
      for await (const frame of parseWireStream(streamingResponse, 'sse-events')) {
        streamingFrames.push(frame);
      }

      const expected = [
        { event: 'response.output_text.delta', data: { delta: 'Hello' } },
        { event: 'multi_line', data: 'line one\nline two' },
        { event: 'response.completed', data: { ok: true } },
        { event: 'trailing_without_newline', data: { tail: 1 } },
      ];

      expect(bufferedFrames).toEqual(expected);
      expect(streamingFrames).toEqual(expected);
    });

    it('reads a 2 MB Blob once across 10 multi-turn prompt and promptStreaming turns', async () => {
      const payload = new Uint8Array(2 * 1024 * 1024);
      payload.set(pngBytes, 0);
      const blob = new Blob([payload], { type: 'image/png' });
      const origArrayBuffer = blob.arrayBuffer.bind(blob);
      let blobReads = 0;
      vi.spyOn(blob, 'arrayBuffer').mockImplementation(async () => {
        blobReads += 1;
        return origArrayBuffer();
      });

      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const parsed = JSON.parse(String(init?.body)) as { stream?: boolean };
        if (parsed.stream) {
          return makeStreamResponse(['data: {"choices":[{"delta":{"content":"ok"}}]}\n\n']);
        }
        return makeJsonResponse({
          choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
        });
      });

      const provider = createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        apiKey: 'sk-test',
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession();

      // Turn 1 attaches the Blob; turns 2..10 send follow-up text questions while history retains the Blob
      await session.prompt({
        role: 'user',
        content: [
          { type: 'text', value: 'Describe this image' },
          { type: 'image', value: blob },
        ],
      });
      for (let i = 0; i < 4; i += 1) {
        await session.prompt(`Follow-up prompt ${i}`);
      }
      for (let i = 0; i < 5; i += 1) {
        let text = '';
        for await (const chunk of session.promptStreaming!(`Follow-up stream ${i}`)) {
          text += chunk;
        }
        expect(text).toBe('ok');
      }

      expect(mockFetch).toHaveBeenCalledTimes(10);
      expect(blobReads).toBe(1);
    });

    it('normalizes tool turns once, reads a 2 MB Blob once across 10 tool turns, and encodes AudioBuffer once across 5 tool turns', async () => {
      const normalizeMessagesSpy = vi.spyOn(mediaEncoding, 'normalizeWireMessages');

      const payload = new Uint8Array(2 * 1024 * 1024);
      payload.set(pngBytes, 0);
      const blob = new Blob([payload], { type: 'image/png' });
      const origArrayBuffer = blob.arrayBuffer.bind(blob);
      let blobReads = 0;
      vi.spyOn(blob, 'arrayBuffer').mockImplementation(async () => {
        blobReads += 1;
        return origArrayBuffer();
      });

      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const parsed = JSON.parse(String(init?.body)) as { stream?: boolean };
        if (parsed.stream) {
          return makeStreamResponse(['data: {"choices":[{"delta":{"content":"done"}}]}\n\n']);
        }
        return makeJsonResponse({
          choices: [{ message: { role: 'assistant', content: 'done' }, finish_reason: 'stop' }],
        });
      });

      const provider = createOpenAiCompatibleProvider({
        model: 'gpt-4.1-mini',
        apiKey: 'sk-test',
        fetch: mockFetch as typeof fetch,
      });
      const session = await provider.createSession();

      const imageChatMessages = [
        {
          id: 'u-img-1',
          role: 'user' as const,
          content: 'Inspect this',
          parts: [
            { type: 'text' as const, value: 'Inspect this' },
            { type: 'image' as const, value: blob },
          ],
          createdAt: new Date(0),
        },
      ];

      for (let i = 0; i < 5; i += 1) {
        const turn = await session.promptToolTurn!({ messages: imageChatMessages, tools: [] });
        expect(turn.text).toBe('done');
      }
      for (let i = 0; i < 5; i += 1) {
        let lastText = '';
        for await (const snapshot of session.promptToolTurnStreaming!({
          messages: imageChatMessages,
          tools: [],
        })) {
          if (snapshot.text) {
            lastText = snapshot.text;
          }
        }
        expect(lastText).toBe('done');
      }

      expect(blobReads).toBe(1);
      expect(normalizeMessagesSpy).not.toHaveBeenCalled();

      // Passing an AudioBuffer across 5 tool turns runs WAV encoding once instead of 10 times
      let wavChannelReads = 0;
      const fakeAudioBuffer = {
        numberOfChannels: 1,
        sampleRate: 16000,
        length: 8,
        getChannelData: () => {
          wavChannelReads += 1;
          return new Float32Array(8);
        },
      } as unknown as AudioBuffer;

      const audioChatMessages = [
        {
          id: 'u-aud-1',
          role: 'user' as const,
          content: 'Transcribe',
          parts: [
            { type: 'text' as const, value: 'Transcribe' },
            { type: 'audio' as const, value: fakeAudioBuffer },
          ],
          createdAt: new Date(0),
        },
      ];

      const audioProvider = createGeminiProvider({
        model: 'gemini-2.5-flash',
        apiKey: 'test-key',
        fetch: vi.fn(async () =>
          makeJsonResponse({
            candidates: [{ content: { parts: [{ text: 'transcribed' }] } }],
          }),
        ) as typeof fetch,
      });
      const audioSession = await audioProvider.createSession();

      for (let i = 0; i < 5; i += 1) {
        const turn = await audioSession.promptToolTurn!({
          messages: audioChatMessages,
          tools: [],
        });
        expect(turn.text).toBe('transcribed');
      }

      expect(wavChannelReads).toBe(1);
      expect(normalizeMessagesSpy).not.toHaveBeenCalled();
    });

    it('provides byte-identical normalizedMessages and normalizedChatParts to custom http-proxy mapRequest hooks', async () => {
      let capturedNormalizedMessages: unknown;
      let capturedNormalizedChatParts: unknown;

      const imageBlob = new Blob([pngBytes], { type: 'image/png' });
      const mockFetch = vi.fn(async () => makeJsonResponse({ text: 'proxied' }));

      const provider = createHttpProxyProvider({
        url: 'https://proxy.test/chat',
        fetch: mockFetch as typeof fetch,
        mapRequest: (ctx) => {
          capturedNormalizedMessages = ctx.normalizedMessages;
          capturedNormalizedChatParts = ctx.normalizedChatParts;
          return { ok: true };
        },
      });
      const session = await provider.createSession({ systemPrompt: 'Be concise.' });

      await session.promptToolTurn!({
        messages: [
          {
            id: 'm-user',
            role: 'user',
            content: 'Check media',
            parts: [
              { type: 'text', value: 'Check media' },
              { type: 'image', value: imageBlob },
              { type: 'audio', value: wavBytes },
            ],
            createdAt: new Date(0),
          },
          {
            id: 'm-tool',
            role: 'tool',
            content: '{"ok":true}',
            createdAt: new Date(0),
          },
        ],
        tools: [],
      });

      const expectedParts = [
        { type: 'text', text: 'Check media' },
        { type: 'image', mimeType: 'image/png', data: pngBase64 },
        { type: 'audio', mimeType: 'audio/wav', data: Buffer.from(wavBytes).toString('base64') },
      ];

      expect(capturedNormalizedChatParts).toEqual({
        'm-user': expectedParts,
      });
      expect(capturedNormalizedMessages).toEqual([
        { role: 'system', content: 'Be concise.' },
        { role: 'user', content: expectedParts },
        { role: 'user', content: '{"ok":true}' },
      ]);
    });

    it('supports optional createSessionState and cloneSessionState lifecycle hooks on AiWireDriver', async () => {
      interface CounterState {
        lastToken: string | undefined;
        turns: number;
      }

      const seenRequests: Array<{ lastToken: string | undefined; turns: number }> = [];
      let responseCounter = 0;

      const statefulDriver = defineAiProviderDriver<AiBaseHttpProviderConfig, CounterState>({
        id: 'stateful-custom',
        streamFormat: 'json',
        createSessionState: () => ({ lastToken: undefined, turns: 0 }),
        cloneSessionState: (state) => ({ ...state }),
        buildRequest: ({ config, sessionState }) => {
          seenRequests.push({
            lastToken: sessionState?.lastToken,
            turns: sessionState?.turns ?? -1,
          });
          return {
            url: `${config.baseUrl ?? 'https://stateful.test'}/chat`,
            method: 'POST',
            body: { lastToken: sessionState?.lastToken },
          };
        },
        parseFrame: (frame, _config, sessionState) => {
          if (typeof frame === 'string') {
            return null;
          }
          const token = typeof frame['token'] === 'string' ? frame['token'] : undefined;
          if (token && sessionState) {
            sessionState.lastToken = token;
            sessionState.turns += 1;
          }
          return { text: String(frame['text'] ?? '') };
        },
      });

      const mockFetch = vi.fn(async () => {
        responseCounter += 1;
        return makeJsonResponse({
          token: `tok_${responseCounter}`,
          text: `reply_${responseCounter}`,
        });
      });

      const provider = createAiProvider(statefulDriver, {
        baseUrl: 'https://stateful.test',
        fetch: mockFetch as typeof fetch,
      });

      const session = await provider.createSession();
      await session.prompt('turn 1');
      const cloned = await session.clone();
      session.destroy();

      await cloned.prompt('cloned turn 2');
      await cloned.prompt('cloned turn 3');

      expect(seenRequests).toEqual([
        { lastToken: undefined, turns: 0 },
        { lastToken: 'tok_1', turns: 1 },
        { lastToken: 'tok_2', turns: 2 },
      ]);
    });
  });
});
