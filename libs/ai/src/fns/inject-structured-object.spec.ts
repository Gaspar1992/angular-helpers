import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createOpenAiCompatibleProvider } from '@angular-helpers/ai/providers';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  createMockAiProvider,
  createMockAiSession,
  type MockAiSession,
} from '@angular-helpers/ai/testing';
import type { AiProvider, AiSession, AnyAiToolDescriptor, DeepPartial } from '../models/ai.types';
import {
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withProvider,
  withRoutingPolicy,
  withToolRegistry,
} from '../providers/ai.providers';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
import { AiSchemaValidationError, type StandardSchemaV1 } from '@angular-helpers/ai/utils';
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

const DEFAULT_RECIPE = { title: 'Pasta', servings: 4, tags: ['quick'] };

describe('injectStructuredObject', () => {
  it('infers strongly typed object signal and submit return type from a const JSON Schema', async () => {
    const session = createMockAiSession({ structuredResponse: DEFAULT_RECIPE });
    const fallback = createMockAiProvider({ session });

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
    const session = createMockAiSession({
      structuredResponse: DEFAULT_RECIPE,
      promptStructuredStreaming: vi.fn().mockImplementation(async function* () {
        yield { title: 'Pas' };
        await secondGate;
        yield { title: 'Pasta', servings: 4, tags: ['italian'] };
      }),
    });
    const fallback = createMockAiProvider({ session });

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
    expect(session.calls.filter((c) => c.method === 'promptStructured')).toHaveLength(0);
  });

  it('falls back automatically to promptStructured when promptStructuredStreaming is absent', async () => {
    const promptStructuredSpy = vi.fn().mockResolvedValue({ title: 'Salad', servings: 2 });
    const session = createMockAiSession({
      promptStructured: promptStructuredSpy,
    });
    const fallback = createMockAiProvider({ session });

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
    const session = createMockAiSession({
      promptStructuredStreaming: vi.fn().mockImplementation(async function* (_input, _s, opts) {
        capturedSignal = opts?.signal;
        yield { title: 'Partial' };
        await secondGate;
        yield { title: 'Complete', servings: 6 };
      }),
    });
    const fallback = createMockAiProvider({ session });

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
    const session = createMockAiSession({
      promptStructured: vi.fn().mockRejectedValue(new Error('Schema mismatch')),
    });
    const fallback = createMockAiProvider({
      availability: 'downloadable',
      session,
      downloadProgressSteps: [60, 100],
    });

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
    expect(session.destroyCount).toBe(1);
  });

  it('stays unavailable during SSR without invoking providers', async () => {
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

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );

    expect(structured.availability()).toBe('unavailable');
    expect(structured.providerKind()).toBe('none');
    expect(fallback.availabilityCalls).toHaveLength(0);

    await expect(structured.submit('hello')).rejects.toThrow(/No AI provider/);
    expect(structured.status()).toBe('error');
  });

  it('handles explicit destroy(), prepare() failure, and AbortError thrown during streaming', async () => {
    const session = createMockAiSession({
      promptStructuredStreaming: vi.fn().mockImplementation(async function* (_input, _s, opts) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        if (opts?.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        yield { title: 'Never' };
      }),
    });
    const fallback = createMockAiProvider({ session });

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

  it('forwards expectedInputs, expectedOutputs, samplingMode, and initialPrompts to availability() and createSession()', async () => {
    const session = createMockAiSession();
    const fallback = createMockAiProvider({ session });
    const initialPrompts = [{ role: 'user' as const, content: 'Use metric units' }];
    const expectedInputs = [{ type: 'image' as const }, { type: 'audio' as const }];
    const expectedOutputs = [{ type: 'text' as const, languages: ['en'] }];

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({
        schema: RECIPE_SCHEMA,
        systemPrompt: 'Recipe extractor',
        initialPrompts,
        samplingMode: 'most-predictable',
        expectedInputs,
        expectedOutputs,
      }),
    );

    await structured.prepare();

    expect(fallback.availabilityCalls[0]).toEqual({
      samplingMode: 'most-predictable',
      expectedInputs,
      expectedOutputs,
    });
    expect(fallback.createSessionCalls[0]).toEqual(
      expect.objectContaining({
        systemPrompt: 'Recipe extractor',
        initialPrompts,
        samplingMode: 'most-predictable',
        expectedInputs,
        expectedOutputs,
      }),
    );
  });

  it('accepts multimodal AiPromptInput in submit() for both streaming and non-streaming sessions', async () => {
    const imageBytes = new Uint8Array([10, 20, 30]);
    const multimodalInput = [
      {
        role: 'user' as const,
        content: [
          { type: 'text' as const, value: 'Extract recipe from photo' },
          { type: 'image' as const, value: imageBytes },
        ],
      },
    ];

    const streamingSpy = vi.fn().mockImplementation(async function* () {
      yield { title: 'Tacos', servings: 3 };
    });
    const streamingSession = createMockAiSession({ promptStructuredStreaming: streamingSpy });
    const streamingProvider = createMockAiProvider({ session: streamingSession });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => streamingProvider))],
    });

    const streamingStructured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );

    const streamingResult = await streamingStructured.submit(multimodalInput);
    expect(streamingResult).toEqual({ title: 'Tacos', servings: 3 });
    expect(streamingSpy).toHaveBeenCalledWith(
      multimodalInput,
      RECIPE_SCHEMA,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    TestBed.resetTestingModule();

    const promptStructuredSpy = vi.fn().mockResolvedValue({ title: 'Soup', servings: 2 });
    const nonStreamingSession = createMockAiSession({ promptStructured: promptStructuredSpy });
    const nonStreamingProvider = createMockAiProvider({ session: nonStreamingSession });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => nonStreamingProvider))],
    });

    const nonStreamingStructured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );

    const nonStreamingResult = await nonStreamingStructured.submit(multimodalInput);
    expect(nonStreamingResult).toEqual({ title: 'Soup', servings: 2 });
    expect(promptStructuredSpy).toHaveBeenCalledWith(
      multimodalInput,
      RECIPE_SCHEMA,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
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

  it('deduplicates overlapping cold-start prepare() and submit() calls without leaking sessions', async () => {
    let releaseAvailability!: (status: 'available') => void;
    const availabilityGate = new Promise<'available'>((resolve) => {
      releaseAvailability = resolve;
    });
    let releaseSession!: () => void;
    const sessionGate = new Promise<void>((resolve) => {
      releaseSession = resolve;
    });

    const createdSessions: MockAiSession[] = [];
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn(() => availabilityGate),
      createSession: vi.fn(async () => {
        const session = createMockAiSession({ structuredResponse: DEFAULT_RECIPE });
        createdSessions.push(session);
        await sessionGate;
        return session;
      }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );
    const preparePromise = structured.prepare();
    const submitPromise = structured.submit('Make pasta');

    releaseAvailability('available');
    await Promise.resolve();
    await Promise.resolve();
    releaseSession();

    const [, result] = await Promise.all([preparePromise, submitPromise]);
    expect(result).toEqual({ title: 'Pasta', servings: 4, tags: ['quick'] });
    expect(fallback.availability).toHaveBeenCalledTimes(1);
    expect(fallback.createSession).toHaveBeenCalledTimes(1);
    expect(createdSessions).toHaveLength(1);

    structured.destroy();
    expect(createdSessions[0].destroyCount).toBe(1);
  });

  it('destroys late-resolving session when destroy() is called during cold-start creation', async () => {
    let releaseSession!: () => void;
    const sessionGate = new Promise<void>((resolve) => {
      releaseSession = resolve;
    });

    const createdSessions: MockAiSession[] = [];
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn(async () => {
        const session = createMockAiSession({ structuredResponse: DEFAULT_RECIPE });
        createdSessions.push(session);
        await sessionGate;
        return session;
      }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );
    const preparePromise = structured.prepare();
    await Promise.resolve();
    await Promise.resolve();
    expect(fallback.createSession).toHaveBeenCalledTimes(1);

    structured.destroy();
    releaseSession();

    await expect(preparePromise).rejects.toThrow(/injectStructuredObject/);
    expect(createdSessions).toHaveLength(1);
    expect(createdSessions[0].destroyCount).toBe(1);
  });

  it('rejects malformed payloads with AiSchemaValidationError in streaming and non-streaming modes', async () => {
    const invalidStreamingSession = createMockAiSession({
      promptStructuredStreaming: vi.fn().mockImplementation(async function* () {
        yield { title: 'Pasta' }; // missing required servings
      }),
    });
    const streamingProvider = createMockAiProvider({
      kind: 'fallback',
      availability: 'available',
      session: invalidStreamingSession,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => streamingProvider))],
    });

    const streamingHandle = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );

    await expect(streamingHandle.submit('Stream invalid')).rejects.toBeInstanceOf(
      AiSchemaValidationError,
    );
    expect(streamingHandle.status()).toBe('error');
    expect(streamingHandle.error()).toBeInstanceOf(AiSchemaValidationError);
    expect((streamingHandle.error() as AiSchemaValidationError).rawValue).toEqual({
      title: 'Pasta',
    });

    TestBed.resetTestingModule();

    const invalidNonStreamingSession = createMockAiSession({
      promptStructured: vi.fn().mockResolvedValue({ title: 'Pasta', servings: 'four' }),
    });
    const nonStreamingProvider = createMockAiProvider({
      kind: 'fallback',
      availability: 'available',
      session: invalidNonStreamingSession,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => nonStreamingProvider))],
    });

    const nonStreamingHandle = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );

    await expect(nonStreamingHandle.submit('Non-streaming invalid')).rejects.toBeInstanceOf(
      AiSchemaValidationError,
    );
    expect(nonStreamingHandle.status()).toBe('error');
    expect(nonStreamingHandle.error()).toBeInstanceOf(AiSchemaValidationError);
  });

  it('accepts Standard Schema v1 validators with type inference and runtime validation', async () => {
    const recipeStandardSchema: StandardSchemaV1<
      { title: string; servings: number },
      { title: string; servings: number; normalized: true }
    > = {
      '~standard': {
        version: 1,
        vendor: 'valibot',
        validate(value) {
          if (
            typeof value === 'object' &&
            value !== null &&
            typeof (value as { title?: unknown }).title === 'string' &&
            typeof (value as { servings?: unknown }).servings === 'number'
          ) {
            const v = value as { title: string; servings: number };
            return { value: { ...v, normalized: true } };
          }
          return {
            issues: [{ message: 'Invalid recipe payload', path: ['servings'] }],
          };
        },
      },
    };

    const session = createMockAiSession({
      promptStructured: vi
        .fn()
        .mockResolvedValueOnce({ title: 'Tacos', servings: 3 })
        .mockResolvedValueOnce({ title: 'Tacos', servings: 'bad' }),
    });
    const fallback = createMockAiProvider({
      kind: 'fallback',
      availability: 'available',
      session,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: recipeStandardSchema }),
    );

    const validResult = await structured.submit('Give me tacos');
    expectTypeOf(validResult).toEqualTypeOf<
      { title: string; servings: number; normalized: true } | undefined
    >();
    expect(validResult).toEqual({ title: 'Tacos', servings: 3, normalized: true });
    expect(structured.object()).toEqual({ title: 'Tacos', servings: 3, normalized: true });

    await expect(structured.submit('Give me invalid tacos')).rejects.toBeInstanceOf(
      AiSchemaValidationError,
    );
    expect(structured.error()).toBeInstanceOf(AiSchemaValidationError);
  });

  it('targets a named provider and model, fails over on createSession() error, and re-probes on clear()', async () => {
    const cloudSession = createMockAiSession({
      structuredResponse: { title: 'Cloud Soup', servings: 2 },
    });
    const cloudProvider = createMockAiProvider({
      kind: 'fallback',
      availability: 'available',
      session: cloudSession,
    });
    const localProvider = createMockAiProvider({
      kind: 'built-in',
      availability: 'available',
      session: createMockAiSession(),
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withProvider('local', () => localProvider),
          withProvider('cloud', () => cloudProvider),
        ),
      ],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({
        schema: RECIPE_SCHEMA,
        provider: 'cloud',
        model: 'gpt-4o-mini',
      }),
    );

    const result = await structured.submit('Extract recipe');
    expect(result).toEqual({ title: 'Cloud Soup', servings: 2 });
    expect(structured.providerKind()).toBe('fallback');
    expect(structured.activeProviderId?.()).toBe('cloud');
    expect(localProvider.availabilityCalls).toHaveLength(0);
    expect(cloudProvider.createSessionCalls[0]).toEqual(
      expect.objectContaining({ model: 'gpt-4o-mini' }),
    );

    // Failover + clear() re-probe
    TestBed.resetTestingModule();
    let localAvailable: 'available' | 'unavailable' = 'available';
    let localFails = true;
    const recoveredLocalSession = createMockAiSession({
      structuredResponse: { title: 'Local Pasta', servings: 4 },
    });
    const flakyLocal: AiProvider = {
      kind: 'built-in',
      availability: vi.fn(async () => localAvailable),
      createSession: vi.fn(async () => {
        if (localFails) {
          throw new Error('Local GPU error');
        }
        return recoveredLocalSession;
      }),
    };
    const fallbackCloud = createMockAiProvider({
      kind: 'fallback',
      availability: 'available',
      session: cloudSession,
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withProvider('local', () => flakyLocal),
          withProvider('cloud', () => fallbackCloud),
          withRoutingPolicy('built-in-first'),
        ),
      ],
    });

    const resilient = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );
    const failedOverResult = await resilient.submit('First recipe');
    expect(failedOverResult).toEqual({ title: 'Cloud Soup', servings: 2 });
    expect(resilient.providerKind()).toBe('fallback');
    expect(resilient.activeProviderId?.()).toBe('cloud');

    localFails = false;
    localAvailable = 'available';
    resilient.clear();
    await Promise.resolve();
    await Promise.resolve();

    expect(resilient.providerKind()).toBe('built-in');
    expect(resilient.activeProviderId?.()).toBe('local');
    const recoveredResult = await resilient.submit('Second recipe');
    expect(recoveredResult).toEqual({ title: 'Local Pasta', servings: 4 });
  });

  it('aborts pending session creation when stop() is called during prepare() without entering error state', async () => {
    let seenSignal: AbortSignal | undefined;
    let releaseSession!: () => void;
    const sessionGate = new Promise<void>((resolve) => {
      releaseSession = resolve;
    });

    const createdSessions: MockAiSession[] = [];
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn(async (options) => {
        seenSignal = options.signal;
        const session = createMockAiSession({ structuredResponse: DEFAULT_RECIPE });
        createdSessions.push(session);
        await sessionGate;
        return session;
      }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );
    const preparePromise = structured.prepare();
    await Promise.resolve();
    await Promise.resolve();

    expect(seenSignal?.aborted).toBe(false);
    structured.stop();
    expect(seenSignal?.aborted).toBe(true);

    releaseSession();
    await expect(preparePromise).rejects.toMatchObject({ name: 'AbortError' });
    expect(createdSessions[0].destroyCount).toBe(1);
    expect(structured.status()).toBe('ready');
    expect(structured.error()).toBeNull();
  });

  it('exposes initialValue immediately on object() without auto-creating a downloadable session', async () => {
    const session = createMockAiSession({ structuredResponse: DEFAULT_RECIPE });
    const fallback = createMockAiProvider({
      availability: 'downloadable',
      session,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({
        schema: RECIPE_SCHEMA,
        initialValue: { title: 'Cached Draft', servings: 2 },
      }),
    );

    await Promise.resolve();
    await Promise.resolve();

    expect(structured.object()).toEqual({ title: 'Cached Draft', servings: 2 });
    expect(structured.status()).toBe('ready');
    expect(fallback.createSessionCalls).toHaveLength(0);
  });

  it('clears error state via clearError() without erasing object() or auto-creating sessions', async () => {
    const session = createMockAiSession({
      promptStructured: vi.fn().mockRejectedValue(new Error('Provider timeout')),
    });
    const fallback = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({
        schema: RECIPE_SCHEMA,
        initialValue: { title: 'Saved Recipe', servings: 3 },
      }),
    );

    await expect(structured.submit('Update recipe')).rejects.toThrow(/Provider timeout/);
    expect(structured.status()).toBe('error');
    expect(structured.error()).toBeInstanceOf(Error);
    expect(structured.object()).toEqual({ title: 'Saved Recipe', servings: 3 });

    structured.clearError();
    expect(structured.error()).toBeNull();
    expect(structured.status()).toBe('ready');
    expect(structured.object()).toEqual({ title: 'Saved Recipe', servings: 3 });
  });

  it('invokes onFinish and onError across streaming and non-streaming paths, isolates callback errors, and skips callbacks on stop() or clear()', async () => {
    // 1. Streaming path + stop() + callback error isolation
    let releaseSecond!: () => void;
    const secondGate = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });
    let streamMode: 'ok' | 'abort' | 'invalid' = 'ok';
    const streamingSession = createMockAiSession({
      promptStructuredStreaming: vi.fn().mockImplementation(async function* () {
        if (streamMode === 'invalid') {
          yield { title: 'Missing servings' };
          return;
        }
        if (streamMode === 'abort') {
          yield { title: 'Partial' };
          await secondGate;
          yield { title: 'Pasta', servings: 4 };
          return;
        }
        yield { title: 'Pas' };
        yield { title: 'Pasta', servings: 4, tags: ['quick'] };
      }),
    });

    const onFinish = vi.fn(async () => {
      throw new Error('onFinish callback failure');
    });
    const onError = vi.fn(async () => {
      throw new Error('onError callback failure');
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(withFallbackProvider(() => createMockAiProvider({ session: streamingSession }))),
      ],
    });

    const streamingHandle = TestBed.runInInjectionContext(() =>
      injectStructuredObject({
        schema: RECIPE_SCHEMA,
        onFinish,
        onError,
      }),
    );

    const streamedResult = await streamingHandle.submit('Stream pasta');
    expect(streamedResult).toEqual({ title: 'Pasta', servings: 4, tags: ['quick'] });
    expect(streamingHandle.status()).toBe('ready');
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish).toHaveBeenCalledWith({
      object: { title: 'Pasta', servings: 4, tags: ['quick'] },
      error: undefined,
    });
    expect(onError).not.toHaveBeenCalled();

    // Validation failure triggers onError (not onFinish)
    streamMode = 'invalid';
    await expect(streamingHandle.submit('Invalid stream')).rejects.toBeInstanceOf(
      AiSchemaValidationError,
    );
    expect(streamingHandle.status()).toBe('error');
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(expect.any(AiSchemaValidationError));
    expect(onFinish).toHaveBeenCalledTimes(1);

    // Intentional stop() does NOT trigger onError or onFinish
    streamMode = 'abort';
    const pendingStop = streamingHandle.submit('Abort stream');
    await new Promise((r) => setTimeout(r, 0));
    streamingHandle.stop();
    releaseSecond();
    await expect(pendingStop).resolves.toBeUndefined();
    expect(streamingHandle.status()).toBe('ready');
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);

    // 2. Non-streaming path
    TestBed.resetTestingModule();
    const nonStreamFinish = vi.fn();
    const nonStreamError = vi.fn();
    const nonStreamingSession = createMockAiSession({
      promptStructured: vi
        .fn()
        .mockResolvedValueOnce({ title: 'Soup', servings: 2 })
        .mockRejectedValueOnce(new Error('Non-stream failure')),
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withFallbackProvider(() => createMockAiProvider({ session: nonStreamingSession })),
        ),
      ],
    });

    const nonStreamingHandle = TestBed.runInInjectionContext(() =>
      injectStructuredObject({
        schema: RECIPE_SCHEMA,
        onFinish: nonStreamFinish,
        onError: nonStreamError,
      }),
    );

    const nonStreamResult = await nonStreamingHandle.submit('Make soup');
    expect(nonStreamResult).toEqual({ title: 'Soup', servings: 2 });
    expect(nonStreamFinish).toHaveBeenCalledWith({
      object: { title: 'Soup', servings: 2 },
      error: undefined,
    });
    expect(nonStreamError).not.toHaveBeenCalled();

    await expect(nonStreamingHandle.submit('Fail soup')).rejects.toThrow('Non-stream failure');
    expect(nonStreamError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Non-stream failure' }),
    );
    expect(nonStreamFinish).toHaveBeenCalledTimes(1);
  });

  it('isolates repeated submit() calls in default stateless mode with constant 2-message payloads across 50 runs', async () => {
    const capturedMessageCounts: number[] = [];
    const capturedByteLengths: number[] = [];

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const bodyText = typeof init?.body === 'string' ? init.body : '';
      const parsed = JSON.parse(bodyText) as { messages: unknown[]; stream?: boolean };
      capturedMessageCounts.push(parsed.messages.length);
      capturedByteLengths.push(new TextEncoder().encode(bodyText).byteLength);

      const content = JSON.stringify({
        title: `Recipe #${capturedMessageCounts.length}`,
        servings: 2,
      });

      if (parsed.stream) {
        const sse =
          `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n` +
          `data: ${JSON.stringify({
            choices: [{ delta: {}, finish_reason: 'stop' }],
            usage: { prompt_tokens: 30, completion_tokens: 10, total_tokens: 40 },
          })}\n\n` +
          `data: [DONE]\n\n`;
        return new Response(sse, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }

      return new Response(
        JSON.stringify({
          choices: [{ message: { content } }],
          usage: { prompt_tokens: 30, completion_tokens: 10, total_tokens: 40 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const provider = createOpenAiCompatibleProvider({
      baseUrl: 'https://api.example.test/v1',
      apiKey: 'test-key',
      model: 'gpt-4o-mini',
      fetch: fetchMock as unknown as typeof fetch,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({
        schema: RECIPE_SCHEMA,
        systemPrompt: 'Extract recipe JSON.',
      }),
    );

    for (let i = 1; i <= 50; i += 1) {
      const result = await structured.submit(`Recipe prompt #${i}`);
      expect(result).toEqual({ title: `Recipe #${i}`, servings: 2 });
    }

    expect(capturedMessageCounts).toHaveLength(50);
    expect(capturedMessageCounts.every((count) => count === 2)).toBe(true);
    expect(Math.max(...capturedByteLengths)).toBeLessThan(1000);
    expect(structured.lastTurnUsage?.()).toMatchObject({
      inputTokens: 30,
      outputTokens: 10,
      totalTokens: 40,
    });
    expect(structured.cumulativeUsage?.()).toEqual({
      inputTokens: 1500,
      outputTokens: 500,
      totalTokens: 2000,
      turnCount: 50,
    });

    structured.clear();
    expect(structured.lastTurnUsage?.()).toBeNull();
    expect(structured.cumulativeUsage?.()).toBeNull();
  });

  it('retains prior turns across submit() calls in sessionMode: stateful and resets on clear()', async () => {
    const capturedMessageCounts: number[] = [];

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const bodyText = typeof init?.body === 'string' ? init.body : '';
      const parsed = JSON.parse(bodyText) as { messages: unknown[]; stream?: boolean };
      capturedMessageCounts.push(parsed.messages.length);

      const content = JSON.stringify({
        title: `Turn ${capturedMessageCounts.length}`,
        servings: capturedMessageCounts.length,
      });

      if (parsed.stream) {
        const sse =
          `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n` + `data: [DONE]\n\n`;
        return new Response(sse, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }

      return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const provider = createOpenAiCompatibleProvider({
      baseUrl: 'https://api.example.test/v1',
      apiKey: 'test-key',
      model: 'gpt-4o-mini',
      fetch: fetchMock as unknown as typeof fetch,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({
        schema: RECIPE_SCHEMA,
        systemPrompt: 'Refine recipe across turns.',
        sessionMode: 'stateful',
      }),
    );

    await structured.submit('Draft pasta');
    await structured.submit('Make it vegetarian');
    await structured.submit('Double servings');

    expect(capturedMessageCounts).toEqual([2, 4, 6]);

    structured.clear();
    await structured.submit('Start fresh');
    expect(capturedMessageCounts).toEqual([2, 4, 6, 2]);
  });

  it('clones warmed base session per submit and immediately destroys ephemeral sessions on stop(), supersede, and destroy()', async () => {
    let releaseSlow!: () => void;
    const slowGate = new Promise<void>((resolve) => {
      releaseSlow = resolve;
    });
    let releaseDestroyWait!: () => void;
    const destroyWaitGate = new Promise<void>((resolve) => {
      releaseDestroyWait = resolve;
    });

    const cloneDestroys: Array<ReturnType<typeof vi.fn>> = [];
    const basePromptSpy = vi.fn();
    const baseDestroySpy = vi.fn();
    let cloneIndex = 0;

    const baseSession: AiSession = {
      prompt: basePromptSpy,
      promptStreaming: basePromptSpy,
      promptStructured: basePromptSpy,
      destroy: baseDestroySpy,
      clone: vi.fn(async () => {
        cloneIndex += 1;
        const idx = cloneIndex;
        const destroy = vi.fn();
        cloneDestroys.push(destroy);
        const turnUsage = {
          inputTokens: idx * 10,
          outputTokens: idx * 5,
          totalTokens: idx * 15,
          durationMs: 12,
        };
        return {
          prompt: vi.fn(),
          promptStreaming: vi.fn(),
          promptStructured: vi.fn(),
          promptStructuredStreaming: vi.fn().mockImplementation(async function* (input: string) {
            if (input === 'slow-supersede') {
              yield { title: 'Slow' };
              await slowGate;
              yield { title: 'Slow Done', servings: 2 };
              return;
            }
            if (input === 'slow-destroy') {
              yield { title: 'Destroying' };
              await destroyWaitGate;
              yield { title: 'Never', servings: 1 };
              return;
            }
            yield { title: `Fast ${idx}`, servings: idx };
          }),
          get lastTurnUsage() {
            return turnUsage;
          },
          get cumulativeUsage() {
            return {
              inputTokens: turnUsage.inputTokens,
              outputTokens: turnUsage.outputTokens,
              totalTokens: turnUsage.totalTokens,
              turnCount: 1,
            };
          },
          destroy,
        };
      }),
    };

    const provider = createMockAiProvider({ session: baseSession });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const finishUsageSnapshots: unknown[] = [];
    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({
        schema: RECIPE_SCHEMA,
        onFinish: () => {
          finishUsageSnapshots.push({
            last: structured.lastTurnUsage?.(),
            cumulative: structured.cumulativeUsage?.(),
          });
        },
      }),
    );

    // prepare() warms the pristine base session once.
    await structured.prepare();
    expect(provider.createSessionCalls).toHaveLength(1);

    // Superseding an in-flight submit immediately destroys ephemeral clone #1.
    const superseded = structured.submit('slow-supersede');
    await new Promise((r) => setTimeout(r, 0));
    expect(cloneDestroys).toHaveLength(1);
    expect(cloneDestroys[0]).not.toHaveBeenCalled();

    const quickResult = await structured.submit('quick');
    expect(quickResult).toEqual({ title: 'Fast 2', servings: 2 });
    expect(cloneDestroys).toHaveLength(2);
    expect(cloneDestroys[0]).toHaveBeenCalledTimes(1);
    expect(cloneDestroys[1]).toHaveBeenCalledTimes(1);

    releaseSlow();
    await expect(superseded).resolves.toBeUndefined();
    expect(cloneDestroys[0]).toHaveBeenCalledTimes(1);

    // Usage is preserved after ephemeral clone #2 is destroyed and visible inside onFinish.
    expect(finishUsageSnapshots).toEqual([
      {
        last: { inputTokens: 20, outputTokens: 10, totalTokens: 30, durationMs: 12 },
        cumulative: { inputTokens: 20, outputTokens: 10, totalTokens: 30, turnCount: 1 },
      },
    ]);
    expect(structured.cumulativeUsage?.()).toEqual({
      inputTokens: 20,
      outputTokens: 10,
      totalTokens: 30,
      turnCount: 1,
    });

    // destroy() immediately destroys an active ephemeral clone and the warmed base session.
    const pendingDestroy = structured.submit('slow-destroy');
    await new Promise((r) => setTimeout(r, 0));
    expect(cloneDestroys).toHaveLength(3);
    expect(cloneDestroys[2]).not.toHaveBeenCalled();

    structured.destroy();
    expect(cloneDestroys[2]).toHaveBeenCalledTimes(1);
    expect(baseDestroySpy).toHaveBeenCalledTimes(1);
    expect(structured.lastTurnUsage?.()).toBeNull();
    expect(structured.cumulativeUsage?.()).toBeNull();

    releaseDestroyWait();
    await expect(pendingDestroy).resolves.toBeUndefined();
    expect(cloneDestroys[2]).toHaveBeenCalledTimes(1);
    expect(basePromptSpy).not.toHaveBeenCalled();
    expect(provider.createSessionCalls).toHaveLength(1);
  });

  it('creates fresh ephemeral sessions per submit when provider omits clone()', async () => {
    const createdDestroys: Array<ReturnType<typeof vi.fn>> = [];
    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn(async () => {
        const id = createdDestroys.length + 1;
        const destroy = vi.fn();
        createdDestroys.push(destroy);
        const history: string[] = [];
        return {
          prompt: vi.fn(),
          promptStreaming: vi.fn(),
          promptStructured: vi.fn(async (input: string) => {
            history.push(input);
            return { title: `s${id}:len=${history.length}`, servings: id } as never;
          }),
          destroy,
        };
      }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA }),
    );

    expect(await structured.submit('first')).toEqual({ title: 's1:len=1', servings: 1 });
    expect(createdDestroys[0]).toHaveBeenCalledTimes(1);

    expect(await structured.submit('second')).toEqual({ title: 's2:len=1', servings: 2 });
    expect(createdDestroys[1]).toHaveBeenCalledTimes(1);
    expect(provider.createSession).toHaveBeenCalledTimes(2);
  });

  it('streams reasoning deltas, accumulates deduplicated citations, syncs unary metadata, and resets on new turns or clear()', async () => {
    const spanA = {
      id: 'grounding-0',
      title: 'Recipes',
      url: 'https://recipes.example/pasta',
      snippet: 'Boil water',
      startIndex: 0,
      endIndex: 10,
    };
    const spanB = {
      id: 'grounding-0',
      title: 'Recipes',
      url: 'https://recipes.example/pasta',
      snippet: 'Add salt',
      startIndex: 15,
      endIndex: 23,
    };

    const streamingSession: AiSession = {
      prompt: vi.fn(),
      promptStreaming: vi.fn(),
      promptStructured: vi.fn(),
      promptStructuredStreaming: vi
        .fn()
        .mockImplementation(async function* (_input, _schema, opts) {
          opts?.onReasoningDelta?.('Planning recipe... ');
          opts?.onCitation?.(spanA);
          opts?.onCitation?.({ ...spanA });
          yield { title: 'Pasta' };
          opts?.onReasoningDelta?.('Validating servings.');
          opts?.onCitation?.(spanB);
          yield { title: 'Pasta', servings: 4 };
        }),
      destroy: vi.fn(),
    };
    const streamingProvider = createMockAiProvider({
      kind: 'fallback',
      availability: 'available',
      session: streamingSession,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => streamingProvider))],
    });

    const structured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA, sessionMode: 'stateful' }),
    );

    expect(structured.reasoning()).toBe('');
    expect(structured.citations()).toEqual([]);

    await expect(structured.submit('Give me pasta')).resolves.toEqual({
      title: 'Pasta',
      servings: 4,
    });
    expect(structured.reasoning()).toBe('Planning recipe... Validating servings.');
    expect(structured.citations()).toEqual([spanA, spanB]);

    structured.clear();
    expect(structured.reasoning()).toBe('');
    expect(structured.citations()).toEqual([]);

    // Unary fallback (no promptStructuredStreaming) populates from session metadata
    TestBed.resetTestingModule();
    const unaryCitation = { id: 'src-1', title: 'Cookbook', url: 'https://recipes.example/book' };
    const unarySession: AiSession = {
      lastTurnReasoning: 'Unary structured reasoning',
      lastTurnCitations: [unaryCitation],
      prompt: vi.fn(),
      promptStreaming: vi.fn(),
      promptStructured: vi.fn().mockResolvedValue({ title: 'Soup', servings: 2 }),
      destroy: vi.fn(),
    };
    const unaryProvider = createMockAiProvider({
      kind: 'fallback',
      availability: 'available',
      session: unarySession,
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => unaryProvider))],
    });

    const unaryStructured = TestBed.runInInjectionContext(() =>
      injectStructuredObject({ schema: RECIPE_SCHEMA, sessionMode: 'stateful' }),
    );

    await expect(unaryStructured.submit('Give me soup')).resolves.toEqual({
      title: 'Soup',
      servings: 2,
    });
    expect(unaryStructured.reasoning()).toBe('Unary structured reasoning');
    expect(unaryStructured.citations()).toEqual([unaryCitation]);
  });
});
