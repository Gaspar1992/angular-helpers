import { promptInputToText, type AiProvider, type AiToolCall } from '@angular-helpers/ai';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { HttpProxyProviderConfig } from '../providers.types';
import { parseToolArgs, resolveToolInputSchema } from '../tool-utils';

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
  buildRequest(ctx) {
    const body = ctx.config.mapRequest
      ? ctx.config.mapRequest(ctx)
      : {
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

    if (text === undefined && toolCalls.length === 0) {
      return null;
    }

    return {
      ...(text !== undefined ? { text } : {}),
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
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
