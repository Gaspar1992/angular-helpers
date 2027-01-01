import type { AiProvider } from '@angular-helpers/ai';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type {
  AiWireChunk,
  AiWireError,
  AiWireRequest,
  AiWireRequestContext,
  AiWireToolResult,
  HttpProxyProviderConfig,
} from '../providers.types';
import { resolveJsonSchemaConstraint } from '../tool-utils';
import { isPlainRecord, serializeProxyTools } from './driver-utils';
import { buildProxyRequest, parseProxyFrameBase } from './proxy-driver-utils';

/** Configuration for `createAdkProxyProvider()`. */
export interface AdkProxyProviderConfig extends Omit<
  HttpProxyProviderConfig,
  'streamFormat' | 'mapRequest'
> {
  /** Custom request body builder overriding the default ADK proxy request payload. */
  readonly mapRequest?: (ctx: AiWireRequestContext<AdkProxyProviderConfig>) => unknown;
  /**
   * Explicit ADK session ID or reactive getter function.
   * Ignored when `stateless: true`.
   */
  readonly sessionId?: string | (() => string | undefined);
  /**
   * Automatically generate and reuse a client-side session ID via `crypto.randomUUID()`
   * when no explicit `sessionId` is supplied and `stateless` is not `true`.
   * Default: `true`.
   */
  readonly autoSessionId?: boolean;
  /**
   * When `true`, sends `stateless: true` and omits `sessionId` so the server handler
   * runs `runner.runEphemeral()`. Default: `false`.
   */
  readonly stateless?: boolean;
  /**
   * Optional ADK session state delta (or getter) forwarded with each request.
   */
  readonly stateDelta?: Record<string, unknown> | (() => Record<string, unknown> | undefined);
  /**
   * Optional callback invoked whenever the ADK server emits a `toolResult` frame
   * (e.g. from server-executed ADK tools or resumed HITL confirmations).
   */
  readonly onToolResult?: (toolResult: AiWireToolResult) => void;
}

/** Client-safe `AiProvider` handle returned by `createAdkProxyProvider()`. */
export interface AdkProxyProviderHandle extends AiProvider {
  /** Returns the currently active ADK session ID, or `undefined` in stateless mode. */
  getSessionId(): string | undefined;
  /** Updates the active ADK session ID used for subsequent requests. */
  setSessionId(sessionId: string | undefined): void;
  /**
   * Resets the current ADK session. In stateful mode with `autoSessionId !== false`,
   * generates and returns a fresh session ID; otherwise clears the session ID and returns `undefined`.
   */
  resetSession(): string | undefined;
}

let fallbackCounter = 0;

function generateSessionId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  fallbackCounter += 1;
  return `adk-session-${Date.now().toString(36)}-${fallbackCounter}`;
}

function assembleAdkRequest(
  ctx: AiWireRequestContext<AdkProxyProviderConfig>,
  serializedMessages: Record<string, unknown>[],
): AiWireRequest {
  const isStateless = ctx.config.stateless === true;
  const sessionId = isStateless
    ? undefined
    : typeof ctx.config.sessionId === 'function'
      ? ctx.config.sessionId()
      : ctx.config.sessionId;
  const stateDelta =
    typeof ctx.config.stateDelta === 'function' ? ctx.config.stateDelta() : ctx.config.stateDelta;

  const body: Record<string, unknown> = {
    ...(ctx.config.model ? { model: ctx.config.model } : {}),
    messages: serializedMessages,
    stream: ctx.stream,
    ...(isStateless ? { stateless: true } : {}),
    ...(sessionId !== undefined ? { sessionId } : {}),
    ...(stateDelta !== undefined ? { stateDelta } : {}),
    ...(ctx.responseConstraint
      ? { responseConstraint: resolveJsonSchemaConstraint(ctx.responseConstraint) }
      : {}),
    ...(ctx.tools && ctx.tools.length > 0 ? { tools: serializeProxyTools(ctx.tools) } : {}),
  };

  return {
    url: ctx.config.url,
    method: 'POST',
    headers: ctx.config.apiKey ? { Authorization: `Bearer ${ctx.config.apiKey}` } : undefined,
    body,
  };
}

function parseAdkSingleToolResult(raw: unknown): AiWireToolResult | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const name = typeof raw['name'] === 'string' ? raw['name'] : '';
  const id = typeof raw['id'] === 'string' ? raw['id'] : undefined;
  if (!name && id === undefined && !('response' in raw)) {
    return null;
  }
  return {
    ...(id !== undefined ? { id } : {}),
    name,
    response: raw['response'],
  };
}

function parseAdkToolResults(frame: Record<string, unknown>): AiWireToolResult[] {
  const results: AiWireToolResult[] = [];

  if ('toolResult' in frame) {
    const single = parseAdkSingleToolResult(frame['toolResult']);
    if (single) {
      results.push(single);
    }
  }

  if (Array.isArray(frame['toolResults'])) {
    for (const entry of frame['toolResults']) {
      const parsed = parseAdkSingleToolResult(entry);
      if (parsed) {
        results.push(parsed);
      }
    }
  }

  return results;
}

