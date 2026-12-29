import { PLATFORM_ID, type EnvironmentProviders, type Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  type AiProvider,
  type AiSession,
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
} from '@angular-helpers/ai';
import {
  AI_LANGUAGE_DETECTOR_ADAPTER,
  AI_REWRITER_ADAPTER,
  AI_SUMMARIZER_ADAPTER,
  AI_TRANSLATOR_ADAPTER,
  AI_WRITER_ADAPTER,
  type AiLanguageDetectionResult,
  type AiLanguageDetectorAdapter,
  type AiRewriterAdapter,
  type AiSummarizerAdapter,
  type AiTranslatorAdapter,
  type AiWriterAdapter,
  injectLanguageDetector,
  injectRewriter,
  injectSummarizer,
  injectTranslator,
  injectWriter,
  withTaskPromptFallback,
} from './index';

type NativeGlobals = Record<string, unknown> & {
  Summarizer?: unknown;
  Translator?: unknown;
  LanguageDetector?: unknown;
  Writer?: unknown;
  Rewriter?: unknown;
  ai?: Record<string, unknown>;
};

const g = globalThis as unknown as NativeGlobals;

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function createMockAiProvider(
  overrides: Partial<{
    kind: 'built-in' | 'fallback';
    availability: 'available' | 'downloadable' | 'downloading' | 'unavailable';
    promptResult: string;
    streamChunks: string[];
    structuredResult: unknown;
    onCreateSession: (systemPrompt?: string) => void;
    onDestroy: () => void;
    emitDownloadProgress: number[];
  }> = {},
): AiProvider {
  return {
    kind: overrides.kind ?? 'fallback',
    availability: vi.fn().mockResolvedValue(overrides.availability ?? 'available'),
    createSession: vi.fn().mockImplementation(async (options, onDownloadProgress) => {
      overrides.onCreateSession?.(options.systemPrompt);
      for (const pct of overrides.emitDownloadProgress ?? []) {
        onDownloadProgress?.(pct);
      }
      const session: AiSession = {
        prompt: vi.fn().mockResolvedValue(overrides.promptResult ?? 'prompt-result'),
        promptStreaming: vi.fn().mockImplementation(async function* () {
          for (const chunk of overrides.streamChunks ?? ['chunk-1', 'chunk-2']) {
            yield chunk;
          }
        }),
        promptStructured: vi.fn().mockResolvedValue(
          overrides.structuredResult ?? {
            detections: [
              { detectedLanguage: 'es', confidence: 0.92 },
              { detectedLanguage: 'en', confidence: 0.08 },
            ],
          },
        ),
        destroy: vi.fn().mockImplementation(() => {
          overrides.onDestroy?.();
        }),
      };
      return session;
    }),
  };
}

function configureTestBed(providers: (Provider | EnvironmentProviders)[] = []): void {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers });
}

