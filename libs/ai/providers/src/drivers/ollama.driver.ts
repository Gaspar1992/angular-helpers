import type {
  AiAvailability,
  AiChatMessage,
  AiCitation,
  AiFinishReason,
  AiPromptContentPart,
  AiPromptMessage,
  AiProvider,
  AiSessionOptions,
  AnyAiToolDescriptor,
} from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { encodeImagePart, hasMediaParts, messagesHaveMediaParts } from '../media-encoding';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import {
  AiProviderUnsupportedModalityError,
  type AiWireContentPart,
  type AiWireRequest,
  type AiWireSampling,
  type OllamaProviderConfig,
} from '../providers.types';
import { resolveAiSampling } from '../sampling';
import { promptInputToText } from '../session-history';
import {
  parseFunctionToolCalls,
  resolveJsonSchemaConstraint,
  serializeFunctionTools,
} from '../tool-utils';
import { buildWireChunk, mapPlainPromptMessages, normalizeCitationList } from './driver-utils';

function serializeOllamaWireParts(content: string | readonly AiWireContentPart[]): {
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
      throw new AiProviderUnsupportedModalityError('ollama', 'audio');
    }
  }
  return {
    content: textChunks.join('\n'),
    ...(images.length > 0 ? { images } : {}),
  };
}

async function serializeOllamaParts(
  parts: readonly AiPromptContentPart[],
): Promise<{ content: string; images: string[] }> {
  const textParts: string[] = [];
  const images: string[] = [];

  for (const part of parts) {
    if (part.type === 'audio') {
      throw new AiProviderUnsupportedModalityError('ollama', 'audio');
    }
    if (part.type === 'text') {
      textParts.push(part.value);
    } else {
      const encoded = await encodeImagePart(part, 'ollama');
      images.push(encoded.base64);
    }
  }

  return { content: textParts.join('\n'), images };
}

function serializeOllamaChatMessageSync(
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
      ...serializeOllamaWireParts(parts),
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
  if (msg.role !== 'tool' && hasMediaParts(msg.parts)) {
    const { content, images } = await serializeOllamaParts(msg.parts!);
    return {
      ...serializeOllamaChatMessageSync(msg),
      content,
      ...(images.length > 0 ? { images } : {}),
    };
  }
  return serializeOllamaChatMessageSync(msg);
}

async function serializeOllamaPromptMessageAsync(
  msg: AiPromptMessage,
): Promise<Record<string, unknown>> {
  if (Array.isArray(msg.content) && hasMediaParts(msg.content)) {
    const { content, images } = await serializeOllamaParts(msg.content);
    return {
      role: msg.role,
      content,
      ...(images.length > 0 ? { images } : {}),
    };
  }
  return {
    role: msg.role,
    content: promptInputToText(msg),
  };
}

function assembleOllamaRequest(
  config: OllamaProviderConfig,
  serializedMessages: Record<string, unknown>[],
  options: AiSessionOptions,
  samplingOverride: AiWireSampling | undefined,
  tools: readonly AnyAiToolDescriptor[] | undefined,
  responseConstraint: object | undefined,
  stream: boolean,
): AiWireRequest {
  const baseUrl = trimTrailingSlash(config.baseUrl ?? 'http://localhost:11434');

  const ollamaOptions: Record<string, unknown> = {};
  if (config.numCtx !== undefined) {
    ollamaOptions['num_ctx'] = config.numCtx;
  }

  const sampling = samplingOverride ?? resolveAiSampling(options.samplingMode);
  if (sampling) {
    if (sampling.temperature !== undefined) {
      ollamaOptions['temperature'] = sampling.temperature;
    }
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
    options,
    sampling,
    responseConstraint,
    stream,
  }) {
    if (chatMessages && normalizedChatParts !== undefined) {
      const serializedMessages = chatMessages.map((msg) =>
        serializeOllamaChatMessageSync(msg, normalizedChatParts),
      );
      return assembleOllamaRequest(
        config,
        serializedMessages,
        options,
        sampling,
        tools,
        responseConstraint,
        stream,
      );
    }

    if (!chatMessages && normalizedMessages) {
      const serializedMessages = normalizedMessages.map((msg) => ({
        role: msg.role,
        ...serializeOllamaWireParts(msg.content),
      }));
      return assembleOllamaRequest(
        config,
        serializedMessages,
        options,
        sampling,
        tools,
        responseConstraint,
        stream,
      );
    }

    if (!messagesHaveMediaParts(messages, chatMessages)) {
      const serializedMessages = chatMessages
        ? chatMessages.map((msg) => serializeOllamaChatMessageSync(msg))
        : mapPlainPromptMessages(messages);
      return assembleOllamaRequest(
        config,
        serializedMessages,
        options,
        sampling,
        tools,
        responseConstraint,
        stream,
      );
    }

    return (async () => {
      const serializedMessages = chatMessages
        ? await Promise.all(chatMessages.map(serializeOllamaChatMessageAsync))
        : await Promise.all(messages.map(serializeOllamaPromptMessageAsync));
      return assembleOllamaRequest(
        config,
        serializedMessages,
        options,
        sampling,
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
    const reasoning =
      typeof message?.['thinking'] === 'string' && message['thinking'].length > 0
        ? message['thinking']
        : undefined;
    const citations: AiCitation[] = [
      ...normalizeCitationList(message?.['citations']),
      ...normalizeCitationList(frame['citations']),
    ];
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

    return buildWireChunk(text, toolCalls, usage, finishReason, [], reasoning, citations);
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
