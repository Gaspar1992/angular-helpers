import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { createMockAiProvider, createMockAiSession } from '@angular-helpers/ai/testing';
import type {
  AiAvailability,
  AiProvider,
  AiSession,
  AiSessionOptions,
  AnyAiToolDescriptor,
} from '../models/ai.types';
import {
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withProvider,
  withRoutingPolicy,
  withToolRegistry,
} from '../providers/ai.providers';
import { AiSchemaValidationError } from '@angular-helpers/ai/utils';
import { defineAiTool } from '../utils/define-ai-tool';
import { injectLanguageModel } from './inject-language-model';

@Injectable({ providedIn: 'root' })
class InventoryService {
  getStock(sku: string): number {
    return sku === 'WIDGET-1' ? 42 : 0;
  }
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(reason?: unknown): void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('injectLanguageModel', () => {
  afterEach(() => {
    Object.defineProperty(globalThis, 'LanguageModel', {
      value: undefined,
      configurable: true,
      writable: true,
    });
  });

  it('stays unavailable during SSR without calling provider methods', async () => {
    const session = createMockAiSession();
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideAi(
          withBuiltInPrompt(),
          withFallbackProvider(() => fallback),
        ),
      ],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    expect(lm.availability()).toBe('unavailable');
    expect(lm.providerKind()).toBe('none');
    expect(fallback.availabilityCalls).toHaveLength(0);

    await expect(lm.prompt('hello')).rejects.toThrow(/No AI provider/);
    expect(lm.error()).toBeInstanceOf(Error);
  });

  it('does not auto-create a session until prepare() or prompt() is invoked', async () => {
    const session = createMockAiSession();
    const fallback = createMockAiProvider({
      availability: 'downloadable',
      session,
      downloadProgressSteps: [40, 100],
    });
    const searchTool = defineAiTool({
      name: 'search',
      description: 'Search items',
      execute: () => [],
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withBuiltInPrompt(),
          withFallbackProvider(() => fallback),
          withToolRegistry([searchTool]),
        ),
      ],
    });

    const lm = TestBed.runInInjectionContext(() =>
      injectLanguageModel({ systemPrompt: 'Assistant', tools: 'registered' }),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(lm.providerKind()).toBe('fallback');
    expect(lm.availability()).toBe('downloadable');
    expect(fallback.createSessionCalls).toHaveLength(0);

    await lm.prepare();
    expect(fallback.createSessionCalls[0]).toEqual(
      expect.objectContaining({
        systemPrompt: 'Assistant',
        tools: expect.arrayContaining([expect.objectContaining({ name: 'search' })]),
      }),
    );
    expect(lm.downloadProgress()).toBe(100);
    expect(lm.availability()).toBe('available');
  });