function parseAdkError(rawError: unknown): AiWireError | undefined {
  if (typeof rawError === 'string' && rawError.trim().length > 0) {
    return { message: rawError };
  }
  if (!isPlainRecord(rawError)) {
    return undefined;
  }
  const rawMessage = rawError['message'];
  const message =
    typeof rawMessage === 'string' && rawMessage.trim().length > 0
      ? rawMessage
      : 'ADK agent execution failed.';
  const code =
    typeof rawError['code'] === 'string' && rawError['code'].trim().length > 0
      ? rawError['code']
      : undefined;
  return {
    message,
    ...(code !== undefined ? { code } : {}),
  };
}

/**
 * Dedicated client-safe wire driver for `@angular-helpers/ai/adk` SSR endpoints.
 *
 * - Forwards `sessionId`, `stateless`, `stateDelta`, HITL `toolResult` payloads,
 *   and normalized `image` / `audio` multimodal parts.
 * - Parses ADK `text`, `toolCalls`, `toolResult` / `toolResults`, `usage`, and `error`
 *   SSE/JSON frames emitted by `createAdkWebHandler()` / `translateAdkEventToFrames()`.
 */
export const adkProxyWireDriver = defineAiProviderDriver<AdkProxyProviderConfig>({
  id: 'adk-proxy',
  streamFormat: 'sse',
  supportsToolCalling: true,
  supportedModalities: ['text', 'image', 'audio'],
  buildRequest(ctx) {
    return buildProxyRequest(ctx, 'adk-proxy', assembleAdkRequest);
  },
  parseFrame(frame, config): AiWireChunk | null {
    const { text, toolCalls, usage, reasoning, citations } = parseProxyFrameBase(frame, config);

    const toolResults = isPlainRecord(frame) ? parseAdkToolResults(frame) : [];
    if (toolResults.length > 0 && config.onToolResult) {
      for (const result of toolResults) {
        config.onToolResult(result);
      }
    }

    const error = isPlainRecord(frame) ? parseAdkError(frame['error']) : undefined;

    if (
      text === undefined &&
      reasoning === undefined &&
      citations.length === 0 &&
      toolCalls.length === 0 &&
      toolResults.length === 0 &&
      usage === undefined &&
      error === undefined
    ) {
      return null;
    }

    return {
      ...(text !== undefined ? { text } : {}),
      ...(reasoning !== undefined ? { reasoning } : {}),
      ...(citations.length > 0 ? { citations } : {}),
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
      ...(toolResults.length > 0 ? { toolResults } : {}),
      ...(usage !== undefined ? { usage } : {}),
      ...(error !== undefined ? { error } : {}),
    };
  },
});

/**
 * Creates a strictly client-safe `AiProvider` targeting an `@angular-helpers/ai/adk`
 * SSR endpoint (e.g. `POST /api/ai/adk`).
 *
 * Uses the dedicated `adkProxyWireDriver` with ergonomic `sessionId` management, optional
 * `stateless` mode (`runner.runEphemeral`), `stateDelta` forwarding, structured stream error
 * propagation, `toolResult` delivery, and multimodal `image` / `audio` support —
 * importing zero `@google/adk` or Node-only code into browser bundles.
 */
export function createAdkProxyProvider(config: AdkProxyProviderConfig): AdkProxyProviderHandle {
  const isStateless = config.stateless === true;
  const autoSessionId = config.autoSessionId !== false;

  let currentSessionId: string | undefined =
    typeof config.sessionId === 'string' ? config.sessionId : undefined;

  const resolveSessionId = (): string | undefined => {
    if (isStateless) {
      return undefined;
    }
    if (typeof config.sessionId === 'function') {
      const dynamicId = config.sessionId();
      if (dynamicId !== undefined) {
        return dynamicId;
      }
    }
    if (currentSessionId !== undefined) {
      return currentSessionId;
    }
    if (autoSessionId) {
      currentSessionId = generateSessionId();
      return currentSessionId;
    }
    return undefined;
  };

  const baseProvider = createAiProvider(adkProxyWireDriver, {
    ...config,
    sessionId: () => resolveSessionId(),
  });

  return {
    kind: baseProvider.kind,
    ...(baseProvider.id ? { id: baseProvider.id } : {}),
    ...(baseProvider.model ? { model: baseProvider.model } : {}),
    availability: (options) => baseProvider.availability(options),
    createSession: (options) => baseProvider.createSession(options),
    getSessionId: () => resolveSessionId(),
    setSessionId: (sessionId: string | undefined) => {
      currentSessionId = sessionId;
    },
    resetSession: () => {
      if (isStateless || !autoSessionId) {
        currentSessionId = undefined;
        return undefined;
      }
      currentSessionId = generateSessionId();
      return currentSessionId;
    },
  };
}
