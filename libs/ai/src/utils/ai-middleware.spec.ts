import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiResource } from '../fns/ai-resource';
import { injectAiAgent } from '../fns/inject-ai-agent';
import { injectChat } from '../fns/inject-chat';
import { injectLanguageModel } from '../fns/inject-language-model';
import { injectStructuredObject } from '../fns/inject-structured-object';
import type {
  AiAgentTurnResult,
  AiFinishReason,
  AiPromptInput,
  AiPromptMessage,
  AiPromptOptions,
  AiProvider,
  AiProviderMiddleware,
  AiSession,
  AiTelemetryErrorEvent,
  AiTelemetryFinishEvent,
  AiTelemetryStartEvent,
  AiToolTurnInput,
  DeepPartial,
} from '../models/ai.types';
import {
  AI_BUILT_IN_PROVIDER,
  AI_FALLBACK_PROVIDER,
  AI_MIDDLEWARE,
  AI_PROVIDERS,
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withMiddleware,
  withProvider,
  withRoutingPolicy,
} from '../providers/ai.providers';
import { wrapAiProvider } from './ai-middleware';
import { createAiTelemetryMiddleware } from './ai-telemetry-middleware';

interface MockSessionTelemetry {
  contextUsage?: number;
  contextWindow?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  finishReason?: AiFinishReason;
}

