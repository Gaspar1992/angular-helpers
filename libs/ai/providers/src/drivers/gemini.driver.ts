import type { AiChatMessage, AiFinishReason, AiProvider, AiToolCall } from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { wirePartsToText } from '../media-encoder';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { AiWireContentPart, GeminiProviderConfig } from '../providers.types';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveJsonSchemaConstraint, resolveToolInputSchema } from '../tool-utils';
import { buildWireChunk } from './driver-utils';

interface GeminiContentEntry {
  readonly role: 'user' | 'model';
  readonly parts: Record<string, unknown>[];
}

function serializeGeminiContentParts(
  content: string | readonly AiWireContentPart[],
): Record<string, unknown>[] {
  if (typeof content === 'string') {
    return [{ text: content }];
  }
  return content.map((part) => {
    if (part.type === 'text') {
      return { text: part.text };
    }
    return {
      inlineData: {
        mimeType: part.mimeType,
        data: part.data,
      },
    };
  });
}

function serializeGeminiChatMessages(
  chatMessages: readonly AiChatMessage[],
  systemParts: Array<{ text: string }>,
  normalizedChatParts?: Readonly<Record<string, readonly AiWireContentPart[]>>,
): GeminiContentEntry[] {
  const contents: GeminiContentEntry[] = [];

  for (const msg of chatMessages) {
    if (msg.role === 'system') {
      systemParts.push({ text: msg.content });
      continue;
    }

    if (msg.role === 'tool') {
      const responsePayload: Record<string, unknown> = msg.toolResult?.isError
        ? { error: msg.toolResult.error ?? msg.content }
        : typeof msg.toolResult?.output === 'object' &&
            msg.toolResult.output !== null &&
            !Array.isArray(msg.toolResult.output)
          ? (msg.toolResult.output as Record<string, unknown>)
          : { result: msg.toolResult?.output ?? msg.content };

      const part: Record<string, unknown> = {
        functionResponse: {
          name: msg.toolResult?.name ?? 'tool',
          response: responsePayload,
        },
      };

      const prev = contents[contents.length - 1];
      if (
        prev &&
        prev.role === 'user' &&
        prev.parts.length > 0 &&
        'functionResponse' in prev.parts[0]
      ) {
        prev.parts.push(part);
      } else {
        contents.push({ role: 'user', parts: [part] });
      }
      continue;
    }

    const normalizedParts = normalizedChatParts?.[msg.id];

    if (msg.role === 'assistant') {
      const parts: Record<string, unknown>[] = [];
      if (normalizedParts && normalizedParts.length > 0) {
        parts.push(...serializeGeminiContentParts(normalizedParts));
      } else if (msg.content.length > 0) {
        parts.push({ text: msg.content });
      }
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        for (const call of msg.toolCalls) {
          parts.push({
            functionCall: {
              name: call.name,
              args: call.args ?? {},
            },
          });
        }
      }
      if (parts.length === 0) {
        parts.push({ text: '' });
      }
      contents.push({ role: 'model', parts });
      continue;
    }

    contents.push({
      role: 'user',
      parts: normalizedParts
        ? serializeGeminiContentParts(normalizedParts)
        : [{ text: msg.content }],
    });
  }

  return contents;
}

function mapGeminiFinishReason(raw: unknown, hasToolCalls: boolean): AiFinishReason | undefined {
  if (typeof raw !== 'string' || raw.length === 0) {
    return undefined;
  }
  switch (raw) {
    case 'STOP':
      return hasToolCalls ? 'tool-calls' : 'stop';
    case 'MAX_TOKENS':
      return 'length';
    case 'SAFETY':
    case 'RECITATION':
    case 'BLOCKLIST':
    case 'PROHIBITED_CONTENT':
    case 'SPII':
    case 'IMAGE_SAFETY':
      return 'content-filter';
    case 'MALFORMED_FUNCTION_CALL':
    case 'UNEXPECTED_TOOL_CALL':
      return 'error';
    default:
      return 'other';
  }
}

/**
 * Protocol driver for Google Gemini native REST API (`:generateContent` / `:streamGenerateContent?alt=sse`).
 */
