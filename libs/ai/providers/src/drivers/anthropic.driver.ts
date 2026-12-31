import type { AiChatMessage, AiFinishReason, AiProvider, AiToolCall } from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { wirePartsToText } from '../media-encoder';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type {
  AiWireContentPart,
  AiWireToolCallDelta,
  AnthropicProviderConfig,
} from '../providers.types';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveJsonSchemaConstraint, resolveToolInputSchema } from '../tool-utils';
import { buildWireChunk } from './driver-utils';

const STRUCTURED_OUTPUT_TOOL_NAME = 'json_response';

interface AnthropicWireMessage {
  readonly role: 'user' | 'assistant';
  content: string | Record<string, unknown>[];
}

function serializeAnthropicParts(parts: readonly AiWireContentPart[]): Record<string, unknown>[] {
  return parts.map((part) => {
    if (part.type === 'text') {
      return { type: 'text', text: part.text };
    }
    if (part.type === 'image') {
      return {
        type: 'image',
        source: {
          type: 'base64',
          media_type: part.mimeType,
          data: part.data,
        },
      };
    }
    throw new Error(
      'AI provider (anthropic) does not support "audio" input. Supported modalities: text, image.',
    );
  });
}

function serializeAnthropicContent(
  content: string | readonly AiWireContentPart[],
): string | Record<string, unknown>[] {
  if (typeof content === 'string') {
    return content;
  }
  const hasMedia = content.some((part) => part.type !== 'text');
  if (!hasMedia) {
    return wirePartsToText(content);
  }
  return serializeAnthropicParts(content);
}

function serializeAnthropicChatMessages(
  chatMessages: readonly AiChatMessage[],
  systemChunks: string[],
  normalizedChatParts?: Readonly<Record<string, readonly AiWireContentPart[]>>,
): AnthropicWireMessage[] {
  const serialized: AnthropicWireMessage[] = [];

  for (const msg of chatMessages) {
    if (msg.role === 'system') {
      systemChunks.push(msg.content);
      continue;
    }

    if (msg.role === 'tool') {
      const block: Record<string, unknown> = {
        type: 'tool_result',
        tool_use_id: msg.toolResult?.toolCallId ?? msg.id,
        content: msg.content,
        ...(msg.toolResult?.isError ? { is_error: true } : {}),
      };
      const prev = serialized[serialized.length - 1];
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
        prev.content.push(block);
      } else {
        serialized.push({ role: 'user', content: [block] });
      }
      continue;
    }

    const parts = normalizedChatParts?.[msg.id];

    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      const blocks: Record<string, unknown>[] = [];
      if (parts && parts.length > 0) {
        blocks.push(...serializeAnthropicParts(parts));
      } else if (msg.content.length > 0) {
        blocks.push({ type: 'text', text: msg.content });
      }
      for (const call of msg.toolCalls) {
        blocks.push({
          type: 'tool_use',
          id: call.id,
          name: call.name,
          input: call.args ?? {},
        });
      }
      serialized.push({ role: 'assistant', content: blocks });
      continue;
    }

    serialized.push({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: parts ? serializeAnthropicContent(parts) : msg.content,
    });
  }

  return serialized;
}

function mapAnthropicFinishReason(raw: unknown): AiFinishReason | undefined {
  if (typeof raw !== 'string' || raw.length === 0) {
    return undefined;
  }
  switch (raw) {
    case 'end_turn':
    case 'stop_sequence':
    case 'pause_turn':
      return 'stop';
    case 'max_tokens':
      return 'length';
    case 'tool_use':
      return 'tool-calls';
    case 'refusal':
      return 'content-filter';
    default:
      return 'other';
  }
}

/**
 * Protocol driver for Anthropic Messages native SSE API (`/v1/messages`).
 */
