import type {
  AiAvailability,
  AiChatMessage,
  AiCitation,
  AiFinishReason,
  AiModalityType,
  AiPromptMessage,
  AiPromptOptions,
  AiPromptRole,
  AiSamplingPreset,
  AiSessionOptions,
  AiToolCall,
  AnyAiToolDescriptor,
} from '@angular-helpers/ai';

/** Wire streaming transport format supported by `parseWireStream()` and `AiWireDriver`. */
export type AiStreamFormat =
  | 'sse'
  | 'sse-events'
  | 'ndjson'
  | 'json'
  | 'text'
  | 'vercel-data'
  | 'aws-eventstream';

/** Serialized HTTP request produced by an `AiWireDriver.buildRequest()` call. */
export interface AiWireRequest {
  readonly url: string;
  readonly method?: 'POST' | 'GET';
  readonly headers?: Record<string, string>;
  readonly body?: unknown;
}

/** Token usage snapshot extracted from a wire protocol frame. */
export interface AiWireUsage {
  readonly contextUsage?: number;
  readonly contextWindow?: number;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
}

/** Incremental tool-call delta emitted by a streaming `AiWireDriver.parseFrame()` call. */
export interface AiWireToolCallDelta {
  readonly index: number;
  readonly id?: string;
  readonly name?: string;
  readonly argumentsDelta?: string;
}

/** Structured error payload emitted on a wire protocol frame (e.g. mid-stream SSE error). */
export interface AiWireError {
  readonly message: string;
  readonly code?: string;
  readonly type?: string;
  readonly raw?: unknown;
}

/** Structured mid-stream error reported by a wire protocol frame. */
export type AiWireStreamError = AiWireError;

/** Tool execution result emitted on a wire protocol frame (e.g. server-executed ADK tool result). */
export interface AiWireToolResult {
  readonly id?: string;
  readonly name: string;
  readonly response: unknown;
}

/** Normalized delta emitted by `AiWireDriver.parseFrame()`. */
export interface AiWireChunk {
  readonly text?: string;
  readonly reasoning?: string;
  readonly citations?: readonly AiCitation[];
  readonly toolCalls?: readonly AiToolCall[];
  readonly toolCallDeltas?: readonly AiWireToolCallDelta[];
  readonly toolResults?: readonly AiWireToolResult[];
  readonly usage?: AiWireUsage;
  readonly finishReason?: AiFinishReason;
  readonly responseId?: string;
  readonly error?: AiWireStreamError;
}

/** Normalized text content part passed to `AiWireDriver.buildRequest()`. */
export interface AiWireTextPart {
  readonly type: 'text';
  readonly text: string;
}

/** Normalized base64-encoded image or audio part passed to `AiWireDriver.buildRequest()`. */
export interface AiWireMediaPart {
  readonly type: 'image' | 'audio';
  readonly mimeType: string;
  readonly data: string;
}

/** Normalized content part in `AiWireMessage`. */
export type AiWireContentPart = AiWireTextPart | AiWireMediaPart;

/** Pre-normalized conversation message with base64-encoded media parts. */
export interface AiWireMessage {
  readonly role: AiPromptRole;
  readonly content: string | readonly AiWireContentPart[];
  readonly prefix?: boolean;
}

/** Resolved numeric sampling parameters derived from `AiSessionOptions.samplingMode`. */
export interface AiWireSampling {
  readonly preset?: AiSamplingPreset;
  readonly temperature?: number;
  readonly topP?: number;
  readonly topK?: number;
}

/** Context passed to `AiWireDriver.buildRequest()`. */
export interface AiWireRequestContext<TConfig, TSessionState = unknown> {
  readonly config: TConfig;
  readonly messages: readonly AiPromptMessage[];
  /**
   * Pre-normalized messages with `Blob`, `BufferSource`, `ImageBitmapSource`, and `AudioBuffer`
   * parts converted to base64 payloads with MIME types.
   */
  readonly normalizedMessages?: readonly AiWireMessage[];
  /**
   * Pre-normalized content parts keyed by `AiChatMessage.id` when `chatMessages` is provided
   * (e.g. during `promptToolTurn()`).
   */
  readonly normalizedChatParts?: Readonly<Record<string, readonly AiWireContentPart[]>>;
  readonly chatMessages?: readonly AiChatMessage[];
  readonly tools?: readonly AnyAiToolDescriptor[];
  readonly options: AiSessionOptions;
  readonly promptOptions?: AiPromptOptions;
  /** Resolved numeric sampling parameters derived from `options.samplingMode`. */
  readonly sampling?: AiWireSampling;
  readonly responseConstraint?: object;
  readonly stream: boolean;
  /** Optional per-session state created by `AiWireDriver.createSessionState()`. */
  readonly sessionState?: TSessionState;
}