describe('@angular-helpers/ai/tasks', () => {
  afterEach(() => {
    delete g.Summarizer;
    delete g.Translator;
    delete g.LanguageDetector;
    delete g.Writer;
    delete g.Rewriter;
    delete g.ai;
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  describe('SSR safety', () => {
    it('returns unavailable on the server for all five primitives without touching window globals', async () => {
      const summarizerSpy = vi.fn().mockResolvedValue('available');
      g.Summarizer = { availability: summarizerSpy, create: vi.fn() };
      g.Translator = { availability: vi.fn().mockResolvedValue('available'), create: vi.fn() };
      g.LanguageDetector = {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn(),
      };
      g.Writer = { availability: vi.fn().mockResolvedValue('available'), create: vi.fn() };
      g.Rewriter = { availability: vi.fn().mockResolvedValue('available'), create: vi.fn() };

      const fallbackProvider = createMockAiProvider();
      configureTestBed([
        { provide: PLATFORM_ID, useValue: 'server' },
        provideAi(
          withFallbackProvider(() => fallbackProvider),
          withTaskPromptFallback(),
        ),
      ]);

      const summarizer = TestBed.runInInjectionContext(() =>
        injectSummarizer({ fallback: 'prompt' }),
      );
      const translator = TestBed.runInInjectionContext(() =>
        injectTranslator({ sourceLanguage: 'en', targetLanguage: 'es', fallback: 'prompt' }),
      );
      const detector = TestBed.runInInjectionContext(() =>
        injectLanguageDetector({ fallback: 'prompt' }),
      );
      const writer = TestBed.runInInjectionContext(() => injectWriter({ fallback: 'prompt' }));
      const rewriter = TestBed.runInInjectionContext(() => injectRewriter({ fallback: 'prompt' }));

      await flushMicrotasks();

      expect(summarizer.availability()).toBe('unavailable');
      expect(summarizer.providerKind()).toBe('none');
      expect(translator.availability()).toBe('unavailable');
      expect(detector.availability()).toBe('unavailable');
      expect(writer.availability()).toBe('unavailable');
      expect(rewriter.availability()).toBe('unavailable');
      expect(summarizerSpy).not.toHaveBeenCalled();
      expect(fallbackProvider.availability).not.toHaveBeenCalled();

      await expect(summarizer.summarize('hello')).rejects.toThrow(/unavailable/);
    });
  });

  describe('injectSummarizer', () => {
    it('probes availability passively without auto-creating a session, then summarizes and streams with download progress', async () => {
      const destroySpy = vi.fn();
      const summarizeSpy = vi.fn().mockResolvedValue('- Key point 1');
      const summarizeStreamingSpy = vi.fn().mockImplementation(async function* () {
        yield '- Point A\n';
        yield '- Point B';
      });
      const createSpy = vi
        .fn()
        .mockImplementation(async (opts?: { monitor?: (m: unknown) => void }) => {
          opts?.monitor?.({
            addEventListener: (
              _type: string,
              listener: (e: { loaded: number; total: number }) => void,
            ) => {
              listener({ loaded: 50, total: 100 });
              listener({ loaded: 100, total: 100 });
            },
          });
          return {
            summarize: summarizeSpy,
            summarizeStreaming: summarizeStreamingSpy,
            destroy: destroySpy,
          };
        });

      g.Summarizer = {
        availability: vi.fn().mockResolvedValue('after-download'),
        create: createSpy,
      };

      configureTestBed();
      const summarizer = TestBed.runInInjectionContext(() =>
        injectSummarizer({ type: 'key-points', length: 'short', format: 'markdown' }),
      );

      await flushMicrotasks();

      expect(summarizer.availability()).toBe('downloadable');
      expect(summarizer.providerKind()).toBe('built-in');
      expect(createSpy).not.toHaveBeenCalled();

      await summarizer.prepare();
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(summarizer.downloadProgress()).toBe(100);
      expect(summarizer.availability()).toBe('available');

      const result = await summarizer.summarize('Long article text', { context: 'Tech blog' });
      expect(result).toBe('- Key point 1');
      expect(summarizer.text()).toBe('- Key point 1');
      expect(summarizer.isGenerating()).toBe(false);
      expect(summarizeSpy).toHaveBeenCalledWith(
        'Long article text',
        expect.objectContaining({ context: 'Tech blog' }),
      );

      const streamed = await summarizer.summarizeStreaming('Another article');
      expect(streamed).toBe('- Point A\n- Point B');
      expect(summarizer.text()).toBe('- Point A\n- Point B');

      summarizer.reset();
      expect(summarizer.text()).toBe('');
      expect(destroySpy).toHaveBeenCalledTimes(1);
    });

    it('supports ReadableStream-like streams and falls back to non-streaming when summarizeStreaming is absent', async () => {
      const destroySpy = vi.fn();
      let idx = 0;
      const chunks = ['Hello ', 'world'];
      g.Summarizer = {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockResolvedValue({
          summarize: vi.fn().mockResolvedValue('single'),
          summarizeStreaming: vi.fn().mockReturnValue({
            getReader: () => ({
              read: async () =>
                idx < chunks.length
                  ? { done: false, value: chunks[idx++] }
                  : { done: true, value: undefined },
              releaseLock: vi.fn(),
            }),
          }),
          destroy: destroySpy,
        }),
      };

      configureTestBed();
      const summarizer = TestBed.runInInjectionContext(() => injectSummarizer());
      const out = await summarizer.summarizeStreaming('input');
      expect(out).toBe('Hello world');

      // Now test native session without summarizeStreaming
      g.Summarizer = {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockResolvedValue({
          summarize: vi.fn().mockResolvedValue('fallback-single-chunk'),
        }),
      };
      configureTestBed();
      const summarizer2 = TestBed.runInInjectionContext(() => injectSummarizer());
      expect(await summarizer2.summarizeStreaming('input')).toBe('fallback-single-chunk');
    });

    it('supports abort cancellation and DestroyRef cleanup', async () => {
      const destroySpy = vi.fn();
      let resolveFirstChunk!: () => void;
      const firstChunkYielded = new Promise<void>((resolve) => {
        resolveFirstChunk = resolve;
      });
      let releaseSecondChunk!: () => void;
      const secondChunkReady = new Promise<void>((resolve) => {
        releaseSecondChunk = resolve;
      });

      g.Summarizer = {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockResolvedValue({
          summarize: vi.fn().mockResolvedValue('ok'),
          summarizeStreaming: vi.fn().mockImplementation(async function* () {
            yield 'First ';
            resolveFirstChunk();
            await secondChunkReady;
            yield 'Second';
          }),
          destroy: destroySpy,
        }),
      };

      configureTestBed();
      const summarizer = TestBed.runInInjectionContext(() => injectSummarizer());

      const streamPromise = summarizer.summarizeStreaming('text');
      await firstChunkYielded;
      await flushMicrotasks();
      expect(summarizer.isGenerating()).toBe(true);
      expect(summarizer.text()).toBe('First ');

      summarizer.abort();
      releaseSecondChunk();
      const partial = await streamPromise;
      expect(partial).toBe('First ');
      expect(summarizer.isGenerating()).toBe(false);

      // DestroyRef cleanup via TestBed reset
      TestBed.resetTestingModule();
      expect(destroySpy).toHaveBeenCalledTimes(1);
      await expect(summarizer.summarize('after destroy')).rejects.toThrow(/destroyed/);
    });

    it('keeps prompt fallback strictly opt-in and activates via withTaskPromptFallback or per-handle option', async () => {
      const promptProvider = createMockAiProvider({
        promptResult: 'Prompt summary',
        streamChunks: ['Prompt ', 'stream'],
      });

      // 1. Disabled by default even when fallback provider is registered
      configureTestBed([provideAi(withFallbackProvider(() => promptProvider))]);
      const optOutByDefault = TestBed.runInInjectionContext(() => injectSummarizer());
      await flushMicrotasks();
      expect(optOutByDefault.availability()).toBe('unavailable');
      expect(optOutByDefault.providerKind()).toBe('none');

      // 2. Enabled per-handle with fallbackToPrompt: true
      const optInPerHandle = TestBed.runInInjectionContext(() =>
        injectSummarizer({ type: 'tldr', length: 'short', fallbackToPrompt: true }),
      );
      await flushMicrotasks();
      expect(optInPerHandle.availability()).toBe('available');
      expect(optInPerHandle.providerKind()).toBe('fallback');
      expect(await optInPerHandle.summarize('Long text')).toBe('Prompt summary');
      expect(await optInPerHandle.summarizeStreaming('Long text')).toBe('Prompt stream');

      // 3. Enabled globally via withTaskPromptFallback(), with per-handle opt-out
      configureTestBed([
        provideAi(
          withFallbackProvider(() => promptProvider),
          withTaskPromptFallback(),
        ),
      ]);
      const globalOptIn = TestBed.runInInjectionContext(() => injectSummarizer());
      const explicitOptOut = TestBed.runInInjectionContext(() =>
        injectSummarizer({ fallback: 'none' }),
      );
      await flushMicrotasks();
      expect(globalOptIn.availability()).toBe('available');
      expect(explicitOptOut.availability()).toBe('unavailable');
    });

    it('uses custom AI_SUMMARIZER_ADAPTER DI token without requiring prompt fallback', async () => {
      const customDestroy = vi.fn();
      const customAdapter: AiSummarizerAdapter = {
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn().mockResolvedValue({
          summarize: vi.fn().mockResolvedValue('Custom summary'),
          destroy: customDestroy,
        }),
      };

      configureTestBed([{ provide: AI_SUMMARIZER_ADAPTER, useValue: customAdapter }]);
      const summarizer = TestBed.runInInjectionContext(() => injectSummarizer());
      await flushMicrotasks();

      expect(summarizer.availability()).toBe('available');
      expect(summarizer.providerKind()).toBe('fallback');
      expect(await summarizer.summarize('article')).toBe('Custom summary');
      summarizer.destroy();
      expect(customDestroy).toHaveBeenCalledTimes(1);
    });
  });

  describe('injectTranslator', () => {
    it('wraps native window.Translator for non-streaming and streaming translation', async () => {
      const destroySpy = vi.fn();
      g.Translator = {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockResolvedValue({
          translate: vi.fn().mockResolvedValue('Hola mundo'),
          translateStreaming: vi.fn().mockImplementation(async function* () {
            yield 'Hola ';
            yield 'mundo';
          }),
          destroy: destroySpy,
        }),
      };

      configureTestBed();
      const translator = TestBed.runInInjectionContext(() =>
        injectTranslator({ sourceLanguage: 'en', targetLanguage: 'es' }),
      );
      await flushMicrotasks();

      expect(translator.availability()).toBe('available');
      expect(translator.providerKind()).toBe('built-in');
      expect(await translator.translate('Hello world')).toBe('Hola mundo');
      expect(translator.text()).toBe('Hola mundo');
      expect(await translator.translateStreaming('Hello world')).toBe('Hola mundo');

      translator.destroy();
      expect(destroySpy).toHaveBeenCalledTimes(1);
    });

    it('supports opt-in prompt fallback and custom AI_TRANSLATOR_ADAPTER', async () => {
      const promptProvider = createMockAiProvider({
        promptResult: 'Bonjour',
        streamChunks: ['Bon', 'jour'],
      });
      configureTestBed([
        provideAi(
          withFallbackProvider(() => promptProvider),
          withTaskPromptFallback(),
        ),
      ]);
      const translator = TestBed.runInInjectionContext(() =>
        injectTranslator({ sourceLanguage: 'en', targetLanguage: 'fr' }),
      );
      await flushMicrotasks();
      expect(await translator.translate('Hello')).toBe('Bonjour');
      expect(await translator.translateStreaming('Hello')).toBe('Bonjour');

      const customAdapter: AiTranslatorAdapter = {
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn().mockResolvedValue({
          translate: vi.fn().mockResolvedValue('Hallo'),
          destroy: vi.fn(),
        }),
      };
      configureTestBed([{ provide: AI_TRANSLATOR_ADAPTER, useValue: customAdapter }]);
      const customTranslator = TestBed.runInInjectionContext(() =>
        injectTranslator({ sourceLanguage: 'en', targetLanguage: 'de' }),
      );
      expect(await customTranslator.translate('Hello')).toBe('Hallo');
    });
  });

  describe('injectLanguageDetector', () => {
    it('wraps native window.LanguageDetector and exposes results and topLanguage signals', async () => {
      const destroySpy = vi.fn();
      const detections: AiLanguageDetectionResult[] = [
        { detectedLanguage: 'fr', confidence: 0.96 },
        { detectedLanguage: 'en', confidence: 0.04 },
      ];
      g.LanguageDetector = {
        availability: vi.fn().mockResolvedValue('readily'),
        create: vi.fn().mockResolvedValue({
          detect: vi.fn().mockResolvedValue(detections),
          destroy: destroySpy,
        }),
      };

      configureTestBed();
      const detector = TestBed.runInInjectionContext(() =>
        injectLanguageDetector({ expectedInputLanguages: ['en', 'fr'] }),
      );
      await flushMicrotasks();

      expect(detector.availability()).toBe('available');
      expect(detector.topLanguage()).toBeNull();

      const res = await detector.detect('Bonjour tout le monde');
      expect(res).toEqual(detections);
      expect(detector.results()).toEqual(detections);
      expect(detector.topLanguage()).toEqual({ detectedLanguage: 'fr', confidence: 0.96 });

      detector.reset();
      expect(detector.results()).toEqual([]);
      expect(detector.topLanguage()).toBeNull();
      expect(destroySpy).toHaveBeenCalledTimes(1);
    });

    it('uses structured prompt fallback sorted descending by confidence and supports AI_LANGUAGE_DETECTOR_ADAPTER', async () => {
      const promptProvider = createMockAiProvider({
        structuredResult: {
          detections: [
            { detectedLanguage: 'en', confidence: 0.15 },
            { detectedLanguage: 'es', confidence: 0.95 },
            { detectedLanguage: '', confidence: 0.5 },
          ],
        },
      });
      configureTestBed([
        provideAi(
          withFallbackProvider(() => promptProvider),
          withTaskPromptFallback(),
        ),
      ]);
      const detector = TestBed.runInInjectionContext(() =>
        injectLanguageDetector({ expectedInputLanguages: ['es', 'en'] }),
      );
      await flushMicrotasks();

      const res = await detector.detect('Hola amigos');
      expect(res).toEqual([
        { detectedLanguage: 'es', confidence: 0.95 },
        { detectedLanguage: 'en', confidence: 0.15 },
      ]);
      expect(detector.topLanguage()).toEqual({ detectedLanguage: 'es', confidence: 0.95 });

      const customAdapter: AiLanguageDetectorAdapter = {
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn().mockResolvedValue({
          detect: vi.fn().mockResolvedValue([{ detectedLanguage: 'ja', confidence: 0.99 }]),
          destroy: vi.fn(),
        }),
      };
      configureTestBed([{ provide: AI_LANGUAGE_DETECTOR_ADAPTER, useValue: customAdapter }]);
      const customDetector = TestBed.runInInjectionContext(() => injectLanguageDetector());
      expect(await customDetector.detect('こんにちは')).toEqual([
        { detectedLanguage: 'ja', confidence: 0.99 },
      ]);
    });
  });

  describe('injectWriter', () => {
    it('wraps native window.Writer (and legacy globalThis.ai.writer) with streaming and fallback', async () => {
      const destroySpy = vi.fn();
      g.ai = {
        writer: {
          capabilities: vi.fn().mockResolvedValue({ available: 'readily' }),
          create: vi.fn().mockResolvedValue({
            write: vi.fn().mockResolvedValue('Draft email body'),
            writeStreaming: vi.fn().mockImplementation(async function* () {
              yield 'Draft ';
              yield 'body';
            }),
            destroy: destroySpy,
          }),
        },
      };

      configureTestBed();
      const writer = TestBed.runInInjectionContext(() =>
        injectWriter({ tone: 'formal', length: 'short', format: 'plain-text' }),
      );
      await flushMicrotasks();

      expect(writer.availability()).toBe('available');
      expect(writer.providerKind()).toBe('built-in');
      expect(await writer.write('Write an apology email', { context: 'Late delivery' })).toBe(
        'Draft email body',
      );
      expect(await writer.writeStreaming('Write an apology email')).toBe('Draft body');
      writer.destroy();
      expect(destroySpy).toHaveBeenCalledTimes(1);

      // Prompt fallback & custom adapter
      delete g.ai;
      const promptProvider = createMockAiProvider({
        promptResult: 'Prompt draft',
        streamChunks: ['Prompt ', 'draft'],
      });
      configureTestBed([
        provideAi(
          withFallbackProvider(() => promptProvider),
          withTaskPromptFallback(),
        ),
      ]);
      const fallbackWriter = TestBed.runInInjectionContext(() =>
        injectWriter({ tone: 'casual', sharedContext: 'Release notes' }),
      );
      expect(await fallbackWriter.write('Announce v22')).toBe('Prompt draft');
      expect(await fallbackWriter.writeStreaming('Announce v22')).toBe('Prompt draft');

      const customAdapter: AiWriterAdapter = {
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn().mockResolvedValue({
          write: vi.fn().mockResolvedValue('Custom draft'),
          destroy: vi.fn(),
        }),
      };
      configureTestBed([{ provide: AI_WRITER_ADAPTER, useValue: customAdapter }]);
      const customWriter = TestBed.runInInjectionContext(() => injectWriter());
      expect(await customWriter.write('Topic')).toBe('Custom draft');
    });
  });

  describe('injectRewriter', () => {
    it('wraps native window.Rewriter with streaming, error handling, prompt fallback, and custom adapter', async () => {
      const destroySpy = vi.fn();
      const rewriteSpy = vi.fn().mockResolvedValue('More formal output');
      g.Rewriter = {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockResolvedValue({
          rewrite: rewriteSpy,
          rewriteStreaming: vi.fn().mockImplementation(async function* () {
            yield 'More ';
            yield 'formal';
          }),
          destroy: destroySpy,
        }),
      };

      configureTestBed();
      const rewriter = TestBed.runInInjectionContext(() =>
        injectRewriter({ tone: 'more-formal', length: 'shorter', format: 'plain-text' }),
      );
      await flushMicrotasks();

      expect(rewriter.availability()).toBe('available');
      expect(await rewriter.rewrite('hey u there', { context: 'Support reply' })).toBe(
        'More formal output',
      );
      expect(await rewriter.rewriteStreaming('hey u there')).toBe('More formal');

      // Error propagation
      rewriteSpy.mockRejectedValueOnce(new Error('Rewrite failed'));
      await expect(rewriter.rewrite('fail')).rejects.toThrow('Rewrite failed');
      expect(rewriter.error()).toBeInstanceOf(Error);
      expect(rewriter.isGenerating()).toBe(false);

      rewriter.destroy();
      expect(destroySpy).toHaveBeenCalledTimes(1);

      // Prompt fallback & custom adapter
      delete g.Rewriter;
      const promptProvider = createMockAiProvider({
        promptResult: 'Rewritten via prompt',
        streamChunks: ['Rewritten ', 'stream'],
      });
      configureTestBed([
        provideAi(
          withBuiltInPrompt(),
          withFallbackProvider(() => promptProvider),
          withTaskPromptFallback(),
        ),
      ]);
      const fallbackRewriter = TestBed.runInInjectionContext(() =>
        injectRewriter({ tone: 'more-casual', sharedContext: 'Social post' }),
      );
      expect(await fallbackRewriter.rewrite('Good afternoon')).toBe('Rewritten via prompt');
      expect(await fallbackRewriter.rewriteStreaming('Good afternoon')).toBe('Rewritten stream');

      const customAdapter: AiRewriterAdapter = {
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn().mockResolvedValue({
          rewrite: vi.fn().mockResolvedValue('Custom rewrite'),
          destroy: vi.fn(),
        }),
      };
      configureTestBed([{ provide: AI_REWRITER_ADAPTER, useValue: customAdapter }]);
      const customRewriter = TestBed.runInInjectionContext(() => injectRewriter());
      expect(await customRewriter.rewrite('hello')).toBe('Custom rewrite');
    });
  });

  describe('error resilience and abort during session creation', () => {
    it('treats throwing native availability() as unavailable and aborts pending session creation cleanly', async () => {
      g.Summarizer = {
        availability: vi.fn().mockRejectedValue(new Error('SecurityError')),
        create: vi.fn(),
      };
      configureTestBed();
      const unavailableSummarizer = TestBed.runInInjectionContext(() => injectSummarizer());
      await flushMicrotasks();
      expect(unavailableSummarizer.availability()).toBe('unavailable');

      // Abort during pending session creation destroys the late-resolving session
      const lateDestroy = vi.fn();
      let resolveCreate!: (session: {
        summarize: () => Promise<string>;
        destroy: () => void;
      }) => void;
      g.Summarizer = {
        availability: vi.fn().mockResolvedValue('downloadable'),
        create: vi.fn().mockImplementation(
          () =>
            new Promise((resolve) => {
              resolveCreate = resolve;
            }),
        ),
      };

      configureTestBed();
      const summarizer = TestBed.runInInjectionContext(() => injectSummarizer());
      await flushMicrotasks();

      const prep = summarizer.prepare();
      summarizer.abort();
      resolveCreate({
        summarize: async () => 'late',
        destroy: lateDestroy,
      });

      await expect(prep).rejects.toThrow(/aborted/i);
      expect(lateDestroy).toHaveBeenCalledTimes(1);
    });

    it('handles prepare() errors, streaming errors, reset() during creation, and calls after destroy', async () => {
      // prepare() error sets error signal
      g.Translator = {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockRejectedValue(new Error('Create failed')),
      };
      configureTestBed();
      const translator = TestBed.runInInjectionContext(() =>
        injectTranslator({ sourceLanguage: 'en', targetLanguage: 'es' }),
      );
      await flushMicrotasks();
      await expect(translator.prepare()).rejects.toThrow('Create failed');
      expect(translator.error()).toBeInstanceOf(Error);

      // reset() during pending session creation destroys late session
      const lateDestroy = vi.fn();
      let resolveCreate!: (session: {
        translate: () => Promise<string>;
        destroy: () => void;
      }) => void;
      g.Translator = {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockImplementation(
          () =>
            new Promise((resolve) => {
              resolveCreate = resolve;
            }),
        ),
      };
      configureTestBed();
      const translator2 = TestBed.runInInjectionContext(() =>
        injectTranslator({ sourceLanguage: 'en', targetLanguage: 'es' }),
      );
      await flushMicrotasks();
      const p1 = translator2.prepare();
      const p2 = translator2.prepare(); // shares pendingSession
      translator2.reset();
      resolveCreate({ translate: async () => 'x', destroy: lateDestroy });
      await expect(p1).rejects.toThrow(/aborted|reset/i);
      await expect(p2).rejects.toThrow(/aborted|reset/i);
      expect(lateDestroy).toHaveBeenCalledTimes(1);

      // streaming error sets error signal and resets isGenerating
      g.Writer = {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockResolvedValue({
          write: vi.fn().mockResolvedValue('single-write'),
          writeStreaming: vi.fn().mockImplementation(async function* () {
            yield 'partial';
            throw new Error('Stream exploded');
          }),
          destroy: vi.fn(),
        }),
      };
      configureTestBed();
      const writer = TestBed.runInInjectionContext(() => injectWriter());
      await expect(writer.writeStreaming('topic')).rejects.toThrow('Stream exploded');
      expect(writer.error()).toBeInstanceOf(Error);
      expect(writer.isGenerating()).toBe(false);
      writer.reset();
      expect(writer.text()).toBe('');

      // calls after destroy reject cleanly
      writer.destroy();
      writer.destroy(); // idempotent
      await expect(writer.prepare()).rejects.toThrow(/destroyed/);
      await expect(writer.writeStreaming('topic')).rejects.toThrow(/destroyed/);
    });

    it('covers full option forwarding in prompt fallback adapters and non-streaming fallbacks across tasks', async () => {
      const capturedPrompts: string[] = [];
      const promptProvider = createMockAiProvider({
        promptResult: 'ok',
        streamChunks: ['o', 'k'],
        structuredResult: { detections: 'invalid-non-array' },
        onCreateSession: (sys) => {
          if (sys) capturedPrompts.push(sys);
        },
      });

      configureTestBed([
        provideAi(
          withFallbackProvider(() => promptProvider),
          withTaskPromptFallback(),
        ),
      ]);

      const summarizer = TestBed.runInInjectionContext(() =>
        injectSummarizer({
          type: 'headline',
          length: 'long',
          format: 'plain-text',
          outputLanguage: 'es',
          sharedContext: 'News desk',
          expectedInputLanguages: ['en'],
          expectedContextLanguages: ['en'],
        }),
      );
      const writer = TestBed.runInInjectionContext(() =>
        injectWriter({
          tone: 'formal',
          length: 'medium',
          format: 'markdown',
          outputLanguage: 'en',
          sharedContext: 'Docs',
          expectedInputLanguages: ['en'],
          expectedContextLanguages: ['en'],
        }),
      );
      const rewriter = TestBed.runInInjectionContext(() =>
        injectRewriter({
          tone: 'as-is',
          length: 'longer',
          format: 'markdown',
          outputLanguage: 'en',
          sharedContext: 'Blog',
          expectedInputLanguages: ['en'],
          expectedContextLanguages: ['en'],
        }),
      );
      const detector = TestBed.runInInjectionContext(() => injectLanguageDetector());

      await summarizer.summarize('article', { context: 'extra context' });
      await writer.write('topic', { context: 'writer context' });
      await rewriter.rewrite('draft', { context: 'rewriter context' });
      expect(await detector.detect('unknown')).toEqual([]);
      expect(capturedPrompts.length).toBe(4);
      expect(capturedPrompts[0]).toContain('headline');
      expect(capturedPrompts[0]).toContain('News desk');
      expect(capturedPrompts[1]).toContain('formal');
      expect(capturedPrompts[2]).toContain('longer');

      // Native sessions without *Streaming methods fall back to single-chunk stream
      g.Translator = {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockResolvedValue({
          translate: vi.fn().mockResolvedValue('translated-single'),
        }),
      };
      g.Writer = {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockResolvedValue({
          write: vi.fn().mockResolvedValue('written-single'),
        }),
      };
      g.Rewriter = {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockResolvedValue({
          rewrite: vi.fn().mockResolvedValue('rewritten-single'),
        }),
      };

      configureTestBed();
      const t = TestBed.runInInjectionContext(() =>
        injectTranslator({ sourceLanguage: 'en', targetLanguage: 'fr' }),
      );
      const w = TestBed.runInInjectionContext(() => injectWriter());
      const r = TestBed.runInInjectionContext(() => injectRewriter());

      expect(await t.translateStreaming('hi')).toBe('translated-single');
      expect(await w.writeStreaming('hi')).toBe('written-single');
      expect(await r.rewriteStreaming('hi')).toBe('rewritten-single');
      t.reset();
      w.reset();
      r.reset();
      expect(t.text()).toBe('');
      expect(w.text()).toBe('');
      expect(r.text()).toBe('');
    });
  });
});