function createMockProvider(options?: {
  kind?: 'built-in' | 'fallback';
  id?: string;
  model?: string;
  telemetry?: MockSessionTelemetry;
  onPrompt?: (input: AiPromptInput, opts?: AiPromptOptions) => Promise<string>;
  onPromptStreaming?: (input: AiPromptInput, opts?: AiPromptOptions) => AsyncIterable<string>;
  onPromptStructured?: <T>(
    input: AiPromptInput,
    constraint: object,
    opts?: AiPromptOptions,
  ) => Promise<T>;
  onPromptStructuredStreaming?: <T>(
    input: AiPromptInput,
    constraint: object,
    opts?: AiPromptOptions,
  ) => AsyncIterable<DeepPartial<T>>;
  onPromptToolTurn?: (input: AiToolTurnInput, opts?: AiPromptOptions) => Promise<AiAgentTurnResult>;
  onPromptToolTurnStreaming?: (
    input: AiToolTurnInput,
    opts?: AiPromptOptions,
  ) => AsyncIterable<AiAgentTurnResult>;
  includeOptionalMethods?: boolean;
}): {
  provider: AiProvider;
  promptSpy: ReturnType<typeof vi.fn>;
  streamSpy: ReturnType<typeof vi.fn>;
  structuredSpy: ReturnType<typeof vi.fn>;
  structuredStreamSpy: ReturnType<typeof vi.fn>;
  toolTurnSpy: ReturnType<typeof vi.fn>;
  toolTurnStreamSpy: ReturnType<typeof vi.fn>;
  telemetry: MockSessionTelemetry;
} {
  const telemetry: MockSessionTelemetry = { ...options?.telemetry };

  const promptSpy = vi.fn(async (input: AiPromptInput, opts?: AiPromptOptions): Promise<string> => {
    if (options?.onPrompt) {
      return options.onPrompt(input, opts);
    }
    return `reply:${typeof input === 'string' ? input : JSON.stringify(input)}`;
  });

  const streamSpy = vi.fn((input: AiPromptInput, opts?: AiPromptOptions): AsyncIterable<string> => {
    if (options?.onPromptStreaming) {
      return options.onPromptStreaming(input, opts);
    }
    return (async function* () {
      yield 'chunk-1:';
      if (opts?.signal?.aborted) {
        return;
      }
      yield typeof input === 'string' ? input : 'msg';
    })();
  });

  const structuredSpy = vi.fn(
    async <T>(input: AiPromptInput, constraint: object, opts?: AiPromptOptions): Promise<T> => {
      if (options?.onPromptStructured) {
        return options.onPromptStructured<T>(input, constraint, opts);
      }
      return { value: typeof input === 'string' ? input : 'structured' } as T;
    },
  );

  const structuredStreamSpy = vi.fn(
    <T>(
      input: AiPromptInput,
      constraint: object,
      opts?: AiPromptOptions,
    ): AsyncIterable<DeepPartial<T>> => {
      if (options?.onPromptStructuredStreaming) {
        return options.onPromptStructuredStreaming<T>(input, constraint, opts);
      }
      return (async function* () {
        yield { value: typeof input === 'string' ? input : 'partial' } as DeepPartial<T>;
      })();
    },
  );

  const toolTurnSpy = vi.fn(
    async (input: AiToolTurnInput, opts?: AiPromptOptions): Promise<AiAgentTurnResult> => {
      if (options?.onPromptToolTurn) {
        return options.onPromptToolTurn(input, opts);
      }
      const last = input.messages[input.messages.length - 1];
      return { text: `tool-reply:${last?.content ?? ''}` };
    },
  );

  const toolTurnStreamSpy = vi.fn(
    (input: AiToolTurnInput, opts?: AiPromptOptions): AsyncIterable<AiAgentTurnResult> => {
      if (options?.onPromptToolTurnStreaming) {
        return options.onPromptToolTurnStreaming(input, opts);
      }
      return (async function* () {
        const last = input.messages[input.messages.length - 1];
        yield { text: `tool-stream:${last?.content ?? ''}` };
      })();
    },
  );

  const includeOptional = options?.includeOptionalMethods ?? true;

  const makeSession = (): AiSession => ({
    get contextUsage() {
      return telemetry.contextUsage;
    },
    get contextWindow() {
      return telemetry.contextWindow;
    },
    get inputTokens() {
      return telemetry.inputTokens;
    },
    get outputTokens() {
      return telemetry.outputTokens;
    },
    get totalTokens() {
      return telemetry.totalTokens;
    },
    get finishReason() {
      return telemetry.finishReason;
    },
    prompt: promptSpy,
    promptStreaming: streamSpy,
    promptStructured: structuredSpy as AiSession['promptStructured'],
    ...(includeOptional
      ? {
          promptStructuredStreaming: structuredStreamSpy as AiSession['promptStructuredStreaming'],
          promptToolTurn: toolTurnSpy,
          promptToolTurnStreaming: toolTurnStreamSpy,
          measureContextUsage: async () => 42,
          append: async () => undefined,
          onContextOverflow: () => () => undefined,
          clone: async () => makeSession(),
        }
      : {}),
    destroy: () => undefined,
  });

  const provider: AiProvider = {
    kind: options?.kind ?? 'fallback',
    ...(options?.id !== undefined ? { id: options.id } : {}),
    ...(options?.model !== undefined ? { model: options.model } : {}),
    availability: async () => 'available',
    createSession: async () => makeSession(),
  };

  return {
    provider,
    promptSpy,
    streamSpy,
    structuredSpy,
    structuredStreamSpy,
    toolTurnSpy,
    toolTurnStreamSpy,
    telemetry,
  };
}

