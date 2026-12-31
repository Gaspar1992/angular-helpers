import type {
  AiAvailability,
  AiChatMessage,
  AiPromptContentPart,
  AiPromptMessage,
  AiProvider,
  AiToolCall,
  AnyAiToolDescriptor,
} from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { encodeImageValue, hasMultimodalParts } from '../media-encoder';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import {
  AiUnsupportedModalityError,
  type AiWireRequest,
  type OllamaProviderConfig,
} from '../providers.types';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveToolInputSchema } from '../tool-utils';

async function serializeOllamaMultimodalMessage(
  role: string,
  parts: readonly AiPromptContentPart[],
): Promise<Record<string, unknown>> {
  const textParts: string[] = [];
  const images: string[] = [];

  for (const part of parts) {
    if (part.type === 'text') {
      textParts.push(part.value);
    } else if (part.type === 'image') {
      const encoded = await encodeImageValue(part.value);
      images.push(encoded.data);
    } else {
      throw new AiUnsupportedModalityError('ollama', 'audio');
    }
  }

  return {
    role,
    content: textParts.join('\n'),
    ...(images.length > 0 ? { images } : {}),
  };
}

function serializeOllamaChatMessageSync(msg: AiChatMessage): Record<string, unknown> {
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
  return {
    role: msg.role,
    content: msg.content,
  };
}

async function serializeOllamaChatMessageAsync(
  msg: AiChatMessage,
): Promise<Record<string, unknown>> {
  if (
    msg.role === 'tool' ||
    (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0)
  ) {
    return serializeOllamaChatMessageSync(msg);
  }
  if (hasMultimodalParts(msg.parts)) {
    return serializeOllamaMultimodalMessage(msg.role, msg.parts);
  }
  return serializeOllamaChatMessageSync(msg);
}

async function serializeOllamaPromptMessageAsync(
  msg: AiPromptMessage,
): Promise<Record<string, unknown>> {
  if (hasMultimodalParts(msg.content)) {
    return serializeOllamaMultimodalMessage(msg.role, msg.content);
  }
  return {
    role: msg.role,
    content: promptInputToText(msg),
  };
}

function buildOllamaRequestPayload(
  config: OllamaProviderConfig,
  serializedMessages: Record<string, unknown>[],
  tools: readonly AnyAiToolDescriptor[] | undefined,
  responseConstraint: object | undefined,
  stream: boolean,
): AiWireRequest {
  const baseUrl = trimTrailingSlash(config.baseUrl ?? 'http://localhost:11434');
  const body: Record<string, unknown> = {
    model: config.model,
    messages: serializedMessages,
    stream,
    ...(config.numCtx !== undefined ? { options: { num_ctx: config.numCtx } } : {}),
    ...(responseConstraint ? { format: responseConstraint } : {}),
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
  buildRequest({ config, messages, chatMessages, tools, responseConstraint, stream }) {
    const hasMedia = chatMessages
      ? chatMessages.some((msg) => hasMultimodalParts(msg.parts))
      : messages.some((msg) => hasMultimodalParts(msg.content));

    if (!hasMedia) {
      const serializedMessages = chatMessages
        ? chatMessages.map(serializeOllamaChatMessageSync)
        : messages.map((msg) => ({
            role: msg.role,
            content: promptInputToText(msg),
          }));
      return buildOllamaRequestPayload(
        config,
        serializedMessages,
        tools,
        responseConstraint,
        stream,
      );
    }

    return (async (): Promise<AiWireRequest> => {
      const serializedMessages = chatMessages
        ? await Promise.all(chatMessages.map(serializeOllamaChatMessageAsync))
        : await Promise.all(messages.map(serializeOllamaPromptMessageAsync));
      return buildOllamaRequestPayload(
        config,
        serializedMessages,
        tools,
        responseConstraint,
        stream,
      );
    })();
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
