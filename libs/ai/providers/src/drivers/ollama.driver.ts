import type {
  AiAvailability,
  AiChatMessage,
  AiFinishReason,
  AiProvider,
  AiToolCall,
} from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { OllamaProviderConfig } from '../providers.types';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveToolInputSchema } from '../tool-utils';

function serializeOllamaChatMessage(msg: AiChatMessage): Record<string, unknown> {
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

function mapOllamaFinishReason(
  doneReason: unknown,
  hasToolCalls: boolean,
): AiFinishReason | undefined {
  if (typeof doneReason !== 'string' || doneReason.length === 0) {
    return undefined;
  }
  switch (doneReason) {
    case 'stop':
      return hasToolCalls ? 'tool-calls' : 'stop';
    case 'length':
      return 'length';
    default:
      return 'other';
  }
}

/**
 * Protocol driver for local Ollama native `/api/chat` NDJSON endpoints.
 */
export const ollamaWireDriver = defineAiProviderDriver<OllamaProviderConfig>({
  id: 'ollama',
  streamFormat: 'ndjson',
  supportsToolCalling: true,
  buildRequest({ config, messages, chatMessages, tools, responseConstraint, stream }) {
    const baseUrl = trimTrailingSlash(config.baseUrl ?? 'http://localhost:11434');
    const serializedMessages = chatMessages
      ? chatMessages.map(serializeOllamaChatMessage)
      : messages.map((msg) => ({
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
  },
  parseFrame(frame, config) {
    if (typeof frame === 'string') {
      return null;
    }

    const message = frame['message'] as Record<string, unknown> | undefined;
    const text = typeof message?.['content'] === 'string' ? message['content'] : undefined;
    const toolCalls = parseOllamaToolCalls(message?.['tool_calls']);
    const finishReason = mapOllamaFinishReason(frame['done_reason'], toolCalls.length > 0);

    const inputTokens =
      typeof frame['prompt_eval_count'] === 'number' ? frame['prompt_eval_count'] : undefined;
    const outputTokens = typeof frame['eval_count'] === 'number' ? frame['eval_count'] : undefined;
    const hasTokenCounts = inputTokens !== undefined || outputTokens !== undefined;
    const totalTokens = hasTokenCounts ? (inputTokens ?? 0) + (outputTokens ?? 0) : undefined;
    const windowSize = config.numCtx ?? config.contextWindow;

    const usage =
      hasTokenCounts || windowSize !== undefined
        ? {
            ...(inputTokens !== undefined ? { inputTokens } : {}),
            ...(outputTokens !== undefined ? { outputTokens } : {}),
            ...(totalTokens !== undefined && totalTokens > 0 ? { contextUsage: totalTokens } : {}),
            ...(windowSize !== undefined ? { contextWindow: windowSize } : {}),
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
