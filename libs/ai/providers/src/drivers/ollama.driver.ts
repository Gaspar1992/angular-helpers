import type { AiAvailability, AiChatMessage, AiProvider, AiToolCall } from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { AiWireContentPart, OllamaProviderConfig } from '../providers.types';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveJsonSchemaConstraint, resolveToolInputSchema } from '../tool-utils';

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

function parseOllamaToolCalls(rawToolCalls: unknown): AiToolCall[] {
  if (!Array.isArray(rawToolCalls)) {
    return [];
  }
  const calls: AiToolCall[] = [];
  for (const entry of rawToolCalls) {
    const tc = entry as Record<string, unknown> | undefined;
    const fn = tc?.['function'] as Record<string, unknown> | undefined;
    const name = typeof fn?.['name'] === 'string' ? fn['name'] : undefined;
    if (!name) {
      continue;
    }
    calls.push({
      id: typeof tc?.['id'] === 'string' ? tc['id'] : '',
      name,
      args: parseToolArgs(fn?.['arguments']),
    });
  }
  return calls;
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
        : messages.map((msg) => ({
            role: msg.role,
            content: promptInputToText(msg),
          }));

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
      body['tools'] = tools.map((tool) => ({
        type: 'function',
        function: {
          name: tool.name,
          description: tool.description,
          parameters: resolveToolInputSchema(tool),
        },
      }));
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
    const toolCalls = parseOllamaToolCalls(message?.['tool_calls']);

    const promptEvalCount =
      typeof frame['prompt_eval_count'] === 'number' ? frame['prompt_eval_count'] : 0;
    const evalCount = typeof frame['eval_count'] === 'number' ? frame['eval_count'] : 0;
    const totalTokens = promptEvalCount + evalCount;
    const windowSize = config.numCtx ?? config.contextWindow;

    const usage =
      totalTokens > 0 || windowSize !== undefined
        ? {
            ...(totalTokens > 0 ? { contextUsage: totalTokens } : {}),
            ...(windowSize !== undefined ? { contextWindow: windowSize } : {}),
          }
        : undefined;

    if (text === undefined && toolCalls.length === 0 && usage === undefined) {
      return null;
    }

    return {
      ...(text !== undefined ? { text } : {}),
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
      ...(usage ? { usage } : {}),
    };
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
