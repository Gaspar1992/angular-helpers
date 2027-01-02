import type { EnvironmentProviders, Provider, Signal } from '@angular/core';
import type { StandardSchemaV1 } from '@angular-helpers/ai/utils';

/**
 * Normalized availability state across Chrome Prompt API generations
 * and custom fallback providers.
 */
export type AiAvailability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

/** Active provider backing an AI handle. */
export type AiProviderKind = 'built-in' | 'fallback' | 'none';

/**
 * Routing policy controlling how registered AI providers are prioritized and failed over.
 * - `'built-in-first'`: Prefer built-in browser Prompt API providers before fallbacks (default).
 * - `'ready-first'`: Prefer any `'available'` provider before `'downloading'` or `'downloadable'` providers.
 * - `'fallback-first'`: Prefer fallback/cloud providers before built-in browser providers.
 * - `readonly string[]`: Explicit ordered list of registered provider IDs.
 */
export type AiRoutingPolicy =
  | 'built-in-first'
  | 'ready-first'
  | 'fallback-first'
  | readonly string[];

/** Named provider entry registered via `AI_PROVIDERS` (`multi: true`) and `withProvider()`. */
export interface AiRegisteredProvider {
  readonly id: string;
  readonly provider: AiProvider;
}

/** Discriminator for `provideAi()` feature providers. */
export type AiFeatureKind =
  | 'built-in-prompt'
  | 'fallback-provider'
  | 'provider'
  | 'routing-policy'
  | 'tool-registry'
  | 'chat-persistence'
  | 'middleware'
  | 'webmcp'
  | 'task-prompt-fallback'
  | 'interceptors'
  | 'embedding-provider'
  | 'ssr-support';

/** Configuration options for `withSsrSupport()`. */
export interface AiSsrSupportOptions {
  /**
   * Default timeout in milliseconds guarding server-side `aiResource()` execution
   * inside `PendingTasks.run()`. Defaults to `10_000` (10 seconds).
   * Set to `0` or a negative value to disable the timeout guard.
   */
  readonly timeoutMs?: number;
}

/** Feature configuration returned by `with*()` helpers passed to `provideAi()`. */
export interface AiFeature {
  readonly kind: AiFeatureKind;
  readonly providers: (Provider | EnvironmentProviders)[];
}

/**
 * Recursively infers a TypeScript type from a `const` JSON Schema object.
 * Matches the ergonomics of Angular 22's `ModelContextToolFromSchema`.
 */
export type InferJsonSchema<Schema> = Schema extends { readonly enum: readonly (infer E)[] }
  ? E
  : Schema extends { readonly type: 'string' }
    ? string
    : Schema extends { readonly type: 'number' | 'integer' }
      ? number
      : Schema extends { readonly type: 'boolean' }
        ? boolean
        : Schema extends { readonly type: 'null' }
          ? null
          : Schema extends { readonly type: 'array'; readonly items: infer Items }
            ? InferJsonSchema<Items>[]
            : Schema extends { readonly type: 'array' }
              ? unknown[]
              : Schema extends {
                    readonly type: 'object';
                    readonly properties: infer Props extends Record<string, object>;
                  }
                ? Schema extends { readonly required: readonly (infer Req extends keyof Props)[] }
                  ? {
                      -readonly [K in Req]: InferJsonSchema<Props[K]>;
                    } & {
                      -readonly [K in Exclude<keyof Props, Req>]?: InferJsonSchema<Props[K]>;
                    }
                  : {
                      -readonly [K in keyof Props]?: InferJsonSchema<Props[K]>;
                    }
                : Record<string, unknown>;

/**
 * Schema accepted by `@angular-helpers/ai` structured output and tool primitives:
 * either a Standard Schema v1 validator (Zod, Valibot, ArkType, etc.) or a `const` JSON Schema object.
 */
export type AiSchema = StandardSchemaV1<unknown, unknown> | object;

/**
 * Infers the validated output TypeScript type from either a Standard Schema v1 validator
 * (`~standard`) or a `const` JSON Schema object.
 */
export type InferAiSchema<Schema> =
  Schema extends StandardSchemaV1<unknown, infer Output> ? Output : InferJsonSchema<Schema>;

/**
 * Unified tool descriptor shared between in-page prompting (`AiToolRegistry`)
 * and outbound Angular 22 WebMCP exposure (`@angular-helpers/ai/webmcp`).
 */
export interface AiToolDescriptor<
  InputSchema extends AiSchema = object,
  OutputSchema extends AiSchema = object,
> {
  readonly name: string;
  readonly description: string;
  readonly inputSchema?: InputSchema;
  readonly outputSchema?: OutputSchema;
  /**
   * When `true` or a predicate returning `true`, `injectAiAgent()` pauses before
   * executing this tool until `respondToToolApproval()` approves or denies the call.
   */
  readonly needsApproval?:
    | boolean
    | ((args: InferAiSchema<InputSchema>) => boolean | Promise<boolean>);
  readonly execute: (args: InferAiSchema<InputSchema>, client?: unknown) => unknown;
}

/** Type-erased tool descriptor stored inside `AiToolRegistry`. */
export interface AnyAiToolDescriptor {
  readonly name: string;
  readonly description: string;
  readonly inputSchema?: AiSchema;
  readonly outputSchema?: AiSchema;
  readonly needsApproval?: boolean | ((args: never) => boolean | Promise<boolean>);
  readonly execute: (args: never, client?: unknown) => unknown;
}

/** Options for `exposeSignalAsTool()`. */
export interface ExposeSignalAsToolOptions<T> {
  readonly name: string;
  readonly description: string;
  readonly source: Signal<T>;
  readonly outputSchema?: object;
}

/** Message role supported by W3C Prompt API `initialPrompts`, `prompt()`, and `append()`. */
export type AiPromptRole = 'system' | 'user' | 'assistant';

/** Text content part in a multimodal `AiPromptMessage`. */
export interface AiPromptTextPart {
  readonly type: 'text';
  readonly value: string;
}

/** Image value accepted by the W3C Prompt API. */
export type AiPromptImageValue = ImageBitmapSource | BufferSource;

/** Image content part in a multimodal `AiPromptMessage`. */
export interface AiPromptImagePart {
  readonly type: 'image';
  readonly value: AiPromptImageValue;
}

