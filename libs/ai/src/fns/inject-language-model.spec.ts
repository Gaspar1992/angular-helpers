import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { AiProvider, AiSession, AnyAiToolDescriptor } from '../models/ai.types';
import {
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withToolRegistry,
} from '../providers/ai.providers';
import { defineAiTool } from '../utils/define-ai-tool';
import { injectLanguageModel } from './inject-language-model';

@Injectable({ providedIn: 'root' })
class InventoryService {
  getStock(sku: string): number {
    return sku === 'WIDGET-1' ? 42 : 0;
  }
}

function makeMockSession(overrides: Partial<AiSession> = {}): AiSession {
  return {
    prompt: vi.fn().mockResolvedValue('Mock reply'),
    promptStreaming: async function* () {
      yield 'Hello ';
      yield 'world';
    },
    promptStructured: vi.fn().mockResolvedValue({ ok: true }),
    destroy: vi.fn(),
    ...overrides,
  };
}

function makeMockProvider(
  kind: 'built-in' | 'fallback',
  status: 'available' | 'downloadable' | 'unavailable',
  session: AiSession,
  emitProgress = false,
): AiProvider {
  return {
    kind,
    availability: vi.fn().mockResolvedValue(status),
    createSession: vi.fn().mockImplementation(async (_opts, onProgress) => {
      if (emitProgress && onProgress) {
        onProgress(40);
        onProgress(100);
      }
      return session;
    }),
  };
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
    const session = makeMockSession();
    const fallback = makeMockProvider('fallback', 'available', session);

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
    expect(fallback.availability).not.toHaveBeenCalled();

    await expect(lm.prompt('hello')).rejects.toThrow(/No AI provider/);
    expect(lm.error()).toBeInstanceOf(Error);
  });

  it('does not auto-create a session until prepare() or prompt() is invoked', async () => {
    const session = makeMockSession();
    const fallback = makeMockProvider('fallback', 'downloadable', session, true);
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
    expect(fallback.createSession).not.toHaveBeenCalled();

    await lm.prepare();
    expect(fallback.createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        systemPrompt: 'Assistant',
        tools: expect.arrayContaining([expect.objectContaining({ name: 'search' })]),
      }),
      expect.any(Function),
    );
    expect(lm.downloadProgress()).toBe(100);
    expect(lm.availability()).toBe('available');
  });

  it('supports prompt, promptStreaming, promptStructured, abort, and DestroyRef cleanup', async () => {
    const session = makeMockSession();
    const fallback = makeMockProvider('fallback', 'available', session);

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
    expect(session.destroy).toHaveBeenCalledTimes(1);
  });

  it('prefers built-in provider over fallback when available', async () => {
    const builtInSession = makeMockSession({ prompt: vi.fn().mockResolvedValue('From built-in') });
    const fallbackSession = makeMockSession({ prompt: vi.fn().mockResolvedValue('From fallback') });
    const fallback = makeMockProvider('fallback', 'available', fallbackSession);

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
    expect(fallback.createSession).not.toHaveBeenCalled();
  });

  it('sets error signal and rethrows when prompt fails or handle is destroyed', async () => {
    const session = makeMockSession({
      prompt: vi.fn().mockRejectedValue(new Error('Inference failed')),
      promptStructured: vi.fn().mockRejectedValue(new Error('Bad JSON')),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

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
    const fallbackSession = makeMockSession();
    const fallback = makeMockProvider('fallback', 'available', fallbackSession);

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

    const fallback = makeMockProvider('fallback', 'available', session);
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
    const session = makeMockSession();
    const fallback = makeMockProvider('fallback', 'available', session);
    const initialPrompts = [{ role: 'user' as const, content: 'Remember my name is Ada' }];
    const samplingMode = { mode: 'top-k' as const, topK: 4, temperature: 0.5 };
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
    expect(fallback.availability).toHaveBeenCalledWith({
      samplingMode,
      expectedInputs,
      expectedOutputs,
    });
    expect(fallback.createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        systemPrompt: 'Helpful assistant',
        initialPrompts,
        samplingMode,
        expectedInputs,
        expectedOutputs,
      }),
      expect.any(Function),
    );
  });

  it('resets active session, cleans up listeners, clears signals, and allows subsequent prompts', async () => {
    const unsubscribeSpy = vi.fn();
    const firstSession = makeMockSession({
      contextUsage: 950,
      contextWindow: 1000,
      prompt: vi.fn().mockResolvedValue('First answer'),
      onContextOverflow: vi.fn(() => unsubscribeSpy),
    });
    const secondSession = makeMockSession({
      contextUsage: 40,
      contextWindow: 1000,
      prompt: vi.fn().mockResolvedValue('Fresh answer'),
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
    expect(firstSession.destroy).toHaveBeenCalledTimes(1);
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
    const clonedSession = makeMockSession({
      contextUsage: 120,
      contextWindow: 2048,
      prompt: vi.fn().mockResolvedValue('Cloned branch reply'),
    });
    const primarySession = makeMockSession({
      contextUsage: 120,
      contextWindow: 2048,
      prompt: vi.fn().mockResolvedValue('Primary reply'),
      clone: vi.fn().mockResolvedValue(clonedSession),
    });

    const nativeProvider = makeMockProvider('fallback', 'available', primarySession);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => nativeProvider))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    await lm.prepare();
    const branch = await lm.clone();

    expect(primarySession.clone).toHaveBeenCalledTimes(1);
    expect(branch.contextUsage()).toBe(120);
    expect(branch.contextWindow()).toBe(2048);
    expect(branch.providerKind()).toBe('fallback');
    expect(branch.availability()).toBe('available');

    await expect(branch.prompt('Try alternative')).resolves.toBe('Cloned branch reply');
    expect(branch.text()).toBe('Cloned branch reply');
    expect(lm.text()).toBe('');

    TestBed.resetTestingModule();
    expect(primarySession.destroy).toHaveBeenCalledTimes(1);
    expect(clonedSession.destroy).toHaveBeenCalledTimes(1);

    // Fallback provider without session.clone() creates a fresh session with the same config.
    const fallbackFirst = makeMockSession({ prompt: vi.fn().mockResolvedValue('A') });
    const fallbackSecond = makeMockSession({ prompt: vi.fn().mockResolvedValue('B') });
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
    expect(fallbackFirst.destroy).toHaveBeenCalledTimes(1);
    expect(fallbackSecond.destroy).toHaveBeenCalledTimes(1);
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

    const session = makeMockSession({
      promptStructured: vi.fn().mockResolvedValue({ summary: 'Great', score: 5 }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    const result = await lm.promptStructured('Rate this', schema);

    expectTypeOf(result).toEqualTypeOf<{ summary: string } & { score?: number }>();
    expect(result).toEqual({ summary: 'Great', score: 5 });
  });
});
