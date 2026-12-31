import type {
  AiChatMessage,
  AiCitation,
  AiFinishReason,
  AiPromptContentPart,
  AiPromptMessage,
  AiProvider,
  AiSessionOptions,
  AiToolCall,
  AnyAiToolDescriptor,
} from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import {
  encodeImagePart,
  hasMediaParts,
  messagesHaveMediaParts,
  wirePartsToText,
} from '../media-encoding';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import {
  AiProviderUnsupportedModalityError,
  type AiWireContentPart,
  type AiWireRequest,
  type AiWireSampling,
  type AiWireToolCallDelta,
  type AnthropicProviderConfig,
} from '../providers.types';
import { resolveAiSampling } from '../sampling';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveJsonSchemaConstraint, resolveToolInputSchema } from '../tool-utils';
import { buildWireChunk } from './driver-utils';

const STRUCTURED_OUTPUT_TOOL_NAME = 'json_response';

interface AnthropicWireMessage {
  readonly role: 'user' | 'assistant';
  content: string | Record<string, unknown>[];
}

function serializeAnthropicWireParts(
  parts: readonly AiWireContentPart[],
): Record<string, unknown>[] {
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
    throw new AiProviderUnsupportedModalityError('anthropic', 'audio');
  });
}

function serializeAnthropicWireContent(
  content: string | readonly AiWireContentPart[],
): string | Record<string, unknown>[] {
  if (typeof content === 'string') {
    return content;
  }
  const hasMedia = content.some((part) => part.type !== 'text');
  if (!hasMedia) {
    return wirePartsToText(content);
  }
  return serializeAnthropicWireParts(content);
}

async function serializeAnthropicParts(
  parts: readonly AiPromptContentPart[],
): Promise<Record<string, unknown>[]> {
  const blocks: Record<string, unknown>[] = [];
  for (const part of parts) {
    if (part.type === 'audio') {
      throw new AiProviderUnsupportedModalityError('anthropic', 'audio');
    }
    if (part.type === 'text') {
      blocks.push({ type: 'text', text: part.value });
    } else {
      const encoded = await encodeImagePart(part, 'anthropic');
      blocks.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: encoded.mimeType,
          data: encoded.base64,
        },
      });
    }
  }
  return blocks;
}

function assertNoAnthropicAudio(parts: readonly AiPromptContentPart[] | undefined): void {
  if (parts?.some((part) => part.type === 'audio')) {
    throw new AiProviderUnsupportedModalityError('anthropic', 'audio');
  }
}

function appendAnthropicToolMessage(serialized: AnthropicWireMessage[], msg: AiChatMessage): void {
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
}

function buildAnthropicAssistantToolMessage(
  msg: AiChatMessage,
  prefixBlocks: Record<string, unknown>[],
): AnthropicWireMessage {
  const blocks = [...prefixBlocks];
  for (const call of msg.toolCalls!) {
    blocks.push({
      type: 'tool_use',
      id: call.id,
      name: call.name,
      input: call.args ?? {},
    });
  }
  return { role: 'assistant', content: blocks };
}

function serializeAnthropicChatMessagesSync(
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
      appendAnthropicToolMessage(serialized, msg);
      continue;
    }

    const parts = normalizedChatParts?.[msg.id];

    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      const prefix =
        parts && parts.length > 0
          ? serializeAnthropicWireParts(parts)
          : msg.content.length > 0
            ? [{ type: 'text', text: msg.content }]
            : [];
      serialized.push(buildAnthropicAssistantToolMessage(msg, prefix));
      continue;
    }

    serialized.push({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: parts ? serializeAnthropicWireContent(parts) : msg.content,
    });
  }

  return serialized;
}

async function serializeAnthropicChatMessagesAsync(
  chatMessages: readonly AiChatMessage[],
  systemChunks: string[],
): Promise<AnthropicWireMessage[]> {
  const serialized: AnthropicWireMessage[] = [];

  for (const msg of chatMessages) {
    if (msg.role === 'system') {
      assertNoAnthropicAudio(msg.parts);
      systemChunks.push(msg.content);
      continue;
    }

    if (msg.role === 'tool') {
      appendAnthropicToolMessage(serialized, msg);
      continue;
    }

    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      const prefix = hasMediaParts(msg.parts)
        ? await serializeAnthropicParts(msg.parts!)
        : msg.content.length > 0
          ? [{ type: 'text', text: msg.content }]
          : [];
      serialized.push(buildAnthropicAssistantToolMessage(msg, prefix));
      continue;
    }

    serialized.push({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: hasMediaParts(msg.parts) ? await serializeAnthropicParts(msg.parts!) : msg.content,
    });
  }

  return serialized;
}