/** Audio value accepted by the W3C Prompt API. */
export type AiPromptAudioValue = Blob | AudioBuffer | BufferSource;

/** Audio content part in a multimodal `AiPromptMessage`. */
export interface AiPromptAudioPart {
  readonly type: 'audio';
  readonly value: AiPromptAudioValue;
}

/** Multimodal content part aligned with the W3C Prompt API `LanguageModelMessageContent`. */
export type AiPromptContentPart = AiPromptTextPart | AiPromptImagePart | AiPromptAudioPart;

/** Conversation message entry aligned with the W3C Prompt API explainer. */
export interface AiPromptMessage {
  readonly role: AiPromptRole;
  readonly content: string | readonly AiPromptContentPart[];
  readonly prefix?: boolean;
}

/** Input accepted by prompt methods, `measureContextUsage()`, and `append()`. */
export type AiPromptInput = string | AiPromptMessage | readonly AiPromptMessage[];

/** Modality type supported by `expectedInputs` and `expectedOutputs`. */
export type AiModalityType = 'text' | 'image' | 'audio';

/** Expected input or output modality descriptor aligned with the W3C Prompt API. */
export interface AiExpectedModality {
  readonly type: AiModalityType;
  readonly languages?: readonly string[];
}

/** W3C Prompt API `LanguageModelSamplingMode` preset strings. */
export type AiSamplingPreset =
  | 'most-predictable'
  | 'predictable'
  | 'slightly-predictable'
  | 'balanced'
  | 'slightly-creative'
  | 'creative'
  | 'most-creative';

/**
 * Legacy object-based sampling configuration.
 * @deprecated Prefer W3C `AiSamplingPreset` string literals (e.g. `'balanced'`, `'predictable'`).
 */
export interface AiLegacySamplingConfig {
  readonly mode?: 'default' | 'greedy' | 'top-k' | 'top-p';
  readonly topK?: number;
  readonly topP?: number;
  readonly temperature?: number;
}

/**
 * Sampling configuration aligned with the W3C Prompt API `LanguageModelSamplingMode`.
 * Accepts the seven standard W3C preset strings as well as deprecated legacy values
 * (`'default'`, `'greedy'`, or raw `topK`/`topP`/`temperature` objects), which the
 * built-in adapter maps to the closest W3C preset.
 */
export type AiSamplingMode = AiSamplingPreset | 'default' | 'greedy' | AiLegacySamplingConfig;

/** Optional capability query options passed to `AiProvider.availability()`. */
export interface AiAvailabilityOptions {
  readonly samplingMode?: AiSamplingMode;
  readonly expectedInputs?: readonly AiExpectedModality[];
  readonly expectedOutputs?: readonly AiExpectedModality[];
  readonly signal?: AbortSignal;
  readonly provider?: string;
  readonly model?: string;
  readonly routingPolicy?: AiRoutingPolicy;
}

/** Options for creating an `AiSession`. */
export interface AiSessionOptions {
  readonly systemPrompt?: string;
  readonly initialPrompts?: readonly AiPromptMessage[];
  readonly samplingMode?: AiSamplingMode;
  readonly expectedInputs?: readonly AiExpectedModality[];
  readonly expectedOutputs?: readonly AiExpectedModality[];
  readonly tools?: 'registered' | readonly AnyAiToolDescriptor[];
  readonly signal?: AbortSignal;
  readonly provider?: string;
  readonly model?: string;
  readonly routingPolicy?: AiRoutingPolicy;
}

/** Grounded source citation emitted alongside an assistant response. */
export interface AiCitation {
  readonly id?: string;
  readonly title?: string;
  readonly url?: string;
  readonly snippet?: string;
  readonly startIndex?: number;
  readonly endIndex?: number;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

/** Options for an individual prompt call. */
export interface AiPromptOptions {
  readonly signal?: AbortSignal;
  /** Optional callback invoked with incremental reasoning/thinking text deltas as they stream. */
  readonly onReasoningDelta?: (delta: string) => void;
  /** Optional callback invoked when a grounded source citation is received for the turn. */
  readonly onCitation?: (citation: AiCitation) => void;
}

/**
 * Recursively makes all properties of an object type optional.
 * Used for progressive partial updates while streaming structured JSON outputs.
 */
export type DeepPartial<T> = T extends readonly (infer U)[]
  ? DeepPartial<U>[]
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

/** Per-turn token and latency telemetry snapshot reported by an `AiSession`. */
export interface AiTurnUsage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly totalTokens?: number;
  readonly durationMs?: number;
  readonly timeToFirstTokenMs?: number;
}

/** Cumulative token usage and turn count aggregated across an `AiSession` lifetime. */
export interface AiCumulativeUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
  readonly turnCount: number;
}

/** Model operation name intercepted by `AiInterceptorFn`. */
export type AiInterceptorOperation =
  | 'prompt'
  | 'promptStreaming'
  | 'promptStructured'
  | 'promptStructuredStreaming'
  | 'promptToolTurn'
  | 'promptToolTurnStreaming'
  | 'embed'
  | 'embedBatch';

/** Normalized request context passed to functional `AiInterceptorFn` handlers. */
export interface AiInterceptorRequest {
  readonly operation: AiInterceptorOperation;
  readonly providerId: string | null;
  readonly model?: string;
  readonly input: AiPromptInput | AiToolTurnInput | readonly string[];
  readonly responseConstraint?: object;
  readonly tools?: readonly AnyAiToolDescriptor[];
  readonly embeddingOptions?: AiEmbeddingOptions;
  readonly signal?: AbortSignal;
  readonly session: AiSession;
}

/** Return value produced by an `AiInterceptorFn` or downstream `AiInterceptorNext` handler. */
export type AiInterceptorResult = Promise<unknown> | AsyncIterable<unknown>;

/** Downstream handler passed to an `AiInterceptorFn`. */
export type AiInterceptorNext = (request: AiInterceptorRequest) => AiInterceptorResult;

/**
 * Functional AI interceptor registered via `withAiInterceptors()`.
 * Can inspect or transform inputs before calling `next`, short-circuit with a cached
 * or blocked response, observe streaming chunks, and inspect completion telemetry or errors.
 */
export type AiInterceptorFn = (
  request: AiInterceptorRequest,
  next: AiInterceptorNext,
) => AiInterceptorResult;

