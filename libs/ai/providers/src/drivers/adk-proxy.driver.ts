import type {
  AiChatMessage,
  AiCitation,
  AiPromptContentPart,
  AiPromptMessage,
  AiProvider,
  AiToolCall,
} from '@angular-helpers/ai';
import {
  encodeAudioPart,
  encodeImagePart,
  hasMediaParts,
  messagesHaveMediaParts,
  wirePartsToText,
} from '../media-encoding';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type {
  AiWireChunk,
  AiWireContentPart,
  AiWireError,
  AiWireRequest,
  AiWireRequestContext,
  AiWireToolResult,
  AiWireUsage,
  HttpProxyProviderConfig,
} from '../providers.types';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveJsonSchemaConstraint } from '../tool-utils';
import {
  buildWireUsage,
  isPlainRecord,
  mapPlainPromptMessages,
  normalizeCitationList,
  normalizeGenericCitation,
  serializeProxyTools,
} from './driver-utils';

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

function serializeAdkWireParts(parts: readonly AiWireContentPart[]): Record<string, unknown>[] {
  return parts.map((part) => {
    if (part.type === 'text') {
      return { type: 'text', value: part.text };
    }
    return {
      type: part.type,
      mimeType: part.mimeType,
      data: part.data,
    };
  });
}

async function serializeAdkPromptPartsAsync(
  parts: readonly AiPromptContentPart[],
): Promise<Record<string, unknown>[]> {
  const encodedParts: Record<string, unknown>[] = [];
  for (const part of parts) {
    if (part.type === 'text') {
      encodedParts.push({ type: 'text', value: part.value });
    } else if (part.type === 'image') {
      const encoded = await encodeImagePart(part, 'adk-proxy');
      encodedParts.push({
        type: 'image',
        mimeType: encoded.mimeType,
        data: encoded.base64,
      });
    } else {
      const encoded = await encodeAudioPart(part, 'adk-proxy');
      encodedParts.push({
        type: 'audio',
        mimeType: encoded.mimeType,
        data: encoded.base64,
      });
    }
  }
  return encodedParts;
}

function serializeAdkChatMessageSync(msg: AiChatMessage): Record<string, unknown> {
  return {
    id: msg.id,
    role: msg.role,
    content: msg.content,
    ...(msg.toolCalls && msg.toolCalls.length > 0 ? { toolCalls: msg.toolCalls } : {}),
    ...(msg.toolResult ? { toolResult: msg.toolResult } : {}),
  };
}

async function serializeAdkChatMessageAsync(msg: AiChatMessage): Promise<Record<string, unknown>> {
  const base = serializeAdkChatMessageSync(msg);
  if (hasMediaParts(msg.parts)) {
    return {
      ...base,
      parts: await serializeAdkPromptPartsAsync(msg.parts!),
    };
  }
  return base;
}

