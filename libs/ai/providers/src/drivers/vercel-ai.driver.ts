import type { AiCitation, AiFinishReason, AiProvider, AiToolCall } from '@angular-helpers/ai';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type {
  AiStreamFormat,
  AiWireChunk,
  AiWireStreamError,
  AiWireToolCallDelta,
  AiWireUsage,
  VercelAiProviderConfig,
} from '../providers.types';
import { promptInputToText } from '../session-history';
import { parseToolArgs } from '../tool-utils';
import {
  buildWireChunk,
  buildWireUsage,
  isPlainRecord,
  normalizeCitationList,
  normalizeGenericCitation,
  serializeProxyTools,
} from './driver-utils';

function hasEnabledHeader(response: Response, headerName: string): boolean {
  const value = response.headers?.get(headerName);
  if (typeof value !== 'string') {
    return false;
  }
  const normalized = value.trim().toLowerCase();
  return normalized.length > 0 && normalized !== 'false' && normalized !== '0';
}

function parseVercelUsage(
  rawUsage: unknown,
  contextWindow: number | undefined,
): AiWireUsage | undefined {
  if (!isPlainRecord(rawUsage)) {
    return undefined;
  }

  const inputTokens =
    typeof rawUsage['inputTokens'] === 'number'
      ? rawUsage['inputTokens']
      : typeof rawUsage['promptTokens'] === 'number'
        ? rawUsage['promptTokens']
        : typeof rawUsage['input_tokens'] === 'number'
          ? rawUsage['input_tokens']
          : typeof rawUsage['prompt_tokens'] === 'number'
            ? rawUsage['prompt_tokens']
            : undefined;

  const outputTokens =
    typeof rawUsage['outputTokens'] === 'number'
      ? rawUsage['outputTokens']
      : typeof rawUsage['completionTokens'] === 'number'
        ? rawUsage['completionTokens']
        : typeof rawUsage['output_tokens'] === 'number'
          ? rawUsage['output_tokens']
          : typeof rawUsage['completion_tokens'] === 'number'
            ? rawUsage['completion_tokens']
            : undefined;

  const totalTokens =
    typeof rawUsage['totalTokens'] === 'number'
      ? rawUsage['totalTokens']
      : typeof rawUsage['total_tokens'] === 'number'
        ? rawUsage['total_tokens']
        : undefined;

  return buildWireUsage({
    inputTokens,
    outputTokens,
    contextUsage: totalTokens,
    contextWindow,
  });
}

function parseVercelToolCall(raw: unknown): AiToolCall | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const name =
    typeof raw['toolName'] === 'string'
      ? raw['toolName']
      : typeof raw['name'] === 'string'
        ? raw['name']
        : undefined;
  if (!name) {
    return null;
  }
  const id =
    typeof raw['toolCallId'] === 'string'
      ? raw['toolCallId']
      : typeof raw['id'] === 'string'
        ? raw['id']
        : '';
  return {
    id,
    name,
    args: parseToolArgs(raw['input'] ?? raw['args'] ?? raw['arguments']),
  };
}

function mapVercelFinishReason(raw: unknown): AiFinishReason | undefined {
  if (typeof raw !== 'string' || raw.length === 0) {
    return undefined;
  }
  switch (raw) {
    case 'stop':
      return 'stop';
    case 'length':
      return 'length';
    case 'content-filter':
    case 'content_filter':
      return 'content-filter';
    case 'tool-calls':
    case 'tool_calls':
      return 'tool-calls';
    case 'error':
      return 'error';
    case 'unknown':
      return 'unknown';
    default:
      return 'other';
  }
}

function parseVercelError(
  raw: unknown,
  fallbackMessage = 'Vercel AI stream error.',
): AiWireStreamError {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return {
      message: trimmed.length > 0 ? trimmed : fallbackMessage,
      raw,
    };
  }
  if (isPlainRecord(raw)) {
    const nestedError = isPlainRecord(raw['error']) ? raw['error'] : undefined;
    const rawMessage =
      raw['errorText'] ??
      raw['message'] ??
      (typeof raw['error'] === 'string' ? raw['error'] : nestedError?.['message']);
    const message =
      typeof rawMessage === 'string' && rawMessage.trim().length > 0
        ? rawMessage.trim()
        : fallbackMessage;
    const rawCode = raw['code'] ?? nestedError?.['code'];
    const code = typeof rawCode === 'string' && rawCode.length > 0 ? rawCode : undefined;
    const rawType = nestedError?.['type'] ?? (raw['type'] !== 'error' ? raw['type'] : undefined);
    const type = typeof rawType === 'string' && rawType.length > 0 ? rawType : undefined;
    return {
      message,
      ...(code !== undefined ? { code } : {}),
      ...(type !== undefined ? { type } : {}),
      raw,
    };
  }
  return {
    message: raw !== undefined && raw !== null ? String(raw) : fallbackMessage,
    raw,
  };
}

