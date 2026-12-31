import type {
  AiChatMessage,
  AiFinishReason,
  AiPromptContentPart,
  AiProvider,
  AiToolCall,
  AnyAiToolDescriptor,
} from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { encodeAudioValue, encodeImageValue, hasMultimodalParts } from '../media-encoder';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { AiWireRequest, GeminiProviderConfig } from '../providers.types';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveToolInputSchema } from '../tool-utils';
import { buildWireChunk } from './driver-utils';

interface GeminiContentEntry {
  readonly role: 'user' | 'model';
  readonly parts: Record<string, unknown>[];
}

async function serializeGeminiParts(
  parts: readonly AiPromptContentPart[],
): Promise<Record<string, unknown>[]> {
  const result: Record<string, unknown>[] = [];
  for (const part of parts) {
    if (part.type === 'text') {
      result.push({ text: part.value });
    } else if (part.type === 'image') {
      const encoded = await encodeImageValue(part.value);
      result.push({
        inlineData: {
          mimeType: encoded.mimeType,
          data: encoded.data,
        },
      });
    } else {
      const encoded = await encodeAudioValue(part.value);
      result.push({
        inlineData: {
          mimeType: encoded.mimeType,
          data: encoded.data,
        },
      });
    }
  }
  return result.length > 0 ? result : [{ text: '' }];
}

function appendGeminiToolResult(contents: GeminiContentEntry[], msg: AiChatMessage): void {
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
}

function appendGeminiAssistantChatMessage(
  contents: GeminiContentEntry[],
  msg: AiChatMessage,
): void {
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
}

function serializeGeminiChatMessagesSync(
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
      appendGeminiToolResult(contents, msg);
      continue;
    }

    if (msg.role === 'assistant') {
      appendGeminiAssistantChatMessage(contents, msg);
      continue;
    }

    contents.push({ role: 'user', parts: [{ text: msg.content }] });
  }

  return contents;
}

async function serializeGeminiChatMessagesAsync(
  chatMessages: readonly AiChatMessage[],
  systemParts: Array<{ text: string }>,
): Promise<GeminiContentEntry[]> {
  const contents: GeminiContentEntry[] = [];

  for (const msg of chatMessages) {
    if (msg.role === 'system') {
      systemParts.push({ text: msg.content });
      continue;
    }

    if (msg.role === 'tool') {
      appendGeminiToolResult(contents, msg);
      continue;
    }

    if (msg.role === 'assistant') {
      appendGeminiAssistantChatMessage(contents, msg);
      continue;
    }

    const parts = hasMultimodalParts(msg.parts)
      ? await serializeGeminiParts(msg.parts)
      : [{ text: msg.content }];
    contents.push({ role: 'user', parts });
  }

  return contents;
}

function buildGeminiRequestPayload(
  config: GeminiProviderConfig,
  contents: GeminiContentEntry[],
  systemParts: Array<{ text: string }>,
  tools: readonly AnyAiToolDescriptor[] | undefined,
  responseConstraint: object | undefined,
  stream: boolean,
): AiWireRequest {
  const baseUrl = trimTrailingSlash(
    config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta',
  );
  const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';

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
    const hasMedia = chatMessages
      ? chatMessages.some((msg) => hasMultimodalParts(msg.parts))
      : messages.some((msg) => hasMultimodalParts(msg.content));

    if (!hasMedia) {
      const systemParts: Array<{ text: string }> = [];
      let contents: GeminiContentEntry[];

      if (chatMessages) {
        contents = serializeGeminiChatMessagesSync(chatMessages, systemParts);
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

      return buildGeminiRequestPayload(
        config,
        contents,
        systemParts,
        tools,
        responseConstraint,
        stream,
      );
    }

    return (async (): Promise<AiWireRequest> => {
      const systemParts: Array<{ text: string }> = [];
      let contents: GeminiContentEntry[];

      if (chatMessages) {
        contents = await serializeGeminiChatMessagesAsync(chatMessages, systemParts);
      } else {
        contents = [];
        for (const msg of messages) {
          if (msg.role === 'system') {
            systemParts.push({ text: promptInputToText(msg) });
          } else {
            const parts = hasMultimodalParts(msg.content)
              ? await serializeGeminiParts(msg.content)
              : [{ text: promptInputToText(msg) }];
            contents.push({
              role: msg.role === 'assistant' ? 'model' : 'user',
              parts,
            });
          }
        }
      }

      return buildGeminiRequestPayload(
        config,
        contents,
        systemParts,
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