describe('wrapAiProvider() middleware composition', () => {
  it('returns the original provider unchanged when given an empty middleware list', () => {
    const { provider } = createMockProvider();
    expect(wrapAiProvider(provider, [])).toBe(provider);
  });

  it('executes multiple middlewares in deterministic order for transformParams and wrapGenerate', async () => {
    const events: string[] = [];
    const { provider, promptSpy } = createMockProvider({
      id: 'openai',
      model: 'gpt-4o-mini',
      onPrompt: async (input) => {
        events.push(`provider:${String(input)}`);
        return `ok:${String(input)}`;
      },
    });

    const m1: AiProviderMiddleware = {
      name: 'm1',
      transformParams: ({ params }) => {
        events.push('m1:transform');
        return { ...params, input: `${String(params.input)}|m1` };
      },
      wrapGenerate: async ({ doGenerate }) => {
        events.push('m1:before');
        const res = await doGenerate();
        events.push('m1:after');
        return `${String(res)}|m1-out`;
      },
    };

    const m2: AiProviderMiddleware = {
      name: 'm2',
      transformParams: ({ params }) => {
        events.push('m2:transform');
        return { ...params, input: `${String(params.input)}|m2` };
      },
      wrapGenerate: async ({ doGenerate }) => {
        events.push('m2:before');
        const res = await doGenerate();
        events.push('m2:after');
        return `${String(res)}|m2-out`;
      },
    };

    const wrapped = wrapAiProvider(provider, [m1, m2]);
    const session = await wrapped.createSession({});
    const result = await session.prompt('hello');

    expect(result).toBe('ok:hello|m1|m2|m2-out|m1-out');
    expect(promptSpy).toHaveBeenCalledWith('hello|m1|m2', undefined);
    expect(events).toEqual([
      'm1:transform',
      'm1:before',
      'm2:transform',
      'm2:before',
      'provider:hello|m1|m2',
      'm2:after',
      'm1:after',
    ]);
  });

  it('executes multiple middlewares in deterministic order for wrapStream', async () => {
    const events: string[] = [];
    const { provider } = createMockProvider({
      onPromptStreaming: (input) =>
        (async function* () {
          events.push(`provider:${String(input)}`);
          yield 'a';
          yield 'b';
        })(),
    });

    const m1: AiProviderMiddleware = {
      transformParams: ({ params }) => {
        events.push('m1:transform');
        return { ...params, input: `${String(params.input)}|m1` };
      },
      wrapStream: async ({ doStream }) => {
        events.push('m1:before');
        const stream = await doStream();
        return (async function* () {
          for await (const chunk of stream) {
            yield `[m1:${String(chunk)}]`;
          }
          events.push('m1:after');
        })();
      },
    };

    const m2: AiProviderMiddleware = {
      transformParams: ({ params }) => {
        events.push('m2:transform');
        return { ...params, input: `${String(params.input)}|m2` };
      },
      wrapStream: async ({ doStream }) => {
        events.push('m2:before');
        const stream = await doStream();
        return (async function* () {
          for await (const chunk of stream) {
            yield `(m2:${String(chunk)})`;
          }
          events.push('m2:after');
        })();
      },
    };

    const wrapped = wrapAiProvider(provider, [m1, m2]);
    const session = await wrapped.createSession({});
    const chunks: string[] = [];
    for await (const chunk of session.promptStreaming('hi')) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual(['[m1:(m2:a)]', '[m1:(m2:b)]']);
    expect(events).toEqual([
      'm1:transform',
      'm1:before',
      'm2:transform',
      'm2:before',
      'provider:hi|m1|m2',
      'm2:after',
      'm1:after',
    ]);
  });

  it('allows caching middleware to short-circuit generate and stream calls without invoking provider', async () => {
    const cache = new Map<string, string>();
    const { provider, promptSpy, streamSpy } = createMockProvider();

    const cacheMiddleware: AiProviderMiddleware = {
      name: 'cache',
      wrapGenerate: async ({ doGenerate, params }) => {
        const key = `${params.operation}:${String(params.input)}`;
        const hit = cache.get(key);
        if (hit !== undefined) {
          return hit;
        }
        const result = await doGenerate();
        if (typeof result === 'string') {
          cache.set(key, result);
        }
        return result;
      },
      wrapStream: async ({ doStream, params }) => {
        const key = `${params.operation}:${String(params.input)}`;
        const hit = cache.get(key);
        if (hit !== undefined) {
          return (async function* () {
            yield hit;
          })();
        }
        const stream = await doStream();
        return (async function* () {
          let full = '';
          for await (const chunk of stream) {
            if (typeof chunk === 'string') {
              full += chunk;
            }
            yield chunk;
          }
          cache.set(key, full);
        })();
      },
    };

    const session = await wrapAiProvider(provider, cacheMiddleware).createSession({});

    expect(await session.prompt('cached-q')).toBe('reply:cached-q');
    expect(await session.prompt('cached-q')).toBe('reply:cached-q');
    expect(promptSpy).toHaveBeenCalledTimes(1);

    const firstStream: string[] = [];
    for await (const c of session.promptStreaming('stream-q')) {
      firstStream.push(c);
    }
    const secondStream: string[] = [];
    for await (const c of session.promptStreaming('stream-q')) {
      secondStream.push(c);
    }

    expect(firstStream).toEqual(['chunk-1:', 'stream-q']);
    expect(secondStream).toEqual(['chunk-1:stream-q']);
    expect(streamSpy).toHaveBeenCalledTimes(1);
  });

  it('intercepts promptStructured, promptStructuredStreaming, promptToolTurn, and promptToolTurnStreaming', async () => {
    const seenOps: string[] = [];
    const { provider } = createMockProvider();

    const observer: AiProviderMiddleware = {
      transformParams: ({ params }) => {
        seenOps.push(params.operation);
        return params;
      },
    };

    const session = await wrapAiProvider(provider, observer).createSession({});
    const schema = { type: 'object', properties: { value: { type: 'string' } } };

    const structured = await session.promptStructured<{ value: string }>('s1', schema);
    expect(structured).toEqual({ value: 's1' });

    const partials: DeepPartial<{ value: string }>[] = [];
    for await (const p of session.promptStructuredStreaming!<{ value: string }>('s2', schema)) {
      partials.push(p);
    }
    expect(partials).toEqual([{ value: 's2' }]);

    const toolInput: AiToolTurnInput = {
      messages: [{ id: '1', role: 'user', content: 'weather?', createdAt: new Date(0) }],
      tools: [],
    };
    const toolTurn = await session.promptToolTurn!(toolInput);
    expect(toolTurn).toEqual({ text: 'tool-reply:weather?' });

    const toolChunks: AiAgentTurnResult[] = [];
    for await (const t of session.promptToolTurnStreaming!(toolInput)) {
      toolChunks.push(t);
    }
    expect(toolChunks).toEqual([{ text: 'tool-stream:weather?' }]);

    expect(seenOps).toEqual([
      'promptStructured',
      'promptStructuredStreaming',
      'promptToolTurn',
      'promptToolTurnStreaming',
    ]);
  });

  it('does not mutate caller-owned prompt messages or options objects', async () => {
    const { provider } = createMockProvider();
    const callerMessage: AiPromptMessage = Object.freeze({
      role: 'user',
      content: 'My SSN is 123-45-6789',
    });
    const callerOptions: AiPromptOptions = Object.freeze({});

    const redactor: AiProviderMiddleware = {
      transformParams: ({ params }) => {
        const msg = params.input as AiPromptMessage;
        return {
          ...params,
          input: {
            ...msg,
            content:
              typeof msg.content === 'string'
                ? msg.content.replace(/\d{3}-\d{2}-\d{4}/g, '[REDACTED]')
                : msg.content,
          },
        };
      },
    };

    const session = await wrapAiProvider(provider, redactor).createSession({});
    const reply = await session.prompt(callerMessage, callerOptions);

    expect(callerMessage.content).toBe('My SSN is 123-45-6789');
    expect(reply).toContain('[REDACTED]');
  });

  it('propagates stream errors and forwards AbortSignal cleanly when aborting wrapped streams', async () => {
    let forwardedSignal: AbortSignal | undefined;
    let cleanedUp = false;

    const { provider } = createMockProvider({
      onPromptStreaming: (_input, opts) => {
        forwardedSignal = opts?.signal;
        return (async function* () {
          try {
            yield 'first';
            yield 'second';
            yield 'third';
          } finally {
            cleanedUp = true;
          }
        })();
      },
    });

    const passthrough: AiProviderMiddleware = {
      wrapStream: async ({ doStream }) => doStream(),
    };

    const session = await wrapAiProvider(provider, passthrough).createSession({});
    const abortController = new AbortController();
    const received: string[] = [];

    for await (const chunk of session.promptStreaming('test', { signal: abortController.signal })) {
      received.push(chunk);
      abortController.abort();
    }

    expect(forwardedSignal).toBe(abortController.signal);
    expect(received).toEqual(['first']);
    expect(cleanedUp).toBe(true);

    // Pre-aborted signal should not invoke underlying provider stream
    const preAborted = new AbortController();
    preAborted.abort();
    const afterAbort: string[] = [];
    for await (const chunk of session.promptStreaming('skip', { signal: preAborted.signal })) {
      afterAbort.push(chunk);
    }
    expect(afterAbort).toEqual([]);

    // Stream errors must propagate unchanged
    const errorProvider = createMockProvider({
      onPromptStreaming: () =>
        (async function* () {
          yield 'ok';
          throw new Error('stream-boom');
        })(),
    }).provider;

    const errSession = await wrapAiProvider(errorProvider, passthrough).createSession({});
    const errChunks: string[] = [];
    await expect(async () => {
      for await (const chunk of errSession.promptStreaming('boom')) {
        errChunks.push(chunk);
      }
    }).rejects.toThrow('stream-boom');
    expect(errChunks).toEqual(['ok']);
  });

  it('retains the middleware chain when cloning a wrapped session and preserves optional method presence', async () => {
    const calls: string[] = [];
    const { provider } = createMockProvider();
    const mw: AiProviderMiddleware = {
      transformParams: ({ params }) => {
        calls.push(String(params.input));
        return { ...params, input: `wrapped:${String(params.input)}` };
      },
    };

    const session = await wrapAiProvider(provider, mw).createSession({});
    const cloned = await session.clone!();

    expect(await cloned.prompt('from-clone')).toBe('reply:wrapped:from-clone');
    expect(calls).toEqual(['from-clone']);

    const minimal = createMockProvider({ includeOptionalMethods: false }).provider;
    const wrappedMinimal = await wrapAiProvider(minimal, mw).createSession({});
    expect(wrappedMinimal.clone).toBeUndefined();
    expect(wrappedMinimal.promptToolTurn).toBeUndefined();
    expect(wrappedMinimal.promptStructuredStreaming).toBeUndefined();
  });
});

