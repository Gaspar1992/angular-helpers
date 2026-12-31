import type {
  AiAgentTurnResult,
  AiAvailability,
  AiAvailabilityOptions,
  AiPromptInput,
  AiPromptOptions,
  AiProvider,
  AiProviderKind,
  AiRoutingPolicy,
  AiSession,
  AiSessionOptions,
  AiToolTurnInput,
  DeepPartial,
} from '@angular-helpers/ai';
import type {
  AiLanguageDetectionResult,
  AiLanguageDetectorAdapter,
  AiLanguageDetectorOptions,
  AiLanguageDetectorSession,
  AiRewriterAdapter,
  AiRewriterOptions,
  AiRewriterSession,
  AiSummarizerAdapter,
  AiSummarizerOptions,
  AiSummarizerSession,
  AiTaskAdapter,
  AiTaskSession,
  AiTaskSessionCallOptions,
  AiTranslatorAdapter,
  AiTranslatorOptions,
  AiTranslatorSession,
  AiWriterAdapter,
  AiWriterOptions,
  AiWriterSession,
} from '@angular-helpers/ai/tasks';
import type { AiTestRequest } from './ai-test-request';

/** AI session method intercepted by `AiTestingController`. */
export type AiTestRequestMethod =
  | 'prompt'
  | 'promptStreaming'
  | 'promptStructured'
  | 'promptStructuredStreaming'
  | 'promptToolTurn'
  | 'promptToolTurnStreaming'
  | 'measureContextUsage'
  | 'append';

/** Object matcher for filtering pending AI requests in `AiTestingController`. */
export interface AiTestRequestMatchObject {
  readonly method?: AiTestRequestMethod;
  readonly input?: string | RegExp;
  readonly schema?: object;
  readonly providerId?: string;
}

/** Matcher accepted by `AiTestingController.expectOne()`, `expectNone()`, and `match()`. */
export type AiTestRequestMatcher =
  | string
  | RegExp
  | AiTestRequestMatchObject
  | ((request: AiTestRequest) => boolean);

/** Named provider configuration for multi-provider `provideAiTesting()` setups. */
export interface AiTestingProviderConfig {
  /** Unique provider ID registered in `AI_PROVIDERS` (e.g. `'built-in'`, `'gemini'`, `'openai'`). */
  readonly id: string;
  /** Provider kind (`'fallback'` by default, or `'built-in'`). */
  readonly kind?: Exclude<AiProviderKind, 'none'>;
  /** Initial availability reported by this provider (defaults to top-level `availability` or `'available'`). */
  readonly availability?: AiAvailability;
  /** Initial `contextUsage` exposed on sessions created by this provider. */
  readonly contextUsage?: number;
  /** Initial `contextWindow` exposed on sessions created by this provider. */
  readonly contextWindow?: number;
  /**
   * Whether sessions created by this provider implement `promptStructuredStreaming()`
   * (defaults to top-level `supportsStructuredStreaming` or `true`).
   */
  readonly supportsStructuredStreaming?: boolean;
  /**
   * Whether sessions created by this provider implement `promptToolTurn()` and `promptToolTurnStreaming()`
   * (defaults to top-level `supportsToolCalling` or `true`).
   */
  readonly supportsToolCalling?: boolean;
  /**
   * Whether sessions created by this provider implement `promptToolTurnStreaming()` when
   * `supportsToolCalling` is enabled (defaults to top-level `supportsToolTurnStreaming` or `true`).
   */
  readonly supportsToolTurnStreaming?: boolean;
  /**
   * When `true`, `createSession()` for this provider remains pending until
   * `controller.flushSession()`, `controller.rejectSession()`, or
   * `controller.emitDownloadProgress(100)` is called.
   */
  readonly deferSessionCreation?: boolean;
}