/**
 * Normalized completion finish reason across AI providers,
 * aligned with OpenTelemetry GenAI semantic conventions.
 */
export type AiFinishReason =
  | 'stop'
  | 'length'
  | 'content-filter'
  | 'tool-calls'
  | 'error'
  | 'other'
  | 'unknown';

/** Active inference session backed by a built-in or fallback provider. */
export interface AiSession {
  readonly contextUsage?: number;
  readonly contextWindow?: number;
  readonly lastTurnUsage?: AiTurnUsage;
  readonly cumulativeUsage?: AiCumulativeUsage;
  /** Input (prompt) token count for the most recent completed turn, when reported by the provider. */
  readonly inputTokens?: number;
  /** Output (completion) token count for the most recent completed turn, when reported by the provider. */
  readonly outputTokens?: number;
  /** Total token count for the most recent completed turn, when reported by the provider. */
  readonly totalTokens?: number;
  /** Normalized completion finish reason for the most recent turn, when reported by the provider. */
  readonly finishReason?: AiFinishReason;
  /** Accumulated reasoning/thinking trace from the most recent completed turn, when reported by the provider. */
  readonly lastTurnReasoning?: string;
  /** Grounded source citations from the most recent completed turn, when reported by the provider. */
  readonly lastTurnCitations?: readonly AiCitation[];
  prompt(input: AiPromptInput, options?: AiPromptOptions): Promise<string>;
  promptStreaming(input: AiPromptInput, options?: AiPromptOptions): AsyncIterable<string>;
  promptStructured<T>(
    input: AiPromptInput,
    responseConstraint: object,
    options?: AiPromptOptions,
  ): Promise<T>;
  measureContextUsage?(input: AiPromptInput, options?: AiPromptOptions): Promise<number>;
  append?(input: AiPromptInput, options?: AiPromptOptions): Promise<void>;
  onContextOverflow?(listener: () => void): () => void;
  clone?(options?: AiPromptOptions): Promise<AiSession>;
  promptStructuredStreaming?<T>(
    input: AiPromptInput,
    responseConstraint: object,
    options?: AiPromptOptions,
  ): AsyncIterable<DeepPartial<T>>;
  promptToolTurn?(input: AiToolTurnInput, options?: AiPromptOptions): Promise<AiAgentTurnResult>;
  promptToolTurnStreaming?(
    input: AiToolTurnInput,
    options?: AiPromptOptions,
  ): AsyncIterable<AiAgentTurnResult>;
  destroy(): void;
}

/** Provider contract implemented by the built-in Prompt API adapter and custom fallbacks. */
export interface AiProvider {
  readonly kind: Exclude<AiProviderKind, 'none'>;
  /** Optional provider identifier (e.g. `'built-in'`, `'openai-compatible'`, `'anthropic'`). */
  readonly id?: string;
  /** Optional default model identifier configured on this provider. */
  readonly model?: string;
  availability(options?: AiAvailabilityOptions): Promise<AiAvailability>;
  createSession(
    options: AiSessionOptions,
    onDownloadProgress?: (percent: number) => void,
  ): Promise<AiSession>;
}

/** Numeric vector representation accepted by embedding and vector store APIs. */
export type AiEmbeddingVector = Float32Array | readonly number[];

/** Output container format for embedding vectors returned by an `AiEmbeddingProvider`. */
export type AiEmbeddingOutputFormat = 'float32' | 'number-array';

/** Token usage metadata reported by an embedding backend. */
export interface AiEmbeddingUsage {
  readonly inputTokens?: number;
  readonly totalTokens?: number;
}

/** Per-call options passed to `AiEmbeddingProvider.embed()` and `embedBatch()`. */
export interface AiEmbeddingOptions {
  readonly signal?: AbortSignal;
  readonly model?: string;
  readonly dimensions?: number;
  /** When `true`, L2-normalizes returned vectors to unit length. */
  readonly normalize?: boolean;
  /** Optional provider-specific task hint (e.g. Gemini `'RETRIEVAL_QUERY'` or `'RETRIEVAL_DOCUMENT'`). */
  readonly taskType?: string;
  /** Vector container format for returned embeddings. Defaults to `'float32'`. */
  readonly outputFormat?: AiEmbeddingOutputFormat;
}

/** Single embedding result returned by `AiEmbeddingProvider.embed()`. */
export interface AiEmbeddingResult {
  readonly vector: Float32Array | number[];
  readonly dimensions: number;
  readonly model?: string;
  readonly usage?: AiEmbeddingUsage;
}

/** Batch embedding result returned by `AiEmbeddingProvider.embedBatch()`. */
export interface AiEmbeddingBatchResult {
  readonly vectors: readonly (Float32Array | number[])[];
  readonly results: readonly AiEmbeddingResult[];
  readonly model?: string;
  readonly usage?: AiEmbeddingUsage;
}

/** Provider contract implemented by embedding backends (OpenAI-compatible, Gemini, Ollama, HTTP proxy, or mocks). */
export interface AiEmbeddingProvider {
  readonly id?: string;
  readonly model?: string;
  embed(input: string, options?: AiEmbeddingOptions): Promise<AiEmbeddingResult>;
  embedBatch(
    inputs: readonly string[],
    options?: AiEmbeddingOptions,
  ): Promise<AiEmbeddingBatchResult>;
}

/** Session operation intercepted by an `AiProviderMiddleware`. */
export type AiMiddlewareOperation = AiInterceptorOperation;

/** Non-streaming session operation intercepted by `AiProviderMiddleware.wrapGenerate`. */
export type AiMiddlewareGenerateOperation =
  | 'prompt'
  | 'promptStructured'
  | 'promptToolTurn'
  | 'embed'
  | 'embedBatch';

/** Streaming session operation intercepted by `AiProviderMiddleware.wrapStream`. */
export type AiMiddlewareStreamOperation =
  | 'promptStreaming'
  | 'promptStructuredStreaming'
  | 'promptToolTurnStreaming';

/** Metadata about the provider and session executing an intercepted AI call. */
export interface AiMiddlewareCallContext {
  readonly providerId?: string;
  readonly providerKind: Exclude<AiProviderKind, 'none'>;
  readonly model?: string;
  readonly sessionOptions: Readonly<AiSessionOptions>;
  readonly session: AiSession;
}

