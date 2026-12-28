import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiAvailability, AiProvider, AiSession, AiSessionOptions } from '../models/ai.types';
import {
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withToolRegistry,
} from '../providers/ai.providers';
import { defineAiTool } from '../utils/define-ai-tool';
import { injectLanguageModel } from './inject-language-model';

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

  it('deduplicates concurrent prepare() and prompt() calls into a single createSession() call', async () => {
    const sessionDeferred = createDeferred<AiSession>();
    const session = makeMockSession({ prompt: vi.fn().mockResolvedValue('Shared reply') });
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
    expect(session.destroy).not.toHaveBeenCalled();
    expect(lm.text()).toBe('Shared reply');
    expect(lm.isGenerating()).toBe(false);
  });

  it('reuses pendingSession when a second prompt supersedes the first during model download', async () => {
    const sessionDeferred = createDeferred<AiSession>();
    let capturedSignal: AbortSignal | undefined;
    const session = makeMockSession({
      prompt: vi.fn().mockImplementation(async (input: string) => `Reply: ${input}`),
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

    expect(session.prompt).toHaveBeenCalledTimes(1);
    expect(session.prompt).toHaveBeenCalledWith(
      'second',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(lm.text()).toBe('Reply: second');
    expect(lm.error()).toBeNull();
    expect(lm.isGenerating()).toBe(false);
  });

  it('aborts createSession signal, ignores late progress, destroys late session, and allows retry', async () => {
    const firstDeferred = createDeferred<AiSession>();
    const staleSession = makeMockSession();
    const freshSession = makeMockSession({ prompt: vi.fn().mockResolvedValue('Retry reply') });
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

    expect(staleSession.destroy).toHaveBeenCalledTimes(1);
    expect(lm.error()).toBeNull();

    // Retry should create a fresh session and succeed.
    const reply = await lm.prompt('retry');
    expect(reply).toBe('Retry reply');
    expect(createSession).toHaveBeenCalledTimes(2);
    expect(lm.availability()).toBe('available');
  });

  it('clears pendingSession after a failed createSession so a later call can retry', async () => {
    const freshSession = makeMockSession({ prompt: vi.fn().mockResolvedValue('Recovered') });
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
    const lateSession = makeMockSession();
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

    expect(lateSession.destroy).toHaveBeenCalledTimes(1);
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

    const session = makeMockSession({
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
    const fallback = makeMockProvider('fallback', 'available', session);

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

    const session = makeMockSession({
      prompt: vi.fn().mockImplementation(() => {
        calls += 1;
        return calls === 1 ? prompt1Deferred.promise : prompt2Deferred.promise;
      }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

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
});
