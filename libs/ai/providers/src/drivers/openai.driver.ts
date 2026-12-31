import type {
  AiChatMessage,
  AiFinishReason,
  AiPromptContentPart,
  AiPromptMessage,
  AiProvider,
  AiSessionOptions,
  AnyAiToolDescriptor,
} from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import {
  encodeAudioPart,
  encodeImagePart,
  hasMediaParts,
  messagesHaveMediaParts,
} from '../media-encoding';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { AiWireRequest, OpenAiCompatibleProviderConfig } from '../providers.types';
import { resolveAiSampling } from '../sampling';
import { promptInputToText } from '../session-history';
import { parseFunctionToolCalls, serializeFunctionTools } from '../tool-utils';
import { buildWireChunk, mapPlainPromptMessages } from './driver-utils';

function resolveOpenAiAudioFormat(mimeType: string): string {
  const normalized = mimeType.toLowerCase().split(';')[0].trim();
  if (normalized === 'audio/mpeg' || normalized === 'audio/mp3') {
    return 'mp3';
  }
  if (normalized === 'audio/wav' || normalized === 'audio/x-wav' || normalized === 'audio/wave') {
    return 'wav';
  }
  if (normalized.startsWith('audio/')) {
    return normalized.slice('audio/'.length) || 'wav';
  }
  return 'wav';
}

async function serializeOpenAiParts(
  parts: readonly AiPromptContentPart[],
): Promise<Record<string, unknown>[]> {
  const blocks: Record<string, unknown>[] = [];
  for (const part of parts) {
    if (part.type === 'text') {
      blocks.push({ type: 'text', text: part.value });
    } else if (part.type === 'image') {
      const encoded = await encodeImagePart(part, 'openai-compatible');
      blocks.push({
        type: 'image_url',
        image_url: {
          url: `data:${encoded.mimeType};base64,${encoded.base64}`,
        },
      });
    } else {
      const encoded = await encodeAudioPart(part, 'openai-compatible');
      blocks.push({
        type: 'input_audio',
        input_audio: {
          data: encoded.base64,
          format: resolveOpenAiAudioFormat(encoded.mimeType),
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
  if (msg.role !== 'tool' && hasMediaParts(msg.parts)) {
    return {
      role: msg.role,
      content: await serializeOpenAiParts(msg.parts!),
    };
  }
  return serializeOpenAiChatMessageSync(msg);
}

async function serializeOpenAiPromptMessageAsync(
  msg: AiPromptMessage,
): Promise<Record<string, unknown>> {
  if (Array.isArray(msg.content) && hasMediaParts(msg.content)) {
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

function assembleOpenAiRequest(
  config: OpenAiCompatibleProviderConfig,
  serializedMessages: Record<string, unknown>[],
  options: AiSessionOptions,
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

  const sampling = resolveAiSampling(options.samplingMode);
  if (sampling) {
    if (sampling.temperature !== undefined) {
      body['temperature'] = Math.min(2, Math.max(0, sampling.temperature));
    }
    if (sampling.topP !== undefined) {
      body['top_p'] = sampling.topP;
    }
  }

  if (tools && tools.length > 0) {
    body['tools'] = serializeFunctionTools(tools);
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

function mapOpenAiFinishReason(raw: unknown): AiFinishReason | undefined {
  if (typeof raw !== 'string' || raw.length === 0) {
    return undefined;
  }
  switch (raw) {
    case 'stop':
      return 'stop';
    case 'length':
      return 'length';
    case 'content_filter':
      return 'content-filter';
    case 'tool_calls':
    case 'function_call':
      return 'tool-calls';
    default:
      return 'other';
  }
}
/**
 * Protocol driver for OpenAI-compatible `/v1/chat/completions` SSE endpoints
 * (OpenAI, OpenRouter, Groq, LM Studio, vLLM, Mistral, Azure OpenAI, Ollama `/v1`).
 */
export const openAiWireDriver = defineAiProviderDriver<OpenAiCompatibleProviderConfig>({
  id: 'openai-compatible',
  streamFormat: 'sse',
  supportsToolCalling: true,
  buildRequest({ config, messages, chatMessages, tools, options, responseConstraint, stream }) {
    if (!messagesHaveMediaParts(messages, chatMessages)) {
      const serializedMessages = chatMessages
        ? chatMessages.map(serializeOpenAiChatMessageSync)
        : mapPlainPromptMessages(messages);
      return assembleOpenAiRequest(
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
        ? await Promise.all(chatMessages.map(serializeOpenAiChatMessageAsync))
        : await Promise.all(messages.map(serializeOpenAiPromptMessageAsync));
      return assembleOpenAiRequest(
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

    const toolCalls = parseFunctionToolCalls(message?.['tool_calls']);
    const finishReason = mapOpenAiFinishReason(firstChoice?.['finish_reason']);

    const usageRaw = frame['usage'] as Record<string, unknown> | undefined;
    const inputTokens =
      typeof usageRaw?.['prompt_tokens'] === 'number' ? usageRaw['prompt_tokens'] : undefined;
    const outputTokens =
      typeof usageRaw?.['completion_tokens'] === 'number'
        ? usageRaw['completion_tokens']
        : undefined;
    const totalTokens =
      typeof usageRaw?.['total_tokens'] === 'number'
        ? usageRaw['total_tokens']
        : inputTokens !== undefined || outputTokens !== undefined
          ? (inputTokens ?? 0) + (outputTokens ?? 0)
          : undefined;

    const usage =
      inputTokens !== undefined || outputTokens !== undefined || totalTokens !== undefined
        ? {
            ...(inputTokens !== undefined ? { inputTokens } : {}),
            ...(outputTokens !== undefined ? { outputTokens } : {}),
            ...(totalTokens !== undefined ? { contextUsage: totalTokens } : {}),
            ...(config.contextWindow !== undefined ? { contextWindow: config.contextWindow } : {}),
          }
        : undefined;

    return buildWireChunk(text, toolCalls, usage, finishReason);
  },
});

/**
 * Creates an `AiProvider` targeting any OpenAI-compatible `/v1/chat/completions` endpoint
 * (OpenAI, OpenRouter, Groq, LM Studio, vLLM, Mistral, Azure OpenAI, or Ollama `/v1`).
 */
export function createOpenAiCompatibleProvider(config: OpenAiCompatibleProviderConfig): AiProvider {
  return createAiProvider(openAiWireDriver, config);
}
