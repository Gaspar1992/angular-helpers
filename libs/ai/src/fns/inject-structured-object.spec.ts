import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { AiProvider, AiSession, AnyAiToolDescriptor, DeepPartial } from '../models/ai.types';
import {
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withToolRegistry,
} from '../providers/ai.providers';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
import { defineAiTool } from '../utils/define-ai-tool';
import { injectStructuredObject } from './inject-structured-object';

@Injectable({ providedIn: 'root' })
class RecipePantryService {
  getServings(dish: string): number {
    return dish === 'Pasta' ? 4 : 1;
  }
}

const RECIPE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    servings: { type: 'number' },
    tags: { type: 'array', items: { type: 'string' } },
  },
  required: ['title', 'servings'],
} as const;

function makeMockSession(overrides: Partial<AiSession> = {}): AiSession {
  return {
    prompt: vi.fn().mockResolvedValue('Mock reply'),
    promptStreaming: async function* () {
      yield 'Mock';
    },
    promptStructured: vi.fn().mockResolvedValue({ title: 'Pasta', servings: 4, tags: ['quick'] }),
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
        onProgress(60);
        onProgress(100);
      }
      return session;
    }),
  };
}

describe('injectStructuredObject', () => {
  afterEach(() => {
    Object.defineProperty(globalThis, 'LanguageModel', {
      value: undefined,
      configurable: true,
      writable: true,
    });
  });

  it('infers strongly typed object signal and submit return type from a const JSON Schema', async () => {
    const session = makeMockSession();
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );

    type ExpectedRecipe = { title: string; servings: number } & { tags?: string[] };
    expectTypeOf(structured.object()).toEqualTypeOf<DeepPartial<ExpectedRecipe> | undefined>();

    const result = await structured.submit('Give me a pasta recipe');
    expectTypeOf(result).toEqualTypeOf<ExpectedRecipe | undefined>();
    expect(result).toEqual({ title: 'Pasta', servings: 4, tags: ['quick'] });
  });

  it('streams progressive partial object updates when promptStructuredStreaming is supported', async () => {
    let releaseSecond!: () => void;
    const secondGate = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });

    const snapshots: unknown[] = [];
    const session = makeMockSession({
      promptStructuredStreaming: vi.fn().mockImplementation(async function* () {
        yield { title: 'Pas' };
        await secondGate;
        yield { title: 'Pasta', servings: 4, tags: ['italian'] };
      }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );

    expect(structured.object()).toBeUndefined();
    expect(structured.isLoading()).toBe(false);
    expect(structured.status()).toBe('ready');

    const pending = structured.submit('Stream pasta');
    expect(structured.status()).toBe('submitted');
    expect(structured.isLoading()).toBe(true);

    await new Promise((r) => setTimeout(r, 0));
    expect(structured.status()).toBe('streaming');
    expect(structured.isLoading()).toBe(true);
    snapshots.push(structured.object());

    releaseSecond();
    const finalResult = await pending;
    snapshots.push(structured.object());

    expect(snapshots).toEqual([
      { title: 'Pas' },
      { title: 'Pasta', servings: 4, tags: ['italian'] },
    ]);
    expect(finalResult).toEqual({ title: 'Pasta', servings: 4, tags: ['italian'] });
    expect(structured.status()).toBe('ready');
    expect(structured.isLoading()).toBe(false);
    expect(session.promptStructured).not.toHaveBeenCalled();
  });

  it('falls back automatically to promptStructured when promptStructuredStreaming is absent', async () => {
    const promptStructuredSpy = vi.fn().mockResolvedValue({ title: 'Salad', servings: 2 });
    const session = makeMockSession({
      promptStructured: promptStructuredSpy,
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );

    const result = await structured.submit('Make a salad');
    expect(promptStructuredSpy).toHaveBeenCalledWith(
      'Make a salad',
      RECIPE_SCHEMA,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(result).toEqual({ title: 'Salad', servings: 2 });
    expect(structured.object()).toEqual({ title: 'Salad', servings: 2 });
    expect(structured.status()).toBe('ready');
    expect(structured.isLoading()).toBe(false);
  });

  it('cancels streaming via stop() without setting error and preserves last partial object', async () => {
    let releaseSecond!: () => void;
    const secondGate = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });

    let capturedSignal: AbortSignal | undefined;
    const session = makeMockSession({
      promptStructuredStreaming: vi.fn().mockImplementation(async function* (_input, _s, opts) {
        capturedSignal = opts?.signal;
        yield { title: 'Partial' };
        await secondGate;
        yield { title: 'Complete', servings: 6 };
      }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );

    const pending = structured.submit('Slow recipe');
    await new Promise((r) => setTimeout(r, 0));
    expect(structured.status()).toBe('streaming');

    structured.stop();
    expect(capturedSignal?.aborted).toBe(true);
    expect(structured.status()).toBe('ready');
    expect(structured.isLoading()).toBe(false);

    releaseSecond();
    const result = await pending;
    expect(result).toBeUndefined();
    expect(structured.error()).toBeNull();
    expect(structured.object()).toEqual({ title: 'Partial' });
  });

  it('sets error signal and status on failure and supports clear() and DestroyRef cleanup', async () => {
    const session = makeMockSession({
      promptStructured: vi.fn().mockRejectedValue(new Error('Schema mismatch')),
    });
    const fallback = makeMockProvider('fallback', 'downloadable', session, true);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );

    await structured.prepare();
    expect(structured.downloadProgress()).toBe(100);
    expect(structured.availability()).toBe('available');

    await expect(structured.submit('broken')).rejects.toThrow(/Schema mismatch/);
    expect(structured.status()).toBe('error');
    expect(structured.isLoading()).toBe(false);
    expect(structured.error()).toBeInstanceOf(Error);

    structured.clear();
    expect(structured.object()).toBeUndefined();
    expect(structured.error()).toBeNull();
    expect(structured.status()).toBe('ready');

    TestBed.resetTestingModule();
    expect(session.destroy).toHaveBeenCalledTimes(1);
  });

  it('stays unavailable during SSR without invoking providers', async () => {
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

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );

    expect(structured.availability()).toBe('unavailable');
    expect(structured.providerKind()).toBe('none');
    expect(fallback.availability).not.toHaveBeenCalled();

    await expect(structured.submit('hello')).rejects.toThrow(/No AI provider/);
    expect(structured.status()).toBe('error');
  });

  it('handles explicit destroy(), prepare() failure, and AbortError thrown during streaming', async () => {
    const session = makeMockSession({
      promptStructuredStreaming: vi.fn().mockImplementation(async function* (_input, _s, opts) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        if (opts?.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        yield { title: 'Never' };
      }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );

    const pending = structured.submit('Abort me');
    structured.stop();
    await expect(pending).resolves.toBeUndefined();
    expect(structured.error()).toBeNull();
    expect(structured.status()).toBe('ready');

    structured.destroy();
    await expect(structured.prepare()).rejects.toThrow(/destroyed/);
    expect(structured.status()).toBe('error');
  });

  it('executes registered tools calling inject() through AiToolRegistry.execute() without NG0203', async () => {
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
              const pantryTool = registeredNativeTools.find((t) => t.name === 'lookup_servings');
              const servings = await pantryTool?.execute({ dish: 'Pasta' });
              return JSON.stringify({ title: 'Pasta', servings });
            }),
            destroy: vi.fn(),
          };
        }),
      },
      configurable: true,
      writable: true,
    });

    const lookupServingsTool = defineAiTool({
      name: 'lookup_servings',
      description: 'Looks up default servings for a dish',
      inputSchema: {
        type: 'object',
        properties: { dish: { type: 'string' } },
        required: ['dish'],
      } as const,
      execute: ({ dish }) => inject(RecipePantryService).getServings(dish),
    }) as unknown as AnyAiToolDescriptor;

    TestBed.configureTestingModule({
      providers: [provideAi(withBuiltInPrompt(), withToolRegistry([lookupServingsTool]))],
    });

    const registry = TestBed.inject(AiToolRegistry);
    const executeSpy = vi.spyOn(registry, 'execute');

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA, tools: 'registered' }),
    );
    const result = await structured.submit('Make pasta');

    expect(result).toEqual({ title: 'Pasta', servings: 4 });
    expect(executeSpy).toHaveBeenCalledWith('lookup_servings', { dish: 'Pasta' }, undefined);
  });

  it('forwards samplingMode, expectedInputs, expectedOutputs, and initialPrompts to provider', async () => {
    const session = makeMockSession();
    const fallback = makeMockProvider('fallback', 'available', session);
    const samplingMode = 'greedy' as const;
    const expectedInputs = [{ type: 'text' as const, languages: ['en'] }];
    const expectedOutputs = [{ type: 'text' as const, languages: ['en'] }];
    const initialPrompts = [{ role: 'user' as const, content: 'Always use metric units' }];

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({
        schema: RECIPE_SCHEMA,
        samplingMode,
        expectedInputs,
        expectedOutputs,
        initialPrompts,
      }),
    );

    await structured.prepare();

    expect(fallback.availability).toHaveBeenCalledWith({
      samplingMode,
      expectedInputs,
      expectedOutputs,
    });
    expect(fallback.createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        samplingMode,
        expectedInputs,
        expectedOutputs,
        initialPrompts,
      }),
      expect.any(Function),
    );
  });
});
