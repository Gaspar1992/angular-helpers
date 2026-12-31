import type {
  AiAvailability,
  AiChatMessage,
  AiFinishReason,
  AiPromptContentPart,
  AiPromptMessage,
  AiProvider,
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
import { parseFunctionToolCalls, serializeFunctionTools } from '../tool-utils';
import { buildWireChunk, mapPlainPromptMessages } from './driver-utils';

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
    body['tools'] = serializeFunctionTools(tools);
  }

  return {
    url: `${baseUrl}/api/chat`,
    method: 'POST',
    body,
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
  buildRequest({ config, messages, chatMessages, tools, responseConstraint, stream }) {
    const hasMedia = chatMessages
      ? chatMessages.some((msg) => hasMultimodalParts(msg.parts))
      : messages.some((msg) => hasMultimodalParts(msg.content));

    if (!hasMedia) {
      const serializedMessages = chatMessages
        ? chatMessages.map(serializeOllamaChatMessageSync)
        : mapPlainPromptMessages(messages);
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
