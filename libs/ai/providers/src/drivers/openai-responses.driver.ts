import type { AiChatMessage, AiProvider, AiToolCall } from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { AiWireUsage, OpenAiResponsesProviderConfig } from '../providers.types';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveJsonSchemaConstraint, resolveToolInputSchema } from '../tool-utils';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function serializeResponsesChatMessages(
  chatMessages: readonly AiChatMessage[],
  instructionParts: string[],
): Record<string, unknown>[] {
  const input: Record<string, unknown>[] = [];

  for (const msg of chatMessages) {
    if (msg.role === 'system') {
      if (msg.content.trim().length > 0) {
        instructionParts.push(msg.content);
      }
      continue;
    }

    if (msg.role === 'tool') {
      input.push({
        type: 'function_call_output',
        call_id: msg.toolResult?.toolCallId ?? msg.id,
        output: msg.content,
      });
      continue;
    }

    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      if (msg.content.length > 0) {
        input.push({
          role: 'assistant',
          content: msg.content,
        });
      }
      for (const call of msg.toolCalls) {
        input.push({
          type: 'function_call',
          call_id: call.id,
          name: call.name,
          arguments: JSON.stringify(call.args ?? {}),
        });
      }
      continue;
    }

    input.push({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: msg.content,
    });
  }

  return input;
}

function parseResponsesUsage(
  rawUsage: unknown,
  contextWindow: number | undefined,
): AiWireUsage | undefined {
  if (!isPlainRecord(rawUsage)) {
    return undefined;
  }

  const inputTokens =
    typeof rawUsage['input_tokens'] === 'number' ? rawUsage['input_tokens'] : undefined;
  const outputTokens =
    typeof rawUsage['output_tokens'] === 'number' ? rawUsage['output_tokens'] : undefined;
  const totalTokens =
    typeof rawUsage['total_tokens'] === 'number' ? rawUsage['total_tokens'] : undefined;

  if (inputTokens === undefined && outputTokens === undefined && totalTokens === undefined) {
    return undefined;
  }

  return {
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(totalTokens !== undefined ? { contextUsage: totalTokens } : {}),
    ...(contextWindow !== undefined ? { contextWindow } : {}),
  };
}

function parseFunctionCallItem(item: unknown): AiToolCall | null {
  if (!isPlainRecord(item) || item['type'] !== 'function_call') {
    return null;
  }
  const name = typeof item['name'] === 'string' ? item['name'] : undefined;
  if (!name) {
    return null;
  }
  const id =
    typeof item['call_id'] === 'string' && item['call_id'].length > 0
      ? item['call_id']
      : typeof item['id'] === 'string'
        ? item['id']
        : '';
  return {
    id,
    name,
    args: parseToolArgs(item['arguments']),
  };
}

/**
 * Protocol driver for the OpenAI Responses API (`/v1/responses`) supporting
 * event-typed SSE streaming (`response.output_text.delta`, `response.output_item.done`,
 * `response.completed`) and non-streaming JSON `output` responses.
 */