/** Configuration options for `provideAiTesting()`. */
export interface AiTestingConfig {
  /** Initial availability reported by the testing provider (defaults to `'available'`). */
  readonly availability?: AiAvailability;
  /**
   * Provider token registered in DI: `'fallback'` registers `AI_FALLBACK_PROVIDER` (default),
   * while `'built-in'` registers `AI_BUILT_IN_PROVIDER`.
   * Ignored when `providers` is supplied.
   */
  readonly providerKind?: Exclude<AiProviderKind, 'none'>;
  /** Initial `contextUsage` exposed on created testing sessions. */
  readonly contextUsage?: number;
  /** Initial `contextWindow` exposed on created testing sessions. */
  readonly contextWindow?: number;
  /**
   * Whether created testing sessions implement `promptStructuredStreaming()`
   * (defaults to `true`). Set to `false` to test fallback to `promptStructured()`.
   */
  readonly supportsStructuredStreaming?: boolean;
  /**
   * Whether created testing sessions implement `promptToolTurn()` and `promptToolTurnStreaming()`
   * (defaults to `true`). Set to `false` to test fallback to `promptStructured()`.
   */
  readonly supportsToolCalling?: boolean;
  /**
   * Whether created testing sessions implement `promptToolTurnStreaming()` when
   * `supportsToolCalling` is enabled (defaults to `true`). Set to `false` to test
   * fallback to non-streaming `promptToolTurn()`.
   */
  readonly supportsToolTurnStreaming?: boolean;
  /**
   * When `true`, `createSession()` remains pending until `controller.flushSession()`,
   * `controller.rejectSession()`, or `controller.emitDownloadProgress(100)` is called.
   * Defaults to `false`.
   */
  readonly deferSessionCreation?: boolean;
  /**
   * Optional list of named providers registered in `AI_PROVIDERS` (`multi: true`) for testing
   * multi-provider routing and failover. When omitted, `provideAiTesting()` preserves the
   * single-provider default (`AI_FALLBACK_PROVIDER` or `AI_BUILT_IN_PROVIDER`).
   */
  readonly providers?: readonly AiTestingProviderConfig[];
  /**
   * Optional default routing policy registered in `AI_ROUTING_POLICY`.
   */
  readonly routingPolicy?: AiRoutingPolicy;
}

/** Recorded call entry on a `MockAiSession`. */
export interface MockAiSessionCall {
  readonly method: AiTestRequestMethod | 'clone' | 'destroy';
  readonly input?: AiPromptInput;
  readonly toolTurnInput?: AiToolTurnInput;
  readonly schema?: object;
  readonly options?: AiPromptOptions;
}

/** Options for `createMockAiSession()`. */
export interface MockAiSessionOptions extends Partial<AiSession> {
  /** Default reply or handler for `prompt()` (defaults to `'Mock reply'`). */
  readonly promptResponse?:
    | string
    | ((input: AiPromptInput, options?: AiPromptOptions) => string | Promise<string>);
  /** Default chunks or handler for `promptStreaming()` (defaults to `['Hello ', 'world']`). */
  readonly streamChunks?:
    | readonly string[]
    | ((input: AiPromptInput, options?: AiPromptOptions) => AsyncIterable<string>);
  /** Default value or handler for `promptStructured()` (defaults to `{ ok: true }`). */
  readonly structuredResponse?:
    | unknown
    | ((
        input: AiPromptInput,
        schema: object,
        options?: AiPromptOptions,
      ) => unknown | Promise<unknown>);
  /**
   * Optional progressive partials or handler for `promptStructuredStreaming()`.
   * When omitted (and `promptStructuredStreaming` override is not provided),
   * `promptStructuredStreaming` is left undefined so fallback behavior can be tested.
   */
  readonly structuredStreamPartials?:
    | readonly DeepPartial<unknown>[]
    | ((
        input: AiPromptInput,
        schema: object,
        options?: AiPromptOptions,
      ) => AsyncIterable<DeepPartial<unknown>>);
  /**
   * Optional turn result or handler for `promptToolTurn()`.
   * When omitted (and `promptToolTurn` override is not provided),
   * `promptToolTurn` is left undefined so fallback behavior can be tested.
   */
  readonly toolTurnResponse?:
    | AiAgentTurnResult
    | ((
        input: AiToolTurnInput,
        options?: AiPromptOptions,
      ) => AiAgentTurnResult | Promise<AiAgentTurnResult>);
  /**
   * Optional progressive turn results or handler for `promptToolTurnStreaming()`.
   * When omitted (and `promptToolTurnStreaming` override is not provided),
   * `promptToolTurnStreaming` is left undefined so fallback behavior can be tested.
   */
  readonly toolTurnStream?:
    | readonly AiAgentTurnResult[]
    | ((input: AiToolTurnInput, options?: AiPromptOptions) => AsyncIterable<AiAgentTurnResult>);
}

