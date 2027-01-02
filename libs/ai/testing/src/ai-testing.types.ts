import type {
  AiAgentTurnResult,
  AiAvailability,
  AiAvailabilityOptions,
  AiChatMessage,
  AiChatPersistenceAdapter,
  AiCitation,
  AiCumulativeUsage,
  AiFinishReason,
  AiPromptInput,
  AiPromptOptions,
  AiProvider,
  AiProviderKind,
  AiRoutingPolicy,
  AiSession,
  AiSessionOptions,
  AiToolTurnInput,
  AiTurnUsage,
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

/** Optional turn usage and finish-reason metadata accepted when settling an `AiTestRequest`. */
export interface AiTestRequestFlushMetadata {
  /** Per-turn usage snapshot. If omitted, derived from `inputTokens` / `outputTokens` / `totalTokens` when provided. */
  readonly usage?: AiTurnUsage;
  /** Input (prompt) token count for this turn (shorthand for `usage.inputTokens`). */
  readonly inputTokens?: number;
  /** Output (completion) token count for this turn (shorthand for `usage.outputTokens`). */
  readonly outputTokens?: number;
  /** Total token count for this turn (defaults to `inputTokens + outputTokens` when both are provided). */
  readonly totalTokens?: number;
  /** Normalized completion finish reason for this turn. */
  readonly finishReason?: AiFinishReason;
  /** Optional updated `contextUsage` for the owning testing session. */
  readonly contextUsage?: number;
  /** Optional updated `contextWindow` for the owning testing session. */
  readonly contextWindow?: number;
  /** Optional accumulated reasoning/thinking trace for this turn (`session.lastTurnReasoning`). */
  readonly reasoning?: string;
  /** Optional grounded source citations for this turn (`session.lastTurnCitations`). */
  readonly citations?: readonly AiCitation[];
}

/** Named provider configuration for multi-provider `provideAiTesting()` setups. */
export interface AiTestingProviderConfig {
  /** Unique provider ID registered in `AI_PROVIDERS` (e.g. `'built-in'`, `'gemini'`, `'openai'`). */
  readonly id: string;
  /** Provider kind (`'fallback'` by default, or `'built-in'`). */
  readonly kind?: Exclude<AiProviderKind, 'none'>;
  /** Optional default model identifier exposed on the testing provider (e.g. `'gpt-4o-mini'`). */
  readonly model?: string;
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
  /** Optional default model identifier exposed on testing provider(s) (e.g. `'gemini-2.5-flash'`). */
  readonly model?: string;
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
  /**
   * Optional reasoning/thinking deltas emitted via `options.onReasoningDelta` during
   * prompt and streaming calls. Also populates `lastTurnReasoning` when not explicitly set.
   */
  readonly reasoningDeltas?: readonly string[];
  /**
   * Optional grounded source citations emitted via `options.onCitation` during
   * prompt and streaming calls. Also populates `lastTurnCitations` when not explicitly set.
   */
  readonly citations?: readonly AiCitation[];
}

/** Runner-agnostic mock `AiSession` returned by `createMockAiSession()`. */
export interface MockAiSession extends AiSession {
  readonly destroyed: boolean;
  readonly destroyCount: number;
  readonly calls: readonly MockAiSessionCall[];
  contextUsage?: number;
  contextWindow?: number;
  lastTurnUsage?: AiTurnUsage;
  cumulativeUsage?: AiCumulativeUsage;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  finishReason?: AiFinishReason;
  lastTurnReasoning?: string;
  lastTurnCitations?: readonly AiCitation[];
}

/** Options for `createMockAiProvider()`. */
export interface MockAiProviderOptions {
  /** Optional provider identifier exposed as `provider.id`. */
  readonly id?: string;
  /** Optional default model identifier exposed as `provider.model`. */
  readonly model?: string;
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

// ---------------------------------------------------------------------------
// Runner-agnostic mock chat persistence adapter types (@angular-helpers/ai)
// ---------------------------------------------------------------------------

/** Recorded `save()` call payload on a `MockChatPersistenceAdapter`. */
export interface MockChatPersistenceSaveCall {
  readonly threadId: string;
  readonly messages: readonly AiChatMessage[];
}

/** Recorded invocation on a `MockChatPersistenceAdapter`. */
export interface MockChatPersistenceCall {
  readonly method: 'load' | 'save' | 'delete' | 'listThreads';
  readonly threadId?: string;
  readonly messages?: readonly AiChatMessage[];
}

/** Options for `createMockChatPersistenceAdapter()` and `provideAiChatPersistenceTesting()`. */
export interface MockChatPersistenceAdapterOptions {
  /** Optional initial threads pre-populated in memory (`Record<threadId, messages>`). */
  readonly initialThreads?: Readonly<Record<string, readonly AiChatMessage[]>>;
  /** Optional error thrown by `load()`. Can also be updated via `setLoadError()`. */
  readonly loadError?: unknown;
  /** Optional error thrown by `save()`. Can also be updated via `setSaveError()`. */
  readonly saveError?: unknown;
  /** Optional error thrown by `delete()`. Can also be updated via `setDeleteError()`. */
  readonly deleteError?: unknown;
}

/** Runner-agnostic in-memory `AiChatPersistenceAdapter` returned by `createMockChatPersistenceAdapter()`. */
export interface MockChatPersistenceAdapter extends AiChatPersistenceAdapter {
  /** All recorded persistence operations in call order. */
  readonly calls: readonly MockChatPersistenceCall[];
  /** Recorded `load(threadId)` thread IDs in call order. */
  readonly loadCalls: readonly string[];
  /** Recorded `save(threadId, messages)` payloads in call order. */
  readonly saveCalls: readonly MockChatPersistenceSaveCall[];
  /** Recorded `delete(threadId)` thread IDs in call order. */
  readonly deleteCalls: readonly string[];
  /** Returns a defensive copy of the currently stored messages for `threadId`, or `null`. */
  getThread(threadId: string): readonly AiChatMessage[] | null;
  /** Returns a defensive snapshot of all threads currently stored in memory. */
  snapshot(): Record<string, readonly AiChatMessage[]>;
  /** Replaces or seeds a thread directly in memory without recording a `save()` call. */
  setThread(threadId: string, messages: readonly AiChatMessage[]): void;
  /** Clears all stored threads and optionally clears recorded call history. */
  clear(resetCalls?: boolean): void;
  /** Sets or clears (`null`/`undefined`) an error thrown by subsequent `load()` calls. */
  setLoadError(error: unknown): void;
  /** Sets or clears (`null`/`undefined`) an error thrown by subsequent `save()` calls. */
  setSaveError(error: unknown): void;
  /** Sets or clears (`null`/`undefined`) an error thrown by subsequent `delete()` calls. */
  setDeleteError(error: unknown): void;
  load(threadId: string): Promise<readonly AiChatMessage[] | null>;
  save(threadId: string, messages: readonly AiChatMessage[]): Promise<void>;
  delete(threadId: string): Promise<void>;
  listThreads(): Promise<readonly string[]>;
}

// ---------------------------------------------------------------------------
// Runner-agnostic mock ADK runner types (structurally compatible with AdkRunnerLike)
// ---------------------------------------------------------------------------

/** Structural parameter payload matching `AdkRunnerLike.runAsync()`. */
export interface MockAdkRunAsyncParams {
  readonly userId: string;
  readonly sessionId: string;
  readonly invocationId?: string;
  readonly newMessage?: unknown;
  readonly stateDelta?: Record<string, unknown>;
  readonly runConfig?: unknown;
  readonly abortSignal?: AbortSignal;
  readonly customMetadata?: Record<string, unknown>;
}

/** Structural parameter payload matching `AdkRunnerLike.runEphemeral()`. */
export interface MockAdkRunEphemeralParams {
  readonly userId: string;
  readonly newMessage: unknown;
  readonly stateDelta?: Record<string, unknown>;
  readonly runConfig?: unknown;
  readonly customMetadata?: Record<string, unknown>;
}

/** Recorded invocation entry on a `MockAdkRunner`. */
export type MockAdkRunnerCall =
  | { readonly method: 'runAsync'; readonly params: MockAdkRunAsyncParams }
  | { readonly method: 'runEphemeral'; readonly params: MockAdkRunEphemeralParams };

/** Scripted event sequence or dynamic generator accepted by `createMockAdkRunner()`. */
export type MockAdkEventScript<Params, TEvent> =
  | readonly TEvent[]
  | ((params: Params) => readonly TEvent[] | AsyncIterable<TEvent>);

/** Options for `createMockAdkRunner()`. */
export interface MockAdkRunnerOptions<TEvent = never> {
  /**
   * Default scripted `AdkEvent` sequence or factory yielded by both `runAsync()` and
   * `runEphemeral()` when method-specific scripts are not provided. Defaults to `[]`.
   */
  readonly events?: MockAdkEventScript<MockAdkRunAsyncParams | MockAdkRunEphemeralParams, TEvent>;
  /** Optional scripted `AdkEvent` sequence or factory specifically for `runAsync()`. */
  readonly runAsyncEvents?: MockAdkEventScript<MockAdkRunAsyncParams, TEvent>;
  /** Optional scripted `AdkEvent` sequence or factory specifically for `runEphemeral()`. */
  readonly runEphemeralEvents?: MockAdkEventScript<MockAdkRunEphemeralParams, TEvent>;
  /** Optional FIFO queue of per-invocation event sequences consumed before default `events`. */
  readonly eventQueue?: readonly (readonly TEvent[])[];
  /** Optional error thrown when iterating runner invocations. Can also be set via `setError()`. */
  readonly error?: unknown;
}

/**
 * Runner-agnostic mock structurally compatible with `AdkRunnerLike` from `@angular-helpers/ai/adk`,
 * returned by `createMockAdkRunner()`.
 */
export interface MockAdkRunner<TEvent = never> {
  /** Stateful runner method matching `AdkRunnerLike.runAsync()`. */
  runAsync(params: MockAdkRunAsyncParams): AsyncGenerator<TEvent, void, undefined>;
  /** Stateless runner method matching `AdkRunnerLike.runEphemeral()`. */
  runEphemeral(params: MockAdkRunEphemeralParams): AsyncGenerator<TEvent, void, undefined>;
  /** All recorded `runAsync()` and `runEphemeral()` invocations in call order. */
  readonly calls: readonly MockAdkRunnerCall[];
  /** Recorded `runAsync()` parameter payloads in call order. */
  readonly runAsyncCalls: readonly MockAdkRunAsyncParams[];
  /** Recorded `runEphemeral()` parameter payloads in call order. */
  readonly runEphemeralCalls: readonly MockAdkRunEphemeralParams[];
  /** Enqueues an event sequence to be yielded by the next invocation. */
  enqueueEvents(events: readonly TEvent[]): void;
  /** Sets or clears (`null`/`undefined`) an error thrown by subsequent invocations. */
  setError(error: unknown): void;
  /** Clears recorded calls and any remaining queued event sequences. */
  reset(): void;
}
