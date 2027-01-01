import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiResource } from '../fns/ai-resource';
import { injectAiAgent } from '../fns/inject-ai-agent';
import { injectChat } from '../fns/inject-chat';
import { injectLanguageModel } from '../fns/inject-language-model';
import { injectStructuredObject } from '../fns/inject-structured-object';
import type {
  AiAgentTurnResult,
  AiCumulativeUsage,
  AiInterceptorFn,
  AiInterceptorRequest,
  AiPromptInput,
  AiPromptOptions,
  AiProvider,
  AiProviderMiddleware,
  AiSession,
  AiTelemetryFinishEvent,
  AiTelemetryStartEvent,
  AiToolTurnInput,
  AiTurnUsage,
  DeepPartial,
} from '../models/ai.types';
import {
  AI_INTERCEPTORS,
  provideAi,
  withAiInterceptors,
  withFallbackProvider,
  withMiddleware,
  withProvider,
} from '../providers/ai.providers';
import { wrapAiProvider } from './ai-middleware';
import { createAiTelemetryMiddleware } from './ai-telemetry-middleware';
import { defineAiTool } from './define-ai-tool';
import { wrapAiSessionWithInterceptors } from './ai-interceptors';

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Symbol.asyncIterator in value &&
    typeof (value as AsyncIterable<unknown>)[Symbol.asyncIterator] === 'function'
  );
}

interface MockTelemetrySessionOptions {
  readonly promptResult?: string;
  readonly streamChunks?: readonly string[];
  readonly structuredResult?: Record<string, unknown>;
  readonly structuredStreamChunks?: readonly Record<string, unknown>[];
  readonly toolTurnResult?: AiAgentTurnResult;
  readonly toolTurnStreamChunks?: readonly AiAgentTurnResult[];
  readonly includeToolTurn?: boolean;
  readonly includeToolTurnStreaming?: boolean;
  readonly includeStructuredStreaming?: boolean;
  readonly turnUsage?: AiTurnUsage;
  readonly cumulativeUsage?: AiCumulativeUsage;
  readonly onPrompt?: (input: AiPromptInput, options?: AiPromptOptions) => void;
  readonly onPromptStreaming?: (input: AiPromptInput, options?: AiPromptOptions) => void;
  readonly onPromptStructured?: (
    input: AiPromptInput,
    schema: object,
    options?: AiPromptOptions,
  ) => void;
  readonly onPromptToolTurn?: (input: AiToolTurnInput, options?: AiPromptOptions) => void;
}

