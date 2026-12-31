import { type EnvironmentProviders, type Provider, makeEnvironmentProviders } from '@angular/core';
import type { AiAvailability } from '@angular-helpers/ai';
import {
  AI_LANGUAGE_DETECTOR_ADAPTER,
  AI_REWRITER_ADAPTER,
  AI_SUMMARIZER_ADAPTER,
  AI_TASK_PROMPT_FALLBACK,
  AI_TRANSLATOR_ADAPTER,
  AI_WRITER_ADAPTER,
  type AiLanguageDetectionResult,
  type AiLanguageDetectorOptions,
  type AiLanguageDetectorSession,
  type AiRewriterOptions,
  type AiRewriterSession,
  type AiSummarizerOptions,
  type AiSummarizerSession,
  type AiTaskAdapter,
  type AiTaskSession,
  type AiTaskSessionCallOptions,
  type AiTranslatorOptions,
  type AiTranslatorSession,
  type AiWriterOptions,
  type AiWriterSession,
} from '@angular-helpers/ai/tasks';
import type {
  AiTasksTestingConfig,
  MockAiTaskAdapterBase,
  MockAiTaskAdapterBaseOptions,
  MockAiTaskCall,
  MockLanguageDetectorAdapter,
  MockLanguageDetectorAdapterOptions,
  MockLanguageDetectorCall,
  MockRewriterAdapter,
  MockRewriterAdapterOptions,
  MockSummarizerAdapter,
  MockSummarizerAdapterOptions,
  MockTranslatorAdapter,
  MockTranslatorAdapterOptions,
  MockWriterAdapter,
  MockWriterAdapterOptions,
} from './ai-testing.types';

function normalizeError(err: unknown): unknown {
  if (
    err instanceof Error ||
    (typeof DOMException !== 'undefined' && err instanceof DOMException)
  ) {
    return err;
  }
  return new Error(String(err));
}

async function* yieldItems<T>(items: readonly T[]): AsyncIterable<T> {
  for (const item of items) {
    yield item;
  }
}

async function* throwInStream(err: unknown): AsyncIterable<string> {
  // Yield never executes; rejecting on first iteration matches AsyncIterable error semantics.
  await Promise.reject(normalizeError(err));
  yield '';
}

function isTaskAdapter<Options, Session extends AiTaskSession>(
  value: unknown,
): value is AiTaskAdapter<Options, Session> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { availability?: unknown }).availability === 'function' &&
    typeof (value as { createSession?: unknown }).createSession === 'function'
  );
}

interface TextTaskMockAdapterFactoryConfig<
  Options,
  Method extends string,
  StreamMethod extends string,
  CallOptions,
> {
  readonly methodName: Method;
  readonly streamingMethodName: StreamMethod;
  readonly defaultResponse: string;
  readonly defaultStreamChunks: readonly string[];
  readonly options: MockAiTaskAdapterBaseOptions<Options> & {
    readonly response?:
      | string
      | ((input: string, options?: CallOptions) => string | Promise<string>);
    readonly streamChunks?:
      | readonly string[]
      | ((input: string, options?: CallOptions) => AsyncIterable<string>);
    readonly supportsStreaming?: boolean;
  };
}

function createTextTaskMockAdapter<
  Options,
  Session extends AiTaskSession,
  Method extends string,
  StreamMethod extends string,
  CallOptions,
