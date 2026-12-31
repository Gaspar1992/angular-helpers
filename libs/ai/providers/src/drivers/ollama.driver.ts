import type {
  AiAvailability,
  AiChatMessage,
  AiFinishReason,
  AiProvider,
} from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { AiWireContentPart, OllamaProviderConfig } from '../providers.types';
import {
  parseFunctionToolCalls,
  resolveJsonSchemaConstraint,
  serializeFunctionTools,
} from '../tool-utils';
import { buildWireChunk, mapPlainPromptMessages } from './driver-utils';

function serializeOllamaParts(content: string | readonly AiWireContentPart[]): {
  readonly content: string;
  readonly images?: readonly string[];
} {
  if (typeof content === 'string') {
    return { content };
  }
  const textChunks: string[] = [];
  const images: string[] = [];
  for (const part of content) {
    if (part.type === 'text') {
      textChunks.push(part.text);
    } else if (part.type === 'image') {
      images.push(part.data);
    } else {
      throw new Error(
        'AI provider (ollama) does not support "audio" input. Supported modalities: text, image.',
      );
    }
  }
  return {
    content: textChunks.join('\n'),
    ...(images.length > 0 ? { images } : {}),
  };
}

function serializeOllamaChatMessage(
  msg: AiChatMessage,
  normalizedChatParts?: Readonly<Record<string, readonly AiWireContentPart[]>>,
): Record<string, unknown> {
  if (msg.role === 'tool') {
    return {
      role: 'tool',
      content: msg.content,
      ...(msg.toolResult?.name ? { tool_name: msg.toolResult.name } : {}),
    };
  }
  if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
    return {
      role: 'assistant',
      content: msg.content,
      tool_calls: msg.toolCalls.map((call) => ({
        function: {
          name: call.name,
          arguments: call.args ?? {},
        },
      })),
    };
  }
  const parts = normalizedChatParts?.[msg.id];
  if (parts) {
    return {
      role: msg.role,
      ...serializeOllamaParts(parts),
    };
  }
  return {
    role: msg.role,
    content: msg.content,
  };
}

function mapOllamaFinishReason(
  doneReason: unknown,
  hasToolCalls: boolean,
): AiFinishReason | undefined {
  if (typeof doneReason !== 'string' || doneReason.length === 0) {
    return undefined;
  }
  switch (doneReason) {
    case 'stop':
      return hasToolCalls ? 'tool-calls' : 'stop';
    case 'length':
      return 'length';
    default:
      return 'other';
  }
}
/**
 * Protocol driver for local Ollama native `/api/chat` NDJSON endpoints.
 */
export const ollamaWireDriver = defineAiProviderDriver<OllamaProviderConfig>({
  id: 'ollama',
  streamFormat: 'ndjson',
  supportsToolCalling: true,
  supportedModalities: ['text', 'image'],
  buildRequest({
    config,
    messages,
    normalizedMessages,
    normalizedChatParts,
    chatMessages,
    tools,
    sampling,
    responseConstraint,
    stream,
  }) {
    const baseUrl = trimTrailingSlash(config.baseUrl ?? 'http://localhost:11434');
    const serializedMessages = chatMessages
      ? chatMessages.map((msg) => serializeOllamaChatMessage(msg, normalizedChatParts))
      : normalizedMessages
        ? normalizedMessages.map((msg) => ({
            role: msg.role,
            ...serializeOllamaParts(msg.content),
          }))
        : mapPlainPromptMessages(messages);

    const ollamaOptions: Record<string, unknown> = {};
    if (config.numCtx !== undefined) {
      ollamaOptions['num_ctx'] = config.numCtx;
    }
    if (sampling) {
      ollamaOptions['temperature'] = sampling.temperature;
      if (sampling.topP !== undefined) {
        ollamaOptions['top_p'] = sampling.topP;
      }
      if (sampling.topK !== undefined) {
        ollamaOptions['top_k'] = sampling.topK;
      }
    }

    const body: Record<string, unknown> = {
      model: config.model,
      messages: serializedMessages,
      stream,
      ...(Object.keys(ollamaOptions).length > 0 ? { options: ollamaOptions } : {}),
      ...(responseConstraint ? { format: resolveJsonSchemaConstraint(responseConstraint) } : {}),
    };

    if (tools && tools.length > 0) {
      body['tools'] = serializeFunctionTools(tools);
    }

    return {
      url: `${baseUrl}/api/chat`,
      method: 'POST',
      body,
    };
  },
  parseFrame(frame, config) {
    if (typeof frame === 'string') {
      return null;
    }

    const message = frame['message'] as Record<string, unknown> | undefined;
    const text = typeof message?.['content'] === 'string' ? message['content'] : undefined;
    const toolCalls = parseFunctionToolCalls(message?.['tool_calls']);
    const finishReason = mapOllamaFinishReason(frame['done_reason'], toolCalls.length > 0);

    const inputTokens =
      typeof frame['prompt_eval_count'] === 'number' ? frame['prompt_eval_count'] : undefined;
    const outputTokens = typeof frame['eval_count'] === 'number' ? frame['eval_count'] : undefined;
    const hasTokenCounts = inputTokens !== undefined || outputTokens !== undefined;
    const totalTokens = hasTokenCounts ? (inputTokens ?? 0) + (outputTokens ?? 0) : undefined;
    const windowSize = config.numCtx ?? config.contextWindow;

    const usage =
      hasTokenCounts || windowSize !== undefined
        ? {
            ...(inputTokens !== undefined ? { inputTokens } : {}),
            ...(outputTokens !== undefined ? { outputTokens } : {}),
            ...(totalTokens !== undefined && totalTokens > 0 ? { contextUsage: totalTokens } : {}),
            ...(windowSize !== undefined ? { contextWindow: windowSize } : {}),
          }
        : undefined;

    return buildWireChunk(text, toolCalls, usage, finishReason);
  },
  async checkAvailability(config, signal): Promise<AiAvailability> {
    if (!config.probeAvailability) {
      return 'available';
    }
    const fetchImpl = config.fetch ?? globalThis.fetch;
    if (typeof fetchImpl !== 'function') {
      return 'unavailable';
    }
    const baseUrl = trimTrailingSlash(config.baseUrl ?? 'http://localhost:11434');
    try {
      const response = await fetchImpl(`${baseUrl}/api/tags`, {
        method: 'GET',
        ...(signal ? { signal } : {}),
      });
      return response.ok ? 'available' : 'unavailable';
    } catch {
      return 'unavailable';
    }
  },
});

/**
 * Creates an `AiProvider` targeting a local Ollama instance (`/api/chat` NDJSON).
 */
export function createOllamaProvider(config: OllamaProviderConfig): AiProvider {
  return createAiProvider(ollamaWireDriver, config);
}
