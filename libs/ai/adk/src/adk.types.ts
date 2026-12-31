import type { Event, RunConfig, Runner } from '@google/adk';
import type { AiToolCall } from '@angular-helpers/ai';

/**
 * Structural subset of Google ADK's `Runner` used by `@angular-helpers/ai/adk`.
 * Accepts any real `Runner` / `InMemoryRunner` instance or a lightweight test double.
 */
export interface AdkRunnerLike {
  runAsync: Runner['runAsync'];
  runEphemeral: Runner['runEphemeral'];
}

/** Normalized message entry accepted in an ADK HTTP proxy request body. */
export interface AdkRequestMessage {
  readonly role: 'system' | 'user' | 'assistant' | 'tool';
  readonly content: string;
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
  readonly toolResult?: AdkSseToolResult;
  readonly error?: { readonly message: string };
}

/** Options controlling how ADK `Event` objects are translated into SSE frames. */
export interface AdkEventTranslationOptions {
  /** Whether to emit model reasoning traces (`thought` events). Default: `false`. */
  readonly includeThoughts?: boolean;
  /** Whether to emit `tool_call` (`toolCalls`) and `tool_result` (`toolResult`) frames. Default: `true`. */
  readonly includeToolEvents?: boolean;
}

/** Mutable per-stream state used to deduplicate partial and final ADK SSE text events. */
export interface AdkStreamTranslationState {
  sawPartialContent: boolean;
}

/** Configuration for `createAdkWebHandler()` and `createAdkExpressHandler()`. */
export interface AdkHandlerConfig extends AdkEventTranslationOptions {
  /**
   * ADK `Runner` instance (or per-request factory) executing the server-side agent.
   */
  readonly runner: AdkRunnerLike | ((req: Request) => AdkRunnerLike | Promise<AdkRunnerLike>);
  /**
   * Server-side user ID resolver (e.g. from session cookie or verified auth token).
   * Never read `userId` from untrusted client request bodies.
   * Defaults to `() => 'anonymous'`.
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
   * Execution mode when neither `stateless: true` nor a `sessionId` forces a mode.
   * - `'stateful'` (default when a `sessionId` is present): uses `runner.runAsync()`.
   * - `'stateless'` (default when no `sessionId` is provided): uses `runner.runEphemeral()`.
   */
  readonly defaultMode?: 'stateful' | 'stateless';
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
