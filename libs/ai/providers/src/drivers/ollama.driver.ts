import { promptInputToText, type AiAvailability, type AiProvider } from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { OllamaProviderConfig } from '../providers.types';

/**
 * Protocol driver for local Ollama native `/api/chat` NDJSON endpoints.
 */
export const ollamaWireDriver = defineAiProviderDriver<OllamaProviderConfig>({
  id: 'ollama',
  streamFormat: 'ndjson',
  buildRequest({ config, messages, responseConstraint, stream }) {
    const baseUrl = trimTrailingSlash(config.baseUrl ?? 'http://localhost:11434');
    const serializedMessages = messages.map((msg) => ({
      role: msg.role,
      content: promptInputToText(msg),
    }));

    const body: Record<string, unknown> = {
      model: config.model,
      messages: serializedMessages,
      stream,
      ...(config.numCtx !== undefined ? { options: { num_ctx: config.numCtx } } : {}),
      ...(responseConstraint ? { format: responseConstraint } : {}),
    };

    return {
      url: `${baseUrl}/api/chat`,
      method: 'POST',
      body,
    };
  },
  parseFrame(frame, config) {
    if (typeof frame === 'string') {
      return null;
    }

    const message = frame['message'] as Record<string, unknown> | undefined;
    const text = typeof message?.['content'] === 'string' ? message['content'] : undefined;
    const done = frame['done'] === true;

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

    if (text === undefined && usage === undefined && !done) {
      return null;
    }

    return {
      ...(text !== undefined ? { text } : {}),
      ...(usage ? { usage } : {}),
      ...(done ? { done: true } : {}),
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
