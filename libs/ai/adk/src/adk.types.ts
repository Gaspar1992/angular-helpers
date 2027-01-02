import type { Event, RunConfig, Runner } from '@google/adk';
import type { AiCitation, AiToolCall } from '@angular-helpers/ai';

/** Structural subset of Google ADK's `BaseSessionService` used for automatic session bootstrap. */
export interface AdkSessionServiceLike {
  getSession(params: { appName: string; userId: string; sessionId: string }): Promise<unknown>;
  createSession(params: {
    appName: string;
    userId: string;
    sessionId?: string;
    state?: Record<string, unknown>;
  }): Promise<unknown>;
}

/**
 * Structural subset of Google ADK's `Runner` used by `@angular-helpers/ai/adk`.
 * Accepts any real `Runner` / `InMemoryRunner` instance or a lightweight test double.
 */
export interface AdkRunnerLike {
  runAsync: Runner['runAsync'];
  runEphemeral: Runner['runEphemeral'];
  readonly appName?: string;
  readonly sessionService?: AdkSessionServiceLike;
}

/** Text content part accepted in a multimodal `AdkRequestMessage`. */
export interface AdkRequestTextPart {
  readonly type: 'text';
  readonly value: string;
}

/** Base64-encoded image or audio part accepted in a multimodal `AdkRequestMessage`. */
export interface AdkRequestMediaPart {
  readonly type: 'image' | 'audio';
  readonly mimeType: string;
  readonly data: string;
}

/** Validated content part attached to an `AdkRequestMessage`. */
export type AdkRequestContentPart = AdkRequestTextPart | AdkRequestMediaPart;

/** Validated tool execution or confirmation result forwarded on a `tool` message. */
export interface AdkRequestToolResult {
  readonly toolCallId: string;
  readonly name: string;
  readonly output?: unknown;
  readonly error?: string;
  readonly isError?: boolean;
  readonly denied?: boolean;
  readonly denialReason?: string;
}

/** Normalized message entry accepted in an ADK HTTP proxy request body. */
export interface AdkRequestMessage {
  readonly role: 'system' | 'user' | 'assistant' | 'tool';
  readonly content: string;
  readonly parts?: readonly AdkRequestContentPart[];
  readonly toolResult?: AdkRequestToolResult;
}

/** Validated and sanitized request payload extracted from an incoming `POST` request. */
export interface AdkValidatedRequest {
  readonly messages: readonly AdkRequestMessage[];
  readonly sessionId?: string;
  readonly stream: boolean;
  readonly stateless: boolean;
  readonly stateDelta?: Record<string, unknown>;
}

/** Token usage snapshot emitted on ADK SSE frames, compatible with `httpProxyWireDriver`. */
export interface AdkSseUsage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly contextUsage?: number;
}

/** Tool execution result surfaced in ADK SSE frames when `includeToolEvents` is enabled. */
export interface AdkSseToolResult {
  readonly id?: string;
  readonly name: string;
  readonly response: unknown;
}

/** Structured SSE frame payload compatible with `@angular-helpers/ai/providers` `httpProxyWireDriver`. */
export interface AdkSseFrame {
  readonly text?: string;
  readonly usage?: AdkSseUsage;
  readonly toolCalls?: readonly AiToolCall[];
  readonly thought?: string;
  readonly citations?: readonly AiCitation[];
  readonly toolResult?: AdkSseToolResult;
  readonly author?: string;
  readonly agentTransfer?: string;
  readonly artifactDelta?: Readonly<Record<string, number>>;
  readonly error?: { readonly message: string };
}

/** Options controlling how ADK `Event` objects are translated into SSE frames. */
export interface AdkEventTranslationOptions {
  /** Whether to emit model reasoning traces (`thought` events). Default: `false`. */
  readonly includeThoughts?: boolean;
  /** Whether to emit `tool_call` (`toolCalls`) and `tool_result` (`toolResult`) frames. Default: `true`. */
  readonly includeToolEvents?: boolean;
  /**
   * Whether to emit structured `agentTransfer` and `artifactDelta` frames from `event.actions`.
   * Default: `false`.
   */
  readonly includeActions?: boolean;
}

/** Mutable per-stream state used to deduplicate partial and final ADK SSE text and thought events. */
export interface AdkStreamTranslationState {
  sawPartialContent: boolean;
  sawPartialThought: boolean;
  lastAuthor?: string;
}