/** Normalized call parameters passed through `transformParams`, `wrapGenerate`, and `wrapStream`. */
export interface AiMiddlewareParams {
  readonly operation: AiMiddlewareOperation;
  readonly input: AiPromptInput | AiToolTurnInput | readonly string[];
  readonly responseConstraint?: object;
  readonly embeddingOptions?: AiEmbeddingOptions;
  readonly options?: AiPromptOptions;
}

/** Arguments passed to `AiProviderMiddleware.transformParams()`. */
export interface AiMiddlewareTransformParamsArgs {
  readonly params: AiMiddlewareParams;
  readonly type: 'generate' | 'stream';
  readonly context: AiMiddlewareCallContext;
}

/** Arguments passed to `AiProviderMiddleware.wrapGenerate()`. */
export interface AiMiddlewareWrapGenerateArgs {
  readonly doGenerate: () => Promise<unknown>;
  readonly params: AiMiddlewareParams;
  readonly context: AiMiddlewareCallContext;
}

/** Arguments passed to `AiProviderMiddleware.wrapStream()`. */
export interface AiMiddlewareWrapStreamArgs {
  readonly doStream: () => AsyncIterable<unknown> | Promise<AsyncIterable<unknown>>;
  readonly params: AiMiddlewareParams;
  readonly context: AiMiddlewareCallContext;
}

/**
 * Composable middleware contract for intercepting `AiProvider` session calls
 * (`prompt`, `promptStreaming`, `promptStructured`, `promptStructuredStreaming`,
 * `promptToolTurn`, and `promptToolTurnStreaming`).
 *
 * When multiple middlewares `[m1, m2]` are composed:
 * - `m1` is outermost and `m2` is innermost (closest to the underlying provider).
 * - `transformParams` executes sequentially (`m1` -> `m2`).
 * - `wrapGenerate` and `wrapStream` wrap onion-style (`m1` before -> `m2` before -> provider -> `m2` after -> `m1` after).
 */
export interface AiProviderMiddleware {
  readonly name?: string;
  readonly transformParams?: (
    args: AiMiddlewareTransformParamsArgs,
  ) => AiMiddlewareParams | Promise<AiMiddlewareParams>;
  readonly wrapGenerate?: (args: AiMiddlewareWrapGenerateArgs) => Promise<unknown>;
  readonly wrapStream?: (
    args: AiMiddlewareWrapStreamArgs,
  ) => AsyncIterable<unknown> | Promise<AsyncIterable<unknown>>;
}

/** Optional metadata overrides passed to `wrapAiProvider()`. */
export interface WrapAiProviderOptions {
  readonly providerId?: string;
}

/** OpenTelemetry GenAI semantic attributes emitted by `createAiTelemetryMiddleware()`. */
export type AiTelemetryAttributeValue = string | number | boolean | readonly string[];

/** Lifecycle event emitted by `createAiTelemetryMiddleware()` when a call starts. */
export interface AiTelemetryStartEvent {
  readonly operation: AiMiddlewareOperation;
  readonly type: 'generate' | 'stream';
  readonly providerId?: string;
  readonly providerKind: Exclude<AiProviderKind, 'none'>;
  readonly model?: string;
  readonly startedAt: number;
  readonly attributes: Readonly<Record<string, AiTelemetryAttributeValue>>;
}

/** Lifecycle event emitted by `createAiTelemetryMiddleware()` when a call finishes. */
export interface AiTelemetryFinishEvent extends AiTelemetryStartEvent {
  readonly finishedAt: number;
  readonly durationMs: number;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly totalTokens?: number;
  readonly finishReason?: AiFinishReason;
  readonly aborted: boolean;
}

/** Lifecycle event emitted by `createAiTelemetryMiddleware()` when a call throws an error. */
export interface AiTelemetryErrorEvent extends AiTelemetryStartEvent {
  readonly finishedAt: number;
  readonly durationMs: number;
  readonly error: unknown;
}

/** Options for `createAiTelemetryMiddleware()`. */
export interface AiTelemetryMiddlewareOptions {
  readonly onStart?: (event: AiTelemetryStartEvent) => void;
  readonly onFinish?: (event: AiTelemetryFinishEvent) => void;
  readonly onError?: (event: AiTelemetryErrorEvent) => void;
  /** Optional clock returning milliseconds (defaults to `Date.now`). */
  readonly now?: () => number;
}

/** Options for `injectLanguageModel()`. */
export interface LanguageModelOptions {
  readonly systemPrompt?: string;
  readonly initialPrompts?: readonly AiPromptMessage[];
  readonly samplingMode?: AiSamplingMode;
  readonly expectedInputs?: readonly AiExpectedModality[];
  readonly expectedOutputs?: readonly AiExpectedModality[];
  readonly tools?: 'registered' | readonly AnyAiToolDescriptor[];
  readonly provider?: string;
  readonly model?: string;
  readonly routingPolicy?: AiRoutingPolicy;
  /**
   * Opts this handle into or out of server-side (SSR) execution for remote providers.
   * Defaults to the DI-configured `AI_SSR_SUPPORT` token (`false` unless `withSsrSupport()`
   * is passed to `provideAi()`). Built-in browser providers always remain `'unavailable'` on SSR.
   */
  readonly ssr?: boolean;
}

/** Signal-first handle returned by `injectLanguageModel()`. */
export interface LanguageModelHandle {
  readonly availability: Signal<AiAvailability>;
  readonly providerKind: Signal<AiProviderKind>;
  readonly activeProviderId?: Signal<string | null>;
  readonly downloadProgress: Signal<number | null>;
  readonly isGenerating: Signal<boolean>;
  readonly text: Signal<string>;
  readonly reasoning: Signal<string>;
  readonly citations: Signal<readonly AiCitation[]>;
  readonly error: Signal<unknown>;
  readonly contextUsage: Signal<number | null>;
  readonly contextWindow: Signal<number | null>;
  readonly contextOverflow: Signal<boolean>;
  readonly lastTurnUsage?: Signal<AiTurnUsage | null>;
  readonly cumulativeUsage?: Signal<AiCumulativeUsage | null>;
  prepare(): Promise<void>;
  prompt(input: AiPromptInput): Promise<string>;
  promptStreaming(input: AiPromptInput): Promise<string>;
  promptStructured<T = never, const Schema extends AiSchema = object>(
    input: AiPromptInput,
    responseConstraint: Schema,
  ): Promise<[T] extends [never] ? InferAiSchema<Schema> : T>;
  measureContextUsage(input: AiPromptInput): Promise<number | null>;
  append(input: AiPromptInput): Promise<void>;
  abort(): void;
  reset(): void;
  clone(): Promise<LanguageModelHandle>;
  destroy(): void;
}

