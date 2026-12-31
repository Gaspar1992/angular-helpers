import type { AiProvider, AiToolCall } from '@angular-helpers/ai';
import { wirePartsToText } from '../media-encoder';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { AiWireUsage, HttpProxyProviderConfig } from '../providers.types';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveJsonSchemaConstraint, resolveToolInputSchema } from '../tool-utils';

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
    const body = ctx.config.mapRequest
      ? ctx.config.mapRequest(ctx)
      : {
          ...(ctx.config.model ? { model: ctx.config.model } : {}),
          messages: ctx.chatMessages
            ? ctx.chatMessages.map((msg) => {
                const normalizedParts = ctx.normalizedChatParts?.[msg.id];
                return {
                  id: msg.id,
                  role: msg.role,
                  content: msg.content,
                  ...(normalizedParts && normalizedParts.length > 0
                    ? { parts: normalizedParts }
                    : {}),
                  ...(msg.toolCalls && msg.toolCalls.length > 0
                    ? { toolCalls: msg.toolCalls }
                    : {}),
                  ...(msg.toolResult ? { toolResult: msg.toolResult } : {}),
                };
              })
            : ctx.normalizedMessages
              ? ctx.normalizedMessages.map((msg) =>
                  typeof msg.content === 'string'
                    ? { role: msg.role, content: msg.content }
                    : {
                        role: msg.role,
                        content: wirePartsToText(msg.content),
                        parts: msg.content,
                      },
                )
              : ctx.messages.map((msg) => ({
                  role: msg.role,
                  content: promptInputToText(msg),
                })),
          stream: ctx.stream,
          ...(ctx.sampling ? { sampling: ctx.sampling } : {}),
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

    const usage =
      typeof frame === 'object' && frame !== null
        ? parseProxyUsage(frame['usage'], config.contextWindow)
        : undefined;

    if (text === undefined && toolCalls.length === 0 && usage === undefined) {
      return null;
    }

    return {
      ...(text !== undefined ? { text } : {}),
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
      ...(usage !== undefined ? { usage } : {}),
    };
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