function parseVercelCitation(raw: unknown): AiCitation | null {
  if (!isPlainRecord(raw)) {
    return normalizeGenericCitation(raw);
  }
  const base = normalizeGenericCitation(raw);
  const mediaType =
    typeof raw['mediaType'] === 'string' && raw['mediaType'].length > 0
      ? raw['mediaType']
      : undefined;
  const sourceType =
    typeof raw['sourceType'] === 'string' && raw['sourceType'].length > 0
      ? raw['sourceType']
      : typeof raw['type'] === 'string' && raw['type'].length > 0
        ? raw['type']
        : undefined;
  if (!base) {
    return null;
  }
  if (mediaType === undefined && sourceType === undefined) {
    return base;
  }
  return {
    ...base,
    metadata: {
      ...base.metadata,
      ...(sourceType !== undefined ? { sourceType } : {}),
      ...(mediaType !== undefined ? { mediaType } : {}),
    },
  };
}

function parseVercelDataStreamFrame(
  prefix: string,
  value: unknown,
  config: VercelAiProviderConfig,
): AiWireChunk | null {
  if (prefix === '0') {
    return typeof value === 'string' && value.length > 0 ? { text: value } : null;
  }

  if (prefix === '3') {
    return {
      error: parseVercelError(value),
      finishReason: 'error',
    };
  }

  if (prefix === 'g') {
    return typeof value === 'string' && value.length > 0 ? { reasoning: value } : null;
  }

  if (prefix === 'h') {
    const citation = parseVercelCitation(value);
    return citation ? { citations: [citation] } : null;
  }

  if (prefix === '9') {
    const call = parseVercelToolCall(value);
    return call ? { toolCalls: [call] } : null;
  }

  if ((prefix === 'd' || prefix === 'e') && isPlainRecord(value)) {
    const usage = parseVercelUsage(value['usage'], config.contextWindow);
    const finishReason = mapVercelFinishReason(value['finishReason']);
    return buildWireChunk(undefined, [], usage, finishReason);
  }

  return null;
}

function parseVercelUiMessageFrame(
  frame: Record<string, unknown>,
  config: VercelAiProviderConfig,
): AiWireChunk | null {
  const type = frame['type'];

  if (type === 'error') {
    return {
      error: parseVercelError(frame),
      finishReason: 'error',
    };
  }

  if (type === 'text-delta') {
    const delta =
      typeof frame['delta'] === 'string'
        ? frame['delta']
        : typeof frame['textDelta'] === 'string'
          ? frame['textDelta']
          : undefined;
    return delta !== undefined && delta.length > 0 ? { text: delta } : null;
  }

  if (type === 'tool-input-delta') {
    const argumentsDelta =
      typeof frame['inputTextDelta'] === 'string'
        ? frame['inputTextDelta']
        : typeof frame['delta'] === 'string'
          ? frame['delta']
          : typeof frame['argsTextDelta'] === 'string'
            ? frame['argsTextDelta']
            : undefined;
    if (argumentsDelta === undefined || argumentsDelta.length === 0) {
      return null;
    }
    const index = typeof frame['index'] === 'number' ? frame['index'] : 0;
    const id =
      typeof frame['toolCallId'] === 'string' && frame['toolCallId'].length > 0
        ? frame['toolCallId']
        : typeof frame['id'] === 'string' && frame['id'].length > 0
          ? frame['id']
          : undefined;
    const name =
      typeof frame['toolName'] === 'string' && frame['toolName'].length > 0
        ? frame['toolName']
        : typeof frame['name'] === 'string' && frame['name'].length > 0
          ? frame['name']
          : undefined;
    const delta: AiWireToolCallDelta = {
      index,
      ...(id !== undefined ? { id } : {}),
      ...(name !== undefined ? { name } : {}),
      argumentsDelta,
    };
    return { toolCallDeltas: [delta] };
  }

  if (type === 'reasoning-delta' || type === 'reasoning') {
    const delta =
      typeof frame['delta'] === 'string'
        ? frame['delta']
        : typeof frame['textDelta'] === 'string'
          ? frame['textDelta']
          : typeof frame['text'] === 'string'
            ? frame['text']
            : undefined;
    return delta !== undefined && delta.length > 0 ? { reasoning: delta } : null;
  }

  if (type === 'source-url' || type === 'source-document' || type === 'source') {
    const citation = parseVercelCitation(frame);
    return citation ? { citations: [citation] } : null;
  }

  if (type === 'tool-input-available' || type === 'tool-call') {
    const call = parseVercelToolCall(frame);
    return call ? { toolCalls: [call] } : null;
  }

  if (type === 'finish' || type === 'finish-step') {
    const metadata = isPlainRecord(frame['messageMetadata']) ? frame['messageMetadata'] : undefined;
    const usage = parseVercelUsage(
      frame['usage'] ?? frame['totalUsage'] ?? metadata?.['usage'],
      config.contextWindow,
    );
    const finishReason = mapVercelFinishReason(frame['finishReason'] ?? metadata?.['finishReason']);
    return buildWireChunk(undefined, [], usage, finishReason);
  }

  return null;
}

