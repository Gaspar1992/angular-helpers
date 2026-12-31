import type {
  AiChatMessage,
  AiCitation,
  AiFinishReason,
  AiPromptContentPart,
  AiPromptMessage,
  AiProvider,
  AiSessionOptions,
  AnyAiToolDescriptor,
} from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import {
  encodeAudioPart,
  encodeImagePart,
  hasMediaParts,
  messagesHaveMediaParts,
  wirePartsToText,
} from '../media-encoding';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type {
  AiWireContentPart,
  AiWireRequest,
  AiWireSampling,
  AiWireToolCallDelta,
  OpenAiCompatibleProviderConfig,
} from '../providers.types';
import { resolveAiSampling } from '../sampling';
import { promptInputToText } from '../session-history';
import {
  parseFunctionToolCalls,
  resolveJsonSchemaConstraint,
  serializeFunctionTools,
} from '../tool-utils';
import {
  buildWireChunk,
  mapPlainPromptMessages,
  normalizeCitationList,
  normalizeGenericCitation,
} from './driver-utils';

function resolveOpenAiAudioFormat(mimeType: string): string {
  const normalized = mimeType.toLowerCase().split(';')[0].trim();
  if (normalized === 'audio/mpeg' || normalized === 'audio/mp3') {
    return 'mp3';
  }
  if (normalized === 'audio/wav' || normalized === 'audio/x-wav' || normalized === 'audio/wave') {
    return 'wav';
  }
  if (normalized.startsWith('audio/')) {
    return normalized.slice('audio/'.length) || 'wav';
  }
  return 'wav';
}

function serializeOpenAiWireContent(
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

async function serializeOpenAiParts(
  parts: readonly AiPromptContentPart[],
): Promise<Record<string, unknown>[]> {
  const blocks: Record<string, unknown>[] = [];
  for (const part of parts) {
    if (part.type === 'text') {
      blocks.push({ type: 'text', text: part.value });
    } else if (part.type === 'image') {
      const encoded = await encodeImagePart(part, 'openai-compatible');
      blocks.push({
        type: 'image_url',
        image_url: {
          url: `data:${encoded.mimeType};base64,${encoded.base64}`,
        },
      });
    } else {
      const encoded = await encodeAudioPart(part, 'openai-compatible');
      blocks.push({
        type: 'input_audio',
        input_audio: {
          data: encoded.base64,
          format: resolveOpenAiAudioFormat(encoded.mimeType),
        },
      });
    }
  }
  return blocks;
}

function serializeOpenAiChatMessageSync(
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
    content: parts ? serializeOpenAiWireContent(parts) : msg.content,
  };
}

async function serializeOpenAiChatMessageAsync(
  msg: AiChatMessage,
): Promise<Record<string, unknown>> {
  if (msg.role !== 'tool' && hasMediaParts(msg.parts)) {
    return {
      role: msg.role,
      content: await serializeOpenAiParts(msg.parts!),
    };
  }
  return serializeOpenAiChatMessageSync(msg);
}

async function serializeOpenAiPromptMessageAsync(
  msg: AiPromptMessage,
): Promise<Record<string, unknown>> {
  if (Array.isArray(msg.content) && hasMediaParts(msg.content)) {
    return {
      role: msg.role,
      content: await serializeOpenAiParts(msg.content),
    };
  }
  return {
    role: msg.role,
    content: promptInputToText(msg),
  };
}

