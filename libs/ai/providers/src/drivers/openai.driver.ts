import type { AiChatMessage, AiProvider, AiToolCall } from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { wirePartsToText } from '../media-encoder';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { AiWireContentPart, OpenAiCompatibleProviderConfig } from '../providers.types';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveJsonSchemaConstraint, resolveToolInputSchema } from '../tool-utils';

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
        : messages.map((msg) => ({
            role: msg.role,
            content: promptInputToText(msg),
          }));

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