/**
 * Protocol driver contract for the `createAiProvider()` Abstract Factory.
 * Implement only the wire protocol (`buildRequest` + `parseFrame` + optional `checkAvailability`)
 * to inherit multi-turn history, streaming, abort rollback, partial JSON parsing,
 * token usage tracking, HTTP errors, and SSR safety.
 */
export interface AiWireDriver<TConfig, TSessionState = unknown> {
  readonly id: string;
  readonly streamFormat: AiStreamFormat;
  /**
   * When `true`, `createAiProvider()` attaches `AiSession.promptToolTurn()` and
   * `AiSession.promptToolTurnStreaming()` so `injectAiAgent()` uses native provider
   * tool calling instead of prompt-serialized JSON fallback.
   */
  readonly supportsToolCalling?: boolean;
  /**
   * Input modalities supported by this wire driver (e.g. `['text', 'image']` or `['text', 'image', 'audio']`).
   * Used by `createAiProvider()` to enforce capability checks in `availability()` and before dispatch.
   */
  readonly supportedModalities?: readonly AiModalityType[];
  /**
   * Optional hook to initialize per-session mutable state (such as server-side
   * response chaining cursors). Invoked once per `createSession()` call.
   */
  createSessionState?(config: TConfig, options: AiSessionOptions): TSessionState;
  /**
   * Optional hook to clone per-session state when `AiSession.clone()` is called,
   * ensuring branched sessions maintain isolated state.
   */
  cloneSessionState?(state: TSessionState): TSessionState;
  /**
   * Optional hook to resolve the wire stream format from the HTTP response (e.g. via
   * protocol negotiation headers) instead of using the static `streamFormat` or `'json'` default.
   */
  resolveStreamFormat?(
    response: Response,
    config: TConfig,
    stream: boolean,
  ): AiStreamFormat | undefined;
  buildRequest(
    ctx: AiWireRequestContext<TConfig, TSessionState>,
  ): AiWireRequest | Promise<AiWireRequest>;
  parseFrame(
    frame: string | Record<string, unknown>,
    config: TConfig,
    sessionState?: TSessionState,
  ): AiWireChunk | null;
  checkAvailability?(config: TConfig, signal?: AbortSignal): Promise<AiAvailability>;
}

/** Granular timeout budgets (in milliseconds) for provider HTTP requests and streaming responses. */
export interface AiProviderTimeoutBudget {
  /** Maximum total duration (ms) for the entire request including retries and streaming. */
  readonly totalMs?: number;
  /** Maximum wait time (ms) until the first chunk is received on a streaming response. */
  readonly firstChunkMs?: number;
  /** Maximum idle time (ms) between consecutive chunks on a streaming response. */
  readonly chunkMs?: number;
}

/** Timeout configuration: either a single total timeout in milliseconds or granular budgets. */
export type AiProviderTimeoutConfig = number | AiProviderTimeoutBudget;

/** Kind of timeout budget that expired during a provider request. */
export type AiProviderTimeoutKind = 'total' | 'firstChunk' | 'chunk';

