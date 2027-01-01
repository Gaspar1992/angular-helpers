import type {
  AiChatMessage,
  AiCitation,
  AiPromptContentPart,
  AiPromptMessage,
  AiToolCall,
} from '@angular-helpers/ai';
import {
  encodeAudioPart,
  encodeImagePart,
  hasMediaParts,
  messagesHaveMediaParts,
  wirePartsToText,
} from '../media-encoding';
import type {
  AiWireContentPart,
  AiWireRequest,
  AiWireRequestContext,
  AiWireUsage,
} from '../providers.types';
import { promptInputToText } from '../session-history';
import { parseToolArgs } from '../tool-utils';
import {
  buildWireUsage,
  isPlainRecord,
  mapPlainPromptMessages,
  normalizeCitationList,
  normalizeGenericCitation,
} from './driver-utils';

/** Minimal proxy driver config required by `buildProxyRequest()`. */
export interface ProxyRequestConfig<TConfig> {
  readonly url: string;
  readonly apiKey?: string;
  readonly mapRequest?: (ctx: AiWireRequestContext<TConfig>) => unknown;
}

/** Minimal proxy driver config required by `parseProxyFrameBase()`. */
export interface ProxyFrameConfig {
  readonly contextWindow?: number;
  readonly extractText?: (frame: string | Record<string, unknown>) => string | null;
  readonly extractToolCalls?: (
    frame: string | Record<string, unknown>,
  ) => readonly AiToolCall[] | null;
}

/** Common fields extracted from a proxy wire frame before driver-specific extensions. */
export interface ParsedProxyFrameBase {
  readonly text: string | undefined;
  readonly toolCalls: readonly AiToolCall[];
  readonly usage: AiWireUsage | undefined;
  readonly reasoning: string | undefined;
  readonly citations: readonly AiCitation[];
}

export function serializeProxyWireParts(
  parts: readonly AiWireContentPart[],
): Record<string, unknown>[] {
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

export async function serializeProxyPromptPartsAsync(
  parts: readonly AiPromptContentPart[],
  driverLabel: string,
): Promise<Record<string, unknown>[]> {
  const encodedParts: Record<string, unknown>[] = [];
  for (const part of parts) {
    if (part.type === 'text') {
      encodedParts.push({ type: 'text', value: part.value });
    } else if (part.type === 'image') {
      const encoded = await encodeImagePart(part, driverLabel);
      encodedParts.push({
        type: 'image',
        mimeType: encoded.mimeType,
        data: encoded.base64,
      });
    } else {
      const encoded = await encodeAudioPart(part, driverLabel);
      encodedParts.push({
        type: 'audio',
        mimeType: encoded.mimeType,
        data: encoded.base64,
      });
    }
  }
  return encodedParts;
}

export function serializeProxyChatMessageSync(msg: AiChatMessage): Record<string, unknown> {
  return {
    id: msg.id,
    role: msg.role,
    content: msg.content,
    ...(msg.toolCalls && msg.toolCalls.length > 0 ? { toolCalls: msg.toolCalls } : {}),
    ...(msg.toolResult ? { toolResult: msg.toolResult } : {}),
  };
}

export async function serializeProxyChatMessageAsync(
  msg: AiChatMessage,
  driverLabel: string,
): Promise<Record<string, unknown>> {
  const base = serializeProxyChatMessageSync(msg);
  if (hasMediaParts(msg.parts)) {
    return {
      ...base,
      parts: await serializeProxyPromptPartsAsync(msg.parts!, driverLabel),
    };
  }
  return base;
}

export async function serializeProxyPromptMessageAsync(
  msg: AiPromptMessage,
  driverLabel: string,
): Promise<Record<string, unknown>> {
  if (Array.isArray(msg.content) && hasMediaParts(msg.content)) {
    return {
      role: msg.role,
      content: promptInputToText(msg),
      parts: await serializeProxyPromptPartsAsync(msg.content, driverLabel),
    };
  }
  return {
    role: msg.role,
    content: promptInputToText(msg),
  };
}

export function parseProxyUsage(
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

export function parseProxyToolCalls(rawToolCalls: unknown): AiToolCall[] {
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

export function buildProxyRequest<TConfig extends ProxyRequestConfig<TConfig>>(
  ctx: AiWireRequestContext<TConfig>,
  driverLabel: string,
  assembleRequest: (
    ctx: AiWireRequestContext<TConfig>,
    serializedMessages: Record<string, unknown>[],
  ) => AiWireRequest,
): AiWireRequest | Promise<AiWireRequest> {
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
      const base = serializeProxyChatMessageSync(msg);
      const normalizedParts = ctx.normalizedChatParts?.[msg.id];
      if (normalizedParts && normalizedParts.some((part) => part.type !== 'text')) {
        return {
          ...base,
          parts: serializeProxyWireParts(normalizedParts),
        };
      }
      return base;
    });
    return assembleRequest(ctx, serializedMessages);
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
          parts: serializeProxyWireParts(msg.content),
        };
      }
      return {
        role: msg.role,
        content: wirePartsToText(msg.content),
      };
    });
    return assembleRequest(ctx, serializedMessages);
  }

  if (!messagesHaveMediaParts(ctx.messages, ctx.chatMessages)) {
    const serializedMessages = ctx.chatMessages
      ? ctx.chatMessages.map(serializeProxyChatMessageSync)
      : mapPlainPromptMessages(ctx.messages);
    return assembleRequest(ctx, serializedMessages);
  }

  return (async () => {
    const serializedMessages = ctx.chatMessages
      ? await Promise.all(
          ctx.chatMessages.map((msg) => serializeProxyChatMessageAsync(msg, driverLabel)),
        )
      : await Promise.all(
          ctx.messages.map((msg) => serializeProxyPromptMessageAsync(msg, driverLabel)),
        );
    return assembleRequest(ctx, serializedMessages);
  })();
}

export function parseProxyFrameBase(
  frame: string | Record<string, unknown>,
  config: ProxyFrameConfig,
): ParsedProxyFrameBase {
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
  } else if (isPlainRecord(frame)) {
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
    toolCalls = parseProxyToolCalls(frame['toolCalls']);
  }

  let usage: AiWireUsage | undefined;
  let reasoning: string | undefined;
  let citations: AiCitation[] = [];

  if (isPlainRecord(frame)) {
    usage = parseProxyUsage(frame['usage'], config.contextWindow);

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

  return { text, toolCalls, usage, reasoning, citations };
}
