import { promptInputToText, type AiProvider } from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { AnthropicProviderConfig } from '../providers.types';

/**
 * Protocol driver for Anthropic Messages native SSE API (`/v1/messages`).
 */
export const anthropicWireDriver = defineAiProviderDriver<AnthropicProviderConfig>({
  id: 'anthropic',
  streamFormat: 'sse',
  buildRequest({ config, messages, stream }) {
    const baseUrl = trimTrailingSlash(config.baseUrl ?? 'https://api.anthropic.com/v1');

    const systemChunks: string[] = [];
    const serializedMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [];

    for (const msg of messages) {
      const text = promptInputToText(msg);
      if (msg.role === 'system') {
        systemChunks.push(text);
      } else {
        serializedMessages.push({
          role: msg.role === 'assistant' ? 'assistant' : 'user',
          content: text,
        });
      }
    }

    const body: Record<string, unknown> = {
      model: config.model,
      max_tokens: config.maxTokens ?? 4096,
      messages: serializedMessages,
      stream,
      ...(systemChunks.length > 0 ? { system: systemChunks.join('\n\n') } : {}),
    };

    return {
      url: `${baseUrl}/messages`,
      method: 'POST',
      headers: {
        'anthropic-version': config.anthropicVersion ?? '2023-06-01',
        ...(config.apiKey ? { 'x-api-key': config.apiKey } : {}),
      },
      body,
    };
  },
  parseFrame(frame, config) {
    if (typeof frame === 'string') {
      return null;
    }

    let text: string | undefined;
    const type = frame['type'];

    if (type === 'content_block_delta') {
      const delta = frame['delta'] as Record<string, unknown> | undefined;
      if (typeof delta?.['text'] === 'string') {
        text = delta['text'];
      }
    } else if (Array.isArray(frame['content'])) {
      const combined = frame['content']
        .map((block) => {
          const b = block as Record<string, unknown> | undefined;
          return typeof b?.['text'] === 'string' ? b['text'] : '';
        })
        .join('');
      if (combined.length > 0) {
        text = combined;
      }
    }

    const messageObj = frame['message'] as Record<string, unknown> | undefined;
    const usageRaw = (frame['usage'] ?? messageObj?.['usage']) as
      | Record<string, unknown>
      | undefined;
    const inputTokens =
      typeof usageRaw?.['input_tokens'] === 'number' ? usageRaw['input_tokens'] : undefined;
    const outputTokens =
      typeof usageRaw?.['output_tokens'] === 'number' ? usageRaw['output_tokens'] : undefined;

    const usage =
      inputTokens !== undefined || outputTokens !== undefined
        ? {
            ...(inputTokens !== undefined ? { inputTokens } : {}),
            ...(outputTokens !== undefined ? { outputTokens } : {}),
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
 * Creates an `AiProvider` targeting Anthropic's Messages API (`/v1/messages`).
 */
export function createAnthropicProvider(config: AnthropicProviderConfig): AiProvider {
  return createAiProvider(anthropicWireDriver, config);
}