/** Common HTTP configuration shared across all built-in and custom `AiWireDriver` providers. */
export interface AiBaseHttpProviderConfig {
  /** Base URL of the provider or reverse proxy. */
  readonly baseUrl?: string;
  /**
   * API key for direct requests (recommended ONLY for BYOK, local/dev tools, or Electron/Tauri).
   * For production browser apps, prefer routing cloud keys through a BFF using `baseUrl` + `getAuthHeaders`.
   */
  readonly apiKey?: string;
  /** Default model identifier forwarded in requests. */
  readonly model?: string;
  /** Static HTTP headers merged into every request. */
  readonly headers?: Record<string, string>;
  /** Async hook returning dynamic auth headers (e.g. short-lived bearer tokens). */
  readonly getAuthHeaders?: () => Record<string, string> | Promise<Record<string, string>>;
  /** Optional `fetch` credentials policy. */
  readonly credentials?: RequestCredentials;
  /** Optional custom `fetch` implementation (useful for tests or interceptors). */
  readonly fetch?: typeof fetch;
  /** Optional known context window size (tokens) used for `contextUtilization`. */
  readonly contextWindow?: number;
  /**
   * Maximum number of retry attempts for transient HTTP (`408`, `409`, `429`, `5xx`) and network errors.
   * Set to `0` to disable retries. Default: `2`.
   */
  readonly maxRetries?: number;
  /** Initial exponential backoff delay in milliseconds before the first retry. Default: `2000`. */
  readonly initialRetryDelayMs?: number;
  /** Exponential multiplier applied to the retry delay after each failed attempt. Default: `2`. */
  readonly retryBackoffFactor?: number;
  /**
   * Optional timeout in milliseconds (treated as `totalMs`) or granular timeout budgets
   * (`totalMs`, `firstChunkMs`, `chunkMs`).
   */
  readonly timeout?: AiProviderTimeoutConfig;
  /**
   * Optional timeout in milliseconds for `availability()` probe requests (e.g. Ollama `/api/tags`).
   * Defaults to `3000`. Set to `0` or a negative value to disable the default timeout.
   */
  readonly availabilityTimeoutMs?: number;
}

/**
 * Configuration for OpenAI-compatible `/v1/chat/completions` endpoints
 * (OpenAI, OpenRouter, Groq, LM Studio, vLLM, Mistral, Ollama `/v1`).
 * For Azure OpenAI deployments (`api-key` header and `api-version` query parameter),
 * use `createAzureOpenAiProvider()` instead.
 */
export interface OpenAiCompatibleProviderConfig extends AiBaseHttpProviderConfig {
  readonly model: string;
}

/**
 * Configuration for Azure OpenAI Chat Completions deployments
 * (`/openai/deployments/{deployment}/chat/completions?api-version=...`).
 */
export interface AzureOpenAiProviderConfig extends AiBaseHttpProviderConfig {
  /**
   * Azure OpenAI resource endpoint URL (e.g. `https://my-resource.openai.azure.com`).
   * Alternatively, provide `baseUrl` (for example a BFF proxy URL).
   */
  readonly endpoint?: string;
  /** Azure OpenAI deployment name (interpolated into `/openai/deployments/{deployment}`). */
  readonly deployment: string;
  /**
   * Azure OpenAI REST API version query parameter (`api-version`).
   * Default: `'2024-10-21'`.
   */
  readonly apiVersion?: string;
}

/** Request payload passed to an `AwsBedrockRequestSigner` callback before dispatch. */
export interface AwsBedrockSignRequestInput {
  readonly url: string;
  readonly method: 'POST' | 'GET';
  readonly headers: Record<string, string>;
  readonly body: string;
  readonly region?: string;
  readonly service: 'bedrock';
}

/** Signed request overrides returned by an `AwsBedrockRequestSigner` callback. */
export interface AwsBedrockSignedRequest {
  readonly url?: string;
  readonly headers: Record<string, string>;
}

/**
 * Injectable request signer callback for AWS Bedrock Converse (e.g. SigV4 signing using
 * short-lived Cognito/STS credentials or custom BFF proxy auth headers).
 * May return either `{ url?, headers }` or a plain headers map.
 */
export type AwsBedrockRequestSigner = (
  input: AwsBedrockSignRequestInput,
) =>
  | AwsBedrockSignedRequest
  | Record<string, string>
  | Promise<AwsBedrockSignedRequest | Record<string, string>>;

/**
 * Configuration for AWS Bedrock Converse and ConverseStream endpoints
 * (`/model/{modelId}/converse` and `/model/{modelId}/converse-stream`).
 *
 * Never embed static AWS credentials in browser bundles: provide either a `baseUrl`
 * pointing to your backend proxy or a short-lived `signRequest` callback.
 */
export interface AwsBedrockConverseProviderConfig extends AiBaseHttpProviderConfig {
  /** Bedrock model ID or inference profile ARN (e.g. `anthropic.claude-3-5-sonnet-20241022-v2:0`). */
  readonly model: string;
  /** AWS region (e.g. `us-east-1`). Required when `baseUrl` is not provided. */
  readonly region?: string;
  /** Injectable request signer callback for SigV4 or custom proxy authentication. */
  readonly signRequest?: AwsBedrockRequestSigner;
  /** Optional maximum output tokens forwarded as `inferenceConfig.maxTokens`. */
  readonly maxTokens?: number;
  /** Optional stop sequences forwarded as `inferenceConfig.stopSequences`. */
  readonly stopSequences?: readonly string[];
  /** Optional Bedrock guardrail configuration forwarded as `guardrailConfig`. */
  readonly guardrailConfig?: Record<string, unknown>;
  /** Optional model-specific fields forwarded as `additionalModelRequestFields`. */
  readonly additionalModelRequestFields?: Record<string, unknown>;
}

