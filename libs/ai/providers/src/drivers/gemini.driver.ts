import type { AiChatMessage, AiFinishReason, AiProvider, AiToolCall } from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { GeminiProviderConfig } from '../providers.types';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveToolInputSchema } from '../tool-utils';

interface GeminiContentEntry {
  readonly role: 'user' | 'model';
  readonly parts: Record<string, unknown>[];
}

function serializeGeminiChatMessages(
  chatMessages: readonly AiChatMessage[],
  systemParts: Array<{ text: string }>,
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

    if (msg.role === 'assistant') {
      const parts: Record<string, unknown>[] = [];
      if (msg.content.length > 0) {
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

    contents.push({ role: 'user', parts: [{ text: msg.content }] });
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
  buildRequest({ config, messages, chatMessages, tools, responseConstraint, stream }) {
    const baseUrl = trimTrailingSlash(
      config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta',
    );
    const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';

    const systemParts: Array<{ text: string }> = [];
    let contents: GeminiContentEntry[];

    if (chatMessages) {
      contents = serializeGeminiChatMessages(chatMessages, systemParts);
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

    if (responseConstraint) {
      body['generationConfig'] = {
        responseMimeType: 'application/json',
        responseSchema: responseConstraint,
      };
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

    if (
      text.length === 0 &&
      toolCalls.length === 0 &&
      usage === undefined &&
      finishReason === undefined
    ) {
      return null;
    }

    return {
      ...(text.length > 0 ? { text } : {}),
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
      ...(usage ? { usage } : {}),
      ...(finishReason !== undefined ? { finishReason } : {}),
    };
  },
});

/**
 * Creates an `AiProvider` targeting Google Gemini's native REST API (`:streamGenerateContent?alt=sse`).
 */
export function createGeminiProvider(config: GeminiProviderConfig): AiProvider {
  return createAiProvider(geminiWireDriver, config);
}
