import type { AiChatMessage, AiProvider, AiToolCall } from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { AiWireToolCallDelta, OpenAiCompatibleProviderConfig } from '../providers.types';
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

function parseOpenAiToolCallDeltas(rawToolCalls: unknown): AiWireToolCallDelta[] {
  if (!Array.isArray(rawToolCalls)) {
    return [];
  }
  const deltas: AiWireToolCallDelta[] = [];
  for (let i = 0; i < rawToolCalls.length; i += 1) {
    const tc = rawToolCalls[i] as Record<string, unknown> | undefined;
    if (!tc || typeof tc !== 'object') {
      continue;
    }
    const fn = tc['function'] as Record<string, unknown> | undefined;
    const index = typeof tc['index'] === 'number' ? tc['index'] : i;
    const id = typeof tc['id'] === 'string' && tc['id'].length > 0 ? tc['id'] : undefined;
    const name = typeof fn?.['name'] === 'string' && fn['name'].length > 0 ? fn['name'] : undefined;
    const argumentsDelta =
      typeof fn?.['arguments'] === 'string' && fn['arguments'].length > 0
        ? fn['arguments']
        : undefined;

    if (id === undefined && name === undefined && argumentsDelta === undefined) {
      continue;
    }

    deltas.push({
      index,
      ...(id !== undefined ? { id } : {}),
      ...(name !== undefined ? { name } : {}),
      ...(argumentsDelta !== undefined ? { argumentsDelta } : {}),
    });
  }
  return deltas;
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
    const toolCallDeltas = parseOpenAiToolCallDeltas(delta?.['tool_calls']);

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

    if (
      text === undefined &&
      toolCalls.length === 0 &&
      toolCallDeltas.length === 0 &&
      usage === undefined
    ) {
      return null;
    }

    return {
      ...(text !== undefined ? { text } : {}),
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
      ...(toolCallDeltas.length > 0 ? { toolCallDeltas } : {}),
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