/** Configuration for the OpenAI Responses API (`/v1/responses`). */
export interface OpenAiResponsesProviderConfig extends AiBaseHttpProviderConfig {
  /** Model identifier forwarded in `/v1/responses` requests. */
  readonly model: string;
  /**
   * Optional system-level instructions forwarded as top-level `instructions`.
   * Combined with any `system` messages in the conversation when both are present.
   */
  readonly instructions?: string;
  /**
   * Optional previous response ID (`previous_response_id`) for server-side conversation chaining.
   * Accepts either a static string or a dynamic getter function.
   */
  readonly previousResponseId?: string | (() => string | undefined);
  /**
   * When `true`, each session created by `createOpenAiResponsesProvider()` automatically
   * captures `response.id` from completed turns and forwards it as `previous_response_id`
   * on subsequent turns in the same session.
   *
   * Explicit `previousResponseId` values (static or dynamic getter) always take precedence
   * over the auto-chained ID. Reset automatically when the session is cleared or destroyed.
   * Default: `false`.
   */
  readonly autoChainResponses?: boolean;
  /** Whether OpenAI should persist the generated response server-side (`store`). */
  readonly store?: boolean;
  /** Optional maximum output token limit (`max_output_tokens`). */
  readonly maxOutputTokens?: number;
  /**
   * Optional schema name for `text.format` structured output (`text.format.name`).
   * Default: `'response'`.
   */
  readonly structuredOutputName?: string;
  /** Optional strict JSON schema enforcement flag (`text.format.strict`). */
  readonly structuredOutputStrict?: boolean;
}

/** Stream protocol selection for `createVercelAiProvider()`. */
export type VercelAiStreamProtocol = 'auto' | 'ui-message-stream' | 'data-stream';

/** Configuration for Vercel AI SDK BFF endpoints (v5 UI Message Stream and v4 Data Stream). */
export interface VercelAiProviderConfig extends AiBaseHttpProviderConfig {
  /** Full Vercel AI SDK BFF endpoint URL (e.g. `/api/chat`). */
  readonly url: string;
  /**
   * Wire stream protocol selection.
   * - `'auto'` (default): negotiates from response headers (`x-vercel-ai-ui-message-stream`
   *   and `x-vercel-ai-data-stream`) and `content-type`.
   * - `'ui-message-stream'`: Vercel AI SDK v5+ UI Message Stream (SSE JSON frames).
   * - `'data-stream'`: Vercel AI SDK v4 Data Stream (line-prefixed frames like `0:"..."`, `9:{...}`).
   */
  readonly protocol?: VercelAiStreamProtocol;
  /** Optional extra top-level fields merged into the default request body. */
  readonly body?: Record<string, unknown>;
  /** Custom request body builder overriding the default Vercel AI SDK request payload. */
  readonly mapRequest?: (ctx: AiWireRequestContext<VercelAiProviderConfig>) => unknown;
}

/** Configuration for Google Gemini native REST API (`:generateContent` / `:streamGenerateContent?alt=sse`). */
export interface GeminiProviderConfig extends AiBaseHttpProviderConfig {
  readonly model: string;
}

/** Configuration for Anthropic Messages native API (`/v1/messages`). */
export interface AnthropicProviderConfig extends AiBaseHttpProviderConfig {
  readonly model: string;
  readonly maxTokens?: number;
  readonly anthropicVersion?: string;
}

/** Configuration for Ollama native API (`/api/chat` NDJSON). */
export interface OllamaProviderConfig extends AiBaseHttpProviderConfig {
  readonly model: string;
  /** Context window size forwarded as `options.num_ctx` and exposed as `session.contextWindow`. */
  readonly numCtx?: number;
  /** When `true`, `availability()` probes `GET ${baseUrl}/api/tags`. Default: `false`. */
  readonly probeAvailability?: boolean;
}