async function serializeAdkPromptMessageAsync(
  msg: AiPromptMessage,
): Promise<Record<string, unknown>> {
  if (Array.isArray(msg.content) && hasMediaParts(msg.content)) {
    return {
      role: msg.role,
      content: promptInputToText(msg),
      parts: await serializeAdkPromptPartsAsync(msg.content),
    };
  }
  return {
    role: msg.role,
    content: promptInputToText(msg),
  };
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

function parseAdkUsage(
  rawUsage: unknown,
  contextWindow: number | undefined,
): AiWireUsage | undefined {
  if (!isPlainRecord(rawUsage)) {
    return undefined;
  }

  return buildWireUsage({
    inputTokens: typeof rawUsage['inputTokens'] === 'number' ? rawUsage['inputTokens'] : undefined,
    outputTokens:
      typeof rawUsage['outputTokens'] === 'number' ? rawUsage['outputTokens'] : undefined,
    contextUsage:
      typeof rawUsage['contextUsage'] === 'number' ? rawUsage['contextUsage'] : undefined,
    contextWindow:
      typeof rawUsage['contextWindow'] === 'number' ? rawUsage['contextWindow'] : contextWindow,
    emitWhenOnlyContextWindow: true,
  });
}

function parseAdkToolCalls(rawToolCalls: unknown): AiToolCall[] {
  if (!Array.isArray(rawToolCalls)) {
    return [];
  }
  const calls: AiToolCall[] = [];
  for (const entry of rawToolCalls) {
    if (!isPlainRecord(entry)) {
      continue;
    }
    const name = typeof entry['name'] === 'string' ? entry['name'] : undefined;
    if (!name) {
      continue;
    }
    calls.push({
      id: typeof entry['id'] === 'string' ? entry['id'] : '',
      name,
      args: parseToolArgs(entry['args'] ?? entry['arguments']),
    });
  }
  return calls;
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
    if (ctx.config.mapRequest) {
      return {
        url: ctx.config.url,
        method: 'POST',
        headers: ctx.config.apiKey ? { Authorization: `Bearer ${ctx.config.apiKey}` } : undefined,
        body: ctx.config.mapRequest(ctx),
      };
    }

    if (ctx.chatMessages && ctx.normalizedChatParts !== undefined) {
      const serializedMessages = ctx.chatMessages.map((msg) => {
        const base = serializeAdkChatMessageSync(msg);
        const normalizedParts = ctx.normalizedChatParts?.[msg.id];
        if (normalizedParts && normalizedParts.some((part) => part.type !== 'text')) {
          return {
            ...base,
            parts: serializeAdkWireParts(normalizedParts),
          };
        }
        return base;
      });
      return assembleAdkRequest(ctx, serializedMessages);
    }

    if (!ctx.chatMessages && ctx.normalizedMessages) {
      const serializedMessages = ctx.normalizedMessages.map((msg) => {
        if (typeof msg.content === 'string') {
          return { role: msg.role, content: msg.content };
        }
        if (msg.content.some((part) => part.type !== 'text')) {
          return {
            role: msg.role,
            content: wirePartsToText(msg.content),
            parts: serializeAdkWireParts(msg.content),
          };
        }
        return {
          role: msg.role,
          content: wirePartsToText(msg.content),
        };
      });
      return assembleAdkRequest(ctx, serializedMessages);
    }

    if (!messagesHaveMediaParts(ctx.messages, ctx.chatMessages)) {
      const serializedMessages = ctx.chatMessages
        ? ctx.chatMessages.map(serializeAdkChatMessageSync)
        : mapPlainPromptMessages(ctx.messages);
      return assembleAdkRequest(ctx, serializedMessages);
    }

    return (async () => {
      const serializedMessages = ctx.chatMessages
        ? await Promise.all(ctx.chatMessages.map(serializeAdkChatMessageAsync))
        : await Promise.all(ctx.messages.map(serializeAdkPromptMessageAsync));
      return assembleAdkRequest(ctx, serializedMessages);
    })();
  },
  parseFrame(frame, config): AiWireChunk | null {
    let text: string | undefined;
    if (config.extractText) {
      const extracted = config.extractText(frame);
      if (extracted !== null && extracted.length > 0) {
        text = extracted;
      }
    } else if (typeof frame === 'string') {
      if (frame.length > 0) {
        text = frame;
      }
    } else {
      const messageField = isPlainRecord(frame['message']) ? frame['message'] : undefined;
      const candidates = [
        frame['text'],
        frame['content'],
        frame['delta'],
        frame['token'],
        messageField?.['content'],
      ];

      for (const candidate of candidates) {
        if (typeof candidate === 'string' && candidate.length > 0) {
          text = candidate;
          break;
        }
      }
    }

    let toolCalls: readonly AiToolCall[] = [];
    if (config.extractToolCalls) {
      const extracted = config.extractToolCalls(frame);
      if (extracted && extracted.length > 0) {
        toolCalls = extracted;
      }
    } else if (isPlainRecord(frame)) {
      toolCalls = parseAdkToolCalls(frame['toolCalls']);
    }

    const toolResults = isPlainRecord(frame) ? parseAdkToolResults(frame) : [];
    if (toolResults.length > 0 && config.onToolResult) {
      for (const result of toolResults) {
        config.onToolResult(result);
      }
    }

    const usage = isPlainRecord(frame)
      ? parseAdkUsage(frame['usage'], config.contextWindow)
      : undefined;

    const error = isPlainRecord(frame) ? parseAdkError(frame['error']) : undefined;

    let reasoning: string | undefined;
    let citations: AiCitation[] = [];
    if (isPlainRecord(frame)) {
      const rawThought = frame['thought'];
      const rawReasoning = frame['reasoning'];
      if (typeof rawThought === 'string' && rawThought.length > 0) {
        reasoning = rawThought;
      } else if (typeof rawReasoning === 'string' && rawReasoning.length > 0) {
        reasoning = rawReasoning;
      }
      citations = normalizeCitationList(frame['citations']);
      if (citations.length === 0 && 'citation' in frame) {
        const single = normalizeGenericCitation(frame['citation']);
        if (single) {
          citations = [single];
        }
      }
    }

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
