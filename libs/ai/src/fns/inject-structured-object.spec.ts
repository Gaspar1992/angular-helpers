import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { AiProvider, AiSession, DeepPartial } from '../models/ai.types';
import { provideAi, withBuiltInPrompt, withFallbackProvider } from '../providers/ai.providers';
import { injectStructuredObject } from './inject-structured-object';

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

  it('deduplicates overlapping cold-start prepare() and submit() calls without leaking sessions', async () => {
    let releaseAvailability!: (status: 'available') => void;
    const availabilityGate = new Promise<'available'>((resolve) => {
      releaseAvailability = resolve;
    });
    let releaseSession!: () => void;
    const sessionGate = new Promise<void>((resolve) => {
      releaseSession = resolve;
    });

    const createdSessions: AiSession[] = [];
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn(() => availabilityGate),
      createSession: vi.fn(async () => {
        const session = makeMockSession();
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
    expect(createdSessions[0].destroy).toHaveBeenCalledTimes(1);
  });

  it('destroys late-resolving session when destroy() is called during cold-start creation', async () => {
    let releaseSession!: () => void;
    const sessionGate = new Promise<void>((resolve) => {
      releaseSession = resolve;
    });

    const createdSessions: AiSession[] = [];
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn(async () => {
        const session = makeMockSession();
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
    expect(createdSessions[0].destroy).toHaveBeenCalledTimes(1);
  });
});