/** Configuration for generic backend-for-frontend (BFF) HTTP proxy endpoints. */
export interface HttpProxyProviderConfig extends AiBaseHttpProviderConfig {
  /** Full proxy endpoint URL. */
  readonly url: string;
  /** Response stream format. Default: `'sse'`. */
  readonly streamFormat?: AiStreamFormat;
  /** Custom request body builder. */
  readonly mapRequest?: (ctx: AiWireRequestContext<HttpProxyProviderConfig>) => unknown;
  /** Custom text extractor for parsed response frames. */
  readonly extractText?: (frame: string | Record<string, unknown>) => string | null;
  /** Custom tool call extractor for parsed response frames. */
  readonly extractToolCalls?: (
    frame: string | Record<string, unknown>,
  ) => readonly AiToolCall[] | null;
}

/** Additional metadata attached to an `AiProviderHttpError`. */
export interface AiProviderHttpErrorOptions {
  /** Normalized response headers with lowercase keys. */
  readonly headers?: Record<string, string>;
  /** Parsed server-requested retry delay in milliseconds from `retry-after-ms` or `retry-after`. */
  readonly retryAfterMs?: number;
  /** Whether the HTTP status is considered transiently retryable (`408`, `409`, `429`, `5xx`). */
  readonly isRetryable?: boolean;
}

function isRetryableStatusCode(status: number): boolean {
  return status === 408 || status === 409 || status === 429 || (status >= 500 && status <= 599);
}

/** Typed HTTP error thrown when a provider endpoint returns a non-2xx response. */
export class AiProviderHttpError extends Error {
  readonly status: number;
  readonly statusText: string;
  readonly body: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly retryAfterMs: number | undefined;
  readonly isRetryable: boolean;

  constructor(
    status: number,
    statusText: string,
    body: string,
    message?: string,
    options?: AiProviderHttpErrorOptions,
  ) {
    super(message ?? `AI provider request failed with HTTP ${status} ${statusText}`.trim());
    this.name = 'AiProviderHttpError';
    this.status = status;
    this.statusText = statusText;
    this.body = body;
    this.headers = options?.headers ? { ...options.headers } : {};
    this.retryAfterMs = options?.retryAfterMs;
    this.isRetryable = options?.isRetryable ?? isRetryableStatusCode(status);
  }
}

/** Typed error thrown when a provider request or stream exceeds a configured timeout budget. */
export class AiProviderTimeoutError extends Error {
  readonly kind: AiProviderTimeoutKind;
  readonly timeoutMs: number;

  constructor(kind: AiProviderTimeoutKind, timeoutMs: number, message?: string) {
    super(message ?? `AI provider request timed out (${kind} timeout of ${timeoutMs}ms exceeded).`);
    this.name = 'AiProviderTimeoutError';
    this.kind = kind;
    this.timeoutMs = timeoutMs;
  }
}

/** Typed error thrown when a provider wire frame carries an explicit mid-stream error payload. */
export class AiProviderStreamError extends Error {
  readonly driverId: string;
  readonly code: string | undefined;
  readonly type: string | undefined;
  readonly raw: unknown;

  constructor(driverId: string, error: AiWireStreamError);
  constructor(driverId: string, message: string, code?: string);
  constructor(driverId: string, errorOrMessage: AiWireStreamError | string, code?: string) {
    if (typeof errorOrMessage === 'string') {
      super(errorOrMessage);
      this.name = 'AiProviderStreamError';
      this.driverId = driverId;
      this.code = code;
      this.type = undefined;
      this.raw = undefined;
    } else {
      super(errorOrMessage.message);
      this.name = 'AiProviderStreamError';
      this.driverId = driverId;
      this.code = errorOrMessage.code;
      this.type = errorOrMessage.type;
      this.raw = errorOrMessage.raw;
    }
  }
}

/**
 * Typed error thrown when a provider wire driver or runtime environment
 * does not support a requested input modality (such as `audio` on Anthropic/Ollama
 * or browser-only DOM media handles during SSR).
 */
export class AiProviderUnsupportedModalityError extends Error {
  readonly driverId: string;
  readonly modality: AiModalityType;

  constructor(driverId: string, modality: AiModalityType, message?: string) {
    super(
      message ?? `AI provider driver "${driverId}" does not support "${modality}" content parts.`,
    );
    this.name = 'AiProviderUnsupportedModalityError';
    this.driverId = driverId;
    this.modality = modality;
  }
}