function createMockSession(opts: MockTelemetrySessionOptions = {}): {
  session: AiSession;
  provider: AiProvider;
  setUsage: (last: AiTurnUsage | undefined, cumulative: AiCumulativeUsage | undefined) => void;
} {
  let lastTurnUsage: AiTurnUsage | undefined = opts.turnUsage;
  let cumulativeUsage: AiCumulativeUsage | undefined = opts.cumulativeUsage;
  let turnCount = 0;

  const bumpDefaultUsage = (): void => {
    if (opts.turnUsage) {
      lastTurnUsage = opts.turnUsage;
    } else {
      turnCount += 1;
      lastTurnUsage = {
        inputTokens: 10,
        outputTokens: 20,
        totalTokens: 30,
        durationMs: 12,
        timeToFirstTokenMs: 4,
      };
      cumulativeUsage = {
        inputTokens: 10 * turnCount,
        outputTokens: 20 * turnCount,
        totalTokens: 30 * turnCount,
        turnCount,
      };
    }
  };

  const session: AiSession = {
    get contextUsage() {
      return lastTurnUsage?.totalTokens;
    },
    get contextWindow() {
      return 4096;
    },
    get lastTurnUsage() {
      return lastTurnUsage;
    },
    get cumulativeUsage() {
      return cumulativeUsage;
    },
    async prompt(input: AiPromptInput, options?: AiPromptOptions): Promise<string> {
      opts.onPrompt?.(input, options);
      bumpDefaultUsage();
      return opts.promptResult ?? `echo:${typeof input === 'string' ? input : 'complex'}`;
    },
    promptStreaming(input: AiPromptInput, options?: AiPromptOptions): AsyncIterable<string> {
      opts.onPromptStreaming?.(input, options);
      const chunks = opts.streamChunks ?? ['hello ', typeof input === 'string' ? input : 'world'];
      return {
        async *[Symbol.asyncIterator]() {
          for (const chunk of chunks) {
            if (options?.signal?.aborted) {
              return;
            }
            yield chunk;
          }
          bumpDefaultUsage();
        },
      };
    },
    async promptStructured<T>(
      input: AiPromptInput,
      responseConstraint: object,
      options?: AiPromptOptions,
    ): Promise<T> {
      opts.onPromptStructured?.(input, responseConstraint, options);
      bumpDefaultUsage();
      return (opts.structuredResult ?? { answer: String(input) }) as T;
    },
    ...(opts.includeStructuredStreaming !== false
      ? {
          promptStructuredStreaming<T>(
            input: AiPromptInput,
            responseConstraint: object,
            options?: AiPromptOptions,
          ): AsyncIterable<DeepPartial<T>> {
            opts.onPromptStructured?.(input, responseConstraint, options);
            const chunks = opts.structuredStreamChunks ?? [
              { answer: 'part' },
              { answer: String(input) },
            ];
            return {
              async *[Symbol.asyncIterator]() {
                for (const chunk of chunks) {
                  if (options?.signal?.aborted) {
                    return;
                  }
                  yield chunk as DeepPartial<T>;
                }
                bumpDefaultUsage();
              },
            };
          },
        }
      : {}),
    ...(opts.includeToolTurn
      ? {
          async promptToolTurn(
            input: AiToolTurnInput,
            options?: AiPromptOptions,
          ): Promise<AiAgentTurnResult> {
            opts.onPromptToolTurn?.(input, options);
            bumpDefaultUsage();
            return opts.toolTurnResult ?? { text: 'tool-turn-done' };
          },
        }
      : {}),
    ...(opts.includeToolTurnStreaming
      ? {
          promptToolTurnStreaming(
            input: AiToolTurnInput,
            options?: AiPromptOptions,
          ): AsyncIterable<AiAgentTurnResult> {
            opts.onPromptToolTurn?.(input, options);
            const chunks = opts.toolTurnStreamChunks ?? [{ text: 'part' }, { text: 'part-final' }];
            return {
              async *[Symbol.asyncIterator]() {
                for (const chunk of chunks) {
                  if (options?.signal?.aborted) {
                    return;
                  }
                  yield chunk;
                }
                bumpDefaultUsage();
              },
            };
          },
        }
      : {}),
    async clone() {
      return createMockSession(opts).session;
    },
    destroy: vi.fn(),
  };

  const provider: AiProvider = {
    kind: 'fallback',
    availability: vi.fn().mockResolvedValue('available'),
    createSession: vi.fn().mockResolvedValue(session),
  };

  return {
    session,
    provider,
    setUsage: (last, cumulative) => {
      lastTurnUsage = last;
      cumulativeUsage = cumulative;
    },
  };
}

@Injectable({ providedIn: 'root' })
class InterceptorAuditService {
  readonly records: string[] = [];
}