/**
 * Protocol driver for Vercel AI SDK BFF endpoints supporting both:
 * - Vercel AI SDK v5+ UI Message Stream (`x-vercel-ai-ui-message-stream`, SSE JSON frames)
 * - Vercel AI SDK v4 Data Stream (`x-vercel-ai-data-stream`, line-prefixed frames like `0:"..."`, `9:{...}`)
 */
export const vercelAiWireDriver = defineAiProviderDriver<VercelAiProviderConfig>({
  id: 'vercel-ai',
  streamFormat: 'sse',
  supportsToolCalling: true,
  resolveStreamFormat(response, config, stream): AiStreamFormat {
    if (config.protocol === 'data-stream') {
      return 'vercel-data';
    }
    if (config.protocol === 'ui-message-stream') {
      return 'sse';
    }
    if (hasEnabledHeader(response, 'x-vercel-ai-ui-message-stream')) {
      return 'sse';
    }
    if (hasEnabledHeader(response, 'x-vercel-ai-data-stream')) {
      return 'vercel-data';
    }

    const contentType = response.headers?.get('content-type')?.toLowerCase() ?? '';
    if (contentType.includes('text/event-stream')) {
      return 'sse';
    }
    if (contentType.includes('application/json')) {
      return 'json';
    }
    return stream ? 'sse' : 'json';
  },
  buildRequest(ctx) {
    const body = ctx.config.mapRequest
      ? ctx.config.mapRequest(ctx)
      : {
          ...ctx.config.body,
          ...(ctx.config.model ? { model: ctx.config.model } : {}),
          messages: ctx.chatMessages
            ? ctx.chatMessages.map((msg) => ({
                id: msg.id,
                role: msg.role,
                content: msg.content,
                ...(msg.toolCalls && msg.toolCalls.length > 0 ? { toolCalls: msg.toolCalls } : {}),
                ...(msg.toolResult ? { toolResult: msg.toolResult } : {}),
              }))
            : ctx.messages.map((msg) => ({
                role: msg.role,
                content: promptInputToText(msg),
              })),
          stream: ctx.stream,
          ...(ctx.responseConstraint ? { responseConstraint: ctx.responseConstraint } : {}),
          ...(ctx.tools && ctx.tools.length > 0 ? { tools: serializeProxyTools(ctx.tools) } : {}),
        };

    return {
      url: ctx.config.url,
      method: 'POST',
      headers: ctx.config.apiKey ? { Authorization: `Bearer ${ctx.config.apiKey}` } : undefined,
      body,
    };
  },
  parseFrame(frame, config) {
    if (typeof frame === 'string') {
      return null;
    }

    if (typeof frame['prefix'] === 'string' && 'value' in frame) {
      return parseVercelDataStreamFrame(frame['prefix'], frame['value'], config);
    }

    if (typeof frame['type'] === 'string') {
      return parseVercelUiMessageFrame(frame, config);
    }

    const text =
      typeof frame['text'] === 'string' && frame['text'].length > 0 ? frame['text'] : undefined;
    const reasoning =
      typeof frame['reasoning'] === 'string' && frame['reasoning'].length > 0
        ? frame['reasoning']
        : undefined;
    const citations: AiCitation[] = [
      ...normalizeCitationList(frame['citations']),
      ...normalizeCitationList(frame['sources']),
    ];
    const rawToolCalls = Array.isArray(frame['toolCalls']) ? frame['toolCalls'] : [];
    const toolCalls: AiToolCall[] = [];
    for (const entry of rawToolCalls) {
      const parsed = parseVercelToolCall(entry);
      if (parsed) {
        toolCalls.push(parsed);
      }
    }
    const usage = parseVercelUsage(frame['usage'], config.contextWindow);
    const finishReason = mapVercelFinishReason(frame['finishReason']);

    return buildWireChunk(text, toolCalls, usage, finishReason, [], reasoning, citations);
  },
});

/**
 * Creates an `AiProvider` targeting a Vercel AI SDK BFF endpoint (v5 UI Message Stream or v4 Data Stream).
 */
export function createVercelAiProvider(config: VercelAiProviderConfig): AiProvider {
  const driver =
    config.protocol === 'data-stream'
      ? { ...vercelAiWireDriver, streamFormat: 'vercel-data' as const }
      : vercelAiWireDriver;
  return createAiProvider(driver, config);
}