/** Runner-agnostic mock `AiSession` returned by `createMockAiSession()`. */
export interface MockAiSession extends AiSession {
  readonly destroyed: boolean;
  readonly destroyCount: number;
  readonly calls: readonly MockAiSessionCall[];
  contextUsage?: number;
  contextWindow?: number;
}

/** Options for `createMockAiProvider()`. */
export interface MockAiProviderOptions {
  /** Provider kind (`'fallback'` by default). */
  readonly kind?: Exclude<AiProviderKind, 'none'>;
  /** Initial availability or custom availability resolver (defaults to `'available'`). */
  readonly availability?:
    | AiAvailability
    | ((options?: AiAvailabilityOptions) => AiAvailability | Promise<AiAvailability>);
  /** Session instance or factory returned by `createSession()`. */
  readonly session?:
    | AiSession
    | ((
        options: AiSessionOptions,
        onDownloadProgress?: (percent: number) => void,
      ) => AiSession | Promise<AiSession>);
  /**
   * Optional sequence of download progress percentages emitted synchronously
   * during `createSession()` (e.g. `[40, 100]`).
   */
  readonly downloadProgressSteps?: readonly number[];
  /** Custom `createSession` override (takes precedence over `session`). */
  readonly createSession?: AiProvider['createSession'];
}

/** Runner-agnostic mock `AiProvider` returned by `createMockAiProvider()`. */
export interface MockAiProvider extends AiProvider {
  readonly availabilityCalls: readonly (AiAvailabilityOptions | undefined)[];
  readonly createSessionCalls: readonly AiSessionOptions[];
  setAvailability(availability: AiAvailability): void;
}

// ---------------------------------------------------------------------------
// Runner-agnostic mock task adapter types (@angular-helpers/ai/tasks)
// ---------------------------------------------------------------------------

/** Recorded invocation call on a runner-agnostic mock task adapter. */
export interface MockAiTaskCall<
  Method extends string = string,
  CallOptions = AiTaskSessionCallOptions,
> {
  readonly method: Method;
  readonly input: string;
  readonly options?: CallOptions;
}

/** Shared configuration options for all mock task adapter factories. */
export interface MockAiTaskAdapterBaseOptions<Options> {
  /** Provider kind reported by the adapter (`'fallback'` by default). */
  readonly kind?: Exclude<AiProviderKind, 'none'>;
  /** Initial availability or custom availability resolver (defaults to `'available'`). */
  readonly availability?:
    | AiAvailability
    | ((options: Options, signal?: AbortSignal) => AiAvailability | Promise<AiAvailability>);
  /**
   * Optional sequence of download progress percentages emitted synchronously
   * during `createSession()` (e.g. `[25, 100]`).
   */
  readonly downloadProgressSteps?: readonly number[];
  /**
   * Optional error thrown by `createSession()`.
   * Can also be set or cleared dynamically via `setCreateSessionError()`.
   */
  readonly createSessionError?: unknown;
  /**
   * Optional error thrown by task invocations (and their streaming counterparts).
   * Can also be set or cleared dynamically via `setError()`.
   */
  readonly error?: unknown;
}

/** Shared runner-agnostic mock task adapter contract. */
export interface MockAiTaskAdapterBase<
  Options,
  Session extends AiTaskSession,
  Call extends MockAiTaskCall<string, unknown> = MockAiTaskCall,
