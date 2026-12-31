import type {
  AiAvailability,
  AiChatMessage,
  AiPromptContentPart,
  AiPromptMessage,
  AiProvider,
  AiSessionOptions,
  AiToolCall,
  AnyAiToolDescriptor,
} from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { encodeImagePart, hasMediaParts, messagesHaveMediaParts } from '../media-encoding';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import {
  AiProviderUnsupportedModalityError,
  type AiWireRequest,
  type OllamaProviderConfig,
} from '../providers.types';
import { resolveAiSampling } from '../sampling';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveToolInputSchema } from '../tool-utils';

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
  tools: readonly AnyAiToolDescriptor[] | undefined,
  responseConstraint: object | undefined,
  stream: boolean,
): AiWireRequest {
  const baseUrl = trimTrailingSlash(config.baseUrl ?? 'http://localhost:11434');

  const ollamaOptions: Record<string, unknown> = {};
  if (config.numCtx !== undefined) {
    ollamaOptions['num_ctx'] = config.numCtx;
  }

  const sampling = resolveAiSampling(options.samplingMode);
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
  buildRequest({ config, messages, chatMessages, tools, options, responseConstraint, stream }) {
    if (!messagesHaveMediaParts(messages, chatMessages)) {
      const serializedMessages = chatMessages
        ? chatMessages.map(serializeOllamaChatMessageSync)
        : messages.map((msg) => ({
            role: msg.role,
            content: promptInputToText(msg),
          }));
      return assembleOllamaRequest(
        config,
        serializedMessages,
        options,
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