/** Role of a message in an `injectChat()` or `injectAiAgent()` conversation. */
export type AiChatRole = 'user' | 'assistant' | 'system' | 'tool';

/** Lifecycle status of an `injectChat()` conversation. */
export type AiChatStatus = 'ready' | 'submitted' | 'streaming' | 'error';

/** Tool invocation request emitted by an assistant turn. */
export interface AiToolCall {
  readonly id: string;
  readonly name: string;
  readonly args: Record<string, unknown>;
}

/** Result of executing a tool call, including captured errors or human-approval denials. */
export interface AiToolResult {
  readonly toolCallId: string;
  readonly name: string;
  readonly output?: unknown;
  readonly error?: string;
  readonly isError?: boolean;
  readonly denied?: boolean;
  readonly denialReason?: string;
}

/** Single message entry tracked by `injectChat()` and `injectAiAgent()`. */
export interface AiChatMessage {
  readonly id: string;
  readonly role: AiChatRole;
  readonly content: string;
  readonly parts?: readonly AiPromptContentPart[];
  readonly toolCalls?: readonly AiToolCall[];
  readonly toolResult?: AiToolResult;
  readonly reasoning?: string;
  readonly citations?: readonly AiCitation[];
  readonly createdAt: Date;
}

/** Policy controlling how binary multimodal `parts` are handled during message serialization. */
export type AiChatBinaryPartsPolicy = 'strip' | 'placeholder' | 'preserve';

/** Options for `serializeChatMessages()`. */
export interface AiChatCodecOptions {
  /**
   * Policy for binary `'image'` and `'audio'` content parts:
   * - `'strip'` (default): Drops binary parts so the output is strictly JSON-safe.
   * - `'placeholder'`: Replaces binary parts with `{ type: 'text', value: ... }` placeholders.
   * - `'preserve'`: Keeps binary parts intact for structured-clone storage such as IndexedDB.
   */
  readonly binaryParts?: AiChatBinaryPartsPolicy;
  /** Custom placeholder text generator used when `binaryParts` is `'placeholder'`. */
  readonly binaryPlaceholder?: (part: AiPromptImagePart | AiPromptAudioPart) => string;
}

/** JSON-serializable representation of a single `AiChatMessage`. */
export interface AiSerializedChatMessage {
  readonly id: string;
  readonly role: AiChatRole;
  readonly content: string;
  readonly parts?: readonly AiPromptContentPart[];
  readonly toolCalls?: readonly AiToolCall[];
  readonly toolResult?: AiToolResult;
  readonly reasoning?: string;
  readonly citations?: readonly AiCitation[];
  readonly createdAt: string;
}

/** Versioned envelope returned by `serializeChatMessages()` and accepted by `deserializeChatMessages()`. */
export interface AiSerializedChatMessages {
  readonly version: 1;
  readonly messages: readonly AiSerializedChatMessage[];
}

/** Context passed to persistence error hooks when a storage operation fails. */
export interface AiChatPersistenceErrorContext {
  readonly operation: 'load' | 'save' | 'delete';
  readonly threadId: string;
}

/** Pluggable async persistence adapter for storing and hydrating conversation threads. */
export interface AiChatPersistenceAdapter {
  load(
    threadId: string,
  ): Promise<readonly AiChatMessage[] | null> | readonly AiChatMessage[] | null;
  save(threadId: string, messages: readonly AiChatMessage[]): Promise<void> | void;
  delete?(threadId: string): Promise<void> | void;
  listThreads?(): Promise<readonly string[]> | readonly string[];
}

/** Per-handle persistence configuration accepted by `injectChat()` and `injectAiAgent()`. */
export interface AiChatPersistenceOptions {
  /** Optional adapter override. Defaults to the DI-provided `AI_CHAT_PERSISTENCE` adapter. */
  readonly adapter?: AiChatPersistenceAdapter;
  /** Non-fatal error hook invoked when a storage load, save, or delete fails. */
  readonly onError?: (error: unknown, context: AiChatPersistenceErrorContext) => void;
}

/** Static or reactive thread identifier used for conversation persistence and thread switching. */
export type AiChatThreadId =
  | string
  | Signal<string | null | undefined>
  | (() => string | null | undefined);

/** Options for `createWebStorageChatPersistenceAdapter()` and `withChatPersistence()`. */
export interface WebStorageChatPersistenceOptions extends AiChatCodecOptions {
  /** Web Storage backend to use. Defaults to `'localStorage'`. */
  readonly storage?: 'localStorage' | 'sessionStorage' | Storage;
  /** Key prefix prepended to thread IDs. Defaults to `'@angular-helpers/ai:chat:'`. */
  readonly keyPrefix?: string;
  /** Angular `PLATFORM_ID` value used for SSR detection. Automatically injected by `withChatPersistence()`. */
  readonly platformId?: object;
}

/** Options for `createIndexedDbChatPersistenceAdapter()`. */
export interface IndexedDbChatPersistenceOptions extends AiChatCodecOptions {
  /** IndexedDB database name. Defaults to `'@angular-helpers/ai'`. */
  readonly dbName?: string;
  /** Object store name inside the database. Defaults to `'chat-threads'`. */
  readonly storeName?: string;
  /** Database schema version. Defaults to `1`. */
  readonly version?: number;
  /** Angular `PLATFORM_ID` value used for SSR detection. */
  readonly platformId?: object;
  /** Optional `IDBFactory` override (defaults to `globalThis.indexedDB`). */
  readonly indexedDB?: IDBFactory;
}

/** Options for `injectChatThreads()`. */
export interface AiChatThreadsOptions {
  /** Optional persistence adapter override. Defaults to the DI-provided `AI_CHAT_PERSISTENCE` adapter. */
  readonly adapter?: AiChatPersistenceAdapter;
  /** Non-fatal error hook invoked when listing or deleting persisted threads fails. */
  readonly onError?: (error: unknown) => void;
}