  it('supports prompt, promptStreaming, promptStructured, abort, and DestroyRef cleanup', async () => {
    const session = createMockAiSession();
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());

    const reply = await lm.prompt('hi');
    expect(reply).toBe('Mock reply');
    expect(lm.text()).toBe('Mock reply');
    expect(lm.isGenerating()).toBe(false);

    const streamed = await lm.promptStreaming('stream');
    expect(streamed).toBe('Hello world');
    expect(lm.text()).toBe('Hello world');

    const data = await lm.promptStructured<{ ok: boolean }>('json', { type: 'object' });
    expect(data).toEqual({ ok: true });

    lm.abort();
    expect(lm.isGenerating()).toBe(false);

    TestBed.resetTestingModule();
    expect(session.destroyCount).toBe(1);
  });

  it('prefers built-in provider over fallback when available', async () => {
    const builtInSession = createMockAiSession({ promptResponse: 'From built-in' });
    const fallbackSession = createMockAiSession({ promptResponse: 'From fallback' });
    const fallback = createMockAiProvider({ session: fallbackSession });

    Object.defineProperty(globalThis, 'LanguageModel', {
      value: {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockResolvedValue(builtInSession),
      },
      configurable: true,
      writable: true,
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withBuiltInPrompt(),
          withFallbackProvider(() => fallback),
        ),
      ],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    const reply = await lm.prompt('hi');
    expect(reply).toBe('From built-in');
    expect(lm.providerKind()).toBe('built-in');
    expect(fallback.createSessionCalls).toHaveLength(0);
  });

  it('sets error signal and rethrows when prompt fails or handle is destroyed', async () => {
    const session = createMockAiSession({
      prompt: vi.fn().mockRejectedValue(new Error('Inference failed')),
      promptStructured: vi.fn().mockRejectedValue(new Error('Bad JSON')),
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    await expect(lm.prompt('boom')).rejects.toThrow(/Inference failed/);
    expect(lm.error()).toBeInstanceOf(Error);
    expect(lm.isGenerating()).toBe(false);

    await expect(lm.promptStructured('boom', {})).rejects.toThrow(/Bad JSON/);

    lm.destroy();
    await expect(lm.prepare()).rejects.toThrow(/destroyed/);
  });

  it('returns null quota signals on SSR and when fallback provider omits quota fields', async () => {
    const fallbackSession = createMockAiSession();
    const fallback = createMockAiProvider({ session: fallbackSession });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideAi(withFallbackProvider(() => fallback)),
      ],
    });

    const ssrLm = TestBed.runInInjectionContext(() => injectLanguageModel());
    expect(ssrLm.contextUsage()).toBeNull();
    expect(ssrLm.contextWindow()).toBeNull();
    expect(ssrLm.contextOverflow()).toBe(false);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const browserLm = TestBed.runInInjectionContext(() => injectLanguageModel());
    await browserLm.prompt('hello');
    expect(browserLm.contextUsage()).toBeNull();
    expect(browserLm.contextWindow()).toBeNull();
    expect(browserLm.contextOverflow()).toBe(false);
    await expect(browserLm.measureContextUsage('test')).resolves.toBeNull();
    await expect(browserLm.append('extra')).rejects.toThrow(/does not support session\.append/);
    expect(browserLm.error()).toBeInstanceOf(Error);
  });

  it('tracks contextUsage, contextWindow, contextOverflow, measureContextUsage, and append across turns', async () => {
    let usage = 100;
    const overflowListeners = new Set<() => void>();
    const unsubscribeSpy = vi.fn();

    const session: AiSession = {
      get contextUsage() {
        return usage;
      },
      get contextWindow() {
        return 4096;
      },
      prompt: vi.fn().mockImplementation(async () => {
        usage += 200;
        return 'Turn 1';
      }),
      promptStreaming: async function* () {
        yield 'Streamed';
        usage += 150;
      },
      promptStructured: vi.fn().mockImplementation(async () => {
        usage += 50;
        return { ok: true };
      }),
      measureContextUsage: vi.fn().mockResolvedValue(88),
      append: vi.fn().mockImplementation(async () => {
        usage += 300;
      }),
      onContextOverflow: vi.fn((listener: () => void) => {
        overflowListeners.add(listener);
        return () => {
          overflowListeners.delete(listener);
          unsubscribeSpy();
        };
      }),
      destroy: vi.fn(),
    };

    const fallback = createMockAiProvider({ session });
    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    await lm.prepare();
    expect(lm.contextUsage()).toBe(100);
    expect(lm.contextWindow()).toBe(4096);
    expect(lm.contextOverflow()).toBe(false);

    await expect(lm.measureContextUsage('Draft message')).resolves.toBe(88);

    await lm.prompt('Hello');
    expect(lm.contextUsage()).toBe(300);

    await lm.promptStreaming('Stream');
    expect(lm.contextUsage()).toBe(450);

    await lm.promptStructured('JSON', { type: 'object' });
    expect(lm.contextUsage()).toBe(500);

    await lm.append([{ role: 'user', content: 'Context chunk' }]);
    expect(lm.contextUsage()).toBe(800);

    for (const listener of overflowListeners) {
      listener();
    }
    expect(lm.contextOverflow()).toBe(true);

    TestBed.resetTestingModule();
    expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
    expect(session.destroy).toHaveBeenCalledTimes(1);
  });

  it('forwards initialPrompts, samplingMode, expectedInputs, and expectedOutputs to provider', async () => {
    const session = createMockAiSession();
    const fallback = createMockAiProvider({ session });
    const initialPrompts = [{ role: 'user' as const, content: 'Remember my name is Ada' }];
    const samplingMode = 'predictable';
    const expectedInputs = [{ type: 'text' as const, languages: ['en'] }];
    const expectedOutputs = [{ type: 'text' as const, languages: ['en'] }];

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() =>
      injectLanguageModel({
        systemPrompt: 'Helpful assistant',
        initialPrompts,
        samplingMode,
        expectedInputs,
        expectedOutputs,
      }),
    );

    await lm.prepare();
    expect(fallback.availabilityCalls[0]).toEqual({
      samplingMode,
      expectedInputs,
      expectedOutputs,
    });
    expect(fallback.createSessionCalls[0]).toEqual(
      expect.objectContaining({
        systemPrompt: 'Helpful assistant',
        initialPrompts,
        samplingMode,
        expectedInputs,
        expectedOutputs,
      }),
    );
  });

  it('resets active session, cleans up listeners, clears signals, and allows subsequent prompts', async () => {
    const unsubscribeSpy = vi.fn();
    const firstSession = createMockAiSession({
      contextUsage: 950,
      contextWindow: 1000,
      promptResponse: 'First answer',
      onContextOverflow: vi.fn(() => unsubscribeSpy),
    });
    const secondSession = createMockAiSession({
      contextUsage: 40,
      contextWindow: 1000,
      promptResponse: 'Fresh answer',
    });

    const createSessionSpy = vi
      .fn()
      .mockResolvedValueOnce(firstSession)
      .mockResolvedValueOnce(secondSession);

    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: createSessionSpy,
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    await expect(lm.prompt('Turn 1')).resolves.toBe('First answer');
    expect(lm.text()).toBe('First answer');
    expect(lm.contextUsage()).toBe(950);

    lm.reset();
    expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
    expect(firstSession.destroyCount).toBe(1);
    expect(lm.text()).toBe('');
    expect(lm.error()).toBeNull();
    expect(lm.contextUsage()).toBeNull();
    expect(lm.contextWindow()).toBeNull();
    expect(lm.contextOverflow()).toBe(false);
    expect(lm.isGenerating()).toBe(false);

    await expect(lm.prompt('New chat')).resolves.toBe('Fresh answer');
    expect(createSessionSpy).toHaveBeenCalledTimes(2);
    expect(lm.text()).toBe('Fresh answer');
    expect(lm.contextUsage()).toBe(40);
  });

  it('clones native session when supported, falls back to fresh session otherwise, and cleans up on DestroyRef', async () => {
    const clonedSession = createMockAiSession({
      contextUsage: 120,
      contextWindow: 2048,
      promptResponse: 'Cloned branch reply',
    });
    const cloneSpy = vi.fn().mockResolvedValue(clonedSession);
    const primarySession = createMockAiSession({
      contextUsage: 120,
      contextWindow: 2048,
      promptResponse: 'Primary reply',
      clone: cloneSpy,
    });

    const nativeProvider = createMockAiProvider({ session: primarySession });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => nativeProvider))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    await lm.prepare();
    const branch = await lm.clone();

    expect(cloneSpy).toHaveBeenCalledTimes(1);
    expect(branch.contextUsage()).toBe(120);
    expect(branch.contextWindow()).toBe(2048);
    expect(branch.providerKind()).toBe('fallback');
    expect(branch.availability()).toBe('available');

    await expect(branch.prompt('Try alternative')).resolves.toBe('Cloned branch reply');
    expect(branch.text()).toBe('Cloned branch reply');
    expect(lm.text()).toBe('');

    TestBed.resetTestingModule();
    expect(primarySession.destroyCount).toBe(1);
    expect(clonedSession.destroyCount).toBe(1);

    // Fallback provider without session.clone() creates a fresh session with the same config.
    const fallbackFirst = createMockAiSession({ promptResponse: 'A' });
    const fallbackSecond = createMockAiSession({ promptResponse: 'B' });
    const fallbackCreate = vi
      .fn()
      .mockResolvedValueOnce(fallbackFirst)
      .mockResolvedValueOnce(fallbackSecond);
    const noCloneProvider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: fallbackCreate,
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => noCloneProvider))],
    });

    const lm2 = TestBed.runInInjectionContext(() =>
      injectLanguageModel({ systemPrompt: 'Shared system' }),
    );
    await lm2.prepare();
    const branch2 = await lm2.clone();

    expect(fallbackCreate).toHaveBeenCalledTimes(2);
    expect(fallbackCreate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ systemPrompt: 'Shared system' }),
      expect.any(Function),
    );
    await expect(branch2.prompt('Hello')).resolves.toBe('B');

    TestBed.resetTestingModule();
    expect(fallbackFirst.destroyCount).toBe(1);
    expect(fallbackSecond.destroyCount).toBe(1);
  });

  it('executes registered tools inside their captured Angular DI injector through window.LanguageModel', async () => {
    interface NativeTool {
      name: string;
      execute: (args: unknown) => Promise<unknown> | unknown;
    }

    let registeredNativeTools: NativeTool[] = [];

    Object.defineProperty(globalThis, 'LanguageModel', {
      value: {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockImplementation(async (opts: { tools?: NativeTool[] }) => {
          registeredNativeTools = opts.tools ?? [];
          return {
            prompt: vi.fn().mockImplementation(async () => {
              const stockTool = registeredNativeTools.find((t) => t.name === 'check_stock');
              const count = await stockTool?.execute({ sku: 'WIDGET-1' });
              return `Stock: ${String(count)}`;
            }),
            destroy: vi.fn(),
          };
        }),
      },
      configurable: true,
      writable: true,
    });

    const checkStockTool = defineAiTool({
      name: 'check_stock',
      description: 'Checks current inventory stock for a SKU',
      inputSchema: {
        type: 'object',
        properties: { sku: { type: 'string' } },
        required: ['sku'],
      } as const,
      execute: ({ sku }) => inject(InventoryService).getStock(sku),
    }) as unknown as AnyAiToolDescriptor;

    TestBed.configureTestingModule({
      providers: [provideAi(withBuiltInPrompt(), withToolRegistry([checkStockTool]))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel({ tools: 'registered' }));
    const answer = await lm.prompt('How many WIDGET-1 left?');
    expect(answer).toBe('Stock: 42');
    expect(registeredNativeTools).toHaveLength(1);
  });

  it('infers promptStructured return type from a const JSON Schema without a manual generic', async () => {
    const schema = {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        score: { type: 'number' },
      },
      required: ['summary'],
    } as const;

    const session = createMockAiSession({
      structuredResponse: { summary: 'Great', score: 5 },
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    const result = await lm.promptStructured('Rate this', schema);

    expectTypeOf(result).toEqualTypeOf<{ summary: string } & { score?: number }>();
    expect(result).toEqual({ summary: 'Great', score: 5 });
  });

  it('deduplicates concurrent prepare() and prompt() calls into a single createSession() call', async () => {
    const sessionDeferred = createDeferred<AiSession>();
    const session = createMockAiSession({ promptResponse: 'Shared reply' });
    const createSession = vi.fn().mockImplementation(() => sessionDeferred.promise);
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('downloadable'),
      createSession,
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());

    const preparePromise = lm.prepare();
    const promptPromise = lm.prompt('hello');

    await Promise.resolve();
    await Promise.resolve();

    expect(createSession).toHaveBeenCalledTimes(1);

    sessionDeferred.resolve(session);
    const [, reply] = await Promise.all([preparePromise, promptPromise]);

    expect(reply).toBe('Shared reply');
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(session.destroyCount).toBe(0);
    expect(lm.text()).toBe('Shared reply');
    expect(lm.isGenerating()).toBe(false);
  });

  it('reuses pendingSession when a second prompt supersedes the first during model download', async () => {
    const sessionDeferred = createDeferred<AiSession>();
    let capturedSignal: AbortSignal | undefined;
    const promptSpy = vi.fn().mockImplementation(async (input: string) => `Reply: ${input}`);
    const session = createMockAiSession({
      prompt: promptSpy,
    });
    const createSession = vi.fn().mockImplementation((opts: AiSessionOptions) => {
      capturedSignal = opts.signal;
      return sessionDeferred.promise;
    });
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('downloadable'),
      createSession,
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    const firstPrompt = lm.prompt('first');
    const secondPrompt = lm.prompt('second');

    await Promise.resolve();
    await Promise.resolve();

    expect(createSession).toHaveBeenCalledTimes(1);
    expect(capturedSignal?.aborted).toBe(false);

    sessionDeferred.resolve(session);

    await expect(firstPrompt).rejects.toThrow();
    await expect(secondPrompt).resolves.toBe('Reply: second');

    expect(promptSpy).toHaveBeenCalledTimes(1);
    expect(promptSpy).toHaveBeenCalledWith(
      'second',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(lm.text()).toBe('Reply: second');
    expect(lm.error()).toBeNull();
    expect(lm.isGenerating()).toBe(false);
  });

  it('aborts createSession signal, ignores late progress, destroys late session, and allows retry', async () => {
    const firstDeferred = createDeferred<AiSession>();
    const staleSession = createMockAiSession();
    const freshSession = createMockAiSession({ promptResponse: 'Retry reply' });
    let capturedSignal: AbortSignal | undefined;
    let capturedOnProgress: ((percent: number) => void) | undefined;

    const createSession = vi
      .fn()
      .mockImplementationOnce((opts: AiSessionOptions, onProgress?: (percent: number) => void) => {
        capturedSignal = opts.signal;
        capturedOnProgress = onProgress;
        return firstDeferred.promise;
      })
      .mockResolvedValueOnce(freshSession);

    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('downloadable'),
      createSession,
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    await Promise.resolve();
    await Promise.resolve();

    const pendingPrepare = lm.prepare();
    await Promise.resolve();

    expect(capturedSignal).toBeInstanceOf(AbortSignal);
    expect(capturedSignal?.aborted).toBe(false);

    lm.abort();
    expect(capturedSignal?.aborted).toBe(true);

    capturedOnProgress?.(75);
    expect(lm.downloadProgress()).toBeNull();
    expect(lm.availability()).toBe('downloadable');

    // Simulate a custom fallback provider that ignores options.signal and resolves anyway.
    firstDeferred.resolve(staleSession);
    await expect(pendingPrepare).rejects.toThrow();

    expect(staleSession.destroyCount).toBe(1);
    expect(lm.error()).toBeNull();

    // Retry should create a fresh session and succeed.
    const reply = await lm.prompt('retry');
    expect(reply).toBe('Retry reply');
    expect(createSession).toHaveBeenCalledTimes(2);
    expect(lm.availability()).toBe('available');
  });

  it('clears pendingSession after a failed createSession so a later call can retry', async () => {
    const freshSession = createMockAiSession({ promptResponse: 'Recovered' });
    const createSession = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce(freshSession);

    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession,
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());

    await expect(lm.prepare()).rejects.toThrow(/Network error/);
    expect(lm.error()).toBeInstanceOf(Error);

    const reply = await lm.prompt('try again');
    expect(reply).toBe('Recovered');
    expect(createSession).toHaveBeenCalledTimes(2);
    expect(lm.error()).toBeNull();
  });

  it('aborts createSession, ignores progress, and destroys late session on destroy()', async () => {
    const sessionDeferred = createDeferred<AiSession>();
    const lateSession = createMockAiSession();
    let capturedSignal: AbortSignal | undefined;
    let capturedOnProgress: ((percent: number) => void) | undefined;

    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('downloadable'),
      createSession: vi
        .fn()
        .mockImplementation((opts: AiSessionOptions, onProgress?: (percent: number) => void) => {
          capturedSignal = opts.signal;
          capturedOnProgress = onProgress;
          return sessionDeferred.promise;
        }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    await Promise.resolve();
    await Promise.resolve();

    const pendingPrompt = lm.prompt('hello');
    await Promise.resolve();

    lm.destroy();
    expect(capturedSignal?.aborted).toBe(true);
    expect(lm.isGenerating()).toBe(false);

    capturedOnProgress?.(60);
    expect(lm.downloadProgress()).toBeNull();
    expect(lm.availability()).toBe('downloadable');

    sessionDeferred.resolve(lateSession);
    await expect(pendingPrompt).rejects.toThrow(/destroyed/);

    expect(lateSession.destroyCount).toBe(1);
    expect(lm.error()).toBeNull();
    expect(lm.text()).toBe('');

    // Post-destroy prompt methods reject without mutating signals.
    await expect(lm.prompt('after')).rejects.toThrow(/destroyed/);
    await expect(lm.promptStreaming('after')).rejects.toThrow(/destroyed/);
    await expect(lm.promptStructured('after', {})).rejects.toThrow(/destroyed/);
    expect(lm.error()).toBeNull();
    expect(lm.isGenerating()).toBe(false);
  });

  it('isolates isGenerating, text, and error when overlapping prompt, promptStreaming, and promptStructured calls race', async () => {
    const prompt1Deferred = createDeferred<string>();
    const prompt2Deferred = createDeferred<string>();
    const streamChunkDeferred = createDeferred<string>();
    const structured1Deferred = createDeferred<{ id: number }>();
    const structured2Deferred = createDeferred<{ id: number }>();

    let promptCalls = 0;
    let structuredCalls = 0;

    const session = createMockAiSession({
      prompt: vi.fn().mockImplementation(() => {
        promptCalls += 1;
        return promptCalls === 1 ? prompt1Deferred.promise : prompt2Deferred.promise;
      }),
      promptStreaming: async function* () {
        yield 'stream-part-1';
        yield await streamChunkDeferred.promise;
      },
      promptStructured: vi.fn().mockImplementation(() => {
        structuredCalls += 1;
        return structuredCalls === 1 ? structured1Deferred.promise : structured2Deferred.promise;
      }),
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    await lm.prepare();

    // 1. Overlapping prompt() calls: superseded call rejects and must not clobber active call.
    const p1 = lm.prompt('one');
    await Promise.resolve();
    const p2 = lm.prompt('two');
    expect(lm.isGenerating()).toBe(true);

    prompt1Deferred.reject(new Error('stale prompt error'));
    await expect(p1).rejects.toThrow(/stale prompt error/);

    expect(lm.isGenerating()).toBe(true);
    expect(lm.error()).toBeNull();

    prompt2Deferred.resolve('active reply');
    await expect(p2).resolves.toBe('active reply');
    expect(lm.text()).toBe('active reply');
    expect(lm.isGenerating()).toBe(false);

    // 2. Overlapping promptStreaming() superseded by promptStructured(): late stream chunk must not clobber text or isGenerating.
    const s1 = lm.promptStreaming('stream');
    await vi.waitFor(() => {
      expect(lm.text()).toBe('stream-part-1');
    });

    const st1 = lm.promptStructured<{ id: number }>('json-1', { type: 'object' });
    await Promise.resolve();
    const st2 = lm.promptStructured<{ id: number }>('json-2', { type: 'object' });
    expect(lm.isGenerating()).toBe(true);

    streamChunkDeferred.resolve('-late-chunk');
    await s1;
    expect(lm.text()).toBe('stream-part-1');
    expect(lm.isGenerating()).toBe(true);

    structured1Deferred.reject(new Error('stale structured error'));
    await expect(st1).rejects.toThrow(/stale structured error/);
    expect(lm.error()).toBeNull();
    expect(lm.isGenerating()).toBe(true);

    structured2Deferred.resolve({ id: 42 });
    await expect(st2).resolves.toEqual({ id: 42 });
    expect(lm.isGenerating()).toBe(false);
    expect(lm.error()).toBeNull();
  });

  it('does not clobber text when a superseded prompt() resolves after a newer prompt()', async () => {
    const prompt1Deferred = createDeferred<string>();
    const prompt2Deferred = createDeferred<string>();
    let calls = 0;

    const session = createMockAiSession({
      prompt: vi.fn().mockImplementation(() => {
        calls += 1;
        return calls === 1 ? prompt1Deferred.promise : prompt2Deferred.promise;
      }),
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    await lm.prepare();

    const p1 = lm.prompt('first');
    await Promise.resolve();
    const p2 = lm.prompt('second');

    prompt2Deferred.resolve('newer reply');
    await expect(p2).resolves.toBe('newer reply');
    expect(lm.text()).toBe('newer reply');
    expect(lm.isGenerating()).toBe(false);

    prompt1Deferred.resolve('stale reply');
    await p1;
    expect(lm.text()).toBe('newer reply');
    expect(lm.isGenerating()).toBe(false);
  });

  it('does not mutate availability or providerKind when destroyed during async availability checks', async () => {
    const builtInAvailDeferred = createDeferred<AiAvailability>();
    const fallbackAvailDeferred = createDeferred<AiAvailability>();

    Object.defineProperty(globalThis, 'LanguageModel', {
      value: {
        availability: vi.fn().mockImplementation(() => builtInAvailDeferred.promise),
        create: vi.fn(),
      },
      configurable: true,
      writable: true,
    });

    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockImplementation(() => fallbackAvailDeferred.promise),
      createSession: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withBuiltInPrompt(),
          withFallbackProvider(() => fallback),
        ),
      ],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    expect(lm.availability()).toBe('unavailable');
    expect(lm.providerKind()).toBe('none');

    lm.destroy();

    builtInAvailDeferred.resolve('available');
    fallbackAvailDeferred.resolve('available');
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(lm.availability()).toBe('unavailable');
    expect(lm.providerKind()).toBe('none');
    expect(fallback.availability).not.toHaveBeenCalled();
  });

  it('does not mutate signals when destroyed during fallback availability check', async () => {
    const fallbackAvailDeferred = createDeferred<AiAvailability>();

    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockImplementation(() => fallbackAvailDeferred.promise),
      createSession: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    lm.destroy();

    fallbackAvailDeferred.resolve('available');
    await Promise.resolve();
    await Promise.resolve();

    expect(lm.availability()).toBe('unavailable');
    expect(lm.providerKind()).toBe('none');
  });

  it('destroys cloned session if handle is destroyed during clone and rejects when no provider is available', async () => {
    const cloneDeferred = createDeferred<AiSession>();
    const lateClonedSession = createMockAiSession();
    const session = createMockAiSession({
      clone: vi.fn().mockImplementation(() => cloneDeferred.promise),
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    await lm.prepare();
    const clonePromise = lm.clone();
    lm.destroy();
    cloneDeferred.resolve(lateClonedSession);

    await expect(clonePromise).rejects.toThrow(/destroyed during session clone/);
    expect(lateClonedSession.destroyCount).toBe(1);
    await expect(lm.clone()).rejects.toThrow(/destroyed/);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [] });
    const unavailableLm = TestBed.runInInjectionContext(() => injectLanguageModel());
    await expect(unavailableLm.clone()).rejects.toThrow(/No AI provider is available/);
    expect(unavailableLm.error()).toBeInstanceOf(Error);
  });

  it('forwards multimodal AiPromptInput, assistant prefix turns, and W3C samplingMode presets', async () => {
    const promptSpy = vi.fn().mockResolvedValue('{"caption":"cat"}');
    const promptStreamingSpy = vi.fn().mockImplementation(async function* () {
      yield 'Streamed ';
      yield 'multimodal';
    });
    const promptStructuredSpy = vi.fn().mockResolvedValue({ caption: 'cat' });
    const session = createMockAiSession({
      prompt: promptSpy,
      promptStreaming: promptStreamingSpy,
      promptStructured: promptStructuredSpy,
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const expectedInputs = [{ type: 'image' as const }, { type: 'audio' as const }];
    const lm = TestBed.runInInjectionContext(() =>
      injectLanguageModel({
        samplingMode: 'predictable',
        expectedInputs,
      }),
    );

    const imageBytes = new Uint8Array([1, 2, 3, 4]);
    const audioBlob = new Blob(['clip'], { type: 'audio/webm' });
    const multimodalInput = [
      {
        role: 'user' as const,
        content: [
          { type: 'text' as const, value: 'Caption this' },
          { type: 'image' as const, value: imageBytes },
          { type: 'audio' as const, value: audioBlob },
        ],
      },
      { role: 'assistant' as const, content: '{', prefix: true },
    ];

    const expectedPromptOptions = {
      signal: expect.any(AbortSignal),
      onReasoningDelta: expect.any(Function),
      onCitation: expect.any(Function),
    };

    await expect(lm.prompt(multimodalInput)).resolves.toBe('{"caption":"cat"}');
    expect(promptSpy).toHaveBeenCalledWith(multimodalInput, expectedPromptOptions);

    await expect(lm.promptStreaming(multimodalInput)).resolves.toBe('Streamed multimodal');
    expect(promptStreamingSpy).toHaveBeenCalledWith(multimodalInput, expectedPromptOptions);

    const schema = {
      type: 'object',
      properties: { caption: { type: 'string' } },
      required: ['caption'],
    } as const;
    await expect(lm.promptStructured(multimodalInput, schema)).resolves.toEqual({ caption: 'cat' });
    expect(promptStructuredSpy).toHaveBeenCalledWith(
      multimodalInput,
      schema,
      expectedPromptOptions,
    );

    expect(fallback.availabilityCalls[0]).toEqual({
      samplingMode: 'predictable',
      expectedInputs,
    });
    expect(fallback.createSessionCalls[0]).toEqual(
      expect.objectContaining({
        samplingMode: 'predictable',
        expectedInputs,
      }),
    );
  });

  it('routes to named providers with routing policies, forwards model, and preserves activeProviderId on clone()', async () => {
    const cloudSession = createMockAiSession({ promptResponse: 'From cloud' });
    const builtInSession = createMockAiSession({ promptResponse: 'From built-in' });
    const cloudProvider = createMockAiProvider({
      kind: 'fallback',
      availability: 'available',
      session: cloudSession,
    });

    Object.defineProperty(globalThis, 'LanguageModel', {
      value: {
        availability: vi.fn().mockResolvedValue('downloadable'),
        create: vi.fn().mockResolvedValue(builtInSession),
      },
      configurable: true,
      writable: true,
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withBuiltInPrompt(),
          withProvider('cloud', () => cloudProvider),
          withRoutingPolicy('ready-first'),
        ),
      ],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel({ model: 'gpt-4o-mini' }));
    const reply = await lm.prompt('Hello');
    expect(reply).toBe('From cloud');
    expect(lm.providerKind()).toBe('fallback');
    expect(lm.activeProviderId?.()).toBe('cloud');
    expect(cloudProvider.createSessionCalls[0]).toEqual(
      expect.objectContaining({ model: 'gpt-4o-mini' }),
    );

    const cloned = await lm.clone();
    expect(cloned.activeProviderId?.()).toBe('cloud');
    expect(cloned.providerKind()).toBe('fallback');
  });

  it('automatically fails over when built-in createSession() throws and re-probes on reset()', async () => {
    let builtInStatus: AiAvailability = 'available';
    let builtInShouldFail = true;

    const builtInSession = createMockAiSession({ promptResponse: 'Local reply' });
    const cloudSession = createMockAiSession({ promptResponse: 'Cloud reply' });
    const cloudProvider = createMockAiProvider({
      kind: 'fallback',
      availability: 'available',
      session: cloudSession,
    });

    Object.defineProperty(globalThis, 'LanguageModel', {
      value: {
        availability: vi.fn(async () => builtInStatus),
        create: vi.fn(async () => {
          if (builtInShouldFail) {
            throw new Error('User gesture required');
          }
          return builtInSession;
        }),
      },
      configurable: true,
      writable: true,
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withBuiltInPrompt(),
          withProvider('cloud', () => cloudProvider),
        ),
      ],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    const reply1 = await lm.prompt('First try');
    expect(reply1).toBe('Cloud reply');
    expect(lm.providerKind()).toBe('fallback');
    expect(lm.activeProviderId?.()).toBe('cloud');

    // Now built-in recovers; reset() should clear activeProvider and re-probe
    builtInShouldFail = false;
    builtInStatus = 'available';
    lm.reset();
    await Promise.resolve();
    await Promise.resolve();

    expect(lm.providerKind()).toBe('built-in');
    expect(lm.activeProviderId?.()).toBe('built-in');

    const reply2 = await lm.prompt('Second try');
    expect(reply2).toBe('Local reply');
  });

  it('validates explicit tools forwarded through resolveSessionTools before invoking tool.execute', async () => {
    const session = createMockAiSession();
    const fallback = createMockAiProvider({ session });
    const calls: unknown[] = [];

    const setRoleTool = defineAiTool({
      name: 'set_role',
      description: 'Sets a user role to viewer or editor',
      inputSchema: {
        type: 'object',
        properties: { role: { type: 'string', enum: ['viewer', 'editor'] } },
        required: ['role'],
      } as const,
      execute: (args) => {
        calls.push(args);
        return { assigned: args.role };
      },
    }) as unknown as AnyAiToolDescriptor;

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel({ tools: [setRoleTool] }));
    await lm.prepare();

    const capturedTools = fallback.createSessionCalls[0]?.tools;
    expect(Array.isArray(capturedTools)).toBe(true);
    const forwardedTool = (capturedTools as readonly AnyAiToolDescriptor[])[0];

    await expect(forwardedTool.execute({ role: 'admin' } as never)).rejects.toBeInstanceOf(
      AiSchemaValidationError,
    );
    expect(calls).toHaveLength(0);

    await expect(forwardedTool.execute({ role: 'editor' } as never)).resolves.toEqual({
      assigned: 'editor',
    });
    expect(calls).toEqual([{ role: 'editor' }]);
  });

  it('streams reasoning deltas, accumulates deduplicated citations, syncs unary session metadata, and resets on new turns or reset()', async () => {
    const span1 = {
      id: 'grounding-0',
      title: 'Angular Signals',
      url: 'https://angular.dev/guide/signals',
      snippet: 'First span',
      startIndex: 0,
      endIndex: 10,
    };
    const span2 = {
      id: 'grounding-0',
      title: 'Angular Signals',
      url: 'https://angular.dev/guide/signals',
      snippet: 'Second span',
      startIndex: 15,
      endIndex: 26,
    };

    const session: AiSession = {
      lastTurnReasoning: 'Unary reasoning fallback',
      lastTurnCitations: [{ id: 'doc-1', title: 'Doc 1', url: 'https://angular.dev' }],
      prompt: vi.fn().mockResolvedValue('Unary reply'),
      promptStreaming: vi.fn().mockImplementation(async function* (_input, opts) {
        opts?.onReasoningDelta?.('Think 1. ');
        opts?.onCitation?.(span1);
        opts?.onCitation?.({ ...span1 });
        yield 'Hello ';
        opts?.onReasoningDelta?.('Think 2.');
        opts?.onCitation?.(span2);
        yield 'world';
      }),
      promptStructured: vi.fn().mockImplementation(async (_input, _schema, opts) => {
        opts?.onReasoningDelta?.('Structured thought');
        opts?.onCitation?.(span1);
        return { ok: true };
      }),
      destroy: vi.fn(),
    };
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    expect(lm.reasoning()).toBe('');
    expect(lm.citations()).toEqual([]);

    // Streaming captures live reasoning deltas and span-aware deduplicated citations
    await expect(lm.promptStreaming('Stream this')).resolves.toBe('Hello world');
    expect(lm.reasoning()).toBe('Think 1. Think 2.');
    expect(lm.citations()).toEqual([
      span1,
      span2,
      { id: 'doc-1', title: 'Doc 1', url: 'https://angular.dev' },
    ]);

    // New unary prompt resets prior turn metadata and populates from session metadata
    await expect(lm.prompt('Unary prompt')).resolves.toBe('Unary reply');
    expect(lm.reasoning()).toBe('Unary reasoning fallback');
    expect(lm.citations()).toEqual([{ id: 'doc-1', title: 'Doc 1', url: 'https://angular.dev' }]);

    // Structured prompt resets prior turn metadata and captures callbacks
    const result = await lm.promptStructured('Check', {
      type: 'object',
      properties: { ok: { type: 'boolean' } },
      required: ['ok'],
    } as const);
    expect(result).toEqual({ ok: true });
    expect(lm.reasoning()).toBe('Structured thought');
    expect(lm.citations()).toEqual([
      span1,
      { id: 'doc-1', title: 'Doc 1', url: 'https://angular.dev' },
    ]);

    // reset() clears reasoning and citations
    lm.reset();
    expect(lm.reasoning()).toBe('');
    expect(lm.citations()).toEqual([]);
  });
});
