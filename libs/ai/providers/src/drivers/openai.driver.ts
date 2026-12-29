import { promptInputToText, type AiProvider } from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { OpenAiCompatibleProviderConfig } from '../providers.types';

/**
 * Protocol driver for OpenAI-compatible `/v1/chat/completions` SSE endpoints
 * (OpenAI, OpenRouter, Groq, LM Studio, vLLM, Mistral, Azure OpenAI, Ollama `/v1`).
 */
export const openAiWireDriver = defineAiProviderDriver<OpenAiCompatibleProviderConfig>({
  id: 'openai-compatible',
  streamFormat: 'sse',
  buildRequest({ config, messages, responseConstraint, stream }) {
    const baseUrl = trimTrailingSlash(config.baseUrl ?? 'https://api.openai.com/v1');
    const serializedMessages = messages.map((msg) => ({
      role: msg.role,
      content: promptInputToText(msg),
    }));

    const body: Record<string, unknown> = {
      model: config.model,
      messages: serializedMessages,
      stream,
      ...(stream ? { stream_options: { include_usage: true } } : {}),
    };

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

    if (text === undefined && usage === undefined) {
      return null;
    }

    return {
      ...(text !== undefined ? { text } : {}),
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
