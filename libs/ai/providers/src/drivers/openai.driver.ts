import type {
  AiChatMessage,
  AiPromptContentPart,
  AiPromptMessage,
  AiProvider,
  AiToolCall,
  AnyAiToolDescriptor,
} from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import {
  encodeAudioValue,
  encodeImageValue,
  hasMultimodalParts,
  mimeTypeToOpenAiAudioFormat,
} from '../media-encoder';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { AiWireRequest, OpenAiCompatibleProviderConfig } from '../providers.types';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveToolInputSchema } from '../tool-utils';

async function serializeOpenAiParts(
  parts: readonly AiPromptContentPart[],
): Promise<Record<string, unknown>[]> {
  const blocks: Record<string, unknown>[] = [];
  for (const part of parts) {
    if (part.type === 'text') {
      blocks.push({ type: 'text', text: part.value });
    } else if (part.type === 'image') {
      const encoded = await encodeImageValue(part.value);
      blocks.push({
        type: 'image_url',
        image_url: { url: `data:${encoded.mimeType};base64,${encoded.data}` },
      });
    } else {
      const encoded = await encodeAudioValue(part.value);
      blocks.push({
        type: 'input_audio',
        input_audio: {
          data: encoded.data,
          format: mimeTypeToOpenAiAudioFormat(encoded.mimeType),
        },
      });
    }
  }
  return blocks;
}

function serializeOpenAiChatMessageSync(msg: AiChatMessage): Record<string, unknown> {
  if (msg.role === 'tool') {
    return {
      role: 'tool',
      tool_call_id: msg.toolResult?.toolCallId ?? msg.id,
      content: msg.content,
    };
  }
  if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
    return {
      role: 'assistant',
      content: msg.content.length > 0 ? msg.content : null,
      tool_calls: msg.toolCalls.map((call) => ({
        id: call.id,
        type: 'function',
        function: {
          name: call.name,
          arguments: JSON.stringify(call.args ?? {}),
        },
      })),
    };
  }
  return {
    role: msg.role,
    content: msg.content,
  };
}

async function serializeOpenAiChatMessageAsync(
  msg: AiChatMessage,
): Promise<Record<string, unknown>> {
  if (
    msg.role === 'tool' ||
    (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0)
  ) {
    return serializeOpenAiChatMessageSync(msg);
  }
  if (hasMultimodalParts(msg.parts)) {
    return {
      role: msg.role,
      content: await serializeOpenAiParts(msg.parts),
    };
  }
  return serializeOpenAiChatMessageSync(msg);
}

async function serializeOpenAiPromptMessageAsync(
  msg: AiPromptMessage,
): Promise<Record<string, unknown>> {
  if (hasMultimodalParts(msg.content)) {
    return {
      role: msg.role,
      content: await serializeOpenAiParts(msg.content),
    };
  }
  return {
    role: msg.role,
    content: promptInputToText(msg),
  };
}

function parseOpenAiToolCalls(rawToolCalls: unknown): AiToolCall[] {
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

function buildOpenAiRequestPayload(
  config: OpenAiCompatibleProviderConfig,
  serializedMessages: Record<string, unknown>[],
  tools: readonly AnyAiToolDescriptor[] | undefined,
  responseConstraint: object | undefined,
  stream: boolean,
): AiWireRequest {
  const baseUrl = trimTrailingSlash(config.baseUrl ?? 'https://api.openai.com/v1');
  const body: Record<string, unknown> = {
    model: config.model,
    messages: serializedMessages,
    stream,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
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

  if (responseConstraint) {
    body['response_format'] = {
      type: 'json_schema',
      json_schema: {
        name: 'response',
        schema: responseConstraint,
      },
    };
  }

  return {
    url: `${baseUrl}/chat/completions`,
    method: 'POST',
    headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : undefined,
    body,
  };
}

/**
 * Protocol driver for OpenAI-compatible `/v1/chat/completions` SSE endpoints
 * (OpenAI, OpenRouter, Groq, LM Studio, vLLM, Mistral, Azure OpenAI, Ollama `/v1`).
 */
export const openAiWireDriver = defineAiProviderDriver<OpenAiCompatibleProviderConfig>({
  id: 'openai-compatible',
  streamFormat: 'sse',
  supportsToolCalling: true,
  buildRequest({ config, messages, chatMessages, tools, responseConstraint, stream }) {
    const hasMedia = chatMessages
      ? chatMessages.some((msg) => hasMultimodalParts(msg.parts))
      : messages.some((msg) => hasMultimodalParts(msg.content));

    if (!hasMedia) {
      const serializedMessages = chatMessages
        ? chatMessages.map(serializeOpenAiChatMessageSync)
        : messages.map((msg) => ({
            role: msg.role,
            content: promptInputToText(msg),
          }));
      return buildOpenAiRequestPayload(
        config,
        serializedMessages,
        tools,
        responseConstraint,
        stream,
      );
    }

    return (async (): Promise<AiWireRequest> => {
      const serializedMessages = chatMessages
        ? await Promise.all(chatMessages.map(serializeOpenAiChatMessageAsync))
        : await Promise.all(messages.map(serializeOpenAiPromptMessageAsync));
      return buildOpenAiRequestPayload(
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

    const choices = Array.isArray(frame['choices']) ? frame['choices'] : [];
    const firstChoice = choices[0] as Record<string, unknown> | undefined;
    const delta = firstChoice?.['delta'] as Record<string, unknown> | undefined;
    const message = firstChoice?.['message'] as Record<string, unknown> | undefined;
    const text =
      typeof delta?.['content'] === 'string'
        ? delta['content']
        : typeof message?.['content'] === 'string'
          ? message['content']
          : undefined;

    const toolCalls = parseOpenAiToolCalls(message?.['tool_calls']);

    const usageRaw = frame['usage'] as Record<string, unknown> | undefined;
    const totalTokens =
      typeof usageRaw?.['total_tokens'] === 'number' ? usageRaw['total_tokens'] : undefined;

    const usage =
      totalTokens !== undefined
        ? {
            contextUsage: totalTokens,
            ...(config.contextWindow !== undefined ? { contextWindow: config.contextWindow } : {}),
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
});

/**
 * Creates an `AiProvider` targeting any OpenAI-compatible `/v1/chat/completions` endpoint
 * (OpenAI, OpenRouter, Groq, LM Studio, vLLM, Mistral, Azure OpenAI, or Ollama `/v1`).
 */
export function createOpenAiCompatibleProvider(config: OpenAiCompatibleProviderConfig): AiProvider {
  return createAiProvider(openAiWireDriver, config);
}
