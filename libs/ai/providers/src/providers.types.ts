import type {
  AiAvailability,
  AiChatMessage,
  AiPromptMessage,
  AiPromptOptions,
  AiSessionOptions,
  AiToolCall,
  AnyAiToolDescriptor,
} from '@angular-helpers/ai';

/** Wire streaming transport format supported by `parseWireStream()` and `AiWireDriver`. */
export type AiStreamFormat = 'sse' | 'ndjson' | 'json' | 'text';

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
}

/** Normalized delta emitted by `AiWireDriver.parseFrame()`. */
export interface AiWireChunk {
  readonly text?: string;
  readonly toolCalls?: readonly AiToolCall[];
  readonly usage?: AiWireUsage;
  readonly done?: boolean;
}

/** Context passed to `AiWireDriver.buildRequest()`. */
export interface AiWireRequestContext<TConfig> {
  readonly config: TConfig;
  readonly messages: readonly AiPromptMessage[];
  readonly chatMessages?: readonly AiChatMessage[];
  readonly tools?: readonly AnyAiToolDescriptor[];
  readonly options: AiSessionOptions;
  readonly promptOptions?: AiPromptOptions;
  readonly responseConstraint?: object;
  readonly stream: boolean;
}

/**
 * Protocol driver contract for the `createAiProvider()` Abstract Factory.
 * Implement only the wire protocol (`buildRequest` + `parseFrame` + optional `checkAvailability`)
 * to inherit multi-turn history, streaming, abort rollback, partial JSON parsing,
 * token usage tracking, HTTP errors, and SSR safety.
 */
export interface AiWireDriver<TConfig> {
  readonly id: string;
  readonly streamFormat: AiStreamFormat;
  /**
   * When `true`, `createAiProvider()` attaches `AiSession.promptToolTurn()` so `injectAiAgent()`
   * uses native provider tool calling instead of prompt-serialized JSON fallback.
   */
  readonly supportsToolCalling?: boolean;
  buildRequest(ctx: AiWireRequestContext<TConfig>): AiWireRequest | Promise<AiWireRequest>;
  parseFrame(frame: string | Record<string, unknown>, config: TConfig): AiWireChunk | null;
  checkAvailability?(config: TConfig, signal?: AbortSignal): Promise<AiAvailability>;
}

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
}

/** Configuration for OpenAI-compatible `/v1/chat/completions` endpoints (OpenAI, OpenRouter, Groq, LM Studio, vLLM, Mistral, Azure OpenAI, Ollama `/v1`). */
export interface OpenAiCompatibleProviderConfig extends AiBaseHttpProviderConfig {
  readonly model: string;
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

/** Typed HTTP error thrown when a provider endpoint returns a non-2xx response. */
export class AiProviderHttpError extends Error {
  readonly status: number;
  readonly statusText: string;
  readonly body: string;

  constructor(status: number, statusText: string, body: string, message?: string) {
    super(message ?? `AI provider request failed with HTTP ${status} ${statusText}`.trim());
    this.name = 'AiProviderHttpError';
    this.status = status;
    this.statusText = statusText;
    this.body = body;
  }
}
