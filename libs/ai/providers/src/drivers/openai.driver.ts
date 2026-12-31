import type { AiChatMessage, AiFinishReason, AiProvider, AiToolCall } from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { OpenAiCompatibleProviderConfig } from '../providers.types';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveToolInputSchema } from '../tool-utils';

function serializeOpenAiChatMessage(msg: AiChatMessage): Record<string, unknown> {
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
  buildRequest({ config, messages, chatMessages, tools, responseConstraint, stream }) {
    const baseUrl = trimTrailingSlash(config.baseUrl ?? 'https://api.openai.com/v1');
    const serializedMessages = chatMessages
      ? chatMessages.map(serializeOpenAiChatMessage)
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

    if (
      text === undefined &&
      toolCalls.length === 0 &&
      usage === undefined &&
      finishReason === undefined
    ) {
      return null;
    }

    return {
      ...(text !== undefined ? { text } : {}),
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
      ...(usage ? { usage } : {}),
      ...(finishReason !== undefined ? { finishReason } : {}),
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
