import type { AiChatMessage, AiFinishReason, AiProvider } from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { wirePartsToText } from '../media-encoder';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { AiWireContentPart, OpenAiCompatibleProviderConfig } from '../providers.types';
import {
  parseFunctionToolCalls,
  resolveJsonSchemaConstraint,
  serializeFunctionTools,
} from '../tool-utils';
import { buildWireChunk, mapPlainPromptMessages } from './driver-utils';

function resolveOpenAiAudioFormat(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower === 'audio/mpeg' || lower === 'audio/mp3') {
    return 'mp3';
  }
  if (lower === 'audio/wav' || lower === 'audio/x-wav' || lower === 'audio/wave') {
    return 'wav';
  }
  const slash = lower.indexOf('/');
  return slash !== -1 && slash + 1 < lower.length ? lower.slice(slash + 1) : 'wav';
}

function serializeOpenAiContent(
  content: string | readonly AiWireContentPart[],
): string | Record<string, unknown>[] {
  if (typeof content === 'string') {
    return content;
  }
  const hasMedia = content.some((part) => part.type !== 'text');
  if (!hasMedia) {
    return wirePartsToText(content);
  }
  return content.map((part) => {
    if (part.type === 'text') {
      return { type: 'text', text: part.text };
    }
    if (part.type === 'image') {
      return {
        type: 'image_url',
        image_url: {
          url: `data:${part.mimeType};base64,${part.data}`,
        },
      };
    }
    return {
      type: 'input_audio',
      input_audio: {
        data: part.data,
        format: resolveOpenAiAudioFormat(part.mimeType),
      },
    };
  });
}

function serializeOpenAiChatMessage(
  msg: AiChatMessage,
  normalizedChatParts?: Readonly<Record<string, readonly AiWireContentPart[]>>,
): Record<string, unknown> {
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
  const parts = normalizedChatParts?.[msg.id];
  return {
    role: msg.role,
    content: parts ? serializeOpenAiContent(parts) : msg.content,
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
  supportedModalities: ['text', 'image', 'audio'],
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
    const baseUrl = trimTrailingSlash(config.baseUrl ?? 'https://api.openai.com/v1');
    const serializedMessages = chatMessages
      ? chatMessages.map((msg) => serializeOpenAiChatMessage(msg, normalizedChatParts))
      : normalizedMessages
        ? normalizedMessages.map((msg) => ({
            role: msg.role,
            content: serializeOpenAiContent(msg.content),
          }))
        : mapPlainPromptMessages(messages);

    const body: Record<string, unknown> = {
      model: config.model,
      messages: serializedMessages,
      stream,
      ...(stream ? { stream_options: { include_usage: true } } : {}),
    };

    if (sampling) {
      body['temperature'] = sampling.temperature;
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
          schema: resolveJsonSchemaConstraint(responseConstraint),
        },
      };
    }

    return {
      url: `${baseUrl}/chat/completions`,
      method: 'POST',
      headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : undefined,
      body,
    };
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