export const openAiResponsesWireDriver = defineAiProviderDriver<OpenAiResponsesProviderConfig>({
  id: 'openai-responses',
  streamFormat: 'sse-events',
  supportsToolCalling: true,
  buildRequest({ config, messages, chatMessages, tools, responseConstraint, stream }) {
    const baseUrl = trimTrailingSlash(config.baseUrl ?? 'https://api.openai.com/v1');
    const instructionParts: string[] = [];

    if (typeof config.instructions === 'string' && config.instructions.trim().length > 0) {
      instructionParts.push(config.instructions);
    }

    let input: Record<string, unknown>[];
    if (chatMessages) {
      input = serializeResponsesChatMessages(chatMessages, instructionParts);
    } else {
      input = [];
      for (const msg of messages) {
        const text = promptInputToText(msg);
        if (msg.role === 'system') {
          if (text.trim().length > 0) {
            instructionParts.push(text);
          }
        } else {
          input.push({
            role: msg.role === 'assistant' ? 'assistant' : 'user',
            content: text,
          });
        }
      }
    }

    const previousResponseId =
      typeof config.previousResponseId === 'function'
        ? config.previousResponseId()
        : config.previousResponseId;

    const body: Record<string, unknown> = {
      model: config.model,
      input,
      stream,
      ...(instructionParts.length > 0 ? { instructions: instructionParts.join('\n\n') } : {}),
      ...(typeof previousResponseId === 'string' && previousResponseId.trim().length > 0
        ? { previous_response_id: previousResponseId }
        : {}),
      ...(typeof config.store === 'boolean' ? { store: config.store } : {}),
      ...(typeof config.maxOutputTokens === 'number'
        ? { max_output_tokens: config.maxOutputTokens }
        : {}),
    };

    if (tools && tools.length > 0) {
      body['tools'] = tools.map((tool) => ({
        type: 'function',
        name: tool.name,
        description: tool.description,
        parameters: resolveToolInputSchema(tool),
      }));
    }

    if (responseConstraint) {
      body['text'] = {
        format: {
          type: 'json_schema',
          name: config.structuredOutputName ?? 'response',
          schema: resolveJsonSchemaConstraint(responseConstraint),
          ...(config.structuredOutputStrict !== undefined
            ? { strict: config.structuredOutputStrict }
            : {}),
        },
      };
    }

    return {
      url: `${baseUrl}/responses`,
      method: 'POST',
      headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : undefined,
      body,
    };
  },
  parseFrame(frame, config) {
    if (typeof frame === 'string') {
      return null;
    }

    let eventType: string | undefined;
    let payload: Record<string, unknown>;
    if ('data' in frame && isPlainRecord(frame['data'])) {
      eventType = typeof frame['event'] === 'string' ? frame['event'] : undefined;
      payload = frame['data'];
    } else {
      payload = frame;
    }

    if (!eventType && typeof payload['type'] === 'string') {
      eventType = payload['type'];
    }

    if (eventType === 'response.output_text.delta') {
      const delta = payload['delta'];
      return typeof delta === 'string' && delta.length > 0 ? { text: delta } : null;
    }

    if (eventType === 'response.output_item.done') {
      const call = parseFunctionCallItem(payload['item']);
      return call ? { toolCalls: [call] } : null;
    }

    if (eventType === 'response.completed' || eventType === 'response.incomplete') {
      const responseObj = isPlainRecord(payload['response']) ? payload['response'] : undefined;
      const usage = parseResponsesUsage(
        responseObj?.['usage'] ?? payload['usage'],
        config.contextWindow,
      );
      return usage ? { usage } : null;
    }

    if (eventType && eventType.startsWith('response.')) {
      return null;
    }

    const textParts: string[] = [];
    const toolCalls: AiToolCall[] = [];

    if (Array.isArray(payload['output'])) {
      for (const entry of payload['output']) {
        if (!isPlainRecord(entry)) {
          continue;
        }
        if (entry['type'] === 'function_call') {
          const call = parseFunctionCallItem(entry);
          if (call) {
            toolCalls.push(call);
          }
        } else if (entry['type'] === 'message' && Array.isArray(entry['content'])) {
          for (const part of entry['content']) {
            if (!isPlainRecord(part)) {
              continue;
            }
            if (
              (part['type'] === 'output_text' || part['type'] === 'text') &&
              typeof part['text'] === 'string' &&
              part['text'].length > 0
            ) {
              textParts.push(part['text']);
            }
          }
        }
      }
    }

    if (
      textParts.length === 0 &&
      typeof payload['output_text'] === 'string' &&
      payload['output_text'].length > 0
    ) {
      textParts.push(payload['output_text']);
    }

    const text = textParts.length > 0 ? textParts.join('') : undefined;
    const usage = parseResponsesUsage(payload['usage'], config.contextWindow);

    if (text === undefined && toolCalls.length === 0 && usage === undefined) {
      return null;
    }

    return {
      ...(text !== undefined ? { text } : {}),
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
      ...(usage !== undefined ? { usage } : {}),
    };
  },
});

/**
 * Creates an `AiProvider` targeting the OpenAI Responses API (`/v1/responses`).
 */
export function createOpenAiResponsesProvider(config: OpenAiResponsesProviderConfig): AiProvider {
  return createAiProvider(openAiResponsesWireDriver, config);
}