/** Signal-first reactive handle returned by `injectChatThreads()`. */
export interface AiChatThreadsHandle {
  /** Reactive list of persisted thread IDs reported by the persistence adapter. */
  readonly threads: Signal<readonly string[]>;
  /** Whether a thread list refresh or delete operation is currently in flight. */
  readonly isLoading: Signal<boolean>;
  /** Most recent non-fatal persistence error encountered while listing or deleting threads. */
  readonly error: Signal<unknown>;
  /** Reloads the persisted thread IDs from the configured adapter. */
  refresh(): Promise<readonly string[]>;
  /** Deletes a persisted thread by ID and refreshes the reactive thread list. */
  deleteThread(threadId: string): Promise<void>;
  /** Clears the current `error` signal without modifying persisted threads. */
  clearError(): void;
}

/** Lifecycle event emitted by `AiChatOptions.onFinish` when a chat turn completes. */
export interface AiChatFinishEvent {
  readonly message: AiChatMessage;
  readonly messages: readonly AiChatMessage[];
  readonly isAbort: boolean;
}

/** Options for `AiChatHandle.sendMessage()`. */
export interface AiChatSendMessageOptions {
  /**
   * Optional ID of an existing user message to replace and branch from.
   * When provided, drops all subsequent messages, resets the active session,
   * and streams a fresh assistant response.
   */
  readonly messageId?: string;
}

/** Options for `AiChatHandle.regenerate()`. */
export interface AiChatRegenerateOptions {
  /**
   * Optional ID of an existing user or assistant message to regenerate from.
   * When omitted, regenerates from the final turn.
   */
  readonly messageId?: string;
}

/** Value or functional updater accepted by `AiChatHandle.setMessages()`. */
export type AiChatMessagesUpdater =
  | readonly AiChatMessage[]
  | ((messages: readonly AiChatMessage[]) => readonly AiChatMessage[]);

/** Options for `injectChat()`. */
export interface AiChatOptions extends LanguageModelOptions {
  readonly initialMessages?: readonly AiChatMessage[];
  readonly generateId?: () => string;
  /** Static or reactive thread identifier for automatic persistence and thread switching. */
  readonly threadId?: AiChatThreadId;
  /** Optional persistence adapter or options, or `false` to disable DI-configured persistence. */
  readonly persistence?: AiChatPersistenceAdapter | AiChatPersistenceOptions | false;
  /** Optional lifecycle hook invoked when a chat turn completes normally. */
  readonly onFinish?: (event: AiChatFinishEvent) => void | Promise<void>;
  /** Optional lifecycle hook invoked when a chat operation fails with a non-abort error. */
  readonly onError?: (error: unknown) => void | Promise<void>;
}

/** Signal-first handle returned by `injectChat()`. */
export interface AiChatHandle {
  readonly messages: Signal<readonly AiChatMessage[]>;
  readonly status: Signal<AiChatStatus>;
  readonly streamingReasoning: Signal<string>;
  readonly streamingCitations: Signal<readonly AiCitation[]>;
  readonly error: Signal<unknown>;
  readonly persistenceError: Signal<unknown>;
  readonly availability: Signal<AiAvailability>;
  readonly providerKind: Signal<AiProviderKind>;
  readonly activeProviderId?: Signal<string | null>;
  readonly downloadProgress: Signal<number | null>;
  readonly contextUsage: Signal<number | null>;
  readonly contextWindow: Signal<number | null>;
  readonly contextUtilization: Signal<number | null>;
  readonly lastTurnUsage?: Signal<AiTurnUsage | null>;
  readonly cumulativeUsage?: Signal<AiCumulativeUsage | null>;
  prepare(): Promise<void>;
  sendMessage(
    input: AiPromptInput,
    options?: AiChatSendMessageOptions,
  ): Promise<AiChatMessage | null>;
  regenerate(options?: AiChatRegenerateOptions): Promise<AiChatMessage | null>;
  setMessages(messages: AiChatMessagesUpdater): void;
  editMessage(messageId: string, input: AiPromptInput): Promise<AiChatMessage | null>;
  clearError(): void;
  stop(): void;
  clear(): void;
  destroy(): void;
}

/** Lifecycle status of an `injectStructuredObject()` handle. */
export type AiStructuredObjectStatus = 'ready' | 'submitted' | 'streaming' | 'error';

/** Lifecycle event emitted by `AiStructuredObjectOptions.onFinish` when a submission completes. */
export interface AiStructuredObjectFinishEvent<T> {
  readonly object: T | undefined;
  readonly error: unknown;
}

/** Options for `injectStructuredObject()`. */
export interface AiStructuredObjectOptions<Schema extends AiSchema> extends LanguageModelOptions {
  readonly schema: Schema;
  /** Optional initial value exposed immediately on `object()` before the first `submit()`. */
  readonly initialValue?: DeepPartial<InferAiSchema<Schema>>;
  /**
   * Controls whether each `submit()` runs in an isolated session or reuses
   * one stateful session across submissions.
   *
   * - `'stateless'` (default): Keeps the cached base session pristine and clones it per
   *   submission (or creates a fresh ephemeral session when the provider omits `clone()`),
   *   destroying each execution session when the submission settles or aborts.
   * - `'stateful'`: Reuses the active session across `submit()` calls so prior turns are
   *   retained until `clear()` or `destroy()` runs.
   */
  readonly sessionMode?: AiResourceSessionMode;
  /** Optional lifecycle hook invoked when a structured object submission completes normally. */
  readonly onFinish?: (
    event: AiStructuredObjectFinishEvent<InferAiSchema<Schema>>,
  ) => void | Promise<void>;
  /** Optional lifecycle hook invoked when a structured object operation fails with a non-abort error. */
  readonly onError?: (error: unknown) => void | Promise<void>;
}

/** Signal-first handle returned by `injectStructuredObject()`. */
export interface AiStructuredObjectHandle<T> {
  readonly object: Signal<DeepPartial<T> | undefined>;
  readonly isLoading: Signal<boolean>;
  readonly status: Signal<AiStructuredObjectStatus>;
  readonly reasoning: Signal<string>;
  readonly citations: Signal<readonly AiCitation[]>;
  readonly error: Signal<unknown>;
  readonly availability: Signal<AiAvailability>;
  readonly availabilitySettled?: Signal<boolean>;
  readonly providerKind: Signal<AiProviderKind>;
  readonly activeProviderId?: Signal<string | null>;
  readonly downloadProgress: Signal<number | null>;
  readonly lastTurnUsage?: Signal<AiTurnUsage | null>;
  readonly cumulativeUsage?: Signal<AiCumulativeUsage | null>;
  whenAvailabilitySettled?(): Promise<void>;
  prepare(): Promise<void>;
  submit(input: AiPromptInput): Promise<T | undefined>;
  clearError(): void;
  stop(): void;
  clear(): void;
  destroy(): void;
}

