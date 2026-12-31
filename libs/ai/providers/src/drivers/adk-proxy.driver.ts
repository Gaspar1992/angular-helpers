import type { AiProvider } from '@angular-helpers/ai';
import type { HttpProxyProviderConfig } from '../providers.types';
import { promptInputToText } from '../session-history';
import { resolveToolInputSchema } from '../tool-utils';
import { createHttpProxyProvider } from './http-proxy.driver';

/** Configuration for `createAdkProxyProvider()`. */
export interface AdkProxyProviderConfig extends Omit<HttpProxyProviderConfig, 'streamFormat'> {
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

/**
 * Creates a strictly client-safe `AiProvider` targeting an `@angular-helpers/ai/adk`
 * SSR endpoint (e.g. `POST /api/ai/adk`).
 *
 * Wraps `createHttpProxyProvider()` with ergonomic `sessionId` management, optional
 * `stateless` mode (`runner.runEphemeral`), and optional `stateDelta` forwarding —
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

  const baseProvider = createHttpProxyProvider({
    ...config,
    streamFormat: 'sse',
    mapRequest: (ctx) => {
      if (config.mapRequest) {
        return config.mapRequest(ctx);
      }

      const sessionId = resolveSessionId();
      const stateDelta =
        typeof config.stateDelta === 'function' ? config.stateDelta() : config.stateDelta;

      return {
        ...(ctx.config.model ? { model: ctx.config.model } : {}),
        messages: ctx.chatMessages
          ? ctx.chatMessages.map((msg) => ({
              id: msg.id,
              role: msg.role,
              content: msg.content,
              ...(msg.toolCalls && msg.toolCalls.length > 0 ? { toolCalls: msg.toolCalls } : {}),
              ...(msg.toolResult ? { toolResult: msg.toolResult } : {}),
            }))
          : ctx.messages.map((msg) => ({
              role: msg.role,
              content: promptInputToText(msg),
            })),
        stream: ctx.stream,
        ...(isStateless ? { stateless: true } : {}),
        ...(sessionId !== undefined ? { sessionId } : {}),
        ...(stateDelta !== undefined ? { stateDelta } : {}),
        ...(ctx.responseConstraint ? { responseConstraint: ctx.responseConstraint } : {}),
        ...(ctx.tools && ctx.tools.length > 0
          ? {
              tools: ctx.tools.map((tool) => ({
                name: tool.name,
                description: tool.description,
                inputSchema: resolveToolInputSchema(tool),
              })),
            }
          : {}),
      };
    },
  });

  return {
    kind: baseProvider.kind,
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