async function serializeAnthropicPromptMessagesAsync(
  messages: readonly AiPromptMessage[],
  systemChunks: string[],
): Promise<AnthropicWireMessage[]> {
  const serialized: AnthropicWireMessage[] = [];
  for (const msg of messages) {
    if (msg.role === 'system') {
      if (Array.isArray(msg.content)) {
        assertNoAnthropicAudio(msg.content);
      }
      systemChunks.push(promptInputToText(msg));
    } else if (Array.isArray(msg.content) && hasMediaParts(msg.content)) {
      serialized.push({
        role: msg.role === 'assistant' ? 'assistant' : 'user',
        content: await serializeAnthropicParts(msg.content),
      });
    } else {
      serialized.push({
        role: msg.role === 'assistant' ? 'assistant' : 'user',
        content: promptInputToText(msg),
      });
    }
  }
  return serialized;
}

function assembleAnthropicRequest(
  config: AnthropicProviderConfig,
  serializedMessages: AnthropicWireMessage[],
  systemChunks: string[],
  options: AiSessionOptions,
  samplingOverride: AiWireSampling | undefined,
  tools: readonly AnyAiToolDescriptor[] | undefined,
  responseConstraint: object | undefined,
  stream: boolean,
): AiWireRequest {
  const baseUrl = trimTrailingSlash(config.baseUrl ?? 'https://api.anthropic.com/v1');

  const body: Record<string, unknown> = {
    model: config.model,
    max_tokens: config.maxTokens ?? 4096,
    messages: serializedMessages,
    stream,
    ...(systemChunks.length > 0 ? { system: systemChunks.join('\n\n') } : {}),
  };

  const sampling = samplingOverride ?? resolveAiSampling(options.samplingMode);
  if (sampling) {
    if (sampling.temperature !== undefined) {
      body['temperature'] = Math.min(1, Math.max(0, sampling.temperature));
    } else {
      if (sampling.topP !== undefined) {
        body['top_p'] = sampling.topP;
      }
      if (sampling.topK !== undefined) {
        body['top_k'] = sampling.topK;
      }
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

function parseAnthropicCitation(raw: unknown): AiCitation | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const c = raw as Record<string, unknown>;
  const title =
    typeof c['document_title'] === 'string' && c['document_title'].length > 0
      ? c['document_title']
      : typeof c['title'] === 'string' && c['title'].length > 0
        ? c['title']
        : undefined;
  const url = typeof c['url'] === 'string' && c['url'].length > 0 ? c['url'] : undefined;
  const snippet =
    typeof c['cited_text'] === 'string' && c['cited_text'].length > 0 ? c['cited_text'] : undefined;
  const startIndex =
    typeof c['start_char_index'] === 'number'
      ? c['start_char_index']
      : typeof c['start_page_number'] === 'number'
        ? c['start_page_number']
        : typeof c['start_block_index'] === 'number'
          ? c['start_block_index']
          : undefined;
  const endIndex =
    typeof c['end_char_index'] === 'number'
      ? c['end_char_index']
      : typeof c['end_page_number'] === 'number'
        ? c['end_page_number']
        : typeof c['end_block_index'] === 'number'
          ? c['end_block_index']
          : undefined;

  const metaEntries: Record<string, unknown> = {};
  if (typeof c['type'] === 'string' && c['type'].length > 0) {
    metaEntries['type'] = c['type'];
  }
  if (typeof c['document_index'] === 'number') {
    metaEntries['documentIndex'] = c['document_index'];
  }
  const hasMetadata = Object.keys(metaEntries).length > 0;

  if (
    title === undefined &&
    url === undefined &&
    snippet === undefined &&
    startIndex === undefined &&
    endIndex === undefined
  ) {
    return null;
  }

  return {
    ...(title !== undefined ? { title } : {}),
    ...(url !== undefined ? { url } : {}),
    ...(snippet !== undefined ? { snippet } : {}),
    ...(startIndex !== undefined ? { startIndex } : {}),
    ...(endIndex !== undefined ? { endIndex } : {}),
    ...(hasMetadata ? { metadata: metaEntries } : {}),
  };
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
    options,
    sampling,
    responseConstraint,
    stream,
  }) {
    const systemChunks: string[] = [];

    if (chatMessages && normalizedChatParts !== undefined) {
      const serializedMessages = serializeAnthropicChatMessagesSync(
        chatMessages,
        systemChunks,
        normalizedChatParts,
      );
      return assembleAnthropicRequest(
        config,
        serializedMessages,
        systemChunks,
        options,
        sampling,
        tools,
        responseConstraint,
        stream,
      );
    }

    if (!chatMessages && normalizedMessages) {
      const serializedMessages: AnthropicWireMessage[] = [];
      for (const msg of normalizedMessages) {
        if (msg.role === 'system') {
          systemChunks.push(
            typeof msg.content === 'string' ? msg.content : wirePartsToText(msg.content),
          );
        } else {
          serializedMessages.push({
            role: msg.role === 'assistant' ? 'assistant' : 'user',
            content: serializeAnthropicWireContent(msg.content),
          });
        }
      }
      return assembleAnthropicRequest(
        config,
        serializedMessages,
        systemChunks,
        options,
        sampling,
        tools,
        responseConstraint,
        stream,
      );
    }

    if (!messagesHaveMediaParts(messages, chatMessages)) {
      let serializedMessages: AnthropicWireMessage[];
      if (chatMessages) {
        serializedMessages = serializeAnthropicChatMessagesSync(chatMessages, systemChunks);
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
      return assembleAnthropicRequest(
        config,
        serializedMessages,
        systemChunks,
        options,
        sampling,
        tools,
        responseConstraint,
        stream,
      );
    }

    return (async () => {
      const serializedMessages = chatMessages
        ? await serializeAnthropicChatMessagesAsync(chatMessages, systemChunks)
        : await serializeAnthropicPromptMessagesAsync(messages, systemChunks);
      return assembleAnthropicRequest(
        config,
        serializedMessages,
        systemChunks,
        options,
        sampling,
        tools,
        responseConstraint,
        stream,
      );
    })();
  },
  parseFrame(frame, config) {
    if (typeof frame === 'string') {
      return null;
    }

    let text: string | undefined;
    let reasoning: string | undefined;
    const citations: AiCitation[] = [];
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
      } else if (
        contentBlock?.['type'] === 'thinking' &&
        typeof contentBlock['thinking'] === 'string' &&
        contentBlock['thinking'].length > 0
      ) {
        reasoning = contentBlock['thinking'];
      }
    } else if (type === 'content_block_delta') {
      const delta = frame['delta'] as Record<string, unknown> | undefined;
      if (typeof delta?.['text'] === 'string') {
        text = delta['text'];
      } else if (
        (delta?.['type'] === 'thinking_delta' || typeof delta?.['thinking'] === 'string') &&
        typeof delta?.['thinking'] === 'string' &&
        delta['thinking'].length > 0
      ) {
        reasoning = delta['thinking'];
      } else if (delta?.['type'] === 'citations_delta') {
        const citation = parseAnthropicCitation(delta['citation']);
        if (citation) {
          citations.push(citation);
        }
      } else if (typeof delta?.['partial_json'] === 'string' && delta['partial_json'].length > 0) {
        const index = typeof frame['index'] === 'number' ? frame['index'] : 0;
        toolCallDeltas.push({
          index,
          argumentsDelta: delta['partial_json'],
        });
      }
    } else if (Array.isArray(frame['content'])) {
      const textParts: string[] = [];
      const reasoningParts: string[] = [];
      for (const block of frame['content']) {
        const b = block as Record<string, unknown> | undefined;
        if (!b) {
          continue;
        }
        if (b['type'] === 'thinking' && typeof b['thinking'] === 'string') {
          if (b['thinking'].length > 0) {
            reasoningParts.push(b['thinking']);
          }
        } else if (b['type'] === 'tool_use' && typeof b['name'] === 'string') {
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
          if (Array.isArray(b['citations'])) {
            for (const rawCitation of b['citations']) {
              const parsedCitation = parseAnthropicCitation(rawCitation);
              if (parsedCitation) {
                citations.push(parsedCitation);
              }
            }
          }
        }
      }
      const combined = textParts.join('');
      if (combined.length > 0) {
        text = combined;
      }
      const combinedReasoning = reasoningParts.join('');
      if (combinedReasoning.length > 0) {
        reasoning = combinedReasoning;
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

    return buildWireChunk(
      text,
      toolCalls,
      usage,
      finishReason,
      toolCallDeltas,
      reasoning,
      citations,
    );
  },
});

/**
 * Creates an `AiProvider` targeting Anthropic's Messages API (`/v1/messages`).
 */
export function createAnthropicProvider(config: AnthropicProviderConfig): AiProvider {
  return createAiProvider(anthropicWireDriver, config);
}