describe('withAiInterceptors and wrapAiSessionWithInterceptors', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('registers interceptors via withAiInterceptors() with feature kind "interceptors" and AI_INTERCEPTORS multi-token', () => {
    const fnA: AiInterceptorFn = (req, next) => next(req);
    const fnB: AiInterceptorFn = (req, next) => next(req);
    const feature = withAiInterceptors(fnA, fnB);

    expect(feature.kind).toBe('interceptors');

    TestBed.configureTestingModule({
      providers: [provideAi(feature)],
    });

    const resolved = TestBed.inject(AI_INTERCEPTORS);
    expect(resolved).toEqual([fnA, fnB]);
  });

  it('executes fnA before fnB on request entry and fnB before fnA on exit across all operations', async () => {
    const trace: string[] = [];

    const makeTracer = (name: string): AiInterceptorFn => {
      return (req, next) => {
        trace.push(`${name}:enter:${req.operation}`);
        const result = next(req);
        if (isAsyncIterable(result)) {
          return {
            async *[Symbol.asyncIterator]() {
              for await (const chunk of result) {
                yield chunk;
              }
              trace.push(`${name}:exit:${req.operation}`);
            },
          };
        }
        return Promise.resolve(result).then((value) => {
          trace.push(`${name}:exit:${req.operation}`);
          return value;
        });
      };
    };

    const { session } = createMockSession({
      includeToolTurn: true,
      includeToolTurnStreaming: true,
      includeStructuredStreaming: true,
    });

    const wrapped = wrapAiSessionWithInterceptors(session, {
      providerId: 'openai',
      model: 'gpt-4.1-mini',
      interceptors: [makeTracer('fnA'), makeTracer('fnB')],
    });

    // 1. prompt
    trace.length = 0;
    await expect(wrapped.prompt('hi')).resolves.toBe('echo:hi');
    expect(trace).toEqual([
      'fnA:enter:prompt',
      'fnB:enter:prompt',
      'fnB:exit:prompt',
      'fnA:exit:prompt',
    ]);

    // 2. promptStreaming
    trace.length = 0;
    const chunks: string[] = [];
    for await (const chunk of wrapped.promptStreaming('hi')) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual(['hello ', 'hi']);
    expect(trace).toEqual([
      'fnA:enter:promptStreaming',
      'fnB:enter:promptStreaming',
      'fnB:exit:promptStreaming',
      'fnA:exit:promptStreaming',
    ]);

    // 3. promptStructured
    trace.length = 0;
    const schema = { type: 'object', properties: { answer: { type: 'string' } } };
    await expect(wrapped.promptStructured('hi', schema)).resolves.toEqual({ answer: 'hi' });
    expect(trace).toEqual([
      'fnA:enter:promptStructured',
      'fnB:enter:promptStructured',
      'fnB:exit:promptStructured',
      'fnA:exit:promptStructured',
    ]);

    // 4. promptStructuredStreaming
    trace.length = 0;
    const partials: unknown[] = [];
    for await (const partial of wrapped.promptStructuredStreaming!('hi', schema)) {
      partials.push(partial);
    }
    expect(partials).toEqual([{ answer: 'part' }, { answer: 'hi' }]);
    expect(trace).toEqual([
      'fnA:enter:promptStructuredStreaming',
      'fnB:enter:promptStructuredStreaming',
      'fnB:exit:promptStructuredStreaming',
      'fnA:exit:promptStructuredStreaming',
    ]);

    // 5. promptToolTurn
    trace.length = 0;
    await expect(wrapped.promptToolTurn!({ messages: [], tools: [] })).resolves.toEqual({
      text: 'tool-turn-done',
    });
    expect(trace).toEqual([
      'fnA:enter:promptToolTurn',
      'fnB:enter:promptToolTurn',
      'fnB:exit:promptToolTurn',
      'fnA:exit:promptToolTurn',
    ]);

    // 6. promptToolTurnStreaming
    trace.length = 0;
    const toolChunks: AiAgentTurnResult[] = [];
    for await (const item of wrapped.promptToolTurnStreaming!({ messages: [], tools: [] })) {
      toolChunks.push(item);
    }
    expect(toolChunks).toEqual([{ text: 'part' }, { text: 'part-final' }]);
    expect(trace).toEqual([
      'fnA:enter:promptToolTurnStreaming',
      'fnB:enter:promptToolTurnStreaming',
      'fnB:exit:promptToolTurnStreaming',
      'fnA:exit:promptToolTurnStreaming',
    ]);
  });

  it('allows modifying prompt input before next and short-circuiting with cached responses at zero latency', async () => {
    const providerInputs: AiPromptInput[] = [];
    const { session } = createMockSession({
      onPrompt: (input) => providerInputs.push(input),
      onPromptStreaming: (input) => providerInputs.push(input),
    });

    const cache = new Map<string, string>();
    const redactor: AiInterceptorFn = (req, next) => {
      const sanitized =
        typeof req.input === 'string'
          ? req.input.replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED]')
          : req.input;
      return next({ ...req, input: sanitized });
    };

    const cachingInterceptor: AiInterceptorFn = (req, next) => {
      if (typeof req.input === 'string' && cache.has(`${req.operation}:${req.input}`)) {
        const cached = cache.get(`${req.operation}:${req.input}`)!;
        if (req.operation === 'promptStreaming') {
          return (async function* () {
            yield cached;
          })();
        }
        return Promise.resolve(cached);
      }

      const result = next(req);
      if (req.operation === 'prompt' && typeof req.input === 'string') {
        return Promise.resolve(result).then((val) => {
          cache.set(`${req.operation}:${req.input}`, String(val));
          return val;
        });
      }
      if (
        req.operation === 'promptStreaming' &&
        isAsyncIterable(result) &&
        typeof req.input === 'string'
      ) {
        const key = `${req.operation}:${req.input}`;
        return (async function* () {
          let combined = '';
          for await (const chunk of result) {
            combined += String(chunk);
            yield chunk;
          }
          cache.set(key, combined);
        })();
      }
      return result;
    };

    const wrapped = wrapAiSessionWithInterceptors(session, {
      providerId: 'openai',
      model: 'gpt-4.1-mini',
      interceptors: [redactor, cachingInterceptor],
    });

    // First unary call redacts PII and hits provider
    const first = await wrapped.prompt('My SSN is 123-45-6789');
    expect(first).toBe('echo:My SSN is [REDACTED]');
    expect(providerInputs).toEqual(['My SSN is [REDACTED]']);
    expect(wrapped.lastTurnUsage?.totalTokens).toBe(30);

    // Second identical call short-circuits from cache without invoking provider
    const second = await wrapped.prompt('My SSN is 999-88-7777');
    expect(second).toBe('echo:My SSN is [REDACTED]');
    expect(providerInputs).toHaveLength(1);
    expect(wrapped.lastTurnUsage).toEqual({ durationMs: 0 });

    // First streaming call populates cache
    const stream1: string[] = [];
    for await (const chunk of wrapped.promptStreaming('SSN 111-22-3333')) {
      stream1.push(chunk);
    }
    expect(stream1.join('')).toBe('hello SSN [REDACTED]');
    expect(providerInputs).toHaveLength(2);

    // Second streaming call hits cache with zero provider latency
    const stream2: string[] = [];
    for await (const chunk of wrapped.promptStreaming('SSN 444-55-6666')) {
      stream2.push(chunk);
    }
    expect(stream2).toEqual(['hello SSN [REDACTED]']);
    expect(providerInputs).toHaveLength(2);
    expect(wrapped.lastTurnUsage).toEqual({ durationMs: 0, timeToFirstTokenMs: 0 });
  });

  it('propagates errors and aborts cleanly without leaking stream iterators', async () => {
    const observedErrors: unknown[] = [];
    let underlyingIteratorClosed = false;

    const baseSession: AiSession = {
      async prompt() {
        throw new Error('provider boom');
      },
      promptStreaming(_input, options) {
        return {
          [Symbol.asyncIterator]() {
            let count = 0;
            return {
              async next() {
                if (options?.signal?.aborted) {
                  return { done: true, value: undefined };
                }
                count += 1;
                if (count === 1) {
                  return { done: false, value: 'chunk-1' };
                }
                return { done: false, value: 'chunk-2' };
              },
              async return() {
                underlyingIteratorClosed = true;
                return { done: true, value: undefined };
              },
            };
          },
        };
      },
      async promptStructured() {
        throw new Error('structured boom');
      },
      destroy: vi.fn(),
    };

    const observer: AiInterceptorFn = (req, next) => {
      const result = next(req);
      if (isAsyncIterable(result)) {
        return (async function* () {
          try {
            for await (const chunk of result) {
              yield chunk;
            }
          } catch (err) {
            observedErrors.push(err);
            throw err;
          }
        })();
      }
      return Promise.resolve(result).catch((err) => {
        observedErrors.push(err);
        throw err;
      });
    };

    const wrapped = wrapAiSessionWithInterceptors(baseSession, {
      providerId: 'test',
      interceptors: [observer],
    });

    await expect(wrapped.prompt('fail')).rejects.toThrow('provider boom');
    expect(observedErrors).toHaveLength(1);
    expect((observedErrors[0] as Error).message).toBe('provider boom');

    const abortController = new AbortController();
    const received: string[] = [];
    for await (const chunk of wrapped.promptStreaming('cancel-me', {
      signal: abortController.signal,
    })) {
      received.push(chunk);
      abortController.abort();
    }
    expect(received).toEqual(['chunk-1']);
    expect(underlyingIteratorClosed).toBe(true);
  });

  it('runs interceptors inside Angular injection context and across all five AI primitives with reactive telemetry signals', async () => {
    const seenRequests: AiInterceptorRequest[] = [];
    const loggedTelemetry: Array<AiTurnUsage | undefined> = [];

    const diLoggingInterceptor: AiInterceptorFn = (req, next) => {
      const audit = inject(InterceptorAuditService);
      audit.records.push(`${req.operation}:${req.providerId ?? 'none'}`);
      seenRequests.push(req);

      const result = next(req);
      if (isAsyncIterable(result)) {
        return (async function* () {
          for await (const chunk of result) {
            yield chunk;
          }
          loggedTelemetry.push(req.session.lastTurnUsage);
        })();
      }
      return Promise.resolve(result).then((val) => {
        loggedTelemetry.push(req.session.lastTurnUsage);
        return val;
      });
    };

    const { provider } = createMockSession({
      includeToolTurn: true,
      includeStructuredStreaming: true,
      structuredResult: { summary: 'ok' },
      structuredStreamChunks: [{ summary: 'o' }, { summary: 'ok' }],
      toolTurnResult: { text: 'Agent done' },
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideAi(
          withProvider('mock-cloud', () => provider),
          withAiInterceptors(diLoggingInterceptor),
        ),
      ],
    });

    const audit = TestBed.inject(InterceptorAuditService);

    // 1. injectLanguageModel
    const lm = TestBed.runInInjectionContext(() =>
      injectLanguageModel({ provider: 'mock-cloud', model: 'test-model' }),
    );
    expect(lm.lastTurnUsage?.()).toBeNull();
    expect(lm.cumulativeUsage?.()).toBeNull();
    await expect(lm.prompt('hello')).resolves.toBe('echo:hello');
    expect(lm.lastTurnUsage?.()).toEqual({
      inputTokens: 10,
      outputTokens: 20,
      totalTokens: 30,
      durationMs: 12,
      timeToFirstTokenMs: 4,
    });
    expect(lm.cumulativeUsage?.()).toEqual({
      inputTokens: 10,
      outputTokens: 20,
      totalTokens: 30,
      turnCount: 1,
    });
    lm.reset();
    expect(lm.lastTurnUsage?.()).toBeNull();
    expect(lm.cumulativeUsage?.()).toBeNull();

    // 2. injectChat
    const chat = TestBed.runInInjectionContext(() => injectChat({ provider: 'mock-cloud' }));
    await chat.sendMessage('chat-hi');
    expect(chat.lastTurnUsage?.()?.totalTokens).toBe(30);
    expect(chat.cumulativeUsage?.()?.turnCount).toBe(2);
    chat.clear();
    expect(chat.lastTurnUsage?.()).toBeNull();

    // 3. injectStructuredObject
    const schema = {
      type: 'object',
      properties: { summary: { type: 'string' } },
      required: ['summary'],
    } as const;
    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ provider: 'mock-cloud', schema }),
    );
    await expect(structured.submit('summarize')).resolves.toEqual({ summary: 'ok' });
    expect(structured.lastTurnUsage?.()?.totalTokens).toBe(30);

    // 4. aiResource
    const promptSignal = signal<string | undefined>('resource-input');
    const resource = TestBed.runInInjectionContext(() =>
      aiResource({
        provider: 'mock-cloud',
        request: () => promptSignal(),
        autoPrepare: false,
      }),
    );
    await expect(resource.reload()).resolves.toBe('hello resource-input');
    expect(resource.lastTurnUsage?.()?.totalTokens).toBe(30);

    // 5. injectAiAgent
    const pingTool = defineAiTool({
      name: 'ping',
      description: 'Ping',
      execute: () => 'pong',
    });
    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({ provider: 'mock-cloud', tools: [pingTool] }),
    );
    const agentMsg = await agent.run('run agent');
    expect(agentMsg?.content).toBe('Agent done');
    expect(agent.lastTurnUsage?.()?.totalTokens).toBe(30);
    expect(agent.cumulativeUsage?.()?.turnCount).toBeGreaterThanOrEqual(1);

    expect(audit.records).toEqual([
      'prompt:mock-cloud',
      'promptStreaming:mock-cloud',
      'promptStructuredStreaming:mock-cloud',
      'promptStreaming:mock-cloud',
      'promptToolTurn:mock-cloud',
    ]);
    expect(seenRequests[0].model).toBe('test-model');
    expect(loggedTelemetry.every((u) => u?.totalTokens === 30)).toBe(true);
  });

  it('supports async interceptors wrapping streaming operations without breaking chunk delivery', async () => {
    const order: string[] = [];
    const asyncGuard: AiInterceptorFn = async (req, next) => {
      order.push('guard:start');
      await Promise.resolve();
      order.push('guard:pass');
      return next(req);
    };

    const { provider } = createMockSession({ streamChunks: ['A', 'B'] });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideAi(
          withFallbackProvider(() => provider),
          withAiInterceptors(asyncGuard),
        ),
      ],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    const result = await lm.promptStreaming('test');
    expect(result).toBe('AB');
    expect(order).toEqual(['guard:start', 'guard:pass']);
  });

  it('forwards onReasoningDelta, onCitation, lastTurnReasoning, and lastTurnCitations through wrapped sessions', async () => {
    const citation = { id: 'c-int', title: 'Ref', url: 'https://example.test/ref' };
    let lastReasoning: string | undefined;
    let lastCitations: readonly (typeof citation)[] | undefined;

    const baseSession: AiSession = {
      get lastTurnReasoning() {
        return lastReasoning;
      },
      get lastTurnCitations() {
        return lastCitations;
      },
      async prompt() {
        return 'ok';
      },
      promptStreaming(_input, options) {
        return (async function* () {
          options?.onReasoningDelta?.('Thinking...');
          options?.onCitation?.(citation);
          lastReasoning = 'Thinking...';
          lastCitations = [citation];
          yield 'Done';
        })();
      },
      async promptStructured<T>() {
        return {} as T;
      },
      destroy: vi.fn(),
    };

    const passthrough: AiInterceptorFn = (req, next) => next(req);
    const wrapped = wrapAiSessionWithInterceptors(baseSession, {
      providerId: 'mock',
      interceptors: [passthrough],
    });

    const deltas: string[] = [];
    const citations: unknown[] = [];
    let output = '';
    for await (const chunk of wrapped.promptStreaming('hi', {
      onReasoningDelta: (d) => deltas.push(d),
      onCitation: (c) => citations.push(c),
    })) {
      output += chunk;
    }

    expect(output).toBe('Done');
    expect(deltas).toEqual(['Thinking...']);
    expect(citations).toEqual([citation]);
    expect(wrapped.lastTurnReasoning).toBe('Thinking...');
    expect(wrapped.lastTurnCitations).toEqual([citation]);
  });

  it('falls back to provider.model when session options omit model and overrides when provided', async () => {
    const observedModels: Array<string | undefined> = [];
    const modelObserver: AiInterceptorFn = (req, next) => {
      observedModels.push(req.model);
      return next(req);
    };

    const { provider: baseProvider } = createMockSession();
    const providerWithModel: AiProvider = {
      ...baseProvider,
      id: 'openai',
      model: 'gpt-4o-mini',
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideAi(
          withProvider('openai', () => providerWithModel),
          withAiInterceptors(modelObserver),
        ),
      ],
    });

    const defaultModelHandle = TestBed.runInInjectionContext(() =>
      injectLanguageModel({ provider: 'openai' }),
    );
    await expect(defaultModelHandle.prompt('default-model')).resolves.toBe('echo:default-model');

    const overrideModelHandle = TestBed.runInInjectionContext(() =>
      injectLanguageModel({ provider: 'openai', model: 'gpt-4.1' }),
    );
    await expect(overrideModelHandle.prompt('override-model')).resolves.toBe('echo:override-model');

    const cloned = await defaultModelHandle.clone();
    await expect(cloned.prompt('cloned-call')).resolves.toBe('echo:cloned-call');

    expect(observedModels).toEqual(['gpt-4o-mini', 'gpt-4.1', 'gpt-4o-mini']);
  });

  it('lets outer withMiddleware(createAiTelemetryMiddleware()) observe inner interceptor short-circuits in registration order', async () => {
    let now = 1000;
    const events: string[] = [];
    const starts: AiTelemetryStartEvent[] = [];
    const finishes: AiTelemetryFinishEvent[] = [];
    const providerPrompts: AiPromptInput[] = [];
    const providerStreams: AiPromptInput[] = [];

    const { provider: baseProvider } = createMockSession({
      onPrompt: (input) => providerPrompts.push(input),
      onPromptStreaming: (input) => providerStreams.push(input),
    });
    const providerWithModel: AiProvider = {
      ...baseProvider,
      id: 'openai',
      model: 'gpt-4o-mini',
    };

    const telemetryMw = createAiTelemetryMiddleware({
      now: () => {
        now += 10;
        return now;
      },
      onStart: (e) => {
        events.push(`telemetry:start:${e.operation}`);
        starts.push(e);
      },
      onFinish: (e) => {
        events.push(`telemetry:finish:${e.operation}`);
        finishes.push(e);
      },
    });

    const shortCircuitCache: AiInterceptorFn = (req, next) => {
      events.push(`cache:${req.operation}`);
      if (req.operation === 'prompt' && req.input === 'cached-unary') {
        return Promise.resolve('from-cache-unary');
      }
      if (req.operation === 'promptStreaming' && req.input === 'cached-stream') {
        return (async function* () {
          yield 'from-cache-stream';
        })();
      }
      return next(req);
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideAi(
          withProvider('openai', () => providerWithModel),
          withMiddleware(telemetryMw),
          withAiInterceptors(shortCircuitCache),
        ),
      ],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel({ provider: 'openai' }));

    await expect(lm.prompt('cached-unary')).resolves.toBe('from-cache-unary');
    expect(providerPrompts).toHaveLength(0);

    await expect(lm.promptStreaming('cached-stream')).resolves.toBe('from-cache-stream');
    expect(providerStreams).toHaveLength(0);

    expect(events).toEqual([
      'telemetry:start:prompt',
      'cache:prompt',
      'telemetry:finish:prompt',
      'telemetry:start:promptStreaming',
      'cache:promptStreaming',
      'telemetry:finish:promptStreaming',
    ]);
    expect(starts).toHaveLength(2);
    expect(starts[0]).toMatchObject({
      operation: 'prompt',
      providerId: 'openai',
      model: 'gpt-4o-mini',
    });
    expect(starts[1]).toMatchObject({
      operation: 'promptStreaming',
      providerId: 'openai',
      model: 'gpt-4o-mini',
    });
    expect(finishes).toHaveLength(2);
    expect(finishes[0].durationMs).toBeGreaterThanOrEqual(0);
    expect(finishes[1].durationMs).toBeGreaterThanOrEqual(0);
  });

  it('invokes baseSession.promptStreaming() eagerly when wrapStream calls doStream() and propagates sync errors', async () => {
    const events: string[] = [];
    const { provider: baseProvider } = createMockSession({
      onPromptStreaming: () => {
        events.push('base:promptStreaming');
      },
    });

    const spyMiddleware: AiProviderMiddleware = {
      name: 'eager-stream-check',
      wrapStream: async ({ doStream }) => {
        events.push('mw:before-doStream');
        const stream = await doStream();
        events.push('mw:after-doStream');
        return stream;
      },
    };

    const wrapped = wrapAiProvider(baseProvider, spyMiddleware);
    const session = await wrapped.createSession();
    const chunks: string[] = [];
    for await (const chunk of session.promptStreaming('eager-check')) {
      chunks.push(chunk);
    }

    expect(chunks.join('')).toBe('hello eager-check');
    expect(events).toEqual(['mw:before-doStream', 'base:promptStreaming', 'mw:after-doStream']);

    const errors: unknown[] = [];
    const throwingProvider: AiProvider = {
      ...baseProvider,
      createSession: async () => ({
        ...(await baseProvider.createSession()),
        promptStreaming: () => {
          throw new Error('sync stream init failure');
        },
      }),
    };
    const errorCatchingMw: AiProviderMiddleware = {
      name: 'sync-error-check',
      wrapStream: async ({ doStream }) => {
        try {
          return await doStream();
        } catch (err) {
          errors.push(err);
          throw err;
        }
      },
    };
    const wrappedThrowing = wrapAiProvider(throwingProvider, errorCatchingMw);
    const throwingSession = await wrappedThrowing.createSession();

    await expect(
      (async () => {
        for await (const _chunk of throwingSession.promptStreaming('boom')) {
          // unreachable
        }
      })(),
    ).rejects.toThrow('sync stream init failure');
    expect(errors).toHaveLength(1);
  });

  it('clears lastTurnReasoning and lastTurnCitations after unary and streaming short-circuits and restores them on subsequent provider calls', async () => {
    let currentReasoning: string | undefined;
    let currentCitations: readonly { title?: string; url: string }[] | undefined;

    const { session: baseSession } = createMockSession();
    const groundedSession: AiSession = {
      ...baseSession,
      get lastTurnReasoning() {
        return currentReasoning;
      },
      get lastTurnCitations() {
        return currentCitations;
      },
      async prompt(input, options) {
        currentReasoning = `thought:${String(input)}`;
        currentCitations = [{ title: 'Docs', url: 'https://example.com/docs' }];
        return baseSession.prompt(input, options);
      },
      promptStreaming(input, options) {
        currentReasoning = `stream-thought:${String(input)}`;
        currentCitations = [{ title: 'Stream Source', url: 'https://example.com/stream' }];
        return baseSession.promptStreaming(input, options);
      },
    };

    const cacheInterceptor: AiInterceptorFn = (req, next) => {
      if (req.operation === 'prompt' && req.input === 'cached-unary') {
        return Promise.resolve('cached-answer');
      }
      if (req.operation === 'promptStreaming' && req.input === 'cached-stream') {
        return (async function* () {
          yield 'cached-';
          yield 'stream';
        })();
      }
      return next(req);
    };

    const wrapped = wrapAiSessionWithInterceptors(groundedSession, {
      providerId: 'grounded',
      interceptors: [cacheInterceptor],
    });

    // Turn 1: provider invoked -> populates reasoning & citations
    await expect(wrapped.prompt('turn-1')).resolves.toBe('echo:turn-1');
    expect(wrapped.lastTurnReasoning).toBe('thought:turn-1');
    expect(wrapped.lastTurnCitations).toEqual([{ title: 'Docs', url: 'https://example.com/docs' }]);

    // Turn 2: unary short-circuit -> must reset usage duration to 0 and clear reasoning & citations
    await expect(wrapped.prompt('cached-unary')).resolves.toBe('cached-answer');
    expect(wrapped.lastTurnUsage).toEqual({ durationMs: 0 });
    expect(wrapped.lastTurnReasoning).toBeUndefined();
    expect(wrapped.lastTurnCitations).toBeUndefined();

    // Turn 3: provider invoked via streaming -> restores reasoning & citations
    const stream1: string[] = [];
    for await (const chunk of wrapped.promptStreaming('turn-3')) {
      stream1.push(chunk);
    }
    expect(stream1.join('')).toBe('hello turn-3');
    expect(wrapped.lastTurnReasoning).toBe('stream-thought:turn-3');
    expect(wrapped.lastTurnCitations).toEqual([
      { title: 'Stream Source', url: 'https://example.com/stream' },
    ]);

    // Turn 4: streaming short-circuit -> must reset usage and clear reasoning & citations
    const stream2: string[] = [];
    for await (const chunk of wrapped.promptStreaming('cached-stream')) {
      stream2.push(chunk);
    }
    expect(stream2.join('')).toBe('cached-stream');
    expect(wrapped.lastTurnUsage).toEqual({ durationMs: 0, timeToFirstTokenMs: 0 });
    expect(wrapped.lastTurnReasoning).toBeUndefined();
    expect(wrapped.lastTurnCitations).toBeUndefined();

    // Turn 5: provider invoked again -> clears short-circuit flag
    await expect(wrapped.prompt('turn-5')).resolves.toBe('echo:turn-5');
    expect(wrapped.lastTurnReasoning).toBe('thought:turn-5');
    expect(wrapped.lastTurnCitations).toEqual([{ title: 'Docs', url: 'https://example.com/docs' }]);
  });
});