> extends AiTaskAdapter<Options, Session> {
  /** Recorded options passed to `availability()`. */
  readonly availabilityCalls: readonly Options[];
  /** Recorded options passed to `createSession()`. */
  readonly createSessionCalls: readonly Options[];
  /** Recorded task invocation calls across all sessions created by this adapter. */
  readonly calls: readonly Call[];
  /** Total number of times `session.destroy()` was called across created sessions. */
  readonly destroyCount: number;
  /** Updates availability returned by subsequent `availability()` probes. */
  setAvailability(availability: AiAvailability): void;
  /** Sets or clears (`null`/`undefined`) an error thrown by subsequent task invocations. */
  setError(error: unknown): void;
  /** Sets or clears (`null`/`undefined`) an error thrown by subsequent `createSession()` calls. */
  setCreateSessionError(error: unknown): void;
}

/** Recorded call entry on a `MockSummarizerAdapter`. */
export type MockSummarizerCall = MockAiTaskCall<
  'summarize' | 'summarizeStreaming',
  AiTaskSessionCallOptions
>;

/** Options for `createMockSummarizerAdapter()`. */
export interface MockSummarizerAdapterOptions extends MockAiTaskAdapterBaseOptions<AiSummarizerOptions> {
  /** Default reply or handler for `summarize()` (defaults to `'Mock summary'`). */
  readonly response?:
    | string
    | ((input: string, options?: AiTaskSessionCallOptions) => string | Promise<string>);
  /** Default chunks or handler for `summarizeStreaming()` (defaults to `['Mock ', 'summary']`). */
  readonly streamChunks?:
    | readonly string[]
    | ((input: string, options?: AiTaskSessionCallOptions) => AsyncIterable<string>);
  /** Whether created sessions implement `summarizeStreaming()` (defaults to `true`). */
  readonly supportsStreaming?: boolean;
}

/** Runner-agnostic mock `AiSummarizerAdapter` returned by `createMockSummarizerAdapter()`. */
export type MockSummarizerAdapter = MockAiTaskAdapterBase<
  AiSummarizerOptions,
  AiSummarizerSession,
  MockSummarizerCall
>;

/** Recorded call entry on a `MockTranslatorAdapter`. */
export type MockTranslatorCall = MockAiTaskCall<
  'translate' | 'translateStreaming',
  { readonly signal?: AbortSignal }
>;

/** Options for `createMockTranslatorAdapter()`. */
export interface MockTranslatorAdapterOptions extends MockAiTaskAdapterBaseOptions<AiTranslatorOptions> {
  /** Default reply or handler for `translate()` (defaults to `'Mock translation'`). */
  readonly response?:
    | string
    | ((input: string, options?: { readonly signal?: AbortSignal }) => string | Promise<string>);
  /** Default chunks or handler for `translateStreaming()` (defaults to `['Mock ', 'translation']`). */
  readonly streamChunks?:
    | readonly string[]
    | ((input: string, options?: { readonly signal?: AbortSignal }) => AsyncIterable<string>);
  /** Whether created sessions implement `translateStreaming()` (defaults to `true`). */
  readonly supportsStreaming?: boolean;
}

/** Runner-agnostic mock `AiTranslatorAdapter` returned by `createMockTranslatorAdapter()`. */
export type MockTranslatorAdapter = MockAiTaskAdapterBase<
  AiTranslatorOptions,
  AiTranslatorSession,
  MockTranslatorCall
>;

/** Recorded call entry on a `MockLanguageDetectorAdapter`. */
export type MockLanguageDetectorCall = MockAiTaskCall<'detect', { readonly signal?: AbortSignal }>;

/** Options for `createMockLanguageDetectorAdapter()`. */
export interface MockLanguageDetectorAdapterOptions extends MockAiTaskAdapterBaseOptions<AiLanguageDetectorOptions> {
  /**
   * Default detection results or handler for `detect()`
   * (defaults to `[{ detectedLanguage: 'en', confidence: 0.99 }]`).
   */
  readonly results?:
    | readonly AiLanguageDetectionResult[]
    | ((
        input: string,
        options?: { readonly signal?: AbortSignal },
      ) => readonly AiLanguageDetectionResult[] | Promise<readonly AiLanguageDetectionResult[]>);
}