describe('createAiTelemetryMiddleware()', () => {
  it('emits onStart and onFinish with token usage, finish reason, duration, and OTel GenAI attributes', async () => {
    let now = 1000;
    const starts: AiTelemetryStartEvent[] = [];
    const finishes: AiTelemetryFinishEvent[] = [];
    const errors: AiTelemetryErrorEvent[] = [];

    const { provider, telemetry } = createMockProvider({
      id: 'openai-compatible',
      model: 'gpt-4o-mini',
      onPrompt: async (input) => {
        now += 125;
        telemetry.inputTokens = 18;
        telemetry.outputTokens = 7;
        telemetry.totalTokens = 25;
        telemetry.finishReason = 'stop';
        return `answer:${String(input)}`;
      },
    });

    const telemetryMw = createAiTelemetryMiddleware({
      now: () => now,
      onStart: (e) => starts.push(e),
      onFinish: (e) => finishes.push(e),
      onError: (e) => errors.push(e),
    });

    const session = await wrapAiProvider(provider, telemetryMw, {
      providerId: 'openai-prod',
    }).createSession({});
    const res = await session.prompt('hi');

    expect(res).toBe('answer:hi');
    expect(errors).toHaveLength(0);
    expect(starts).toHaveLength(1);
    expect(starts[0]).toMatchObject({
      operation: 'prompt',
      type: 'generate',
      providerId: 'openai-prod',
      providerKind: 'fallback',
      model: 'gpt-4o-mini',
      startedAt: 1000,
      attributes: {
        'gen_ai.operation.name': 'prompt',
        'gen_ai.provider.name': 'openai-prod',
        'gen_ai.request.model': 'gpt-4o-mini',
      },
    });

    expect(finishes).toHaveLength(1);
    expect(finishes[0]).toMatchObject({
      durationMs: 125,
      inputTokens: 18,
      outputTokens: 7,
      totalTokens: 25,
      finishReason: 'stop',
      aborted: false,
      attributes: {
        'gen_ai.operation.name': 'prompt',
        'gen_ai.provider.name': 'openai-prod',
        'gen_ai.request.model': 'gpt-4o-mini',
        'gen_ai.usage.input_tokens': 18,
        'gen_ai.usage.output_tokens': 7,
        'gen_ai.response.finish_reasons': ['stop'],
      },
    });
  });

  it('emits onStart/onFinish for streaming and onError when generate or stream fails', async () => {
    let now = 2000;
    const finishes: AiTelemetryFinishEvent[] = [];
    const errors: AiTelemetryErrorEvent[] = [];

    const { provider, telemetry } = createMockProvider({
      id: 'anthropic',
      model: 'claude-sonnet-4-6',
      onPromptStreaming: () =>
        (async function* () {
          now += 40;
          yield 'hello ';
          now += 60;
          telemetry.inputTokens = 10;
          telemetry.outputTokens = 4;
          telemetry.totalTokens = 14;
          telemetry.finishReason = 'stop';
          yield 'world';
        })(),
      onPrompt: async () => {
        now += 15;
        throw new Error('rate-limited');
      },
    });

    const telemetryMw = createAiTelemetryMiddleware({
      now: () => now,
      onFinish: (e) => finishes.push(e),
      onError: (e) => errors.push(e),
    });

    const session = await wrapAiProvider(provider, telemetryMw).createSession({});
    const chunks: string[] = [];
    for await (const c of session.promptStreaming('stream')) {
      chunks.push(c);
    }

    expect(chunks).toEqual(['hello ', 'world']);
    expect(finishes).toHaveLength(1);
    expect(finishes[0]).toMatchObject({
      operation: 'promptStreaming',
      type: 'stream',
      durationMs: 100,
      inputTokens: 10,
      outputTokens: 4,
      totalTokens: 14,
      finishReason: 'stop',
      aborted: false,
    });

    await expect(session.prompt('fail')).rejects.toThrow('rate-limited');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      operation: 'prompt',
      type: 'generate',
      durationMs: 15,
    });
  });
});

