import type {
  AiAvailability,
  AiPromptInput,
  AiPromptMessage,
  AiSamplingMode,
  AiSamplingPreset,
  AiSessionOptions,
} from '@angular-helpers/ai';

/**
 * Static headers object or sync/async header resolver function.
 */
export type AiHeadersProvider =
  | Readonly<Record<string, string>>
  | (() => Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>);

/**
 * Normalized sampling parameters derived from `AiSamplingMode`.
 */
export interface AiNormalizedSampling {
  readonly preset: AiSamplingPreset;
  readonly temperature?: number;
  readonly topP?: number;
}

/**
 * Per-session conversation history manager for stateless HTTP/cloud `AiProvider` adapters.
 */
export interface AiSessionHistory {
  /** Returns a read-only snapshot of the committed conversation messages. */
  getMessages(): readonly AiPromptMessage[];
  /**
   * Returns the full message sequence (`[...history, ...normalizedInput]`) for the next
   * outbound request without mutating committed history until `commitTurn()` is called.
   */
  buildRequestMessages(input: AiPromptInput): readonly AiPromptMessage[];
  /** Appends one or more messages directly into the session history. */
  append(input: AiPromptInput): void;
  /** Commits a completed user input and assistant response turn into the session history. */
  commitTurn(input: AiPromptInput, assistantContent: string): void;
  /** Creates an independent copy of this history instance. */
  clone(): AiSessionHistory;
  /** Clears all stored messages. */
  clear(): void;
}

/**
 * Stream framing format supported by `createHttpProxyProvider()`.
 */
export type AiHttpStreamFormat = 'auto' | 'sse' | 'ndjson' | 'text';

/**
 * Options for `createOpenAiCompatibleProvider()`.
 *
 * Security warning: Never embed secret cloud API keys in client-side Angular bundles.
 * Use `apiKey` only for local development (e.g. Ollama/LM Studio) or short-lived,
 * user-scoped tokens; for production browser apps, route requests through a backend
 * proxy with `createHttpProxyProvider()`.
 */
export interface OpenAiCompatibleProviderOptions {
  /** Model identifier sent in the `model` field (e.g. `'gpt-4o-mini'`, `'llama3.2'`). */
  readonly model: string;
  /**
   * Base URL of the OpenAI-compatible API (defaults to `'https://api.openai.com/v1'`).
   * Requests are sent to `${baseUrl}/chat/completions` unless `baseUrl` already ends
   * with `/chat/completions`.
   */
  readonly baseUrl?: string;
  /**
   * Optional bearer API key or async token resolver.
   * Omitted when calling local unauthenticated servers (Ollama, LM Studio) or cookie-authenticated proxies.
   */
  readonly apiKey?: string | (() => string | Promise<string>);
  /** Optional static or async custom headers merged into every request. */
  readonly headers?: AiHeadersProvider;
  /** Optional Fetch API credentials mode (e.g. `'include'`, `'same-origin'`). */
  readonly credentials?: RequestCredentials;
  /**
   * Structured output wire mode when `responseConstraint` is supplied:
   * - `'json_schema'` (default): sends `response_format: { type: 'json_schema', json_schema: { name, schema } }`
   * - `'json_object'`: sends `response_format: { type: 'json_object' }`
   */
  readonly structuredOutputMode?: 'json_schema' | 'json_object';
  /** Optional JSON schema name sent with `response_format.json_schema.name` (defaults to `'response'`). */
  readonly schemaName?: string;
  /** Optional `strict` flag forwarded inside `response_format.json_schema` when explicitly set. */
  readonly strictSchema?: boolean;
  /** Optional `max_tokens` parameter forwarded in each chat completions request. */
  readonly maxTokens?: number;
  /** Optional extra top-level JSON fields merged into the chat completions request body. */
  readonly extraBody?: Readonly<Record<string, unknown>>;
  /** Optional custom `fetch` implementation (defaults to `globalThis.fetch`). */
  readonly fetch?: typeof fetch;
  /**
   * Optional Angular `PLATFORM_ID` token. When supplied on the server platform,
   * `availability()` reports `'unavailable'` without issuing network requests.
   */
  readonly platformId?: object;
  /** Optional custom availability resolver overriding the default local readiness check. */
  readonly availability?: () => AiAvailability | Promise<AiAvailability>;
}

/**
 * Context passed to `HttpProxyProviderOptions.mapRequest`.
 */
export interface HttpProxyRequestContext {
  /** Full conversation history including `systemPrompt`, `initialPrompts`, prior turns, and current input. */
  readonly messages: readonly AiPromptMessage[];
  /** Optional `systemPrompt` configured on the session. */
  readonly systemPrompt?: string;
  /** Original `samplingMode` configured on the session, if any. */
  readonly samplingMode?: AiSamplingMode;
  /** Normalized sampling parameters derived from `samplingMode`, if configured. */
  readonly sampling?: AiNormalizedSampling;
  /** JSON Schema constraint supplied by `promptStructured` / `promptStructuredStreaming`, if any. */
  readonly responseConstraint?: object;
  /** Whether the caller requested a streaming response (`promptStreaming` / `promptStructuredStreaming`). */
  readonly stream: boolean;
  /** Session creation options captured when the session was initialized. */
  readonly sessionOptions: AiSessionOptions;
}

/**
 * Options for `createHttpProxyProvider()`.
 */
export interface HttpProxyProviderOptions {
  /** Backend proxy endpoint URL (e.g. `'/api/ai/chat'`). */
  readonly endpoint: string;
  /** HTTP method used for requests (defaults to `'POST'`). */
  readonly method?: string;
  /** Optional static or async custom headers merged into every request. */
  readonly headers?: AiHeadersProvider;
  /**
   * Optional async auth header resolver (e.g. attaching a short-lived Bearer token or CSRF header).
   * Merged after `headers` so auth headers take precedence.
   */
  readonly getAuthHeaders?: () =>
    | Readonly<Record<string, string>>
    | Promise<Readonly<Record<string, string>>>;
  /** Optional Fetch API credentials mode (e.g. `'same-origin'`, `'include'`). */
  readonly credentials?: RequestCredentials;
  /**
   * Stream framing format (defaults to `'auto'`, which inspects the response `Content-Type`
   * header for `text/event-stream`, NDJSON, JSON, or plain text).
   */
  readonly streamFormat?: AiHttpStreamFormat;
  /**
   * Optional request body mapper. Defaults to sending `{ messages, stream, systemPrompt?,
   * samplingMode?, responseConstraint? }` as JSON.
   */
  readonly mapRequest?: (context: HttpProxyRequestContext) => unknown | Promise<unknown>;
  /**
   * Optional custom text extractor for parsed JSON payloads (SSE JSON events, NDJSON lines,
   * or non-streaming JSON responses).
   */
  readonly extractText?: (payload: unknown) => string | undefined;
  /** Optional custom `fetch` implementation (defaults to `globalThis.fetch`). */
  readonly fetch?: typeof fetch;
  /**
   * Optional Angular `PLATFORM_ID` token. When supplied on the server platform,
   * `availability()` reports `'unavailable'` without issuing network requests.
   */
  readonly platformId?: object;
  /** Optional custom availability resolver overriding the default local readiness check. */
  readonly availability?: () => AiAvailability | Promise<AiAvailability>;
}