function assembleOpenAiRequest(
  config: OpenAiCompatibleProviderConfig,
  serializedMessages: Record<string, unknown>[],
  options: AiSessionOptions,
  samplingOverride: AiWireSampling | undefined,
  tools: readonly AnyAiToolDescriptor[] | undefined,
  responseConstraint: object | undefined,
  stream: boolean,
): AiWireRequest {
  const baseUrl = trimTrailingSlash(config.baseUrl ?? 'https://api.openai.com/v1');
  const body: Record<string, unknown> = {
    model: config.model,
    messages: serializedMessages,
    stream,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
  };

  const sampling = samplingOverride ?? resolveAiSampling(options.samplingMode);
  if (sampling) {
    if (sampling.temperature !== undefined) {
      body['temperature'] = Math.min(2, Math.max(0, sampling.temperature));
    }
    if (sampling.topP !== undefined) {
      body['top_p'] = sampling.topP;
    }
  }

  if (tools && tools.length > 0) {
    body['tools'] = serializeFunctionTools(tools);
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

function parseOpenAiAnnotations(rawAnnotations: unknown): AiCitation[] {
  if (!Array.isArray(rawAnnotations)) {
    return [];
  }
  const citations: AiCitation[] = [];
  for (const entry of rawAnnotations) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      continue;
    }
    const rec = entry as Record<string, unknown>;
    const nested =
      typeof rec['url_citation'] === 'object' &&
      rec['url_citation'] !== null &&
      !Array.isArray(rec['url_citation'])
        ? (rec['url_citation'] as Record<string, unknown>)
        : rec;
    const normalized = normalizeGenericCitation(nested);
    if (normalized) {
      citations.push(
        typeof rec['type'] === 'string' && rec['type'].length > 0 && !normalized.metadata
          ? { ...normalized, metadata: { type: rec['type'] } }
          : normalized,
      );
    }
  }
  return citations;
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
  supportedModalities: ['text', 'image', 'audio'],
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
    if (chatMessages && normalizedChatParts !== undefined) {
      const serializedMessages = chatMessages.map((msg) =>
        serializeOpenAiChatMessageSync(msg, normalizedChatParts),
      );
      return assembleOpenAiRequest(
        config,
        serializedMessages,
        options,
        sampling,
        tools,
        responseConstraint,
        stream,
      );
    }

    if (!chatMessages && normalizedMessages) {
      const serializedMessages = normalizedMessages.map((msg) => ({
        role: msg.role,
        content: serializeOpenAiWireContent(msg.content),
      }));
      return assembleOpenAiRequest(
        config,
        serializedMessages,
        options,
        sampling,
        tools,
        responseConstraint,
        stream,
      );
    }

    if (!messagesHaveMediaParts(messages, chatMessages)) {
      const serializedMessages = chatMessages
        ? chatMessages.map((msg) => serializeOpenAiChatMessageSync(msg))
        : mapPlainPromptMessages(messages);
      return assembleOpenAiRequest(
        config,
        serializedMessages,
        options,
        sampling,
        tools,
        responseConstraint,
        stream,
      );
    }

    return (async () => {
      const serializedMessages = chatMessages
        ? await Promise.all(chatMessages.map(serializeOpenAiChatMessageAsync))
        : await Promise.all(messages.map(serializeOpenAiPromptMessageAsync));
      return assembleOpenAiRequest(
        config,
        serializedMessages,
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

    const reasoning =
      typeof delta?.['reasoning_content'] === 'string' && delta['reasoning_content'].length > 0
        ? delta['reasoning_content']
        : typeof delta?.['reasoning'] === 'string' && delta['reasoning'].length > 0
          ? delta['reasoning']
          : typeof message?.['reasoning_content'] === 'string' &&
              message['reasoning_content'].length > 0
            ? message['reasoning_content']
            : typeof message?.['reasoning'] === 'string' && message['reasoning'].length > 0
              ? message['reasoning']
              : undefined;

    const citations: AiCitation[] = [
      ...parseOpenAiAnnotations(delta?.['annotations']),
      ...parseOpenAiAnnotations(message?.['annotations']),
      ...normalizeCitationList(frame['citations']),
    ];

    const toolCalls = parseFunctionToolCalls(message?.['tool_calls']);
    const toolCallDeltas = parseOpenAiToolCallDeltas(delta?.['tool_calls']);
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
 * Creates an `AiProvider` targeting any OpenAI-compatible `/v1/chat/completions` endpoint
 * (OpenAI, OpenRouter, Groq, LM Studio, vLLM, Mistral, Azure OpenAI, or Ollama `/v1`).
 */
export function createOpenAiCompatibleProvider(config: OpenAiCompatibleProviderConfig): AiProvider {
  return createAiProvider(openAiWireDriver, config);
}