describe('provideAi(withMiddleware(...)) DI integration', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    delete (globalThis as Record<string, unknown>)['LanguageModel'];
  });

  it('registers AI_MIDDLEWARE and applies middleware to built-in, fallback, and named providers without double-wrapping', async () => {
    const calls: string[] = [];
    const { provider: fallbackProvider } = createMockProvider({ id: 'fallback-llm' });
    const { provider: namedProvider } = createMockProvider({ id: 'openai', model: 'gpt-4o' });

    const nativeSession = {
      prompt: vi.fn(async (input: AiPromptInput) => `native:${String(input)}`),
      promptStreaming: vi.fn(() =>
        (async function* () {
          yield 'native-stream';
        })(),
      ),
      destroy: vi.fn(),
    };
    (globalThis as Record<string, unknown>)['LanguageModel'] = {
      availability: vi.fn(async () => 'available'),
      create: vi.fn(async () => nativeSession),
    };

    const mw1: AiProviderMiddleware = {
      name: 'mw1',
      transformParams: ({ params, context }) => {
        calls.push(`mw1:${context.providerId}:${params.operation}`);
        return params;
      },
    };
    const mw2: AiProviderMiddleware = {
      name: 'mw2',
      transformParams: ({ params, context }) => {
        calls.push(`mw2:${context.providerId}:${params.operation}`);
        return params;
      },
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideAi(
          withBuiltInPrompt(),
          withFallbackProvider(() => fallbackProvider),
          withProvider('openai-named', () => namedProvider),
          withMiddleware(mw1),
          withMiddleware(mw2),
        ),
      ],
    });

    const middlewares = TestBed.inject(AI_MIDDLEWARE);
    expect(middlewares).toHaveLength(2);

    const builtIn = TestBed.inject(AI_BUILT_IN_PROVIDER);
    const fallback = TestBed.inject(AI_FALLBACK_PROVIDER);
    const named = TestBed.inject(AI_PROVIDERS);

    const builtInSession = await builtIn.createSession({});
    expect(await builtInSession.prompt('hello')).toBe('native:hello');

    const fallbackSession = await fallback.createSession({});
    expect(await fallbackSession.prompt('hello')).toBe('reply:hello');

    const namedSession = await named[0].provider.createSession({});
    expect(await namedSession.prompt('hello')).toBe('reply:hello');

    expect(calls).toEqual([
      'mw1:built-in:prompt',
      'mw2:built-in:prompt',
      'mw1:fallback-llm:prompt',
      'mw2:fallback-llm:prompt',
      'mw1:openai-named:prompt',
      'mw2:openai-named:prompt',
    ]);
  });

  it('intercepts injectLanguageModel, injectChat, injectStructuredObject, aiResource, and injectAiAgent once per call', async () => {
    const intercepted: string[] = [];
    const { provider } = createMockProvider({
      id: 'cloud',
      model: 'gpt-4o-mini',
      onPrompt: async (input) => `text:${String(input)}`,
      onPromptStreaming: (input) =>
        (async function* () {
          yield `stream:${String(input)}`;
        })(),
      onPromptStructured: async <T>(input: AiPromptInput) =>
        ({ answer: `obj:${String(input)}` }) as T,
      onPromptStructuredStreaming: <T>(input: AiPromptInput) =>
        (async function* () {
          yield { answer: `obj:${String(input)}` } as DeepPartial<T>;
        })(),
      onPromptToolTurn: async () => ({ text: 'agent-done' }),
    });

    const mw: AiProviderMiddleware = {
      name: 'audit',
      transformParams: ({ params, context }) => {
        intercepted.push(`${context.providerId}:${params.operation}`);
        return params;
      },
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideAi(
          withProvider('cloud', () => provider),
          withRoutingPolicy(['cloud']),
          withMiddleware(mw),
        ),
      ],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    expect(await lm.prompt('p1')).toBe('text:p1');

    const chat = TestBed.runInInjectionContext(() => injectChat());
    await chat.sendMessage('p2');

    const schema = {
      type: 'object',
      properties: { answer: { type: 'string' } },
      required: ['answer'],
    } as const;
    const structured = TestBed.runInInjectionContext(() => injectStructuredObject({ schema }));
    await structured.submit('p3');

    const query = signal<string | undefined>('p4');
    const resource = TestBed.runInInjectionContext(() =>
      aiResource({ request: () => query(), autoPrepare: false }),
    );
    await resource.reload();

    const agent = TestBed.runInInjectionContext(() => injectAiAgent());
    await agent.run('p5');

    expect(intercepted).toEqual([
      'cloud:prompt',
      'cloud:promptStreaming',
      'cloud:promptStructuredStreaming',
      'cloud:promptStreaming',
      'cloud:promptToolTurnStreaming',
    ]);
  });

  it('forwards onReasoningDelta, onCitation, lastTurnReasoning, and lastTurnCitations through wrapped providers', async () => {
    const citation = { id: 'c-mw', title: 'MW Doc', url: 'https://example.test/mw' };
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
          options?.onReasoningDelta?.('MW thought');
          options?.onCitation?.(citation);
          lastReasoning = 'MW thought';
          lastCitations = [citation];
          yield 'MW reply';
        })();
      },
      async promptStructured<T>() {
        return {} as T;
      },
      destroy: vi.fn(),
    };

    const baseProvider: AiProvider = {
      kind: 'fallback',
      availability: async () => 'available',
      createSession: async () => baseSession,
    };

    const wrapped = wrapAiProvider(baseProvider, {
      transformParams: ({ params }) => params,
    });
    const session = await wrapped.createSession({});

    const deltas: string[] = [];
    const citations: unknown[] = [];
    let output = '';
    for await (const chunk of session.promptStreaming('hi', {
      onReasoningDelta: (d) => deltas.push(d),
      onCitation: (c) => citations.push(c),
    })) {
      output += chunk;
    }

    expect(output).toBe('MW reply');
    expect(deltas).toEqual(['MW thought']);
    expect(citations).toEqual([citation]);
    expect(session.lastTurnReasoning).toBe('MW thought');
    expect(session.lastTurnCitations).toEqual([citation]);
  });
});
