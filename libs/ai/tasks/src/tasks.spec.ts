import {
  Injectable,
  PLATFORM_ID,
  type EnvironmentProviders,
  type Provider,
  inject,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  type AiAvailability,
  type AiInterceptorFn,
  type AiInterceptorRequest,
  type AiProvider,
  type AiSession,
  type AiSessionOptions,
  type AiTelemetryFinishEvent,
  type AiTelemetryStartEvent,
  createAiTelemetryMiddleware,
  provideAi,
  withAiInterceptors,
  withBuiltInPrompt,
  withFallbackProvider,
  withMiddleware,
  withProvider,
  withRoutingPolicy,
  withSsrSupport,
} from '@angular-helpers/ai';
import { createOpenAiCompatibleProvider } from '@angular-helpers/ai/providers';
import {
  createPromptLanguageDetectorAdapter,
  createPromptSummarizerAdapter,
  createPromptTranslatorAdapter,
} from './utils/prompt-fallback-adapters';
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
    onCreateSession: (systemPrompt?: string, options?: AiSessionOptions) => void;
    createSessionError: unknown;
    onDestroy: () => void;
    emitDownloadProgress: number[];
  }> = {},
): AiProvider {
  return {
    kind: overrides.kind ?? 'fallback',
    availability: vi.fn().mockResolvedValue(overrides.availability ?? 'available'),
    createSession: vi.fn().mockImplementation(async (options, onDownloadProgress) => {
      overrides.onCreateSession?.(options.systemPrompt, options);
      if (overrides.createSessionError !== undefined) {
        throw overrides.createSessionError;
      }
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

    it('skips native browser task APIs on SSR and resolves remote prompt fallback when withSsrSupport() is enabled', async () => {
      const nativeAvailabilitySpy = vi.fn().mockResolvedValue('available');
      g.Summarizer = { availability: nativeAvailabilitySpy, create: vi.fn() };

      const builtInPrompt = createMockAiProvider({ kind: 'built-in', promptResult: 'built-in' });
      const remoteFallback = createMockAiProvider({
        kind: 'fallback',
        promptResult: 'SSR remote summary',
      });

      configureTestBed([
        { provide: PLATFORM_ID, useValue: 'server' },
        provideAi(
          withProvider('built-in-local', () => builtInPrompt),
          withProvider('remote-cloud', () => remoteFallback),
          withTaskPromptFallback(),
          withSsrSupport(),
        ),
      ]);

      const summarizer = TestBed.runInInjectionContext(() => injectSummarizer());
      await flushMicrotasks();

      expect(nativeAvailabilitySpy).not.toHaveBeenCalled();
      expect(builtInPrompt.availability).not.toHaveBeenCalled();
      expect(summarizer.availability()).toBe('available');
      expect(summarizer.providerKind()).toBe('fallback');
      expect(summarizer.activeProviderId?.()).toBe('remote-cloud');

      const result = await summarizer.summarize('Long article content');
      expect(result).toBe('SSR remote summary');
      expect(summarizer.text()).toBe('SSR remote summary');
    });

    it('resolves custom non-built-in DI task adapters on SSR with per-handle ssr: true and respects ssr: false override', async () => {
      const nativeAvailabilitySpy = vi.fn().mockResolvedValue('available');
      g.Summarizer = { availability: nativeAvailabilitySpy, create: vi.fn() };

      const customAdapter: AiSummarizerAdapter = {
        kind: 'fallback',
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn().mockResolvedValue({
          summarize: vi.fn().mockResolvedValue('Custom SSR summary'),
          destroy: vi.fn(),
        }),
      };

      configureTestBed([
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: AI_SUMMARIZER_ADAPTER, useValue: customAdapter },
      ]);

      const summarizer = TestBed.runInInjectionContext(() => injectSummarizer({ ssr: true }));
      await flushMicrotasks();

      expect(nativeAvailabilitySpy).not.toHaveBeenCalled();
      expect(summarizer.availability()).toBe('available');
      expect(summarizer.providerKind()).toBe('fallback');
      await expect(summarizer.summarize('text')).resolves.toBe('Custom SSR summary');

      // Per-handle ssr: false opts out even when withSsrSupport() is globally provided.
      const customAdapter2: AiSummarizerAdapter = {
        kind: 'fallback',
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn(),
      };
      configureTestBed([
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: AI_SUMMARIZER_ADAPTER, useValue: customAdapter2 },
        provideAi(withSsrSupport()),
      ]);

      const optOut = TestBed.runInInjectionContext(() => injectSummarizer({ ssr: false }));
      await flushMicrotasks();
      expect(optOut.availability()).toBe('unavailable');
      expect(customAdapter2.availability).not.toHaveBeenCalled();
    });

    it('keeps built-in custom adapters and built-in prompt providers unavailable on SSR even with withSsrSupport()', async () => {
      const builtInCustomAdapter: AiSummarizerAdapter = {
        kind: 'built-in',
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn(),
      };
      const builtInPrompt = createMockAiProvider({ kind: 'built-in' });

      configureTestBed([
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: AI_SUMMARIZER_ADAPTER, useValue: builtInCustomAdapter },
        provideAi(
          withProvider('local-built-in', () => builtInPrompt),
          withTaskPromptFallback(),
          withSsrSupport(),
        ),
      ]);

      const summarizer = TestBed.runInInjectionContext(() => injectSummarizer());
      await flushMicrotasks();

      expect(summarizer.availability()).toBe('unavailable');
      expect(summarizer.providerKind()).toBe('none');
      expect(builtInCustomAdapter.availability).not.toHaveBeenCalled();
      expect(builtInPrompt.availability).not.toHaveBeenCalled();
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
      expect(capturedPrompts.length).toBe(8);
      const uniquePrompts = [...new Set(capturedPrompts)];
      expect(uniquePrompts.length).toBe(4);
      expect(uniquePrompts[0]).toContain('headline');
      expect(uniquePrompts[0]).toContain('News desk');
      expect(uniquePrompts[1]).toContain('formal');
      expect(uniquePrompts[2]).toContain('longer');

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

  describe('multi-provider routing, provider pinning, model forwarding, and failover', () => {
    it('resolves named providers from withProvider() across all five task primitives and reports activeProviderId', async () => {
      const openaiProvider = createMockAiProvider({
        promptResult: 'openai-output',
        structuredResult: {
          detections: [{ detectedLanguage: 'en', confidence: 0.99 }],
        },
      });

      configureTestBed([
        provideAi(
          withProvider('openai', () => openaiProvider),
          withRoutingPolicy('ready-first'),
          withTaskPromptFallback(),
        ),
      ]);

      const summarizer = TestBed.runInInjectionContext(() => injectSummarizer());
      const translator = TestBed.runInInjectionContext(() =>
        injectTranslator({ sourceLanguage: 'en', targetLanguage: 'es' }),
      );
      const detector = TestBed.runInInjectionContext(() => injectLanguageDetector());
      const writer = TestBed.runInInjectionContext(() => injectWriter());
      const rewriter = TestBed.runInInjectionContext(() => injectRewriter());

      await flushMicrotasks();

      for (const handle of [summarizer, translator, detector, writer, rewriter]) {
        expect(handle.availability()).toBe('available');
        expect(handle.providerKind()).toBe('fallback');
        expect(handle.activeProviderId?.()).toBe('openai');
      }

      expect(await summarizer.summarize('article')).toBe('openai-output');
      expect(await translator.translate('hello')).toBe('openai-output');
      expect(await detector.detect('hello')).toEqual([
        { detectedLanguage: 'en', confidence: 0.99 },
      ]);
      expect(await writer.write('topic')).toBe('openai-output');
      expect(await rewriter.rewrite('draft')).toBe('openai-output');
    });

    it('honors global and per-handle AiRoutingPolicy rules (built-in-first, ready-first, fallback-first, and explicit ID arrays)', async () => {
      const builtInDownloadable = createMockAiProvider({
        kind: 'built-in',
        availability: 'downloadable',
        promptResult: 'from-built-in',
      });
      const fastCloud = createMockAiProvider({
        kind: 'fallback',
        availability: 'available',
        promptResult: 'from-fast',
      });
      const smartCloud = createMockAiProvider({
        kind: 'fallback',
        availability: 'available',
        promptResult: 'from-smart',
      });

      // 1. Default built-in-first picks downloadable built-in over available cloud
      configureTestBed([
        provideAi(
          withProvider('built-in', () => builtInDownloadable),
          withProvider('fast', () => fastCloud),
          withProvider('smart', () => smartCloud),
          withTaskPromptFallback(),
        ),
      ]);
      const builtInFirst = TestBed.runInInjectionContext(() => injectSummarizer());
      await flushMicrotasks();
      expect(builtInFirst.availability()).toBe('downloadable');
      expect(builtInFirst.activeProviderId?.()).toBe('built-in');

      // 2. Per-handle ready-first picks available cloud over downloadable built-in
      const readyFirst = TestBed.runInInjectionContext(() =>
        injectSummarizer({ routingPolicy: 'ready-first' }),
      );
      await flushMicrotasks();
      expect(readyFirst.availability()).toBe('available');
      expect(readyFirst.activeProviderId?.()).toBe('fast');
      expect(await readyFirst.summarize('text')).toBe('from-fast');

      // 3. Global fallback-first picks cloud even when built-in is available
      const builtInAvailable = createMockAiProvider({
        kind: 'built-in',
        availability: 'available',
        promptResult: 'from-built-in',
      });
      configureTestBed([
        provideAi(
          withProvider('built-in', () => builtInAvailable),
          withProvider('fast', () => fastCloud),
          withRoutingPolicy('fallback-first'),
          withTaskPromptFallback(),
        ),
      ]);
      const fallbackFirst = TestBed.runInInjectionContext(() => injectWriter());
      await flushMicrotasks();
      expect(fallbackFirst.activeProviderId?.()).toBe('fast');

      // 4. Explicit ID array (skips missing and duplicates)
      configureTestBed([
        provideAi(
          withProvider('fast', () => fastCloud),
          withProvider('smart', () => smartCloud),
          withRoutingPolicy(['missing', 'smart', 'smart', 'fast']),
          withTaskPromptFallback(),
        ),
      ]);
      const explicitList = TestBed.runInInjectionContext(() => injectRewriter());
      await flushMicrotasks();
      expect(explicitList.activeProviderId?.()).toBe('smart');
      expect(await explicitList.rewrite('draft')).toBe('from-smart');
    });

    it('supports per-handle provider pinning with model forwarding, bypasses native/custom adapters, and disables failover', async () => {
      const nativeTranslate = vi.fn().mockResolvedValue('native-translation');
      g.Translator = {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockResolvedValue({ translate: nativeTranslate, destroy: vi.fn() }),
      };

      const customAdapter: AiTranslatorAdapter = {
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn(),
      };

      const openai = createMockAiProvider({ promptResult: 'openai-translation' });
      const anthropic = createMockAiProvider({ promptResult: 'anthropic-translation' });

      configureTestBed([
        { provide: AI_TRANSLATOR_ADAPTER, useValue: customAdapter },
        provideAi(
          withProvider('openai', () => openai),
          withProvider('anthropic', () => anthropic),
          withRoutingPolicy(['openai', 'anthropic']),
        ),
      ]);

      // Pinned provider still respects opt-in prompt fallback guardrail
      const withoutFallback = TestBed.runInInjectionContext(() =>
        injectTranslator({
          sourceLanguage: 'en',
          targetLanguage: 'es',
          provider: 'anthropic',
          model: 'claude-3-5-sonnet',
        }),
      );
      await flushMicrotasks();
      expect(withoutFallback.availability()).toBe('unavailable');
      expect(withoutFallback.activeProviderId?.()).toBeNull();
      expect(anthropic.availability).not.toHaveBeenCalled();

      // With fallback: 'prompt', targets only anthropic and forwards model
      const pinned = TestBed.runInInjectionContext(() =>
        injectTranslator({
          sourceLanguage: 'en',
          targetLanguage: 'es',
          fallback: 'prompt',
          provider: 'anthropic',
          model: 'claude-3-5-sonnet',
        }),
      );
      await flushMicrotasks();

      expect(pinned.availability()).toBe('available');
      expect(pinned.providerKind()).toBe('fallback');
      expect(pinned.activeProviderId?.()).toBe('anthropic');
      expect(anthropic.availability).toHaveBeenCalledWith({ model: 'claude-3-5-sonnet' });
      expect(openai.availability).not.toHaveBeenCalled();
      expect(customAdapter.availability).not.toHaveBeenCalled();

      expect(await pinned.translate('Hello')).toBe('anthropic-translation');
      expect(anthropic.createSession).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'claude-3-5-sonnet' }),
        expect.any(Function),
      );

      // Pinned provider failure does NOT fail over to openai
      const failingAnthropic = createMockAiProvider({
        createSessionError: new Error('Anthropic outage'),
      });
      const backupOpenai = createMockAiProvider({ promptResult: 'should-not-run' });
      configureTestBed([
        provideAi(
          withProvider('anthropic', () => failingAnthropic),
          withProvider('openai', () => backupOpenai),
          withRoutingPolicy(['anthropic', 'openai']),
          withTaskPromptFallback(),
        ),
      ]);

      const pinnedFailure = TestBed.runInInjectionContext(() =>
        injectTranslator({
          sourceLanguage: 'en',
          targetLanguage: 'fr',
          provider: 'anthropic',
        }),
      );
      await expect(pinnedFailure.translate('Hello')).rejects.toThrow('Anthropic outage');
      expect(backupOpenai.createSession).not.toHaveBeenCalled();
    });

    it('fails over to the next eligible prompt provider on non-abort createSession errors and stops on AbortError', async () => {
      const primary = createMockAiProvider({
        createSessionError: new Error('Primary unavailable'),
      });
      const backup = createMockAiProvider({
        promptResult: 'Written by backup',
      });

      configureTestBed([
        provideAi(
          withProvider('primary', () => primary),
          withProvider('backup', () => backup),
          withRoutingPolicy(['primary', 'backup']),
          withTaskPromptFallback(),
        ),
      ]);

      const writer = TestBed.runInInjectionContext(() => injectWriter());
      await flushMicrotasks();
      expect(writer.activeProviderId?.()).toBe('primary');

      const result = await writer.write('Draft release notes');
      expect(result).toBe('Written by backup');
      expect(writer.activeProviderId?.()).toBe('backup');
      expect(writer.providerKind()).toBe('fallback');
      expect(writer.availability()).toBe('available');
      expect(primary.createSession).toHaveBeenCalledTimes(1);
      // 1 baseSession + 1 isolated per-call session (mock provider omits clone())
      expect(backup.createSession).toHaveBeenCalledTimes(2);

      // AbortError must NOT trigger failover
      const abortingPrimary = createMockAiProvider({
        createSessionError: new DOMException('User cancelled', 'AbortError'),
      });
      const unusedBackup = createMockAiProvider({ promptResult: 'unused' });
      configureTestBed([
        provideAi(
          withProvider('primary', () => abortingPrimary),
          withProvider('backup', () => unusedBackup),
          withRoutingPolicy(['primary', 'backup']),
          withTaskPromptFallback(),
        ),
      ]);

      const writerAbort = TestBed.runInInjectionContext(() => injectWriter());
      await expect(writerAbort.write('Cancel me')).rejects.toThrow('User cancelled');
      expect(unusedBackup.createSession).not.toHaveBeenCalled();
    });

    it('preserves native-first and custom-adapter-second precedence with null activeProviderId when provider is not pinned', async () => {
      g.Summarizer = {
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockResolvedValue({
          summarize: vi.fn().mockResolvedValue('native-summary'),
          destroy: vi.fn(),
        }),
      };

      const cloudProvider = createMockAiProvider({ promptResult: 'cloud-summary' });
      configureTestBed([
        provideAi(
          withProvider('openai', () => cloudProvider),
          withTaskPromptFallback(),
        ),
      ]);

      const nativeSummarizer = TestBed.runInInjectionContext(() => injectSummarizer());
      await flushMicrotasks();
      expect(nativeSummarizer.availability()).toBe('available');
      expect(nativeSummarizer.providerKind()).toBe('built-in');
      expect(nativeSummarizer.activeProviderId?.()).toBeNull();
      expect(await nativeSummarizer.summarize('text')).toBe('native-summary');
      expect(cloudProvider.availability).not.toHaveBeenCalled();

      // When native is absent, custom adapter takes precedence over prompt fallback
      delete g.Summarizer;
      const customAdapter: AiSummarizerAdapter = {
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn().mockResolvedValue({
          summarize: vi.fn().mockResolvedValue('custom-summary'),
          destroy: vi.fn(),
        }),
      };
      configureTestBed([
        { provide: AI_SUMMARIZER_ADAPTER, useValue: customAdapter },
        provideAi(
          withProvider('openai', () => cloudProvider),
          withTaskPromptFallback(),
        ),
      ]);

      const customSummarizer = TestBed.runInInjectionContext(() => injectSummarizer());
      await flushMicrotasks();
      expect(customSummarizer.availability()).toBe('available');
      expect(customSummarizer.providerKind()).toBe('fallback');
      expect(customSummarizer.activeProviderId?.()).toBeNull();
      expect(await customSummarizer.summarize('text')).toBe('custom-summary');
      expect(cloudProvider.availability).not.toHaveBeenCalled();
    });
  });

  describe('prompt fallback per-call session isolation', () => {
    it('keeps HTTP request payload constant at 2 messages and 1.00x wire bytes over 20 sequential calls for all five adapters', async () => {
      interface CapturedRequest {
        readonly bytes: number;
        readonly messages: readonly { readonly role: string; readonly content: string }[];
      }

      const runAdapterSeries = async (
        runCall: (index: number) => Promise<void>,
        responseContent: string,
      ): Promise<CapturedRequest[]> => {
        const requests: CapturedRequest[] = [];
        const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
          const rawBody = String(init?.body ?? '');
          const parsed = JSON.parse(rawBody) as {
            messages: { role: string; content: string }[];
          };
          requests.push({
            bytes: new TextEncoder().encode(rawBody).byteLength,
            messages: parsed.messages,
          });
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: responseContent } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        });

        const httpProvider = createOpenAiCompatibleProvider({
          baseUrl: 'https://api.example.test/v1',
          model: 'gpt-4.1-mini',
          apiKey: 'sk-test',
          fetch: mockFetch as typeof fetch,
        });

        configureTestBed([
          provideAi(
            withFallbackProvider(() => httpProvider),
            withTaskPromptFallback(),
          ),
        ]);

        for (let i = 0; i < 20; i++) {
          await runCall(i);
        }
        return requests;
      };

      const assertStateless20Calls = (requests: CapturedRequest[]): void => {
        expect(requests).toHaveLength(20);
        for (const req of requests) {
          expect(req.messages).toHaveLength(2);
          expect(req.messages.map((m) => m.role)).toEqual(['system', 'user']);
        }
        // Each call uses equal-length input ("input-00" .. "input-19"), so every request
        // has the exact same wire byte size and cumulative bytes equal 1.00x stateless baseline.
        const singleRequestBytes = requests[0].bytes;
        const totalBytes = requests.reduce((sum, req) => sum + req.bytes, 0);
        expect(totalBytes).toBe(singleRequestBytes * 20);
      };

      let summarizer!: ReturnType<typeof injectSummarizer>;
      const summarizerReqs = await runAdapterSeries(async (i) => {
        if (i === 0) {
          summarizer = TestBed.runInInjectionContext(() =>
            injectSummarizer({ type: 'tldr', length: 'short' }),
          );
        }
        await summarizer.summarize(`input-${String(i).padStart(2, '0')}`);
      }, 'Summary response');
      assertStateless20Calls(summarizerReqs);

      let translator!: ReturnType<typeof injectTranslator>;
      const translatorReqs = await runAdapterSeries(async (i) => {
        if (i === 0) {
          translator = TestBed.runInInjectionContext(() =>
            injectTranslator({ sourceLanguage: 'en', targetLanguage: 'es' }),
          );
        }
        await translator.translate(`input-${String(i).padStart(2, '0')}`);
      }, 'Translated response');
      assertStateless20Calls(translatorReqs);

      let detector!: ReturnType<typeof injectLanguageDetector>;
      const detectorReqs = await runAdapterSeries(async (i) => {
        if (i === 0) {
          detector = TestBed.runInInjectionContext(() =>
            injectLanguageDetector({ expectedInputLanguages: ['en', 'es'] }),
          );
        }
        const res = await detector.detect(`input-${String(i).padStart(2, '0')}`);
        expect(res[0]?.detectedLanguage).toBe('en');
      }, '{"detections":[{"detectedLanguage":"en","confidence":0.98}]}');
      assertStateless20Calls(detectorReqs);

      let writer!: ReturnType<typeof injectWriter>;
      const writerReqs = await runAdapterSeries(async (i) => {
        if (i === 0) {
          writer = TestBed.runInInjectionContext(() =>
            injectWriter({ tone: 'neutral', length: 'short' }),
          );
        }
        await writer.write(`input-${String(i).padStart(2, '0')}`);
      }, 'Written response');
      assertStateless20Calls(writerReqs);

      let rewriter!: ReturnType<typeof injectRewriter>;
      const rewriterReqs = await runAdapterSeries(async (i) => {
        if (i === 0) {
          rewriter = TestBed.runInInjectionContext(() =>
            injectRewriter({ tone: 'more-formal', length: 'as-is' }),
          );
        }
        await rewriter.rewrite(`input-${String(i).padStart(2, '0')}`);
      }, 'Rewritten response');
      assertStateless20Calls(rewriterReqs);
    });

    it('clones the clean base session per call when clone() is available and never invokes prompt methods on baseSession', async () => {
      const clonedSessions: {
        prompt: ReturnType<typeof vi.fn>;
        promptStreaming: ReturnType<typeof vi.fn>;
        promptStructured: ReturnType<typeof vi.fn>;
        destroy: ReturnType<typeof vi.fn>;
      }[] = [];

      const basePrompt = vi.fn().mockRejectedValue(new Error('baseSession.prompt must not run'));
      const basePromptStreaming = vi.fn().mockImplementation(() => {
        throw new Error('baseSession.promptStreaming must not run');
      });
      const basePromptStructured = vi
        .fn()
        .mockRejectedValue(new Error('baseSession.promptStructured must not run'));
      const baseDestroy = vi.fn();
      const baseClone = vi.fn().mockImplementation(async () => {
        const cloneSession = {
          prompt: vi.fn().mockResolvedValue('cloned-result'),
          promptStreaming: vi.fn().mockImplementation(async function* () {
            yield 'cloned-';
            yield 'stream';
          }),
          promptStructured: vi.fn().mockResolvedValue({
            detections: [{ detectedLanguage: 'fr', confidence: 0.99 }],
          }),
          destroy: vi.fn(),
        };
        clonedSessions.push(cloneSession);
        return cloneSession satisfies AiSession;
      });

      const baseSession: AiSession = {
        prompt: basePrompt,
        promptStreaming: basePromptStreaming,
        promptStructured: basePromptStructured,
        clone: baseClone,
        destroy: baseDestroy,
      };

      const provider: AiProvider = {
        kind: 'built-in',
        availability: vi.fn().mockResolvedValue('downloadable'),
        createSession: vi.fn().mockImplementation(async (_opts, onDownloadProgress) => {
          onDownloadProgress?.(50);
          onDownloadProgress?.(100);
          return baseSession;
        }),
      };

      configureTestBed([
        provideAi(
          withFallbackProvider(() => provider),
          withTaskPromptFallback(),
        ),
      ]);

      const summarizer = TestBed.runInInjectionContext(() => injectSummarizer());
      await flushMicrotasks();

      // prepare() creates baseSession once and forwards download progress
      await summarizer.prepare();
      expect(provider.createSession).toHaveBeenCalledTimes(1);
      expect(summarizer.downloadProgress()).toBe(100);
      expect(baseClone).not.toHaveBeenCalled();

      expect(await summarizer.summarize('doc-1')).toBe('cloned-result');
      expect(await summarizer.summarizeStreaming('doc-2')).toBe('cloned-stream');

      expect(baseClone).toHaveBeenCalledTimes(2);
      expect(baseClone.mock.calls[0][0]).toEqual({ signal: expect.any(AbortSignal) });
      expect(baseClone.mock.calls[1][0]).toEqual({ signal: expect.any(AbortSignal) });
      expect(basePrompt).not.toHaveBeenCalled();
      expect(basePromptStreaming).not.toHaveBeenCalled();
      expect(basePromptStructured).not.toHaveBeenCalled();
      expect(clonedSessions).toHaveLength(2);
      expect(clonedSessions[0].destroy).toHaveBeenCalledTimes(1);
      expect(clonedSessions[1].destroy).toHaveBeenCalledTimes(1);
      expect(baseDestroy).not.toHaveBeenCalled();

      // reset() destroys baseSession exactly once
      summarizer.reset();
      expect(baseDestroy).toHaveBeenCalledTimes(1);
      // destroy() after reset() does not double-destroy baseSession
      summarizer.destroy();
      expect(baseDestroy).toHaveBeenCalledTimes(1);
    });

    it('falls back to provider.createSession() per call when clone() is absent and destroys each temporary session', async () => {
      const createdSessions: {
        prompt: ReturnType<typeof vi.fn>;
        destroy: ReturnType<typeof vi.fn>;
      }[] = [];
      const seenSystemPrompts: (string | undefined)[] = [];
      const seenSignals: (AbortSignal | undefined)[] = [];

      const provider: AiProvider = {
        kind: 'fallback',
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn().mockImplementation(async (options) => {
          seenSystemPrompts.push(options.systemPrompt);
          seenSignals.push(options.signal);
          const session = {
            prompt: vi.fn().mockResolvedValue(`reply-${createdSessions.length}`),
            promptStreaming: vi.fn().mockImplementation(async function* () {
              yield 'chunk';
            }),
            promptStructured: vi.fn().mockResolvedValue({ detections: [] }),
            destroy: vi.fn(),
          };
          createdSessions.push(session);
          return session satisfies AiSession;
        }),
      };

      configureTestBed([
        provideAi(
          withFallbackProvider(() => provider),
          withTaskPromptFallback(),
        ),
      ]);

      const translator = TestBed.runInInjectionContext(() =>
        injectTranslator({ sourceLanguage: 'en', targetLanguage: 'de' }),
      );
      await flushMicrotasks();

      expect(await translator.translate('Hello')).toBe('reply-1');
      expect(await translator.translate('World')).toBe('reply-2');

      // 1 baseSession + 2 disposable per-call sessions
      expect(createdSessions).toHaveLength(3);
      expect(seenSystemPrompts[1]).toBe(seenSystemPrompts[0]);
      expect(seenSystemPrompts[2]).toBe(seenSystemPrompts[0]);
      expect(seenSignals[1]).toBeInstanceOf(AbortSignal);
      expect(seenSignals[2]).toBeInstanceOf(AbortSignal);

      // Base session never executes prompts and remains alive until destroy()
      expect(createdSessions[0].prompt).not.toHaveBeenCalled();
      expect(createdSessions[0].destroy).not.toHaveBeenCalled();

      // Temporary per-call sessions were each destroyed once
      expect(createdSessions[1].destroy).toHaveBeenCalledTimes(1);
      expect(createdSessions[2].destroy).toHaveBeenCalledTimes(1);

      translator.destroy();
      expect(createdSessions[0].destroy).toHaveBeenCalledTimes(1);
    });

    it('destroys disposable streaming sessions on completion, thrown error, and early abort across all four streaming adapters', async () => {
      type StreamMode = 'complete' | 'error' | 'abort';

      const verifyStreamingDisposal = async (
        createHandle: () => {
          stream: (input: string) => Promise<string>;
          abort: () => void;
          destroy: () => void;
        },
      ): Promise<void> => {
        let mode: StreamMode = 'complete';
        let releaseMidStream!: () => void;
        let onFirstChunk!: () => void;
        const cloneDestroys: ReturnType<typeof vi.fn>[] = [];
        const baseDestroy = vi.fn();

        const baseSession: AiSession = {
          prompt: vi.fn().mockRejectedValue(new Error('unused')),
          promptStreaming: vi.fn().mockImplementation(() => {
            throw new Error('baseSession.promptStreaming must not run');
          }),
          promptStructured: vi.fn().mockRejectedValue(new Error('unused')),
          clone: vi.fn().mockImplementation(async () => {
            const destroySpy = vi.fn();
            cloneDestroys.push(destroySpy);
            const currentMode = mode;
            return {
              prompt: vi.fn().mockResolvedValue('ok'),
              promptStreaming: vi.fn().mockImplementation(async function* () {
                yield 'part-1 ';
                if (currentMode === 'error') {
                  throw new Error('Mid-stream failure');
                }
                if (currentMode === 'abort') {
                  onFirstChunk();
                  await new Promise<void>((resolve) => {
                    releaseMidStream = resolve;
                  });
                }
                yield 'part-2';
              }),
              promptStructured: vi.fn().mockResolvedValue({ detections: [] }),
              destroy: destroySpy,
            } satisfies AiSession;
          }),
          destroy: baseDestroy,
        };

        const provider: AiProvider = {
          kind: 'fallback',
          availability: vi.fn().mockResolvedValue('available'),
          createSession: vi.fn().mockResolvedValue(baseSession),
        };

        configureTestBed([
          provideAi(
            withFallbackProvider(() => provider),
            withTaskPromptFallback(),
          ),
        ]);

        const handle = createHandle();
        await flushMicrotasks();

        // 1. Normal completion
        mode = 'complete';
        expect(await handle.stream('call-1')).toBe('part-1 part-2');
        expect(cloneDestroys[0]).toHaveBeenCalledTimes(1);

        // 2. Thrown error mid-stream
        mode = 'error';
        await expect(handle.stream('call-2')).rejects.toThrow('Mid-stream failure');
        expect(cloneDestroys[1]).toHaveBeenCalledTimes(1);

        // 3. Early abort mid-stream
        mode = 'abort';
        const firstChunkReached = new Promise<void>((resolve) => {
          onFirstChunk = resolve;
        });
        const abortedPromise = handle.stream('call-3');
        await firstChunkReached;
        handle.abort();
        // Disposable session is destroyed immediately on abort
        expect(cloneDestroys[2]).toHaveBeenCalledTimes(1);
        releaseMidStream();
        expect(await abortedPromise).toBe('part-1 ');
        // Destroy remains idempotent (called once total)
        expect(cloneDestroys[2]).toHaveBeenCalledTimes(1);

        // 4. Subsequent call still succeeds cleanly on untouched baseSession
        mode = 'complete';
        expect(await handle.stream('call-4')).toBe('part-1 part-2');
        expect(cloneDestroys[3]).toHaveBeenCalledTimes(1);
        expect(baseDestroy).not.toHaveBeenCalled();

        handle.destroy();
        expect(baseDestroy).toHaveBeenCalledTimes(1);
      };

      await verifyStreamingDisposal(() => {
        const h = TestBed.runInInjectionContext(() => injectSummarizer());
        return {
          stream: (input) => h.summarizeStreaming(input),
          abort: () => h.abort(),
          destroy: () => h.destroy(),
        };
      });

      await verifyStreamingDisposal(() => {
        const h = TestBed.runInInjectionContext(() =>
          injectTranslator({ sourceLanguage: 'en', targetLanguage: 'es' }),
        );
        return {
          stream: (input) => h.translateStreaming(input),
          abort: () => h.abort(),
          destroy: () => h.destroy(),
        };
      });

      await verifyStreamingDisposal(() => {
        const h = TestBed.runInInjectionContext(() => injectWriter());
        return {
          stream: (input) => h.writeStreaming(input),
          abort: () => h.abort(),
          destroy: () => h.destroy(),
        };
      });

      await verifyStreamingDisposal(() => {
        const h = TestBed.runInInjectionContext(() => injectRewriter());
        return {
          stream: (input) => h.rewriteStreaming(input),
          abort: () => h.abort(),
          destroy: () => h.destroy(),
        };
      });
    });

    it('rejects late calls on a destroyed prompt fallback adapter session without cloning baseSession', async () => {
      const baseClone = vi.fn();
      const baseDestroy = vi.fn();
      const provider: AiProvider = {
        kind: 'fallback',
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn().mockResolvedValue({
          prompt: vi.fn(),
          promptStreaming: vi.fn(),
          promptStructured: vi.fn(),
          clone: baseClone,
          destroy: baseDestroy,
        } satisfies AiSession),
      };

      const summarizerAdapter = createPromptSummarizerAdapter(provider);
      const summarizerSession = await summarizerAdapter.createSession({});
      summarizerSession.destroy();
      summarizerSession.destroy(); // idempotent

      expect(baseDestroy).toHaveBeenCalledTimes(1);
      await expect(summarizerSession.summarize('late')).rejects.toThrow(/destroyed/);
      await expect(async () => {
        for await (const _chunk of summarizerSession.summarizeStreaming!('late')) {
          // unreachable
        }
      }).rejects.toThrow(/destroyed/);
      expect(baseClone).not.toHaveBeenCalled();

      const detectorAdapter = createPromptLanguageDetectorAdapter(provider);
      const detectorSession = await detectorAdapter.createSession({});
      detectorSession.destroy();
      await expect(detectorSession.detect('late')).rejects.toThrow(/destroyed/);
      expect(baseClone).not.toHaveBeenCalled();
    });

    it('bounds ready-first failover probes to O(N) across 10 providers instead of quadratic re-probing', async () => {
      const count = 10;
      const finalSession: AiSession = {
        prompt: vi.fn().mockResolvedValue('Final summary'),
        promptStreaming: vi.fn(),
        promptStructured: vi.fn(),
        destroy: vi.fn(),
      };

      const providers: AiProvider[] = Array.from({ length: count }, (_, i) => ({
        kind: 'fallback',
        availability: vi.fn().mockResolvedValue('available'),
        createSession:
          i === count - 1
            ? vi.fn().mockResolvedValue(finalSession)
            : vi.fn().mockRejectedValue(new Error(`Provider p${i} failed`)),
      }));

      configureTestBed([
        provideAi(
          ...providers.map((p, i) => withProvider(`p${i}`, () => p)),
          withRoutingPolicy('ready-first'),
          withTaskPromptFallback(),
        ),
      ]);

      const summarizer = TestBed.runInInjectionContext(() => injectSummarizer());
      const result = await summarizer.summarize('Long document');

      expect(result).toBe('Final summary');
      expect(summarizer.activeProviderId?.()).toBe(`p${count - 1}`);
      expect(summarizer.availability()).toBe('available');

      const totalProbes = providers.reduce(
        (sum, p) => sum + vi.mocked(p.availability).mock.calls.length,
        0,
      );
      expect(totalProbes).toBe(count);
      for (const p of providers) {
        expect(p.availability).toHaveBeenCalledTimes(1);
      }

      summarizer.destroy();
    });

    it('deduplicates in-flight availability probes across concurrent cold-start prepare() calls', async () => {
      let resolveProbe!: (status: AiAvailability) => void;
      const provider: AiProvider = {
        kind: 'fallback',
        availability: vi.fn(
          () =>
            new Promise<AiAvailability>((resolve) => {
              resolveProbe = resolve;
            }),
        ),
        createSession: vi.fn().mockResolvedValue({
          prompt: vi.fn().mockResolvedValue('ok'),
          promptStreaming: vi.fn(),
          promptStructured: vi.fn(),
          destroy: vi.fn(),
        } satisfies AiSession),
      };

      configureTestBed([
        provideAi(
          withProvider('primary', () => provider),
          withTaskPromptFallback(),
        ),
      ]);

      const summarizer = TestBed.runInInjectionContext(() => injectSummarizer());
      const pending = Promise.all([
        summarizer.prepare(),
        summarizer.prepare(),
        summarizer.prepare(),
      ]);

      // Wait for passive probe to reach provider.availability
      await flushMicrotasks();
      expect(provider.availability).toHaveBeenCalledTimes(1);

      resolveProbe('available');
      await pending;

      expect(provider.availability).toHaveBeenCalledTimes(1);
      expect(provider.createSession).toHaveBeenCalledTimes(1);
      summarizer.destroy();
    });

    it('excludes cached unavailable prefix candidates during ordered-ID failover without re-probing', async () => {
      const count = 6;
      const unavailablePrefix = 3;
      const ids = Array.from({ length: count }, (_, i) => `p${i}`);
      const finalSession: AiSession = {
        prompt: vi.fn().mockResolvedValue('Translated'),
        promptStreaming: vi.fn(),
        promptStructured: vi.fn(),
        destroy: vi.fn(),
      };

      const providers: AiProvider[] = ids.map((id, i) => ({
        kind: 'fallback',
        availability: vi
          .fn()
          .mockResolvedValue(i < unavailablePrefix ? 'unavailable' : 'available'),
        createSession:
          i === count - 1
            ? vi.fn().mockResolvedValue(finalSession)
            : vi.fn().mockRejectedValue(new Error(`${id} failed`)),
      }));

      configureTestBed([
        provideAi(
          ...providers.map((p, i) => withProvider(ids[i], () => p)),
          withRoutingPolicy(ids),
          withTaskPromptFallback(),
        ),
      ]);

      const translator = TestBed.runInInjectionContext(() =>
        injectTranslator({ sourceLanguage: 'en', targetLanguage: 'es' }),
      );
      const output = await translator.translate('Hello');

      expect(output).toBe('Translated');
      expect(translator.activeProviderId?.()).toBe(`p${count - 1}`);
      for (const p of providers) {
        expect(p.availability).toHaveBeenCalledTimes(1);
      }
      translator.destroy();
    });

    it('forwards non-enumerable AbortSignal to provider.availability in both controller and prompt fallback adapters', async () => {
      const capturedControllerSignals: Array<AbortSignal | undefined> = [];
      const provider: AiProvider = {
        kind: 'fallback',
        availability: vi.fn((opts) => {
          capturedControllerSignals.push(opts?.signal);
          return Promise.resolve('available');
        }),
        createSession: vi.fn(),
      };

      configureTestBed([
        provideAi(
          withProvider('cloud', () => provider),
          withTaskPromptFallback(),
        ),
      ]);

      const writer = TestBed.runInInjectionContext(() =>
        injectWriter({ provider: 'cloud', model: 'gpt-4.1-mini' }),
      );
      await flushMicrotasks();

      expect(provider.availability).toHaveBeenCalledTimes(1);
      expect(provider.availability).toHaveBeenCalledWith({ model: 'gpt-4.1-mini' });
      const passedOpts = vi.mocked(provider.availability).mock.calls[0]?.[0];
      expect(Object.keys(passedOpts ?? {})).toEqual(['model']);
      expect(capturedControllerSignals[0]).toBeInstanceOf(AbortSignal);
      writer.destroy();

      // Direct prompt fallback adapters also forward non-enumerable AbortSignal
      const directAc = new AbortController();
      const directProvider: AiProvider = {
        kind: 'fallback',
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn(),
      };

      const sumAdapter = createPromptSummarizerAdapter(directProvider);
      await sumAdapter.availability({ model: 'claude-3-5-sonnet' }, directAc.signal);
      const sumOpts = vi.mocked(directProvider.availability).mock.calls[0]?.[0];
      expect(sumOpts).toEqual({ model: 'claude-3-5-sonnet' });
      expect(Object.keys(sumOpts ?? {})).toEqual(['model']);
      expect(sumOpts?.signal).toBe(directAc.signal);

      const transAdapter = createPromptTranslatorAdapter(directProvider);
      await transAdapter.availability(
        { sourceLanguage: 'en', targetLanguage: 'fr' },
        directAc.signal,
      );
      const transOpts = vi.mocked(directProvider.availability).mock.calls[1]?.[0];
      expect(transOpts).toEqual({});
      expect(Object.keys(transOpts ?? {})).toEqual([]);
      expect(transOpts?.signal).toBe(directAc.signal);

      const detAdapter = createPromptLanguageDetectorAdapter(directProvider);
      await detAdapter.availability({}, directAc.signal);
      expect(vi.mocked(directProvider.availability).mock.calls[2]?.[0]?.signal).toBe(
        directAc.signal,
      );
    });

    it.each(['destroy', 'reset', 'abort'] as const)(
      'aborts all 5 in-flight provider probe signals immediately on %s() and clears cache on reset()',
      async (action) => {
        const providerCount = 5;
        const capturedSignals: Array<AbortSignal | undefined> = [];
        const resolvers: Array<(status: AiAvailability) => void> = [];

        const providers: AiProvider[] = Array.from({ length: providerCount }, () => ({
          kind: 'fallback',
          availability: vi.fn((opts) => {
            capturedSignals.push(opts?.signal);
            return new Promise<AiAvailability>((resolve) => {
              resolvers.push(resolve);
            });
          }),
          createSession: vi.fn().mockResolvedValue({
            prompt: vi.fn().mockResolvedValue('ok'),
            promptStreaming: vi.fn(),
            promptStructured: vi.fn(),
            destroy: vi.fn(),
          } satisfies AiSession),
        }));

        configureTestBed([
          provideAi(
            ...providers.map((p, i) => withProvider(`slow-${i}`, () => p)),
            withRoutingPolicy('ready-first'),
            withTaskPromptFallback(),
          ),
        ]);

        const summarizer = TestBed.runInInjectionContext(() => injectSummarizer());
        await flushMicrotasks();

        expect(capturedSignals).toHaveLength(providerCount);
        for (const sig of capturedSignals) {
          expect(sig).toBeInstanceOf(AbortSignal);
          expect(sig?.aborted).toBe(false);
        }

        summarizer[action]();

        for (const sig of capturedSignals) {
          expect(sig?.aborted).toBe(true);
        }

        // Settling stale probes after cancellation must not update handle signals or cache
        for (const resolve of resolvers) {
          resolve('available');
        }
        await flushMicrotasks();
        expect(summarizer.availability()).toBe('unavailable');
        expect(summarizer.activeProviderId?.()).toBeNull();

        if (action === 'reset') {
          // After reset(), cache was cleared so a subsequent prepare() re-probes freshly
          const preparePromise = summarizer.prepare();
          await flushMicrotasks();
          expect(capturedSignals).toHaveLength(providerCount * 2);
          for (let i = providerCount; i < capturedSignals.length; i += 1) {
            expect(capturedSignals[i]?.aborted).toBe(false);
            resolvers[i]('available');
          }
          await preparePromise;
          expect(summarizer.availability()).toBe('available');
          expect(summarizer.activeProviderId?.()).toBe('slow-0');
        }

        summarizer.destroy();
      },
    );

    it('runs withAiInterceptors() inside injection context with providerId and fallback provider.model during task prompt fallback', async () => {
      @Injectable({ providedIn: 'root' })
      class TaskInterceptorAuditService {
        readonly entries: string[] = [];
      }

      const seenRequests: AiInterceptorRequest[] = [];
      const redactor: AiInterceptorFn = (req, next) => {
        const audit = inject(TaskInterceptorAuditService);
        audit.entries.push(`${req.operation}:${req.providerId ?? 'none'}:${req.model ?? 'none'}`);
        seenRequests.push(req);
        const sanitized =
          typeof req.input === 'string'
            ? req.input.replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED]')
            : req.input;
        return next({ ...req, input: sanitized });
      };

      const providerInputs: string[] = [];
      const mockProvider: AiProvider = {
        ...createMockAiProvider({
          promptResult: 'summary-ok',
        }),
        id: 'cloud-fallback',
        model: 'gpt-4o-mini',
        createSession: vi.fn().mockImplementation(async () => ({
          prompt: vi.fn().mockImplementation(async (input: unknown) => {
            providerInputs.push(String(input));
            return `summary:${String(input)}`;
          }),
          promptStreaming: vi.fn().mockImplementation(function* () {
            yield 'stream-chunk';
          }),
          promptStructured: vi.fn().mockResolvedValue({}),
          destroy: vi.fn(),
        })),
      };

      configureTestBed([
        provideAi(
          withProvider('cloud-fallback', () => mockProvider),
          withAiInterceptors(redactor),
          withTaskPromptFallback(),
        ),
      ]);

      const audit = TestBed.inject(TaskInterceptorAuditService);
      const summarizer = TestBed.runInInjectionContext(() => injectSummarizer());
      await flushMicrotasks();

      const result = await summarizer.summarize('Patient SSN 123-45-6789');
      expect(result).toBe('summary:Patient SSN [REDACTED]');
      expect(providerInputs).toEqual(['Patient SSN [REDACTED]']);
      expect(audit.entries).toEqual(['prompt:cloud-fallback:gpt-4o-mini']);
      expect(seenRequests).toHaveLength(1);
      expect(seenRequests[0].providerId).toBe('cloud-fallback');
      expect(seenRequests[0].model).toBe('gpt-4o-mini');

      summarizer.destroy();
    });

    it('lets outer telemetry middleware observe inner interceptor short-circuits during task prompt fallback', async () => {
      const starts: AiTelemetryStartEvent[] = [];
      const finishes: AiTelemetryFinishEvent[] = [];
      const promptSpy = vi.fn().mockResolvedValue('should-not-run');

      const mockProvider: AiProvider = {
        kind: 'fallback',
        id: 'openai',
        model: 'gpt-4.1-mini',
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn().mockResolvedValue({
          prompt: promptSpy,
          promptStreaming: vi.fn(),
          promptStructured: vi.fn(),
          destroy: vi.fn(),
        }),
      };

      const telemetryMw = createAiTelemetryMiddleware({
        onStart: (e) => starts.push(e),
        onFinish: (e) => finishes.push(e),
      });

      const cacheInterceptor: AiInterceptorFn = (req, next) => {
        if (req.operation === 'prompt') {
          return Promise.resolve('cached-task-summary');
        }
        return next(req);
      };

      configureTestBed([
        provideAi(
          withProvider('openai', () => mockProvider),
          withMiddleware(telemetryMw),
          withAiInterceptors(cacheInterceptor),
          withTaskPromptFallback(),
        ),
      ]);

      const summarizer = TestBed.runInInjectionContext(() => injectSummarizer());
      await flushMicrotasks();

      await expect(summarizer.summarize('some text')).resolves.toBe('cached-task-summary');
      expect(promptSpy).not.toHaveBeenCalled();
      expect(starts).toHaveLength(1);
      expect(starts[0]).toMatchObject({
        operation: 'prompt',
        providerId: 'openai',
        model: 'gpt-4.1-mini',
      });
      expect(finishes).toHaveLength(1);
      expect(finishes[0]).toMatchObject({
        operation: 'prompt',
        providerId: 'openai',
        model: 'gpt-4.1-mini',
        aborted: false,
      });

      summarizer.destroy();
    });
  });
});
