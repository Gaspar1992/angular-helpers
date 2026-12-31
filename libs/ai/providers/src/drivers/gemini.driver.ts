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
  GeminiProviderConfig,
} from '../providers.types';
import { resolveAiSampling } from '../sampling';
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

async function serializeGeminiParts(
  parts: readonly AiPromptContentPart[],
): Promise<Record<string, unknown>[]> {
  const result: Record<string, unknown>[] = [];
  for (const part of parts) {
    if (part.type === 'text') {
      result.push({ text: part.value });
    } else if (part.type === 'image') {
      const encoded = await encodeImagePart(part, 'gemini');
      result.push({
        inlineData: {
          mimeType: encoded.mimeType,
          data: encoded.base64,
        },
      });
    } else {
      const encoded = await encodeAudioPart(part, 'gemini');
      result.push({
        inlineData: {
          mimeType: encoded.mimeType,
          data: encoded.base64,
        },
      });
    }
  }
  return result;
}

function appendGeminiToolMessage(contents: GeminiContentEntry[], msg: AiChatMessage): void {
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

function buildGeminiAssistantEntry(
  msg: AiChatMessage,
  prefixParts: Record<string, unknown>[],
): GeminiContentEntry {
  const parts = [...prefixParts];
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
  return { role: 'model', parts };
}

function serializeGeminiChatMessagesSync(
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
      appendGeminiToolMessage(contents, msg);
      continue;
    }

    const normalizedParts = normalizedChatParts?.[msg.id];

    if (msg.role === 'assistant') {
      const prefix =
        normalizedParts && normalizedParts.length > 0
          ? serializeGeminiContentParts(normalizedParts)
          : msg.content.length > 0
            ? [{ text: msg.content }]
            : [];
      contents.push(buildGeminiAssistantEntry(msg, prefix));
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
      appendGeminiToolMessage(contents, msg);
      continue;
    }

    if (msg.role === 'assistant') {
      const prefix = hasMediaParts(msg.parts)
        ? await serializeGeminiParts(msg.parts!)
        : msg.content.length > 0
          ? [{ text: msg.content }]
          : [];
      contents.push(buildGeminiAssistantEntry(msg, prefix));
      continue;
    }

    contents.push({
      role: 'user',
      parts: hasMediaParts(msg.parts)
        ? await serializeGeminiParts(msg.parts!)
        : [{ text: msg.content }],
    });
  }

  return contents;
}

async function serializeGeminiPromptMessagesAsync(
  messages: readonly AiPromptMessage[],
  systemParts: Array<{ text: string }>,
): Promise<GeminiContentEntry[]> {
  const contents: GeminiContentEntry[] = [];
  for (const msg of messages) {
    if (msg.role === 'system') {
      systemParts.push({ text: promptInputToText(msg) });
    } else if (Array.isArray(msg.content) && hasMediaParts(msg.content)) {
      contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: await serializeGeminiParts(msg.content),
      });
    } else {
      contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: promptInputToText(msg) }],
      });
    }
  }
  return contents;
}