/** Lifecycle status of an `aiResource()` handle. */
export type AiResourceStatus = 'idle' | 'loading' | 'streaming' | 'resolved' | 'error';

/** Session isolation mode for `aiResource()` and `injectStructuredObject()`. */
export type AiResourceSessionMode = 'stateless' | 'stateful';

/** Shared base options for `aiResource()`. */
export interface AiResourceBaseOptions extends LanguageModelOptions {
  /**
   * Reactive signal computation returning the prompt input to execute,
   * or `undefined` to keep the resource idle without invoking the provider.
   */
  readonly request: () => AiPromptInput | undefined;
  /**
   * When `true` (default), automatically executes prompts when provider `availability()`
   * is `'available'`. When `false`, waits for an explicit `prepare()` or `reload()` call.
   *
   * Chrome's user-gesture requirement is always preserved: when `availability()` is
   * `'downloadable'`, `aiResource()` waits for an explicit `prepare()` or `reload()` call
   * regardless of `autoPrepare`.
   */
  readonly autoPrepare?: boolean;
  /**
   * Whether to stream progressive updates when the active session supports streaming.
   * Defaults to `true`.
   */
  readonly stream?: boolean;
  /**
   * Controls whether each `aiResource()` execution runs in an isolated session or reuses
   * one stateful session across reloads.
   *
   * - `'stateless'` (default): Keeps the cached base session pristine and clones it per
   *   execution (or creates a fresh ephemeral session when the provider omits `clone()`),
   *   destroying each execution session when the run settles or aborts.
   * - `'stateful'`: Reuses the active session across reactive updates and `reload()` calls
   *   so prior turns are retained until `clear()` or `destroy()` runs.
   */
  readonly sessionMode?: AiResourceSessionMode;
  /**
   * Optional explicit `TransferState` key used to transfer server-rendered results
   * to the browser during hydration. When omitted, a deterministic key is derived
   * from the initial request and static resource options.
   */
  readonly transferKey?: string;
  /**
   * Per-resource timeout in milliseconds guarding server-side execution inside
   * `PendingTasks.run()`. Overrides the default configured via `withSsrSupport({ timeoutMs })`
   * (defaults to `10_000` ms). Set to `0` or a negative value to disable the timeout guard.
   */
  readonly ssrTimeoutMs?: number;
}

/** Options for text-mode `aiResource()` (without a structured `schema`). */
export interface AiResourceTextOptions extends AiResourceBaseOptions {
  readonly schema?: undefined;
}

/** Options for schema-validated structured `aiResource()`. */
export interface AiResourceSchemaOptions<Schema extends AiSchema> extends AiResourceBaseOptions {
  readonly schema: Schema;
}

/** Options accepted by `aiResource()`. */
export type AiResourceOptions<Schema extends AiSchema = AiSchema> =
  | AiResourceTextOptions
  | AiResourceSchemaOptions<Schema>;

/** Signal-first reactive resource handle returned by `aiResource()`. */
export interface AiResourceHandle<T> {
  readonly value: Signal<T | undefined>;
  readonly partialValue: Signal<DeepPartial<T> | undefined>;
  readonly status: Signal<AiResourceStatus>;
  readonly isLoading: Signal<boolean>;
  readonly reasoning: Signal<string>;
  readonly citations: Signal<readonly AiCitation[]>;
  readonly error: Signal<unknown>;
  readonly availability: Signal<AiAvailability>;
  readonly providerKind: Signal<AiProviderKind>;
  readonly activeProviderId?: Signal<string | null>;
  readonly downloadProgress: Signal<number | null>;
  readonly lastTurnUsage?: Signal<AiTurnUsage | null>;
  readonly cumulativeUsage?: Signal<AiCumulativeUsage | null>;
  hasValue(): boolean;
  prepare(): Promise<void>;
  reload(): Promise<T | undefined>;
  stop(): void;
  clear(): void;
  destroy(): void;
}

/** Input passed to `AiSession.promptToolTurn()` for native provider tool-calling turns. */
export interface AiToolTurnInput {
  readonly messages: readonly AiChatMessage[];
  readonly tools: readonly AnyAiToolDescriptor[];
}

/** Result returned by a single model turn inside an `injectAiAgent()` tool loop. */
export interface AiAgentTurnResult {
  readonly text?: string;
  readonly toolCalls?: readonly AiToolCall[];
  readonly reasoning?: string;
  readonly citations?: readonly AiCitation[];
}

/** Lifecycle status of an `injectAiAgent()` execution loop. */
export type AiAgentStatus =
  | 'ready'
  | 'submitted'
  | 'calling-tool'
  | 'awaiting-approval'
  | 'streaming'
  | 'error';

/** Status of a single step recorded by `injectAiAgent()`. */
export type AiAgentStepStatus =
  | 'running'
  | 'awaiting-approval'
  | 'completed'
  | 'error'
  | 'aborted'
  | 'max-steps-reached';

/** Single step trace entry recorded during an `injectAiAgent()` run. */
export interface AiAgentStep {
  readonly index: number;
  readonly status: AiAgentStepStatus;
  readonly assistantText?: string;
  readonly toolCalls: readonly AiToolCall[];
  readonly toolResults: readonly AiToolResult[];
  readonly startedAt: Date;
  readonly finishedAt?: Date;
}

/** Pending human-in-the-loop approval request exposed via `AiAgentHandle.pendingApprovals`. */
export interface AiToolApprovalRequest {
  readonly toolCallId: string;
  readonly stepIndex: number;
  readonly toolCall: AiToolCall;
  readonly tool?: AnyAiToolDescriptor;
  readonly requestedAt: Date;
}

/** User decision passed to `AiAgentHandle.respondToToolApproval()`. */
export interface AiToolApprovalResponse {
  readonly toolCallId: string;
  readonly approved: boolean;
  readonly reason?: string;
}