/** Configuration for `createAdkWebHandler()` and `createAdkExpressHandler()`. */
export interface AdkHandlerConfig extends AdkEventTranslationOptions {
  /**
   * ADK `Runner` instance (or per-request factory) executing the server-side agent.
   */
  readonly runner: AdkRunnerLike | ((req: Request) => AdkRunnerLike | Promise<AdkRunnerLike>);
  /**
   * Server-side user ID resolver (e.g. from a verified session cookie or signed auth token).
   * Never read `userId` from untrusted client request bodies or raw headers.
   * Required for stateful `runner.runAsync()` sessions — omitting `resolveUserId` allows
   * stateless `runner.runEphemeral()` requests only and fails closed with HTTP 401 on stateful
   * requests. Client `stateDelta` is rejected with HTTP 400 by default unless
   * `allowedStateDeltaKeys` or `resolveStateDelta` is configured.
   */
  readonly resolveUserId?: (req: Request) => string | Promise<string>;
  /**
   * Optional server-side session ID resolver.
   * Defaults to using the validated `sessionId` from the request body or `x-adk-session-id` header.
   */
  readonly resolveSessionId?: (
    req: Request,
    payload: AdkValidatedRequest,
  ) => string | undefined | Promise<string | undefined>;
  /**
   * Optional server-side state delta resolver executed on the trusted server boundary.
   * When configured, its return value replaces any client-supplied `stateDelta` and may
   * intentionally set ADK-scoped keys (`app:`, `user:`, `temp:`).
   */
  readonly resolveStateDelta?: (
    req: Request,
    payload: AdkValidatedRequest,
  ) => Record<string, unknown> | undefined | Promise<Record<string, unknown> | undefined>;
  /**
   * Explicit allowlist of unprefixed client `stateDelta` keys permitted when `resolveStateDelta`
   * is not configured (or to constrain client-supplied `payload.stateDelta` before resolution).
   * Client `stateDelta` is disabled by default when neither `resolveStateDelta` nor
   * `allowedStateDeltaKeys` is configured. ADK scope prefixes (`app:`, `user:`, `temp:`) and
   * prototype-pollution keys (`__proto__`, `constructor`, `prototype`) are always rejected for
   * client-supplied keys even if listed here.
   */
  readonly allowedStateDeltaKeys?: readonly string[];
  /**
   * Maximum number of top-level keys accepted in a client `stateDelta` object. Default: `32`.
   */
  readonly maxStateDeltaKeys?: number;
  /**
   * Maximum nesting depth accepted inside a client `stateDelta` object. Default: `4`.
   */
  readonly maxStateDeltaDepth?: number;
  /**
   * Maximum UTF-8 serialized byte size accepted for a client `stateDelta` object.
   * Default: `16384` (16 KiB).
   */
  readonly maxStateDeltaBytes?: number;
  /**
   * Execution mode when neither `stateless: true` nor a `sessionId` forces a mode.
   * - `'stateful'` (default when a `sessionId` is present): uses `runner.runAsync()`.
   * - `'stateless'` (default when no `sessionId` is provided): uses `runner.runEphemeral()`.
   */
  readonly defaultMode?: 'stateful' | 'stateless';
  /**
   * Maximum UTF-8 byte size accepted for the raw HTTP request body.
   * Requests exceeding this limit are rejected with HTTP 413 while streaming.
   * Must be a positive finite integer. Default: `262144` (256 KiB).
   */
  readonly maxBodyBytes?: number;
  /**
   * Guardrail capping the maximum number of LLM calls per agent invocation in ADK `RunConfig`.
   * Must be a positive finite integer. Default: `10`.
   */
  readonly maxLlmCalls?: number;
  /**
   * Maximum number of messages accepted in a single request payload. Default: `100`.
   */
  readonly maxMessages?: number;
  /**
   * Maximum character length accepted per message. Default: `32000`.
   */
  readonly maxMessageLength?: number;
  /**
   * Maximum number of multimodal content parts accepted per message. Default: `16`.
   */
  readonly maxPartsPerMessage?: number;
  /**
   * Maximum decoded byte size accepted for a single `image` or `audio` media part.
   * Default: `10485760` (10 MiB).
   */
  readonly maxMediaPartBytes?: number;
  /**
   * Maximum combined decoded bytes across all media parts in a single request.
   * Default: `20971520` (20 MiB).
   */
  readonly maxTotalMediaBytes?: number;
  /**
   * Explicit allowlist of MIME types accepted for `image` parts.
   * Defaults to `['image/png', 'image/jpeg', 'image/webp', 'image/gif']`.
   */
  readonly allowedImageMimeTypes?: readonly string[];
  /**
   * Explicit allowlist of MIME types accepted for `audio` parts.
   * Defaults to `['audio/wav', 'audio/mpeg', 'audio/mp3', 'audio/ogg', 'audio/flac', 'audio/webm', 'audio/aac', 'audio/mp4']`.
   */
  readonly allowedAudioMimeTypes?: readonly string[];
  /**
   * Explicit allowlist of tool names accepted in client-submitted `toolResult` messages.
   * Defaults to `['adk_request_confirmation']` so human-in-the-loop confirmation flows work
   * out of the box while rejecting forged results for server-side tools.
   */
  readonly allowedClientToolNames?: readonly string[];
  /**
   * Automatically initialize missing sessions in `runner.sessionService` before calling
   * `runner.runAsync()` so auto-generated client `sessionId` values work without pre-creation.
   *
   * - `true` (default): checks `getSession()` and calls `createSession()` if missing when
   *   `runner.sessionService` and `runner.appName` are available.
   * - `false`: disables automatic session creation.
   * - Custom callback: invoked before `runner.runAsync()` with `{ runner, userId, sessionId, req, stateDelta }`.
   */
  readonly ensureSession?:
    | boolean
    | ((context: {
        readonly runner: AdkRunnerLike;
        readonly userId: string;
        readonly sessionId: string;
        readonly req: Request;
        readonly stateDelta?: Record<string, unknown>;
      }) => void | Promise<void>);
  /**
   * Additional ADK `RunConfig` options merged into every invocation (`streamingMode` and `maxLlmCalls` are managed by the handler).
   */
  readonly runConfig?: Omit<RunConfig, 'streamingMode' | 'maxLlmCalls'>;
  /**
   * Optional server-side error callback invoked when runner execution fails.
   */
  readonly onError?: (error: unknown, req: Request) => void;
}

/** Standard Web Fetch request handler returned by `createAdkWebHandler()`. */
export type AdkWebHandler = (req: Request) => Promise<Response>;

/** Re-export ADK `Event` type for convenience in typed consumers. */
export type AdkEvent = Event;