export const anthropicWireDriver = defineAiProviderDriver<AnthropicProviderConfig>({
  id: 'anthropic',
  streamFormat: 'sse',
  supportsToolCalling: true,
  supportedModalities: ['text', 'image'],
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
    const baseUrl = trimTrailingSlash(config.baseUrl ?? 'https://api.anthropic.com/v1');

    const systemChunks: string[] = [];
    let serializedMessages: AnthropicWireMessage[];

    if (chatMessages) {
      serializedMessages = serializeAnthropicChatMessages(
        chatMessages,
        systemChunks,
        normalizedChatParts,
      );
    } else if (normalizedMessages) {
      serializedMessages = [];
      for (const msg of normalizedMessages) {
        if (msg.role === 'system') {
          systemChunks.push(
            typeof msg.content === 'string' ? msg.content : wirePartsToText(msg.content),
          );
        } else {
          serializedMessages.push({
            role: msg.role === 'assistant' ? 'assistant' : 'user',
            content: serializeAnthropicContent(msg.content),
          });
        }
      }
    } else {
      serializedMessages = [];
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
    }

    const body: Record<string, unknown> = {
      model: config.model,
      max_tokens: config.maxTokens ?? 4096,
      messages: serializedMessages,
      stream,
      ...(systemChunks.length > 0 ? { system: systemChunks.join('\n\n') } : {}),
    };

    if (sampling) {
      body['temperature'] = Math.min(1, Math.max(0, sampling.temperature));
      if (sampling.topP !== undefined) {
        body['top_p'] = sampling.topP;
      }
      if (sampling.topK !== undefined) {
        body['top_k'] = sampling.topK;
      }
    }

    if (tools && tools.length > 0) {
      body['tools'] = tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        input_schema: resolveToolInputSchema(tool),
      }));
    } else if (responseConstraint) {
      body['tools'] = [
        {
          name: STRUCTURED_OUTPUT_TOOL_NAME,
          description: 'Return the structured JSON response matching the required schema.',
          input_schema: resolveJsonSchemaConstraint(responseConstraint),
        },
      ];
      body['tool_choice'] = {
        type: 'tool',
        name: STRUCTURED_OUTPUT_TOOL_NAME,
      };
    }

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
    const toolCalls: AiToolCall[] = [];
    const toolCallDeltas: AiWireToolCallDelta[] = [];
    const type = frame['type'];

    if (type === 'content_block_start') {
      const contentBlock = frame['content_block'] as Record<string, unknown> | undefined;
      if (
        contentBlock?.['type'] === 'tool_use' &&
        typeof contentBlock['name'] === 'string' &&
        contentBlock['name'] !== STRUCTURED_OUTPUT_TOOL_NAME
      ) {
        const index = typeof frame['index'] === 'number' ? frame['index'] : 0;
        const id =
          typeof contentBlock['id'] === 'string' && contentBlock['id'].length > 0
            ? contentBlock['id']
            : undefined;
        toolCallDeltas.push({
          index,
          ...(id !== undefined ? { id } : {}),
          name: contentBlock['name'],
        });
      }
    } else if (type === 'content_block_delta') {
      const delta = frame['delta'] as Record<string, unknown> | undefined;
      if (typeof delta?.['text'] === 'string') {
        text = delta['text'];
      } else if (typeof delta?.['partial_json'] === 'string' && delta['partial_json'].length > 0) {
        const index = typeof frame['index'] === 'number' ? frame['index'] : 0;
        toolCallDeltas.push({
          index,
          argumentsDelta: delta['partial_json'],
        });
      }
    } else if (Array.isArray(frame['content'])) {
      const textParts: string[] = [];
      for (const block of frame['content']) {
        const b = block as Record<string, unknown> | undefined;
        if (!b) {
          continue;
        }
        if (b['type'] === 'tool_use' && typeof b['name'] === 'string') {
          if (b['name'] === STRUCTURED_OUTPUT_TOOL_NAME) {
            textParts.push(JSON.stringify(b['input'] ?? {}));
          } else {
            toolCalls.push({
              id: typeof b['id'] === 'string' ? b['id'] : '',
              name: b['name'],
              args: parseToolArgs(b['input']),
            });
          }
        } else if (typeof b['text'] === 'string') {
          textParts.push(b['text']);
        }
      }
      const combined = textParts.join('');
      if (combined.length > 0) {
        text = combined;
      }
    }

    const messageObj = frame['message'] as Record<string, unknown> | undefined;
    const deltaObj = frame['delta'] as Record<string, unknown> | undefined;
    const rawStopReason = frame['stop_reason'] ?? deltaObj?.['stop_reason'];
    const finishReason = mapAnthropicFinishReason(rawStopReason);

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

    return buildWireChunk(text, toolCalls, usage, finishReason, toolCallDeltas);
  },
});

/**
 * Creates an `AiProvider` targeting Anthropic's Messages API (`/v1/messages`).
 */
export function createAnthropicProvider(config: AnthropicProviderConfig): AiProvider {
  return createAiProvider(anthropicWireDriver, config);
}
