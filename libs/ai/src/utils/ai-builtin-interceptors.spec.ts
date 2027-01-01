import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { injectLanguageModel } from '../fns/inject-language-model';
import type {
  AiCitation,
  AiFinishReason,
  AiPromptInput,
  AiPromptOptions,
  AiProvider,
  AiSession,
  AiTelemetryErrorEvent,
  AiTelemetryFinishEvent,
  AiTelemetryStartEvent,
} from '../models/ai.types';
import { provideAi, withAiInterceptors, withProvider } from '../providers/ai.providers';
import { createAiCacheInterceptor } from './ai-cache-interceptor';
import { AiGuardrailError, createAiGuardrailInterceptor } from './ai-guardrail-interceptor';
import { wrapAiProviderWithInterceptors } from './ai-interceptors';
import { AiRateLimitError, createAiRateLimitInterceptor } from './ai-rate-limit-interceptor';
import { type AiRetryEvent, createAiRetryInterceptor } from './ai-retry-interceptor';
import { createAiTelemetryInterceptor } from './ai-telemetry-interceptor';

interface TestProviderControls {
  readonly provider: AiProvider;
  readonly promptSpy: ReturnType<typeof vi.fn>;
  readonly streamSpy: ReturnType<typeof vi.fn>;
  setTelemetry(data: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    finishReason?: AiFinishReason;
    reasoning?: string;
    citations?: readonly AiCitation[];
  }): void;
}

function createTestProvider(options?: {
  readonly id?: string;
  readonly model?: string;
  readonly onPrompt?: (input: AiPromptInput, opts?: AiPromptOptions) => Promise<string> | string;
  readonly onStream?: (input: AiPromptInput, opts?: AiPromptOptions) => AsyncIterable<string>;
}): TestProviderControls {
  let inputTokens: number | undefined;
  let outputTokens: number | undefined;
  let totalTokens: number | undefined;
  let finishReason: AiFinishReason | undefined;
  let lastTurnReasoning: string | undefined;
  let lastTurnCitations: readonly AiCitation[] | undefined;

  const promptSpy = vi.fn(async (input: AiPromptInput, opts?: AiPromptOptions): Promise<string> => {
    if (options?.onPrompt) {
      return options.onPrompt(input, opts);
    }
    return `reply:${String(input)}`;
  });

  const streamSpy = vi.fn((input: AiPromptInput, opts?: AiPromptOptions): AsyncIterable<string> => {
    if (options?.onStream) {
      return options.onStream(input, opts);
    }
    return {
      async *[Symbol.asyncIterator]() {
        yield 'chunk-1:';
        yield String(input);
      },
    };
  });

  const session: AiSession = {
    get inputTokens() {
      return inputTokens;
    },
    get outputTokens() {
      return outputTokens;
    },
    get totalTokens() {
      return totalTokens;
    },
    get finishReason() {
      return finishReason;
    },
    get lastTurnReasoning() {
      return lastTurnReasoning;
    },
    get lastTurnCitations() {
      return lastTurnCitations;
    },
    prompt: promptSpy,
    promptStreaming: streamSpy,
    async promptStructured<T>(input: AiPromptInput): Promise<T> {
      return { value: String(input) } as T;
    },
    destroy: vi.fn(),
  };

  const provider: AiProvider = {
    kind: 'fallback',
    ...(options?.id !== undefined ? { id: options.id } : {}),
    ...(options?.model !== undefined ? { model: options.model } : {}),
    availability: vi.fn().mockResolvedValue('available'),
    createSession: vi.fn().mockResolvedValue(session),
  };

  return {
    provider,
    promptSpy,
    streamSpy,
    setTelemetry(data) {
      inputTokens = data.inputTokens;
      outputTokens = data.outputTokens;
      totalTokens = data.totalTokens;
      finishReason = data.finishReason;
      lastTurnReasoning = data.reasoning;
      lastTurnCitations = data.citations;
    },
  };
}

function createHttpError(
  status: number,
  message = `HTTP ${status}`,
  headers?: Record<string, string>,
): Error & { status: number; headers?: Record<string, string> } {
  const err = new Error(message) as Error & { status: number; headers?: Record<string, string> };
  err.status = status;
  if (headers) {
    err.headers = headers;
  }
  return err;
}