function assembleGeminiRequest(
  config: GeminiProviderConfig,
  contents: GeminiContentEntry[],
  systemParts: Array<{ text: string }>,
  options: AiSessionOptions,
  samplingOverride: AiWireSampling | undefined,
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

  const generationConfig: Record<string, unknown> = {};
  if (responseConstraint) {
    generationConfig['responseMimeType'] = 'application/json';
    generationConfig['responseSchema'] = resolveJsonSchemaConstraint(responseConstraint);
  }

  const sampling = samplingOverride ?? resolveAiSampling(options.samplingMode);
  if (sampling) {
    if (sampling.temperature !== undefined) {
      generationConfig['temperature'] = sampling.temperature;
    }
    if (sampling.topP !== undefined) {
      generationConfig['topP'] = sampling.topP;
    }
    if (sampling.topK !== undefined) {
      generationConfig['topK'] = sampling.topK;
    }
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

function extractGeminiCitations(candidate: Record<string, unknown> | undefined): AiCitation[] {
  if (!candidate) {
    return [];
  }

  const citations: AiCitation[] = [];

  const groundingMeta = candidate['groundingMetadata'] as Record<string, unknown> | undefined;
  if (groundingMeta && typeof groundingMeta === 'object' && !Array.isArray(groundingMeta)) {
    const rawChunks = Array.isArray(groundingMeta['groundingChunks'])
      ? groundingMeta['groundingChunks']
      : [];
    const chunkCitations = new Map<number, AiCitation>();

    for (let i = 0; i < rawChunks.length; i += 1) {
      const chunk = rawChunks[i] as Record<string, unknown> | undefined;
      if (!chunk || typeof chunk !== 'object') {
        continue;
      }
      const web = chunk['web'] as Record<string, unknown> | undefined;
      const retrieved = chunk['retrievedContext'] as Record<string, unknown> | undefined;
      const source = web ?? retrieved;
      if (!source || typeof source !== 'object') {
        continue;
      }
      const url =
        typeof source['uri'] === 'string' && source['uri'].length > 0 ? source['uri'] : undefined;
      const title =
        typeof source['title'] === 'string' && source['title'].length > 0
          ? source['title']
          : undefined;
      const snippet =
        typeof source['text'] === 'string' && source['text'].length > 0
          ? source['text']
          : undefined;
      if (url !== undefined || title !== undefined || snippet !== undefined) {
        chunkCitations.set(i, {
          id: `grounding-${i}`,
          ...(title !== undefined ? { title } : {}),
          ...(url !== undefined ? { url } : {}),
          ...(snippet !== undefined ? { snippet } : {}),
          metadata: { source: web ? 'web' : 'retrievedContext', chunkIndex: i },
        });
      }
    }

    const referencedChunkIndices = new Set<number>();
    const rawSupports = Array.isArray(groundingMeta['groundingSupports'])
      ? groundingMeta['groundingSupports']
      : [];
    for (const rawSupport of rawSupports) {
      const support = rawSupport as Record<string, unknown> | undefined;
      if (!support || typeof support !== 'object') {
        continue;
      }
      const segment = support['segment'] as Record<string, unknown> | undefined;
      const startIndex =
        typeof segment?.['startIndex'] === 'number' ? segment['startIndex'] : undefined;
      const endIndex = typeof segment?.['endIndex'] === 'number' ? segment['endIndex'] : undefined;
      const segmentText =
        typeof segment?.['text'] === 'string' && segment['text'].length > 0
          ? segment['text']
          : undefined;
      const indices = Array.isArray(support['groundingChunkIndices'])
        ? support['groundingChunkIndices']
        : [];
      for (const idx of indices) {
        if (typeof idx !== 'number') {
          continue;
        }
        const base = chunkCitations.get(idx);
        if (!base) {
          continue;
        }
        referencedChunkIndices.add(idx);
        citations.push({
          ...base,
          ...(base.snippet === undefined && segmentText !== undefined
            ? { snippet: segmentText }
            : {}),
          ...(startIndex !== undefined ? { startIndex } : {}),
          ...(endIndex !== undefined ? { endIndex } : {}),
        });
      }
    }

    for (const [idx, base] of chunkCitations.entries()) {
      if (!referencedChunkIndices.has(idx)) {
        citations.push(base);
      }
    }
  }

  const citationMeta = candidate['citationMetadata'] as Record<string, unknown> | undefined;
  if (citationMeta && typeof citationMeta === 'object' && !Array.isArray(citationMeta)) {
    const rawSources = Array.isArray(citationMeta['citationSources'])
      ? citationMeta['citationSources']
      : Array.isArray(citationMeta['citations'])
        ? citationMeta['citations']
        : [];
    for (const rawSource of rawSources) {
      const src = rawSource as Record<string, unknown> | undefined;
      if (!src || typeof src !== 'object') {
        continue;
      }
      const url =
        typeof src['uri'] === 'string' && src['uri'].length > 0
          ? src['uri']
          : typeof src['url'] === 'string' && src['url'].length > 0
            ? src['url']
            : undefined;
      const title =
        typeof src['title'] === 'string' && src['title'].length > 0 ? src['title'] : undefined;
      const startIndex = typeof src['startIndex'] === 'number' ? src['startIndex'] : undefined;
      const endIndex = typeof src['endIndex'] === 'number' ? src['endIndex'] : undefined;
      const license =
        typeof src['license'] === 'string' && src['license'].length > 0
          ? src['license']
          : undefined;
      if (
        url !== undefined ||
        title !== undefined ||
        startIndex !== undefined ||
        endIndex !== undefined
      ) {
        citations.push({
          ...(title !== undefined ? { title } : {}),
          ...(url !== undefined ? { url } : {}),
          ...(startIndex !== undefined ? { startIndex } : {}),
          ...(endIndex !== undefined ? { endIndex } : {}),
          ...(license !== undefined ? { metadata: { license } } : {}),
        });
      }
    }
  }

  return citations;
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
    options,
    sampling,
    responseConstraint,
    stream,
  }) {
    const systemParts: Array<{ text: string }> = [];

    if (chatMessages && normalizedChatParts !== undefined) {
      const contents = serializeGeminiChatMessagesSync(
        chatMessages,
        systemParts,
        normalizedChatParts,
      );
      return assembleGeminiRequest(
        config,
        contents,
        systemParts,
        options,
        sampling,
        tools,
        responseConstraint,
        stream,
      );
    }

    if (!chatMessages && normalizedMessages) {
      const contents: GeminiContentEntry[] = [];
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
      return assembleGeminiRequest(
        config,
        contents,
        systemParts,
        options,
        sampling,
        tools,
        responseConstraint,
        stream,
      );
    }

    if (!messagesHaveMediaParts(messages, chatMessages)) {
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
      return assembleGeminiRequest(
        config,
        contents,
        systemParts,
        options,
        sampling,
        tools,
        responseConstraint,
        stream,
      );
    }

    return (async () => {
      const contents = chatMessages
        ? await serializeGeminiChatMessagesAsync(chatMessages, systemParts)
        : await serializeGeminiPromptMessagesAsync(messages, systemParts);
      return assembleGeminiRequest(
        config,
        contents,
        systemParts,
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

    const candidates = Array.isArray(frame['candidates']) ? frame['candidates'] : [];
    const firstCandidate = candidates[0] as Record<string, unknown> | undefined;
    const content = firstCandidate?.['content'] as Record<string, unknown> | undefined;
    const parts = Array.isArray(content?.['parts']) ? content['parts'] : [];

    let text = '';
    let reasoning = '';
    const toolCalls: AiToolCall[] = [];
    for (const part of parts) {
      const p = part as Record<string, unknown> | undefined;
      if (typeof p?.['text'] === 'string') {
        if (p['thought'] === true) {
          reasoning += p['text'];
        } else {
          text += p['text'];
        }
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

    const citations = extractGeminiCitations(firstCandidate);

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

    return buildWireChunk(
      text.length > 0 ? text : undefined,
      toolCalls,
      usage,
      finishReason,
      [],
      reasoning.length > 0 ? reasoning : undefined,
      citations,
    );
  },
});

/**
 * Creates an `AiProvider` targeting Google Gemini's native REST API (`:streamGenerateContent?alt=sse`).
 */
export function createGeminiProvider(config: GeminiProviderConfig): AiProvider {
  return createAiProvider(geminiWireDriver, config);
}