export const geminiWireDriver = defineAiProviderDriver<GeminiProviderConfig>({
  id: 'gemini',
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
    sampling,
    responseConstraint,
    stream,
  }) {
    const baseUrl = trimTrailingSlash(
      config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta',
    );
    const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';

    const systemParts: Array<{ text: string }> = [];
    let contents: GeminiContentEntry[];

    if (chatMessages) {
      contents = serializeGeminiChatMessages(chatMessages, systemParts, normalizedChatParts);
    } else if (normalizedMessages) {
      contents = [];
      for (const msg of normalizedMessages) {
        if (msg.role === 'system') {
          systemParts.push({
            text: typeof msg.content === 'string' ? msg.content : wirePartsToText(msg.content),
          });
        } else {
          contents.push({
            role: msg.role === 'assistant' ? 'model' : 'user',
            parts: serializeGeminiContentParts(msg.content),
          });
        }
      }
    } else {
      contents = [];
      for (const msg of messages) {
        const text = promptInputToText(msg);
        if (msg.role === 'system') {
          systemParts.push({ text });
        } else {
          contents.push({
            role: msg.role === 'assistant' ? 'model' : 'user',
            parts: [{ text }],
          });
        }
      }
    }

    const body: Record<string, unknown> = {
      contents,
      ...(systemParts.length > 0 ? { systemInstruction: { parts: systemParts } } : {}),
    };

    if (tools && tools.length > 0) {
      body['tools'] = [
        {
          functionDeclarations: tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            parameters: resolveToolInputSchema(tool),
          })),
        },
      ];
    }

    const generationConfig: Record<string, unknown> = {};
    if (sampling) {
      generationConfig['temperature'] = sampling.temperature;
      if (sampling.topP !== undefined) {
        generationConfig['topP'] = sampling.topP;
      }
      if (sampling.topK !== undefined) {
        generationConfig['topK'] = sampling.topK;
      }
    }
    if (responseConstraint) {
      generationConfig['responseMimeType'] = 'application/json';
      generationConfig['responseSchema'] = resolveJsonSchemaConstraint(responseConstraint);
    }
    if (Object.keys(generationConfig).length > 0) {
      body['generationConfig'] = generationConfig;
    }

    return {
      url: `${baseUrl}/models/${encodeURIComponent(config.model)}:${action}`,
      method: 'POST',
      headers: config.apiKey ? { 'x-goog-api-key': config.apiKey } : undefined,
      body,
    };
  },
  parseFrame(frame, config) {
    if (typeof frame === 'string') {
      return null;
    }

    const candidates = Array.isArray(frame['candidates']) ? frame['candidates'] : [];
    const firstCandidate = candidates[0] as Record<string, unknown> | undefined;
    const content = firstCandidate?.['content'] as Record<string, unknown> | undefined;
    const parts = Array.isArray(content?.['parts']) ? content['parts'] : [];

    let text = '';
    const toolCalls: AiToolCall[] = [];
    for (const part of parts) {
      const p = part as Record<string, unknown> | undefined;
      if (typeof p?.['text'] === 'string') {
        text += p['text'];
      }
      const fnCall = p?.['functionCall'] as Record<string, unknown> | undefined;
      if (typeof fnCall?.['name'] === 'string') {
        toolCalls.push({
          id: typeof fnCall['id'] === 'string' ? fnCall['id'] : '',
          name: fnCall['name'],
          args: parseToolArgs(fnCall['args']),
        });
      }
    }

    const finishReason = mapGeminiFinishReason(
      firstCandidate?.['finishReason'],
      toolCalls.length > 0,
    );

    const usageMeta = frame['usageMetadata'] as Record<string, unknown> | undefined;
    const inputTokens =
      typeof usageMeta?.['promptTokenCount'] === 'number'
        ? usageMeta['promptTokenCount']
        : undefined;
    const outputTokens =
      typeof usageMeta?.['candidatesTokenCount'] === 'number'
        ? usageMeta['candidatesTokenCount']
        : undefined;
    const totalTokens =
      typeof usageMeta?.['totalTokenCount'] === 'number'
        ? usageMeta['totalTokenCount']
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

    return buildWireChunk(text.length > 0 ? text : undefined, toolCalls, usage, finishReason);
  },
});

/**
 * Creates an `AiProvider` targeting Google Gemini's native REST API (`:streamGenerateContent?alt=sse`).
 */
export function createGeminiProvider(config: GeminiProviderConfig): AiProvider {
  return createAiProvider(geminiWireDriver, config);
}
