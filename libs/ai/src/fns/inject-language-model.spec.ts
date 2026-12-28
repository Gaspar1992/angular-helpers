import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiProvider, AiSession } from '../models/ai.types';
import {
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withToolRegistry,
} from '../providers/ai.providers';
import { defineAiTool } from '../utils/define-ai-tool';
import { injectLanguageModel } from './inject-language-model';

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

  it('aborts an in-flight prompt when a new prompt starts', async () => {
    const signals: (AbortSignal | undefined)[] = [];
    let resolveFirst!: (value: string) => void;
    let resolveSecond!: (value: string) => void;

    const session = makeMockSession({
      prompt: vi.fn().mockImplementation((_input, opts) => {
        signals.push(opts?.signal);
        return new Promise<string>((resolve) => {
          if (signals.length === 1) {
            resolveFirst = resolve;
          } else {
            resolveSecond = resolve;
          }
        });
      }),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    await lm.prepare();

    const firstPromise = lm.prompt('first');
    await Promise.resolve();
    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);
    expect(lm.isGenerating()).toBe(true);

    const secondPromise = lm.prompt('second');
    await Promise.resolve();
    expect(signals).toHaveLength(2);
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    resolveFirst('first-reply');
    resolveSecond('second-reply');

    await expect(firstPromise).resolves.toBe('first-reply');
    await expect(secondPromise).resolves.toBe('second-reply');
    expect(lm.isGenerating()).toBe(false);
  });

  it('resets error before clearing text in promptStreaming before chunks arrive', async () => {
    let releaseChunks!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseChunks = resolve;
    });

    const session = makeMockSession({
      prompt: vi
        .fn()
        .mockResolvedValueOnce('Previous reply')
        .mockRejectedValueOnce(new Error('Fail')),
      promptStreaming: async function* () {
        await gate;
        yield 'New ';
        yield 'stream';
      },
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());
    await lm.prompt('initial');
    expect(lm.text()).toBe('Previous reply');

    await expect(lm.prompt('fail')).rejects.toThrow(/Fail/);
    expect(lm.error()).toBeInstanceOf(Error);
    expect(lm.text()).toBe('Previous reply');

    const streamPromise = lm.promptStreaming('stream');
    expect(lm.error()).toBeNull();
    expect(lm.text()).toBe('');
    expect(lm.isGenerating()).toBe(true);

    releaseChunks();
    await expect(streamPromise).resolves.toBe('New stream');
    expect(lm.text()).toBe('New stream');
    expect(lm.isGenerating()).toBe(false);
  });

  it('captures errors and resets isGenerating across prompt, promptStreaming, and promptStructured', async () => {
    const promptErr = new Error('Prompt failed');
    const streamErr = new Error('Stream failed');
    const structuredErr = new Error('Structured failed');

    const session = makeMockSession({
      prompt: vi.fn().mockRejectedValue(promptErr),
      promptStreaming: async function* () {
        yield 'partial';
        throw streamErr;
      },
      promptStructured: vi.fn().mockRejectedValue(structuredErr),
    });
    const fallback = makeMockProvider('fallback', 'available', session);

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => fallback))],
    });

    const lm = TestBed.runInInjectionContext(() => injectLanguageModel());

    await expect(lm.prompt('a')).rejects.toBe(promptErr);
    expect(lm.error()).toBe(promptErr);
    expect(lm.isGenerating()).toBe(false);

    await expect(lm.promptStreaming('b')).rejects.toBe(streamErr);
    expect(lm.error()).toBe(streamErr);
    expect(lm.text()).toBe('partial');
    expect(lm.isGenerating()).toBe(false);

    await expect(lm.promptStructured('c', { type: 'object' })).rejects.toBe(structuredErr);
    expect(lm.error()).toBe(structuredErr);
    expect(lm.isGenerating()).toBe(false);
  });
});