>(
  config: TextTaskMockAdapterFactoryConfig<Options, Method, StreamMethod, CallOptions>,
): MockAiTaskAdapterBase<Options, Session, MockAiTaskCall<Method | StreamMethod, CallOptions>> {
  const { methodName, streamingMethodName, defaultResponse, defaultStreamChunks, options } = config;
  const {
    kind = 'fallback',
    availability: initialAvailability = 'available',
    downloadProgressSteps,
    createSessionError: initialCreateSessionError,
    error: initialError,
    response = defaultResponse,
    streamChunks = defaultStreamChunks,
    supportsStreaming = true,
  } = options;

  let currentAvailability:
    | AiAvailability
    | ((opts: Options, signal?: AbortSignal) => AiAvailability | Promise<AiAvailability>) =
    initialAvailability;
  let currentError: unknown = initialError;
  let currentCreateSessionError: unknown = initialCreateSessionError;
  let destroyCount = 0;

  const availabilityCalls: Options[] = [];
  const createSessionCalls: Options[] = [];
  const calls: MockAiTaskCall<Method | StreamMethod, CallOptions>[] = [];

  return {
    kind,
    get availabilityCalls(): readonly Options[] {
      return availabilityCalls;
    },
    get createSessionCalls(): readonly Options[] {
      return createSessionCalls;
    },
    get calls(): readonly MockAiTaskCall<Method | StreamMethod, CallOptions>[] {
      return calls;
    },
    get destroyCount(): number {
      return destroyCount;
    },
    setAvailability(next: AiAvailability): void {
      currentAvailability = next;
    },
    setError(err: unknown): void {
      currentError = err;
    },
    setCreateSessionError(err: unknown): void {
      currentCreateSessionError = err;
    },
    availability: async (probeOptions: Options, signal?: AbortSignal): Promise<AiAvailability> => {
      availabilityCalls.push(probeOptions);
      if (typeof currentAvailability === 'function') {
        return currentAvailability(probeOptions, signal);
      }
      return currentAvailability;
    },
    createSession: async (
      sessionOptions: Options,
      _signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<Session> => {
      createSessionCalls.push(sessionOptions);
      if (downloadProgressSteps && onDownloadProgress) {
        for (const step of downloadProgressSteps) {
          onDownloadProgress(step);
        }
      }
      if (currentCreateSessionError !== undefined && currentCreateSessionError !== null) {
        throw normalizeError(currentCreateSessionError);
      }

      const session: Record<string, unknown> = {
        [methodName]: async (input: string, callOptions?: CallOptions): Promise<string> => {
          calls.push({ method: methodName, input, options: callOptions });
          if (currentError !== undefined && currentError !== null) {
            throw normalizeError(currentError);
          }
          if (typeof response === 'function') {
            return response(input, callOptions);
          }
          return response;
        },
        destroy: (): void => {
          destroyCount += 1;
        },
      };

      if (supportsStreaming) {
        session[streamingMethodName] = (
          input: string,
          callOptions?: CallOptions,
        ): AsyncIterable<string> => {
          calls.push({ method: streamingMethodName, input, options: callOptions });
          if (currentError !== undefined && currentError !== null) {
            return throwInStream(currentError);
          }
          if (typeof streamChunks === 'function') {
            return streamChunks(input, callOptions);
          }
          return yieldItems(streamChunks);
        };
      }

      return session as unknown as Session;
    },
  };
}

/**
 * Creates a runner-agnostic mock `AiSummarizerAdapter` for `AI_SUMMARIZER_ADAPTER`
 * with zero Vitest, Jest, or Jasmine coupling.
 */
export function createMockSummarizerAdapter(
  options: MockSummarizerAdapterOptions = {},
): MockSummarizerAdapter {
  return createTextTaskMockAdapter<
    AiSummarizerOptions,
    AiSummarizerSession,
    'summarize',
    'summarizeStreaming',
    AiTaskSessionCallOptions
  >({
    methodName: 'summarize',
    streamingMethodName: 'summarizeStreaming',
    defaultResponse: 'Mock summary',
    defaultStreamChunks: ['Mock ', 'summary'],
    options,
  });
}

/**
 * Creates a runner-agnostic mock `AiTranslatorAdapter` for `AI_TRANSLATOR_ADAPTER`
 * with zero Vitest, Jest, or Jasmine coupling.
 */
export function createMockTranslatorAdapter(
  options: MockTranslatorAdapterOptions = {},
): MockTranslatorAdapter {
  return createTextTaskMockAdapter<
    AiTranslatorOptions,
    AiTranslatorSession,
    'translate',
    'translateStreaming',
    { readonly signal?: AbortSignal }
  >({
    methodName: 'translate',
    streamingMethodName: 'translateStreaming',
    defaultResponse: 'Mock translation',
    defaultStreamChunks: ['Mock ', 'translation'],
    options,
  });
}

/**
 * Creates a runner-agnostic mock `AiLanguageDetectorAdapter` for `AI_LANGUAGE_DETECTOR_ADAPTER`
 * with zero Vitest, Jest, or Jasmine coupling.
 */
export function createMockLanguageDetectorAdapter(
  options: MockLanguageDetectorAdapterOptions = {},
): MockLanguageDetectorAdapter {
  const {
    kind = 'fallback',
    availability: initialAvailability = 'available',
    downloadProgressSteps,
    createSessionError: initialCreateSessionError,
    error: initialError,
    results = [{ detectedLanguage: 'en', confidence: 0.99 }],
  } = options;

  let currentAvailability:
    | AiAvailability
    | ((
        opts: AiLanguageDetectorOptions,
        signal?: AbortSignal,
      ) => AiAvailability | Promise<AiAvailability>) = initialAvailability;
  let currentError: unknown = initialError;
  let currentCreateSessionError: unknown = initialCreateSessionError;
  let destroyCount = 0;

  const availabilityCalls: AiLanguageDetectorOptions[] = [];
  const createSessionCalls: AiLanguageDetectorOptions[] = [];
  const calls: MockLanguageDetectorCall[] = [];

  return {
    kind,
    get availabilityCalls(): readonly AiLanguageDetectorOptions[] {
      return availabilityCalls;
    },
    get createSessionCalls(): readonly AiLanguageDetectorOptions[] {
      return createSessionCalls;
    },
    get calls(): readonly MockLanguageDetectorCall[] {
      return calls;
    },
    get destroyCount(): number {
      return destroyCount;
    },
    setAvailability(next: AiAvailability): void {
      currentAvailability = next;
    },
    setError(err: unknown): void {
      currentError = err;
    },
    setCreateSessionError(err: unknown): void {
      currentCreateSessionError = err;
    },
    availability: async (
      probeOptions: AiLanguageDetectorOptions,
      signal?: AbortSignal,
    ): Promise<AiAvailability> => {
      availabilityCalls.push(probeOptions);
      if (typeof currentAvailability === 'function') {
        return currentAvailability(probeOptions, signal);
      }
      return currentAvailability;
    },
    createSession: async (
      sessionOptions: AiLanguageDetectorOptions,
      _signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiLanguageDetectorSession> => {
      createSessionCalls.push(sessionOptions);
      if (downloadProgressSteps && onDownloadProgress) {
        for (const step of downloadProgressSteps) {
          onDownloadProgress(step);
        }
      }
      if (currentCreateSessionError !== undefined && currentCreateSessionError !== null) {
        throw normalizeError(currentCreateSessionError);
      }

      return {
        detect: async (
          input: string,
          callOptions?: { readonly signal?: AbortSignal },
        ): Promise<readonly AiLanguageDetectionResult[]> => {
          calls.push({ method: 'detect', input, options: callOptions });
          if (currentError !== undefined && currentError !== null) {
            throw normalizeError(currentError);
          }
          if (typeof results === 'function') {
            return results(input, callOptions);
          }
          return results;
        },
        destroy: (): void => {
          destroyCount += 1;
        },
      };
    },
  };
}

/**
 * Creates a runner-agnostic mock `AiWriterAdapter` for `AI_WRITER_ADAPTER`
 * with zero Vitest, Jest, or Jasmine coupling.
 */
export function createMockWriterAdapter(options: MockWriterAdapterOptions = {}): MockWriterAdapter {
  return createTextTaskMockAdapter<
    AiWriterOptions,
    AiWriterSession,
    'write',
    'writeStreaming',
    AiTaskSessionCallOptions
  >({
    methodName: 'write',
    streamingMethodName: 'writeStreaming',
    defaultResponse: 'Mock draft',
    defaultStreamChunks: ['Mock ', 'draft'],
    options,
  });
}

/**
 * Creates a runner-agnostic mock `AiRewriterAdapter` for `AI_REWRITER_ADAPTER`
 * with zero Vitest, Jest, or Jasmine coupling.
 */
export function createMockRewriterAdapter(
  options: MockRewriterAdapterOptions = {},
): MockRewriterAdapter {
  return createTextTaskMockAdapter<
    AiRewriterOptions,
    AiRewriterSession,
    'rewrite',
    'rewriteStreaming',
    AiTaskSessionCallOptions
  >({
    methodName: 'rewrite',
    streamingMethodName: 'rewriteStreaming',
    defaultResponse: 'Mock rewrite',
    defaultStreamChunks: ['Mock ', 'rewrite'],
    options,
  });
}

/**
 * Configures `TestBed` with deterministic mock adapters for `@angular-helpers/ai/tasks`
 * primitives and optionally enables `AI_TASK_PROMPT_FALLBACK`.
 *
 * Accepts either pre-built mock adapter instances (from `createMock*Adapter()`) or inline
 * options objects for each configured task token. Only tokens explicitly configured in `config`
 * are registered, so `{ promptFallback: true }` can be combined with `provideAiTesting()`
 * without shadowing prompt fallback.
 */
export function provideAiTasksTesting(config: AiTasksTestingConfig = {}): EnvironmentProviders {
  const providers: Provider[] = [];

  if (config.summarizer !== undefined) {
    providers.push({
      provide: AI_SUMMARIZER_ADAPTER,
      useValue: isTaskAdapter<AiSummarizerOptions, AiSummarizerSession>(config.summarizer)
        ? config.summarizer
        : createMockSummarizerAdapter(config.summarizer),
    });
  }

  if (config.translator !== undefined) {
    providers.push({
      provide: AI_TRANSLATOR_ADAPTER,
      useValue: isTaskAdapter<AiTranslatorOptions, AiTranslatorSession>(config.translator)
        ? config.translator
        : createMockTranslatorAdapter(config.translator),
    });
  }

  if (config.languageDetector !== undefined) {
    providers.push({
      provide: AI_LANGUAGE_DETECTOR_ADAPTER,
      useValue: isTaskAdapter<AiLanguageDetectorOptions, AiLanguageDetectorSession>(
        config.languageDetector,
      )
        ? config.languageDetector
        : createMockLanguageDetectorAdapter(config.languageDetector),
    });
  }

  if (config.writer !== undefined) {
    providers.push({
      provide: AI_WRITER_ADAPTER,
      useValue: isTaskAdapter<AiWriterOptions, AiWriterSession>(config.writer)
        ? config.writer
        : createMockWriterAdapter(config.writer),
    });
  }

  if (config.rewriter !== undefined) {
    providers.push({
      provide: AI_REWRITER_ADAPTER,
      useValue: isTaskAdapter<AiRewriterOptions, AiRewriterSession>(config.rewriter)
        ? config.rewriter
        : createMockRewriterAdapter(config.rewriter),
    });
  }

  if (config.promptFallback !== undefined) {
    providers.push({
      provide: AI_TASK_PROMPT_FALLBACK,
      useValue: config.promptFallback,
    });
  }

  return makeEnvironmentProviders(providers);
}