/** Context passed to `AiAgentOptions.requiresApproval` before a tool call executes. */
export interface AiAgentApprovalContext {
  readonly stepIndex: number;
  readonly toolCall: AiToolCall;
  readonly tool?: AnyAiToolDescriptor;
  readonly messages: readonly AiChatMessage[];
  readonly steps: readonly AiAgentStep[];
}

/** Context passed to `AiAgentOptions.prepareStep` before each model turn. */
export interface AiAgentPrepareStepContext {
  readonly stepIndex: number;
  readonly messages: readonly AiChatMessage[];
  readonly steps: readonly AiAgentStep[];
  readonly tools: readonly AnyAiToolDescriptor[];
}

/** Optional overrides returned by `AiAgentOptions.prepareStep` for the upcoming step. */
export interface AiAgentPrepareStepResult {
  readonly tools?: readonly AnyAiToolDescriptor[];
  readonly messages?: readonly AiChatMessage[];
}

/** Lifecycle event emitted by `AiAgentOptions.onStepStart` before each step executes. */
export interface AiAgentStepStartEvent {
  readonly stepIndex: number;
  readonly messages: readonly AiChatMessage[];
  readonly steps: readonly AiAgentStep[];
  readonly tools: readonly AnyAiToolDescriptor[];
}

/** Lifecycle event emitted by `AiAgentOptions.onStepFinish` after each step completes. */
export interface AiAgentStepFinishEvent {
  readonly stepIndex: number;
  readonly step: AiAgentStep;
  readonly messages: readonly AiChatMessage[];
  readonly steps: readonly AiAgentStep[];
}

/** Context passed to `AiAgentOptions.stopWhen` after each step completes. */
export interface AiAgentStopContext {
  readonly stepIndex: number;
  readonly step: AiAgentStep;
  readonly messages: readonly AiChatMessage[];
  readonly steps: readonly AiAgentStep[];
}

/** Lifecycle event emitted by `AiAgentOptions.onToolCall` after each tool execution. */
export interface AiAgentToolCallEvent {
  readonly stepIndex: number;
  readonly toolCall: AiToolCall;
  readonly result: AiToolResult;
}

/** Options for `injectAiAgent()`. */
export interface AiAgentOptions extends LanguageModelOptions {
  /** Maximum number of model/tool loop iterations per `run()` call. Defaults to `5`. */
  readonly maxSteps?: number;
  /**
   * Maximum number of tool calls from a single model turn to execute in parallel.
   * Defaults to `1` (serial execution) when omitted, non-finite (except `Infinity`), or less than `1`.
   * Positive finite values are floored; pass `Infinity` for unbounded parallelism.
   */
  readonly toolConcurrency?: number;
  /** Optional initial conversation history. */
  readonly initialMessages?: readonly AiChatMessage[];
  /** Custom ID generator for messages and tool calls. */
  readonly generateId?: () => string;
  /** Optional agent-level approval policy evaluated before each tool call executes. */
  readonly requiresApproval?: (context: AiAgentApprovalContext) => boolean | Promise<boolean>;
  /** Optional hook invoked before each step to dynamically adjust active tools or turn messages. */
  readonly prepareStep?: (
    context: AiAgentPrepareStepContext,
  ) => AiAgentPrepareStepResult | void | Promise<AiAgentPrepareStepResult | void>;
  /** Optional lifecycle hook invoked at the start of each step before calling the model. */
  readonly onStepStart?: (event: AiAgentStepStartEvent) => void | Promise<void>;
  /** Optional lifecycle hook invoked after each step completes. */
  readonly onStepFinish?: (event: AiAgentStepFinishEvent) => void | Promise<void>;
  /** Optional predicate evaluated after each step; returning `true` ends the run cleanly. */
  readonly stopWhen?: (context: AiAgentStopContext) => boolean | Promise<boolean>;
  /** Optional lifecycle hook invoked after each tool call completes. */
  readonly onToolCall?: (event: AiAgentToolCallEvent) => void | Promise<void>;
  /** Static or reactive thread identifier for automatic persistence and thread switching. */
  readonly threadId?: AiChatThreadId;
  /** Optional persistence adapter or options, or `false` to disable DI-configured persistence. */
  readonly persistence?: AiChatPersistenceAdapter | AiChatPersistenceOptions | false;
  /** Optional lifecycle hook invoked when an agent run completes normally with a final assistant message. */
  readonly onFinish?: (event: AiChatFinishEvent) => void | Promise<void>;
  /** Optional lifecycle hook invoked when an agent operation fails with a non-abort error. */
  readonly onError?: (error: unknown) => void | Promise<void>;
}

/** Signal-first handle returned by `injectAiAgent()`. */
export interface AiAgentHandle {
  readonly messages: Signal<readonly AiChatMessage[]>;
  readonly steps: Signal<readonly AiAgentStep[]>;
  readonly status: Signal<AiAgentStatus>;
  readonly streamingReasoning: Signal<string>;
  readonly streamingCitations: Signal<readonly AiCitation[]>;
  readonly activeToolCall: Signal<AiToolCall | null>;
  readonly activeToolCalls: Signal<readonly AiToolCall[]>;
  readonly pendingApprovals: Signal<readonly AiToolApprovalRequest[]>;
  readonly error: Signal<unknown>;
  readonly persistenceError: Signal<unknown>;
  readonly availability: Signal<AiAvailability>;
  readonly providerKind: Signal<AiProviderKind>;
  readonly activeProviderId?: Signal<string | null>;
  readonly downloadProgress: Signal<number | null>;
  readonly contextUsage: Signal<number | null>;
  readonly contextWindow: Signal<number | null>;
  readonly contextUtilization: Signal<number | null>;
  readonly lastTurnUsage?: Signal<AiTurnUsage | null>;
  readonly cumulativeUsage?: Signal<AiCumulativeUsage | null>;
  prepare(): Promise<void>;
  run(input: AiPromptInput): Promise<AiChatMessage | null>;
  regenerate(options?: AiChatRegenerateOptions): Promise<AiChatMessage | null>;
  respondToToolApproval(response: AiToolApprovalResponse): void;
  setMessages(messages: AiChatMessagesUpdater): void;
  editMessage(messageId: string, input: AiPromptInput): Promise<AiChatMessage | null>;
  clearError(): void;
  stop(): void;
  clear(): void;
  destroy(): void;
}
