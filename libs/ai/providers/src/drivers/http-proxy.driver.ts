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
  AiWireContentPart,
  AiWireRequest,
  AiWireRequestContext,
  AiWireUsage,
  HttpProxyProviderConfig,
} from '../providers.types';
import { resolveAiSampling } from '../sampling';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveJsonSchemaConstraint, resolveToolInputSchema } from '../tool-utils';
import {
  buildWireChunk,
  mapPlainPromptMessages,
  normalizeCitationList,
  normalizeGenericCitation,
} from './driver-utils';

async function serializeProxyParts(
  parts: readonly AiPromptContentPart[],
): Promise<Record<string, unknown>[]> {
  const encodedParts: Record<string, unknown>[] = [];
  for (const part of parts) {
    if (part.type === 'text') {
      encodedParts.push({ type: 'text', value: part.value });
    } else if (part.type === 'image') {
      const encoded = await encodeImagePart(part, 'http-proxy');
      encodedParts.push({
        type: 'image',
        mimeType: encoded.mimeType,
        data: encoded.base64,
      });
    } else {
      const encoded = await encodeAudioPart(part, 'http-proxy');
      encodedParts.push({
        type: 'audio',
        mimeType: encoded.mimeType,
        data: encoded.base64,
      });
    }
  }
  return encodedParts;
}

function serializeProxyChatMessageSync(msg: AiChatMessage): Record<string, unknown> {
  return {
    id: msg.id,
    role: msg.role,
    content: msg.content,
    ...(msg.toolCalls && msg.toolCalls.length > 0 ? { toolCalls: msg.toolCalls } : {}),
    ...(msg.toolResult ? { toolResult: msg.toolResult } : {}),
  };
}

async function serializeProxyChatMessageAsync(
  msg: AiChatMessage,
): Promise<Record<string, unknown>> {
  const base = serializeProxyChatMessageSync(msg);
  if (hasMediaParts(msg.parts)) {
    return {
      ...base,
      parts: await serializeProxyParts(msg.parts!),
    };
  }
  return base;
}

async function serializeProxyPromptMessageAsync(
  msg: AiPromptMessage,
): Promise<Record<string, unknown>> {
  if (Array.isArray(msg.content) && hasMediaParts(msg.content)) {
    return {
      role: msg.role,
      content: promptInputToText(msg),
      parts: await serializeProxyParts(msg.content),
    };
  }
  return {
    role: msg.role,
    content: promptInputToText(msg),
  };
}

function serializeProxyWireParts(parts: readonly AiWireContentPart[]): Record<string, unknown>[] {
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

function assembleProxyRequest(
  ctx: AiWireRequestContext<HttpProxyProviderConfig>,
  serializedMessages: Record<string, unknown>[],
): AiWireRequest {
  const sampling = ctx.sampling ?? resolveAiSampling(ctx.options.samplingMode);
  const body: Record<string, unknown> = {
    ...(ctx.config.model ? { model: ctx.config.model } : {}),
    messages: serializedMessages,
    stream: ctx.stream,
    ...(ctx.options.samplingMode !== undefined ? { samplingMode: ctx.options.samplingMode } : {}),
    ...(sampling !== undefined ? { sampling } : {}),
    ...(ctx.responseConstraint
      ? { responseConstraint: resolveJsonSchemaConstraint(ctx.responseConstraint) }
      : {}),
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

  return {
    url: ctx.config.url,
    method: 'POST',
    headers: ctx.config.apiKey ? { Authorization: `Bearer ${ctx.config.apiKey}` } : undefined,
    body,
  };
}

function parseProxyUsage(
  rawUsage: unknown,
  contextWindow: number | undefined,
): AiWireUsage | undefined {
  if (typeof rawUsage !== 'object' || rawUsage === null || Array.isArray(rawUsage)) {
    return undefined;
  }
  const u = rawUsage as Record<string, unknown>;
  const inputTokens = typeof u['inputTokens'] === 'number' ? u['inputTokens'] : undefined;
  const outputTokens = typeof u['outputTokens'] === 'number' ? u['outputTokens'] : undefined;
  const contextUsage = typeof u['contextUsage'] === 'number' ? u['contextUsage'] : undefined;
  const frameWindow = typeof u['contextWindow'] === 'number' ? u['contextWindow'] : contextWindow;

  if (
    inputTokens === undefined &&
    outputTokens === undefined &&
    contextUsage === undefined &&
    frameWindow === undefined
  ) {
    return undefined;
  }

  return {
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(contextUsage !== undefined ? { contextUsage } : {}),
    ...(frameWindow !== undefined ? { contextWindow: frameWindow } : {}),
  };
}

function parseProxyToolCalls(rawToolCalls: unknown): AiToolCall[] {
  if (!Array.isArray(rawToolCalls)) {
    return [];
  }
  const calls: AiToolCall[] = [];
  for (const entry of rawToolCalls) {
    const tc = entry as Record<string, unknown> | undefined;
    const name = typeof tc?.['name'] === 'string' ? tc['name'] : undefined;
    if (!name) {
      continue;
    }
    calls.push({
      id: typeof tc?.['id'] === 'string' ? tc['id'] : '',
      name,
      args: parseToolArgs(tc?.['args'] ?? tc?.['arguments']),
    });
  }
  return calls;
}

/**
 * Protocol driver for generic backend-for-frontend (BFF) HTTP proxy endpoints.
 */
export const httpProxyWireDriver = defineAiProviderDriver<HttpProxyProviderConfig>({
  id: 'http-proxy',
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
      return assembleProxyRequest(ctx, serializedMessages);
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
      return assembleProxyRequest(ctx, serializedMessages);
    }

    if (!messagesHaveMediaParts(ctx.messages, ctx.chatMessages)) {
      const serializedMessages = ctx.chatMessages
        ? ctx.chatMessages.map(serializeProxyChatMessageSync)
        : mapPlainPromptMessages(ctx.messages);
      return assembleProxyRequest(ctx, serializedMessages);
    }

    return (async () => {
      const serializedMessages = ctx.chatMessages
        ? await Promise.all(ctx.chatMessages.map(serializeProxyChatMessageAsync))
        : await Promise.all(ctx.messages.map(serializeProxyPromptMessageAsync));
      return assembleProxyRequest(ctx, serializedMessages);
    })();
  },
  parseFrame(frame, config) {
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
      const candidates = [
        frame['text'],
        frame['content'],
        frame['delta'],
        frame['token'],
        (frame['message'] as Record<string, unknown> | undefined)?.['content'],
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
    } else if (typeof frame === 'object' && frame !== null) {
      toolCalls = parseProxyToolCalls(frame['toolCalls']);
    }

    let reasoning: string | undefined;
    let citations: AiCitation[] = [];
    if (typeof frame === 'object' && frame !== null) {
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

    const usage =
      typeof frame === 'object' && frame !== null
        ? parseProxyUsage(frame['usage'], config.contextWindow)
        : undefined;

    return buildWireChunk(text, toolCalls, usage, undefined, [], reasoning, citations);
  },
});

/**
 * Creates an `AiProvider` targeting a generic backend-for-frontend (BFF) HTTP proxy endpoint.
 */
export function createHttpProxyProvider(config: HttpProxyProviderConfig): AiProvider {
  const driver =
    config.streamFormat && config.streamFormat !== httpProxyWireDriver.streamFormat
      ? { ...httpProxyWireDriver, streamFormat: config.streamFormat }
      : httpProxyWireDriver;
  return createAiProvider(driver, config);
}