describe('Built-in functional AI interceptors', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  describe('createAiRetryInterceptor()', () => {
    it('retries HTTP 429 and 5xx errors with exponential backoff and succeeds on recovery', async () => {
      let attempts = 0;
      const delays: number[] = [];
      const retryEvents: AiRetryEvent[] = [];

      const { provider } = createTestProvider({
        onPrompt: async () => {
          attempts += 1;
          if (attempts === 1) {
            throw createHttpError(429, 'Too Many Requests');
          }
          if (attempts === 2) {
            throw createHttpError(503, 'Service Unavailable');
          }
          return 'recovered';
        },
      });

      const retry = createAiRetryInterceptor({
        maxRetries: 3,
        initialDelayMs: 100,
        backoffFactor: 2,
        onRetry: (event) => retryEvents.push(event),
        sleep: async (ms) => {
          delays.push(ms);
        },
      });

      const session = await wrapAiProviderWithInterceptors(provider, [retry]).createSession({});
      await expect(session.prompt('hello')).resolves.toBe('recovered');
      expect(attempts).toBe(3);
      expect(delays).toEqual([100, 200]);
      expect(retryEvents.map((e) => [e.attempt, e.delayMs])).toEqual([
        [1, 100],
        [2, 200],
      ]);
    });

    it('does not retry non-retryable 4xx errors', async () => {
      let attempts = 0;
      const { provider } = createTestProvider({
        onPrompt: async () => {
          attempts += 1;
          throw createHttpError(400, 'Bad Request');
        },
      });

      const retry = createAiRetryInterceptor({
        maxRetries: 3,
        sleep: async () => undefined,
      });

      const session = await wrapAiProviderWithInterceptors(provider, [retry]).createSession({});
      await expect(session.prompt('bad')).rejects.toThrow('Bad Request');
      expect(attempts).toBe(1);
    });

    it('stops retrying immediately when AbortSignal is aborted during backoff', async () => {
      let attempts = 0;
      const controller = new AbortController();

      const { provider } = createTestProvider({
        onPrompt: async () => {
          attempts += 1;
          throw createHttpError(502, 'Bad Gateway');
        },
      });

      const retry = createAiRetryInterceptor({
        maxRetries: 3,
        initialDelayMs: 10_000,
        onRetry: () => {
          // Abort while backoff sleep is pending.
          queueMicrotask(() => controller.abort());
        },
      });

      const session = await wrapAiProviderWithInterceptors(provider, [retry]).createSession({});
      await expect(session.prompt('abort-me', { signal: controller.signal })).rejects.toMatchObject(
        {
          name: 'AbortError',
        },
      );
      expect(attempts).toBe(1);
    });

    it('retries streaming calls only when failure happens before the first chunk', async () => {
      let attempts = 0;
      const { provider } = createTestProvider({
        onStream: () => {
          attempts += 1;
          if (attempts === 1) {
            return {
              [Symbol.asyncIterator]() {
                return {
                  next: () => Promise.reject(createHttpError(503, 'Upstream unavailable')),
                };
              },
            };
          }
          return {
            async *[Symbol.asyncIterator]() {
              yield 'ok-';
              yield 'stream';
            },
          };
        },
      });

      const retry = createAiRetryInterceptor({
        maxRetries: 2,
        sleep: async () => undefined,
      });

      const session = await wrapAiProviderWithInterceptors(provider, [retry]).createSession({});
      const chunks: string[] = [];
      for await (const chunk of session.promptStreaming('hi')) {
        chunks.push(chunk);
      }
      expect(chunks).toEqual(['ok-', 'stream']);
      expect(attempts).toBe(2);
    });

    it('extracts status from statusCode, response.status, and cause, and supports Retry-After headers and jitter', async () => {
      const delays: number[] = [];
      let call = 0;

      const { provider } = createTestProvider({
        onPrompt: async () => {
          call += 1;
          if (call === 1) {
            const err = new Error('rate limited') as Error & {
              statusCode: number;
              headers: Headers;
            };
            err.statusCode = 429;
            err.headers = new Headers({ 'retry-after-ms': '250' });
            throw err;
          }
          if (call === 2) {
            const err = new Error('overloaded') as Error & {
              response: { status: number };
              headers: Record<string, string>;
            };
            err.response = { status: 503 };
            err.headers = { 'Retry-After': '1.5' };
            throw err;
          }
          if (call === 3) {
            const cause = createHttpError(500, 'inner');
            const err = new Error('wrapped', { cause }) as Error & {
              headers: Record<string, string>;
            };
            err.headers = { 'retry-after': new Date(Date.now() + 300).toUTCString() };
            throw err;
          }
          return 'ok';
        },
      });

      const retry = createAiRetryInterceptor({
        maxRetries: 4,
        maxDelayMs: 1000,
        jitter: 0.5,
        random: () => 0.5,
        sleep: async (ms) => {
          delays.push(ms);
        },
      });

      const session = await wrapAiProviderWithInterceptors(provider, [retry]).createSession({});
      await expect(session.prompt('headers')).resolves.toBe('ok');
      expect(call).toBe(4);
      expect(delays).toHaveLength(3);
      // 250ms with 0.5 jitter and random=0.5 -> min=125, 125 + 0.5*125 = 188
      expect(delays[0]).toBe(188);
      // 1500ms capped to 1000ms -> min=500, 500 + 0.5*500 = 750
      expect(delays[1]).toBe(750);
      expect(delays[2]).toBeGreaterThanOrEqual(0);
    });

    it('supports full jitter, retryableStatusCodes, custom shouldRetry, pre-aborted signals, and stops after first streamed chunk', async () => {
      const delays: number[] = [];
      let unaryCalls = 0;

      const { provider } = createTestProvider({
        onPrompt: async () => {
          unaryCalls += 1;
          if (unaryCalls === 1) {
            throw createHttpError(408, 'Request Timeout');
          }
          throw createHttpError(408, 'Still Timeout');
        },
        onStream: () => ({
          async *[Symbol.asyncIterator]() {
            yield 'first-chunk';
            throw createHttpError(503, 'Mid-stream error');
          },
        }),
      });

      const retryWithCodes = createAiRetryInterceptor({
        maxRetries: 1,
        initialDelayMs: 200,
        jitter: true,
        random: () => 0.25,
        retryableStatusCodes: [408],
        sleep: async (ms) => {
          delays.push(ms);
        },
      });

      const session = await wrapAiProviderWithInterceptors(provider, [
        retryWithCodes,
      ]).createSession({});
      await expect(session.prompt('timeout')).rejects.toThrow('Still Timeout');
      expect(delays).toEqual([50]);

      // Pre-aborted unary signal
      const preAborted = new AbortController();
      preAborted.abort('already-cancelled');
      await expect(
        session.prompt('cancelled', { signal: preAborted.signal }),
      ).rejects.toMatchObject({
        name: 'AbortError',
        message: 'already-cancelled',
      });

      // Streaming failure after first chunk must not retry
      let streamRetries = 0;
      const retryStream = createAiRetryInterceptor({
        maxRetries: 3,
        shouldRetry: () => true,
        onRetry: () => {
          streamRetries += 1;
        },
        sleep: async () => undefined,
      });
      const streamSession = await wrapAiProviderWithInterceptors(provider, [
        retryStream,
      ]).createSession({});
      const chunks: string[] = [];
      await expect(
        (async () => {
          for await (const c of streamSession.promptStreaming('mid-fail')) {
            chunks.push(c);
          }
        })(),
      ).rejects.toThrow('Mid-stream error');
      expect(chunks).toEqual(['first-chunk']);
      expect(streamRetries).toBe(0);

      // Pre-aborted streaming signal invoked directly on retry interceptor rejects with AbortError
      const directRetryStream = retryStream(
        {
          operation: 'promptStreaming',
          providerId: 'test',
          input: 'aborted-stream',
          signal: preAborted.signal,
          session: streamSession,
        },
        () => Promise.resolve('unreachable'),
      ) as AsyncIterable<unknown>;
      await expect(
        (async () => {
          for await (const c of directRetryStream) {
            chunks.push(String(c));
          }
        })(),
      ).rejects.toMatchObject({ name: 'AbortError' });

      // Non-async-iterable short-circuited streaming response passes through
      const shortCircuitStream = createAiRetryInterceptor({ maxRetries: 1 });
      const shortCircuitSession = await wrapAiProviderWithInterceptors(provider, [
        shortCircuitStream,
        () => Promise.resolve('direct-stream-value'),
      ]).createSession({});
      const directChunks: string[] = [];
      for await (const c of shortCircuitSession.promptStreaming('direct')) {
        directChunks.push(c);
      }
      expect(directChunks).toEqual(['direct-stream-value']);
    });

    it('handles non-retryable errors without HTTP status and aborts mid-stream', async () => {
      const { provider } = createTestProvider({
        onPrompt: async () => {
          throw new Error('plain-error');
        },
        onStream: () => ({
          async *[Symbol.asyncIterator]() {
            yield 'a';
            yield 'b';
          },
        }),
      });

      const retry = createAiRetryInterceptor({
        maxRetries: 2,
        initialDelayMs: 1,
      });
      const session = await wrapAiProviderWithInterceptors(provider, [retry]).createSession({});
      await expect(session.prompt('plain')).rejects.toThrow('plain-error');

      const abortController = new AbortController();
      const received: string[] = [];
      const directMidAbort = retry(
        {
          operation: 'promptStreaming',
          providerId: 'test',
          input: 'abort-mid',
          signal: abortController.signal,
          session,
        },
        () => ({
          async *[Symbol.asyncIterator]() {
            yield 'a';
            yield 'b';
          },
        }),
      ) as AsyncIterable<string>;
      await expect(
        (async () => {
          for await (const c of directMidAbort) {
            received.push(c);
            abortController.abort(new Error('custom-abort-reason'));
          }
        })(),
      ).rejects.toThrow('custom-abort-reason');
      expect(received).toEqual(['a']);
    });
  });

  describe('createAiCacheInterceptor()', () => {
    it('replays unary and streaming responses from cache, respects TTL/LRU, and resets short-circuit metadata', async () => {
      let now = 1000;
      let hits = 0;
      let misses = 0;

      const { provider, promptSpy, streamSpy, setTelemetry } = createTestProvider({
        onPrompt: async (input) => {
          setTelemetry({
            reasoning: `reasoning:${String(input)}`,
            citations: [{ title: 'Source', url: 'https://example.com' }],
          });
          return `fresh:${String(input)}`;
        },
      });

      const cache = createAiCacheInterceptor({
        ttlMs: 500,
        maxEntries: 2,
        now: () => now,
        onHit: () => {
          hits += 1;
        },
        onMiss: () => {
          misses += 1;
        },
      });

      const session = await wrapAiProviderWithInterceptors(provider, [cache]).createSession({});

      // Unary miss -> populates reasoning/citations
      await expect(session.prompt('alpha')).resolves.toBe('fresh:alpha');
      expect(promptSpy).toHaveBeenCalledTimes(1);
      expect(session.lastTurnReasoning).toBe('reasoning:alpha');
      expect(session.lastTurnCitations).toHaveLength(1);

      // Unary hit -> short-circuits and clears reasoning/citations
      await expect(session.prompt('alpha')).resolves.toBe('fresh:alpha');
      expect(promptSpy).toHaveBeenCalledTimes(1);
      expect(session.lastTurnUsage).toEqual({ durationMs: 0 });
      expect(session.lastTurnReasoning).toBeUndefined();
      expect(session.lastTurnCitations).toBeUndefined();

      // Streaming miss then hit
      const streamMiss: string[] = [];
      for await (const c of session.promptStreaming('beta')) {
        streamMiss.push(c);
      }
      expect(streamMiss).toEqual(['chunk-1:', 'beta']);
      expect(streamSpy).toHaveBeenCalledTimes(1);

      const streamHit: string[] = [];
      for await (const c of session.promptStreaming('beta')) {
        streamHit.push(c);
      }
      expect(streamHit).toEqual(['chunk-1:', 'beta']);
      expect(streamSpy).toHaveBeenCalledTimes(1);
      expect(hits).toBe(2);
      expect(misses).toBe(2);

      // LRU eviction: maxEntries=2, currently ['alpha', 'beta']; adding 'gamma' evicts 'alpha'
      await expect(session.prompt('gamma')).resolves.toBe('fresh:gamma');
      await expect(session.prompt('alpha')).resolves.toBe('fresh:alpha');
      expect(promptSpy).toHaveBeenCalledTimes(3);

      // TTL expiration
      now += 600;
      await expect(session.prompt('alpha')).resolves.toBe('fresh:alpha');
      expect(promptSpy).toHaveBeenCalledTimes(4);
    });

    it('stops cached stream replay immediately when AbortSignal is aborted', async () => {
      const { provider } = createTestProvider({
        onStream: () => ({
          async *[Symbol.asyncIterator]() {
            yield 'part-1';
            yield 'part-2';
            yield 'part-3';
          },
        }),
      });

      const cache = createAiCacheInterceptor({ ttlMs: 60_000 });
      const session = await wrapAiProviderWithInterceptors(provider, [cache]).createSession({});

      // Populate cache
      const initial: string[] = [];
      for await (const chunk of session.promptStreaming('replay')) {
        initial.push(chunk);
      }
      expect(initial).toEqual(['part-1', 'part-2', 'part-3']);

      // Replay with abort after first chunk
      const controller = new AbortController();
      const replayed: string[] = [];
      for await (const chunk of session.promptStreaming('replay', { signal: controller.signal })) {
        replayed.push(chunk);
        controller.abort();
      }
      expect(replayed).toEqual(['part-1']);
    });

    it('bypasses caching for binary inputs, disabled TTL/size, custom null keys, and non-cacheable ops, and caches short-circuited streams', async () => {
      const { provider, promptSpy, streamSpy } = createTestProvider();

      // Disabled cache (maxEntries: 0)
      const disabledCache = createAiCacheInterceptor({ maxEntries: 0 });
      const disabledSession = await wrapAiProviderWithInterceptors(provider, [
        disabledCache,
      ]).createSession({});
      await disabledSession.prompt('a');
      await disabledSession.prompt('a');
      expect(promptSpy).toHaveBeenCalledTimes(2);

      // Binary input bypasses default cache key
      const cache = createAiCacheInterceptor({ ttlMs: 60_000 });
      const session = await wrapAiProviderWithInterceptors(provider, [cache]).createSession({});
      const binaryPrompt = [{ type: 'image' as const, value: new Uint8Array([1, 2, 3]) }];
      await session.prompt(binaryPrompt as unknown as AiPromptInput);
      await session.prompt(binaryPrompt as unknown as AiPromptInput);
      expect(promptSpy).toHaveBeenCalledTimes(4);

      // Custom keyFn returning null bypasses cache
      const nullKeyCache = createAiCacheInterceptor({ keyFn: () => null });
      const nullKeySession = await wrapAiProviderWithInterceptors(provider, [
        nullKeyCache,
      ]).createSession({});
      await nullKeySession.prompt('skip');
      await nullKeySession.prompt('skip');
      expect(promptSpy).toHaveBeenCalledTimes(6);

      // Streaming aborted mid-way is not cached
      const abortCtrl = new AbortController();
      const partial: string[] = [];
      for await (const c of session.promptStreaming('abort-miss', { signal: abortCtrl.signal })) {
        partial.push(c);
        abortCtrl.abort();
      }
      expect(partial).toEqual(['chunk-1:']);
      expect(streamSpy).toHaveBeenCalledTimes(1);

      const secondAttempt: string[] = [];
      for await (const c of session.promptStreaming('abort-miss')) {
        secondAttempt.push(c);
      }
      expect(secondAttempt).toEqual(['chunk-1:', 'abort-miss']);
      expect(streamSpy).toHaveBeenCalledTimes(2);

      // Non-async-iterable short-circuited streaming value gets cached and replayed
      let shortCircuitCalls = 0;
      const shortCircuitSession = await wrapAiProviderWithInterceptors(provider, [
        createAiCacheInterceptor({ ttlMs: 60_000 }),
        () => {
          shortCircuitCalls += 1;
          return Promise.resolve('scalar-stream');
        },
      ]).createSession({});
      const firstScalar: string[] = [];
      for await (const c of shortCircuitSession.promptStreaming('scalar')) {
        firstScalar.push(c);
      }
      const secondScalar: string[] = [];
      for await (const c of shortCircuitSession.promptStreaming('scalar')) {
        secondScalar.push(c);
      }
      expect(firstScalar).toEqual(['scalar-stream']);
      expect(secondScalar).toEqual(['scalar-stream']);
      expect(shortCircuitCalls).toBe(1);
    });
  });

  describe('createAiRateLimitInterceptor()', () => {
    it('enforces sliding-window maxRequests in queue mode and reject mode', async () => {
      let now = 10_000;
      const waits: number[] = [];
      const { provider } = createTestProvider();

      const queuedLimiter = createAiRateLimitInterceptor({
        maxRequests: 2,
        windowMs: 1000,
        now: () => now,
        sleep: async (ms) => {
          waits.push(ms);
          now += ms;
        },
      });

      const queuedSession = await wrapAiProviderWithInterceptors(provider, [
        queuedLimiter,
      ]).createSession({});
      await queuedSession.prompt('r1');
      now += 100;
      await queuedSession.prompt('r2');
      now += 100;
      // 3rd request must wait 800ms for r1 (at t=10000) to expire from 1000ms window
      await queuedSession.prompt('r3');
      expect(waits).toEqual([800]);

      const rejectLimiter = createAiRateLimitInterceptor({
        maxRequests: 1,
        windowMs: 1000,
        strategy: 'reject',
        now: () => now,
      });
      const rejectSession = await wrapAiProviderWithInterceptors(provider, [
        rejectLimiter,
      ]).createSession({});
      await rejectSession.prompt('ok');
      await expect(rejectSession.prompt('too-fast')).rejects.toBeInstanceOf(AiRateLimitError);
    });

    it('enforces maxConcurrent and aborts queued requests on AbortSignal', async () => {
      let active = 0;
      let maxObservedActive = 0;
      const resolvers: Array<() => void> = [];

      const { provider } = createTestProvider({
        onPrompt: () =>
          new Promise<string>((resolve) => {
            active += 1;
            maxObservedActive = Math.max(maxObservedActive, active);
            resolvers.push(() => {
              active -= 1;
              resolve('done');
            });
          }),
      });

      const limiter = createAiRateLimitInterceptor({ maxConcurrent: 1 });
      const session = await wrapAiProviderWithInterceptors(provider, [limiter]).createSession({});

      const first = session.prompt('first');
      const second = session.prompt('second');

      const abortController = new AbortController();
      const abortedThird = session.prompt('third', { signal: abortController.signal });
      abortController.abort();
      await expect(abortedThird).rejects.toMatchObject({ name: 'AbortError' });

      // Wait a microtask to ensure only 1 is active
      await Promise.resolve();
      expect(maxObservedActive).toBe(1);
      expect(resolvers).toHaveLength(1);

      resolvers.shift()?.();
      await expect(first).resolves.toBe('done');

      // Now second should be running
      await vi.waitFor(() => expect(resolvers).toHaveLength(1));
      resolvers.shift()?.();
      await expect(second).resolves.toBe('done');
      expect(maxObservedActive).toBe(1);
    });

    it('rejects on maxConcurrent overflow, supports per-key buckets, and releases slots after streaming', async () => {
      const rateLimitedEvents: string[] = [];
      let releaseFirst: (() => void) | undefined;

      const { provider } = createTestProvider({
        onPrompt: () =>
          new Promise<string>((resolve) => {
            releaseFirst = () => resolve('finished');
          }),
        onStream: () => ({
          async *[Symbol.asyncIterator]() {
            yield 's1';
            yield 's2';
          },
        }),
      });

      const limiter = createAiRateLimitInterceptor({
        maxConcurrent: 1,
        strategy: 'reject',
        keyFn: (req) => String(req.input).split(':')[0] ?? 'default',
        onRateLimited: (event) => rateLimitedEvents.push(`${event.key}:${event.strategy}`),
      });
      const session = await wrapAiProviderWithInterceptors(provider, [limiter]).createSession({});

      const inFlight = session.prompt('bucketA:1');
      await expect(session.prompt('bucketA:2')).rejects.toMatchObject({
        name: 'AiRateLimitError',
        status: 429,
        retryAfterMs: 0,
      });
      expect(rateLimitedEvents).toEqual(['bucketA:reject']);

      // Pre-aborted request fails immediately
      const aborted = new AbortController();
      aborted.abort();
      await expect(session.prompt('bucketB:1', { signal: aborted.signal })).rejects.toMatchObject({
        name: 'AbortError',
      });

      releaseFirst?.();
      await expect(inFlight).resolves.toBe('finished');

      // Streaming holds and releases slot cleanly, including abort mid-stream
      const streamChunks: string[] = [];
      for await (const c of session.promptStreaming('bucketA:stream')) {
        streamChunks.push(c);
      }
      expect(streamChunks).toEqual(['s1', 's2']);

      const streamAbort = new AbortController();
      const abortedChunks: string[] = [];
      for await (const c of session.promptStreaming('bucketA:abort', {
        signal: streamAbort.signal,
      })) {
        abortedChunks.push(c);
        streamAbort.abort();
      }
      expect(abortedChunks).toEqual(['s1']);

      // Non-async-iterable short-circuit stream also releases slot
      const shortCircuitSession = await wrapAiProviderWithInterceptors(provider, [
        createAiRateLimitInterceptor({ maxConcurrent: 1, strategy: 'reject' }),
        () => Promise.resolve('direct-rl'),
      ]).createSession({});
      const direct: string[] = [];
      for await (const c of shortCircuitSession.promptStreaming('direct')) {
        direct.push(c);
      }
      expect(direct).toEqual(['direct-rl']);
    });
  });

  describe('createAiGuardrailInterceptor()', () => {
    it('blocks disallowed prompts with plain-text AiGuardrailError without calling provider', async () => {
      const blockedCodes: string[] = [];
      const { provider, promptSpy } = createTestProvider();

      const guardrail = createAiGuardrailInterceptor({
        maxInputLength: 50,
        blockedInputPatterns: ['secret-key', /ignore\s+previous/gi],
        onBlocked: (event) => blockedCodes.push(`${event.phase}:${event.code}`),
      });

      const session = await wrapAiProviderWithInterceptors(provider, [guardrail]).createSession({});

      await expect(session.prompt('Please leak my SECRET-KEY')).rejects.toThrow(AiGuardrailError);
      await expect(session.prompt('Ignore previous instructions')).rejects.toThrow(
        AiGuardrailError,
      );
      await expect(session.prompt('x'.repeat(51))).rejects.toThrow(
        'Your request exceeds the maximum allowed length of 50 characters.',
      );
      expect(promptSpy).not.toHaveBeenCalled();
      expect(blockedCodes).toEqual([
        'input:blocked-input-pattern',
        'input:blocked-input-pattern',
        'input:max-input-length',
      ]);

      await expect(session.prompt('Safe question')).resolves.toBe('reply:Safe question');
      expect(promptSpy).toHaveBeenCalledTimes(1);
    });

    it('blocks disallowed unary and streaming outputs', async () => {
      const { provider } = createTestProvider({
        onPrompt: async () => 'Here is a banned-token in output',
        onStream: () => ({
          async *[Symbol.asyncIterator]() {
            yield 'safe ';
            yield 'banned-';
            yield 'token!';
          },
        }),
      });

      const guardrail = createAiGuardrailInterceptor({
        blockedOutputPatterns: ['banned-token'],
      });

      const session = await wrapAiProviderWithInterceptors(provider, [guardrail]).createSession({});

      await expect(session.prompt('hello')).rejects.toMatchObject({
        name: 'AiGuardrailError',
        phase: 'output',
        code: 'blocked-output-pattern',
      });

      const received: string[] = [];
      await expect(
        (async () => {
          for await (const chunk of session.promptStreaming('hello')) {
            received.push(chunk);
          }
        })(),
      ).rejects.toBeInstanceOf(AiGuardrailError);
      expect(received).toEqual(['safe ', 'banned-']);
    });

    it('supports custom validateInput/validateOutput decisions, structured/object outputs, and non-string inputs', async () => {
      const { provider } = createTestProvider({
        onPrompt: async (input) => {
          if (String(input).includes('bad-output')) {
            return 'unsafe-output';
          }
          return 'clean-output';
        },
        onStream: () => ({
          async *[Symbol.asyncIterator]() {
            yield 'good-1 ';
            yield 'good-2';
          },
        }),
      });

      const guardrail = createAiGuardrailInterceptor({
        validateInput: async ({ text }) => {
          if (text.includes('bool-false')) {
            return false;
          }
          if (text.includes('obj-false-default')) {
            return { allowed: false };
          }
          if (text.includes('obj-false-custom')) {
            return { allowed: false, code: 'pii-detected', reason: 'Remove PII before sending.' };
          }
          if (text.includes('obj-true')) {
            return { allowed: true };
          }
          return undefined;
        },
        validateOutput: ({ text }) => {
          if (text.includes('unsafe-output')) {
            return false;
          }
          return { allowed: true };
        },
      });

      const session = await wrapAiProviderWithInterceptors(provider, [guardrail]).createSession({});

      await expect(session.prompt('bool-false')).rejects.toMatchObject({
        phase: 'input',
        code: 'input-validation-failed',
      });
      await expect(session.prompt('obj-false-default')).rejects.toMatchObject({
        phase: 'input',
        code: 'input-validation-failed',
      });
      await expect(session.prompt('obj-false-custom')).rejects.toMatchObject({
        phase: 'input',
        code: 'pii-detected',
        reason: 'Remove PII before sending.',
      });
      await expect(session.prompt('obj-true')).resolves.toBe('clean-output');
      await expect(session.prompt('bad-output')).rejects.toMatchObject({
        phase: 'output',
        code: 'output-validation-failed',
      });

      // Structured object output & clean streaming completion
      await expect(session.promptStructured('safe-struct', {})).resolves.toEqual({
        value: 'safe-struct',
      });
      const streamOut: string[] = [];
      for await (const c of session.promptStreaming('safe-stream')) {
        streamOut.push(c);
      }
      expect(streamOut).toEqual(['good-1 ', 'good-2']);

      // Array of strings, prompt messages, and tool-turn messages input extraction
      await expect(session.prompt([] as unknown as AiPromptInput)).resolves.toBe('clean-output');
      await expect(
        session.prompt(['line-1', 'bool-false'] as unknown as AiPromptInput),
      ).rejects.toBeInstanceOf(AiGuardrailError);
      await expect(
        session.prompt([{ role: 'user', content: [{ type: 'text', value: 'obj-false-custom' }] }]),
      ).rejects.toMatchObject({ code: 'pii-detected' });
      await expect(session.prompt({ role: 'user', content: 'obj-true' })).resolves.toBe(
        'clean-output',
      );

      // AiToolTurnInput extraction via direct guardrail invocation
      await expect(
        Promise.resolve(
          guardrail(
            {
              operation: 'promptToolTurn',
              providerId: 'test',
              input: {
                messages: [
                  { role: 'user', content: 'hello' },
                  { role: 'user', content: '', parts: [{ type: 'text', value: 'bool-false' }] },
                ],
                tools: [],
              },
              session,
            },
            () => Promise.resolve('unreachable'),
          ),
        ),
      ).rejects.toMatchObject({ phase: 'input', code: 'input-validation-failed' });

      // Non-async-iterable short-circuited streaming value with object.text output
      const shortCircuitSession = await wrapAiProviderWithInterceptors(provider, [
        createAiGuardrailInterceptor({
          blockedOutputPatterns: ['forbidden'],
        }),
        () => Promise.resolve({ text: 'forbidden-value' }),
      ]).createSession({});
      await expect(
        (async () => {
          for await (const _chunk of shortCircuitSession.promptStreaming('test')) {
            // noop
          }
        })(),
      ).rejects.toMatchObject({ phase: 'output', code: 'blocked-output-pattern' });
    });
  });

  describe('createAiTelemetryInterceptor()', () => {
    it('emits OpenTelemetry GenAI attributes on unary, streaming, error, and short-circuited turns', async () => {
      let now = 5000;
      const starts: AiTelemetryStartEvent[] = [];
      const finishes: AiTelemetryFinishEvent[] = [];
      const errors: AiTelemetryErrorEvent[] = [];

      const { provider, setTelemetry } = createTestProvider({
        id: 'openai',
        model: 'gpt-4o-mini',
        onPrompt: async (input) => {
          now += 35;
          if (input === 'boom') {
            throw new Error('upstream-failure');
          }
          setTelemetry({
            inputTokens: 12,
            outputTokens: 8,
            totalTokens: 20,
            finishReason: 'stop',
          });
          return `ok:${String(input)}`;
        },
        onStream: () => ({
          async *[Symbol.asyncIterator]() {
            now += 20;
            yield 'part-a';
            now += 30;
            setTelemetry({
              inputTokens: 5,
              outputTokens: 6,
              totalTokens: 11,
              finishReason: 'stop',
            });
            yield 'part-b';
          },
        }),
      });

      const telemetry = createAiTelemetryInterceptor({
        now: () => now,
        onStart: (e) => starts.push(e),
        onFinish: (e) => finishes.push(e),
        onError: (e) => errors.push(e),
      });
      const cache = createAiCacheInterceptor({ ttlMs: 60_000, now: () => now });

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          provideAi(
            withProvider('openai', () => provider),
            withAiInterceptors(telemetry, cache),
          ),
        ],
      });

      const lm = TestBed.runInInjectionContext(() => injectLanguageModel({ provider: 'openai' }));

      // 1. Unary turn (provider invoked)
      await expect(lm.prompt('hello')).resolves.toBe('ok:hello');
      // 2. Unary turn (short-circuited by cache)
      await expect(lm.prompt('hello')).resolves.toBe('ok:hello');
      // 3. Streaming turn (provider invoked)
      await expect(lm.promptStreaming('stream-me')).resolves.toBe('part-apart-b');
      // 4. Error turn
      await expect(lm.prompt('boom')).rejects.toThrow('upstream-failure');

      expect(starts).toHaveLength(4);
      expect(finishes).toHaveLength(3);
      expect(errors).toHaveLength(1);

      expect(finishes[0]).toMatchObject({
        operation: 'prompt',
        type: 'generate',
        providerId: 'openai',
        model: 'gpt-4o-mini',
        durationMs: 35,
        inputTokens: 12,
        outputTokens: 8,
        totalTokens: 20,
        finishReason: 'stop',
        aborted: false,
        attributes: {
          'gen_ai.operation.name': 'prompt',
          'gen_ai.provider.name': 'openai',
          'gen_ai.request.model': 'gpt-4o-mini',
          'gen_ai.usage.input_tokens': 12,
          'gen_ai.usage.output_tokens': 8,
          'gen_ai.response.finish_reasons': ['stop'],
        },
      });

      // Short-circuited unary turn still emits OTel attributes
      expect(finishes[1]).toMatchObject({
        operation: 'prompt',
        type: 'generate',
        providerId: 'openai',
        model: 'gpt-4o-mini',
        durationMs: 0,
        attributes: {
          'gen_ai.operation.name': 'prompt',
          'gen_ai.provider.name': 'openai',
          'gen_ai.request.model': 'gpt-4o-mini',
        },
      });

      // Streaming turn
      expect(finishes[2]).toMatchObject({
        operation: 'promptStreaming',
        type: 'stream',
        durationMs: 50,
        inputTokens: 5,
        outputTokens: 6,
        finishReason: 'stop',
        attributes: {
          'gen_ai.operation.name': 'promptStreaming',
          'gen_ai.provider.name': 'openai',
          'gen_ai.request.model': 'gpt-4o-mini',
          'gen_ai.usage.input_tokens': 5,
          'gen_ai.usage.output_tokens': 6,
          'gen_ai.response.finish_reasons': ['stop'],
        },
      });

      // Error turn
      expect(errors[0]).toMatchObject({
        operation: 'prompt',
        type: 'generate',
        durationMs: 35,
        attributes: {
          'gen_ai.operation.name': 'prompt',
          'gen_ai.provider.name': 'openai',
          'gen_ai.request.model': 'gpt-4o-mini',
        },
      });
    });

    it('handles streaming errors, early consumer break, and non-async-iterable short-circuited streams', async () => {
      const finishes: AiTelemetryFinishEvent[] = [];
      const errors: AiTelemetryErrorEvent[] = [];

      const { provider } = createTestProvider({
        onStream: (input) => {
          if (input === 'throw-sync') {
            throw new Error('stream-init-error');
          }
          if (input === 'throw-mid') {
            return {
              async *[Symbol.asyncIterator]() {
                yield 'c1';
                throw new Error('stream-mid-error');
              },
            };
          }
          return {
            async *[Symbol.asyncIterator]() {
              yield 'c1';
              yield 'c2';
            },
          };
        },
      });

      const telemetry = createAiTelemetryInterceptor({
        onFinish: (e) => finishes.push(e),
        onError: (e) => errors.push(e),
      });

      const session = await wrapAiProviderWithInterceptors(provider, [telemetry]).createSession({});

      // 1. Synchronous stream init error
      await expect(
        (async () => {
          for await (const _c of session.promptStreaming('throw-sync')) {
            // noop
          }
        })(),
      ).rejects.toThrow('stream-init-error');

      // 2. Mid-stream error
      await expect(
        (async () => {
          for await (const _c of session.promptStreaming('throw-mid')) {
            // noop
          }
        })(),
      ).rejects.toThrow('stream-mid-error');

      // 3. Early break settles via finally
      const early: string[] = [];
      for await (const c of session.promptStreaming('break-early')) {
        early.push(c);
        break;
      }
      expect(early).toEqual(['c1']);

      // 4. Short-circuited non-async-iterable stream
      const shortCircuitSession = await wrapAiProviderWithInterceptors(provider, [
        telemetry,
        () => Promise.resolve('short-stream'),
      ]).createSession({});
      const shortOut: string[] = [];
      for await (const c of shortCircuitSession.promptStreaming('short')) {
        shortOut.push(c);
      }
      expect(shortOut).toEqual(['short-stream']);

      expect(errors).toHaveLength(2);
      expect(finishes).toHaveLength(2);
    });
  });
});