/** Runner-agnostic mock `AiLanguageDetectorAdapter` returned by `createMockLanguageDetectorAdapter()`. */
export type MockLanguageDetectorAdapter = MockAiTaskAdapterBase<
  AiLanguageDetectorOptions,
  AiLanguageDetectorSession,
  MockLanguageDetectorCall
>;

/** Recorded call entry on a `MockWriterAdapter`. */
export type MockWriterCall = MockAiTaskCall<'write' | 'writeStreaming', AiTaskSessionCallOptions>;

/** Options for `createMockWriterAdapter()`. */
export interface MockWriterAdapterOptions extends MockAiTaskAdapterBaseOptions<AiWriterOptions> {
  /** Default reply or handler for `write()` (defaults to `'Mock draft'`). */
  readonly response?:
    | string
    | ((input: string, options?: AiTaskSessionCallOptions) => string | Promise<string>);
  /** Default chunks or handler for `writeStreaming()` (defaults to `['Mock ', 'draft']`). */
  readonly streamChunks?:
    | readonly string[]
    | ((input: string, options?: AiTaskSessionCallOptions) => AsyncIterable<string>);
  /** Whether created sessions implement `writeStreaming()` (defaults to `true`). */
  readonly supportsStreaming?: boolean;
}

/** Runner-agnostic mock `AiWriterAdapter` returned by `createMockWriterAdapter()`. */
export type MockWriterAdapter = MockAiTaskAdapterBase<
  AiWriterOptions,
  AiWriterSession,
  MockWriterCall
>;

/** Recorded call entry on a `MockRewriterAdapter`. */
export type MockRewriterCall = MockAiTaskCall<
  'rewrite' | 'rewriteStreaming',
  AiTaskSessionCallOptions
>;

/** Options for `createMockRewriterAdapter()`. */
export interface MockRewriterAdapterOptions extends MockAiTaskAdapterBaseOptions<AiRewriterOptions> {
  /** Default reply or handler for `rewrite()` (defaults to `'Mock rewrite'`). */
  readonly response?:
    | string
    | ((input: string, options?: AiTaskSessionCallOptions) => string | Promise<string>);
  /** Default chunks or handler for `rewriteStreaming()` (defaults to `['Mock ', 'rewrite']`). */
  readonly streamChunks?:
    | readonly string[]
    | ((input: string, options?: AiTaskSessionCallOptions) => AsyncIterable<string>);
  /** Whether created sessions implement `rewriteStreaming()` (defaults to `true`). */
  readonly supportsStreaming?: boolean;
}

/** Runner-agnostic mock `AiRewriterAdapter` returned by `createMockRewriterAdapter()`. */
export type MockRewriterAdapter = MockAiTaskAdapterBase<
  AiRewriterOptions,
  AiRewriterSession,
  MockRewriterCall
>;

/** Configuration options for `provideAiTasksTesting()`. */
export interface AiTasksTestingConfig {
  /** Custom/mock adapter or inline mock options for `AI_SUMMARIZER_ADAPTER`. */
  readonly summarizer?: AiSummarizerAdapter | MockSummarizerAdapterOptions;
  /** Custom/mock adapter or inline mock options for `AI_TRANSLATOR_ADAPTER`. */
  readonly translator?: AiTranslatorAdapter | MockTranslatorAdapterOptions;
  /** Custom/mock adapter or inline mock options for `AI_LANGUAGE_DETECTOR_ADAPTER`. */
  readonly languageDetector?: AiLanguageDetectorAdapter | MockLanguageDetectorAdapterOptions;
  /** Custom/mock adapter or inline mock options for `AI_WRITER_ADAPTER`. */
  readonly writer?: AiWriterAdapter | MockWriterAdapterOptions;
  /** Custom/mock adapter or inline mock options for `AI_REWRITER_ADAPTER`. */
  readonly rewriter?: AiRewriterAdapter | MockRewriterAdapterOptions;
  /**
   * When defined, registers `AI_TASK_PROMPT_FALLBACK` with this boolean value in `TestBed`.
   * Set to `true` alongside `provideAiTesting()` to test opt-in prompt fallback.
   */
  readonly promptFallback?: boolean;
}
