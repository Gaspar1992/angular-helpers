import type { LlmRequest, LlmResponse } from '@google/adk';
import type {
  AiChatMessage,
  AiCitation,
  AiPromptMessage,
  AiSessionOptions,
  AiToolCall,
  AnyAiToolDescriptor,
} from '@angular-helpers/ai';
import type {
  AiBaseHttpProviderConfig,
  AiWireRequestContext,
  AiWireUsage,
} from '@angular-helpers/ai/providers';

export type AdkGenerateContentConfig = NonNullable<LlmRequest['config']>;
export type AdkContent = LlmRequest['contents'][number];
export type AdkPart = NonNullable<AdkContent['parts']>[number];
export type AdkUsageMetadata = NonNullable<LlmResponse['usageMetadata']>;
export type AdkGroundingMetadata = NonNullable<LlmResponse['groundingMetadata']>;

const GEMINI_TYPE_TO_JSON_TYPE: Record<string, string> = {
  OBJECT: 'object',
  STRING: 'string',
  NUMBER: 'number',
  INTEGER: 'integer',
  BOOLEAN: 'boolean',
  ARRAY: 'array',
  NULL: 'null',
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Recursively converts a `@google/genai` `Schema` (which uses uppercase type names such as
 * `'OBJECT'`, `'STRING'`, `'ARRAY'`) into a standard JSON Schema object accepted by
 * OpenAI, Anthropic, and Ollama native tool-calling endpoints.
 */
export function geminiSchemaToJsonSchema(rawSchema: unknown): Record<string, unknown> {
  if (!isPlainRecord(rawSchema)) {
    return { type: 'object', properties: {} };
  }

  const result: Record<string, unknown> = {};

  if (typeof rawSchema['type'] === 'string') {
    const upper = rawSchema['type'].toUpperCase();
    const mapped = GEMINI_TYPE_TO_JSON_TYPE[upper] ?? rawSchema['type'].toLowerCase();
    result['type'] = rawSchema['nullable'] === true ? [mapped, 'null'] : mapped;
  }

  if (typeof rawSchema['description'] === 'string') {
    result['description'] = rawSchema['description'];
  }
  if (typeof rawSchema['title'] === 'string') {
    result['title'] = rawSchema['title'];
  }
  if (typeof rawSchema['format'] === 'string') {
    result['format'] = rawSchema['format'];
  }
  if (Array.isArray(rawSchema['enum'])) {
    result['enum'] = [...rawSchema['enum']];
  }
  if (Array.isArray(rawSchema['required'])) {
    result['required'] = rawSchema['required'].filter((r): r is string => typeof r === 'string');
  }
  if (isPlainRecord(rawSchema['properties'])) {
    const props: Record<string, Record<string, unknown>> = {};
    for (const [key, value] of Object.entries(rawSchema['properties'])) {
      props[key] = geminiSchemaToJsonSchema(value);
    }
    result['properties'] = props;
  }
  if (rawSchema['items'] !== undefined) {
    result['items'] = geminiSchemaToJsonSchema(rawSchema['items']);
  }
  if (Array.isArray(rawSchema['anyOf'])) {
    result['anyOf'] = rawSchema['anyOf'].map((entry) => geminiSchemaToJsonSchema(entry));
  }
  if (typeof rawSchema['minimum'] === 'number') {
    result['minimum'] = rawSchema['minimum'];
  }
  if (typeof rawSchema['maximum'] === 'number') {
    result['maximum'] = rawSchema['maximum'];
  }
  if (typeof rawSchema['pattern'] === 'string') {
    result['pattern'] = rawSchema['pattern'];
  }
  if (rawSchema['default'] !== undefined) {
    result['default'] = rawSchema['default'];
  }

  if (result['type'] === undefined && result['anyOf'] === undefined) {
    result['type'] = 'object';
    if (result['properties'] === undefined) {
      result['properties'] = {};
    }
  }

  return result;
}

function extractTextFromPart(part: unknown): string {
  if (typeof part === 'string') {
    return part;
  }
  if (isPlainRecord(part) && typeof part['text'] === 'string' && part['thought'] !== true) {
    return part['text'];
  }
  return '';
}

/**
 * Extracts plain text from an ADK `LlmRequest.config.systemInstruction` (`ContentUnion`).
 */
export function extractSystemInstructionText(systemInstruction: unknown): string | undefined {
  if (systemInstruction === undefined || systemInstruction === null) {
    return undefined;
  }

  if (typeof systemInstruction === 'string') {
    const trimmed = systemInstruction.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  if (Array.isArray(systemInstruction)) {
    const joined = systemInstruction
      .map((entry) => extractTextFromPart(entry))
      .filter((t) => t.length > 0)
      .join('\n');
    return joined.length > 0 ? joined : undefined;
  }

  if (isPlainRecord(systemInstruction)) {
    if (Array.isArray(systemInstruction['parts'])) {
      const joined = systemInstruction['parts']
        .map((entry) => extractTextFromPart(entry))
        .filter((t) => t.length > 0)
        .join('\n');
      return joined.length > 0 ? joined : undefined;
    }
    const text = extractTextFromPart(systemInstruction);
    return text.length > 0 ? text : undefined;
  }

  return undefined;
}

function serializeFunctionResponsePayload(response: unknown): string {
  if (typeof response === 'string') {
    return response;
  }
  try {
    return JSON.stringify(response ?? {});
  } catch {
    return String(response);
  }
}

function normalizeArgsRecord(raw: unknown): Record<string, unknown> {
  if (isPlainRecord(raw)) {
    return raw;
  }
  return {};
}

/**
 * Extracts `FunctionDeclaration` entries from `llmRequest.config.tools` and adapts them
 * to `@angular-helpers/ai` `AnyAiToolDescriptor` objects for `AiWireDriver.buildRequest()`.
 */
export function extractWireToolDescriptors(llmRequest: LlmRequest): AnyAiToolDescriptor[] {
  const rawTools = llmRequest.config?.tools;
  if (!Array.isArray(rawTools) || rawTools.length === 0) {
    return [];
  }

  const descriptors: AnyAiToolDescriptor[] = [];
  const noopExecute = (): undefined => undefined;

  for (const toolEntry of rawTools) {
    if (!isPlainRecord(toolEntry) || !Array.isArray(toolEntry['functionDeclarations'])) {
      continue;
    }

    for (const rawDecl of toolEntry['functionDeclarations']) {
      if (!isPlainRecord(rawDecl) || typeof rawDecl['name'] !== 'string' || !rawDecl['name']) {
        continue;
      }

      const inputSchema = isPlainRecord(rawDecl['parametersJsonSchema'])
        ? rawDecl['parametersJsonSchema']
        : rawDecl['parameters'] !== undefined
          ? geminiSchemaToJsonSchema(rawDecl['parameters'])
          : { type: 'object', properties: {} };

      descriptors.push({
        name: rawDecl['name'],
        description: typeof rawDecl['description'] === 'string' ? rawDecl['description'] : '',
        inputSchema,
        execute: noopExecute,
      });
    }
  }

  return descriptors;
}

/**
 * Converts ADK `LlmRequest.contents` and `config.systemInstruction` into normalized
 * `AiChatMessage[]` and `AiPromptMessage[]` suitable for any `AiWireDriver`.
 */
export function translateAdkContentsToChatMessages(llmRequest: LlmRequest): {
  chatMessages: AiChatMessage[];
  messages: AiPromptMessage[];
} {
  const chatMessages: AiChatMessage[] = [];
  const createdAt = new Date();
  let messageSeq = 0;
  let syntheticCallSeq = 0;
  const pendingCallIdsByName = new Map<string, string[]>();

  const nextMsgId = (): string => `adk-msg-${++messageSeq}`;

  const systemText = extractSystemInstructionText(llmRequest.config?.systemInstruction);
  if (systemText) {
    chatMessages.push({
      id: nextMsgId(),
      role: 'system',
      content: systemText,
      createdAt,
    });
  }

  for (const contentItem of llmRequest.contents ?? []) {
    const parts = contentItem.parts ?? [];
    const rawRole = contentItem.role ?? 'user';

    const textChunks: string[] = [];
    const functionCalls: AiToolCall[] = [];
    const functionResponses: Array<{ id: string; name: string; content: string; raw: unknown }> =
      [];

    for (const part of parts) {
      if (typeof part.text === 'string' && part.thought !== true) {
        textChunks.push(part.text);
      }

      if (
        part.functionCall &&
        typeof part.functionCall.name === 'string' &&
        part.functionCall.name
      ) {
        const callId =
          typeof part.functionCall.id === 'string' && part.functionCall.id.trim().length > 0
            ? part.functionCall.id
            : `adk-call-${++syntheticCallSeq}`;
        const queue = pendingCallIdsByName.get(part.functionCall.name) ?? [];
        queue.push(callId);
        pendingCallIdsByName.set(part.functionCall.name, queue);

        functionCalls.push({
          id: callId,
          name: part.functionCall.name,
          args: normalizeArgsRecord(part.functionCall.args),
        });
      }

      if (
        part.functionResponse &&
        typeof part.functionResponse.name === 'string' &&
        part.functionResponse.name
      ) {
        const queue = pendingCallIdsByName.get(part.functionResponse.name);
        const matchedFromQueue = queue && queue.length > 0 ? queue.shift() : undefined;
        const callId =
          typeof part.functionResponse.id === 'string' && part.functionResponse.id.trim().length > 0
            ? part.functionResponse.id
            : (matchedFromQueue ?? `adk-call-${++syntheticCallSeq}`);

        functionResponses.push({
          id: callId,
          name: part.functionResponse.name,
          content: serializeFunctionResponsePayload(part.functionResponse.response),
          raw: part.functionResponse.response,
        });
      }
    }

    const combinedText = textChunks.join('');

    if (functionCalls.length > 0) {
      chatMessages.push({
        id: nextMsgId(),
        role: 'assistant',
        content: combinedText,
        createdAt,
        toolCalls: functionCalls,
      });
      continue;
    }

    if (functionResponses.length > 0) {
      for (const fnRes of functionResponses) {
        chatMessages.push({
          id: nextMsgId(),
          role: 'tool',
          content: fnRes.content,
          createdAt,
          toolResult: {
            toolCallId: fnRes.id,
            name: fnRes.name,
            output: fnRes.raw,
          },
        });
      }
      if (combinedText.length > 0) {
        chatMessages.push({
          id: nextMsgId(),
          role: 'user',
          content: combinedText,
          createdAt,
        });
      }
      continue;
    }

    if (combinedText.length === 0) {
      continue;
    }

    const normalizedRole: AiChatMessage['role'] =
      rawRole === 'model' || rawRole === 'assistant'
        ? 'assistant'
        : rawRole === 'system'
          ? 'system'
          : 'user';

    chatMessages.push({
      id: nextMsgId(),
      role: normalizedRole,
      content: combinedText,
      createdAt,
    });
  }

  const messages: AiPromptMessage[] = chatMessages
    .filter((msg) => msg.role !== 'tool')
    .map((msg) => ({
      role: msg.role === 'assistant' ? 'assistant' : msg.role === 'system' ? 'system' : 'user',
      content: msg.content,
    }));

  return { chatMessages, messages };
}

/**
 * Extracts a JSON Schema response constraint from `llmRequest.config` when structured output
 * (`responseJsonSchema` or `responseSchema`) is requested.
 */
export function extractResponseConstraint(
  config: AdkGenerateContentConfig | undefined,
): object | undefined {
  if (!config) {
    return undefined;
  }
  const raw = config as Record<string, unknown>;
  if (isPlainRecord(raw['responseJsonSchema'])) {
    return raw['responseJsonSchema'];
  }
  if (isPlainRecord(config.responseSchema)) {
    return geminiSchemaToJsonSchema(config.responseSchema);
  }
  return undefined;
}

/**
 * Translates an ADK `LlmRequest` into an `AiWireRequestContext<TConfig>` for `AiWireDriver.buildRequest()`.
 */
export function translateLlmRequestToWireContext<TConfig extends AiBaseHttpProviderConfig>(
  llmRequest: LlmRequest,
  config: TConfig,
  stream: boolean,
): AiWireRequestContext<TConfig> {
  const { chatMessages, messages } = translateAdkContentsToChatMessages(llmRequest);
  const tools = extractWireToolDescriptors(llmRequest);
  const responseConstraint = extractResponseConstraint(llmRequest.config);

  const sessionOptions: AiSessionOptions = {
    ...(typeof config.model === 'string' ? { model: config.model } : {}),
    ...(typeof llmRequest.config?.temperature === 'number'
      ? { temperature: llmRequest.config.temperature }
      : {}),
    ...(typeof llmRequest.config?.topK === 'number' ? { topK: llmRequest.config.topK } : {}),
  };

  return {
    config,
    messages,
    chatMessages,
    ...(tools.length > 0 ? { tools } : {}),
    ...(responseConstraint ? { responseConstraint } : {}),
    options: sessionOptions,
    stream,
  };
}

/**
 * Applies ADK generation config parameters (`temperature`, `maxOutputTokens`, `topP`,
 * `stopSequences`) onto the serialized wire request body for Anthropic, Ollama, and
 * OpenAI-compatible / generic drivers.
 */
export function applyGenerationConfigToWireBody(
  body: unknown,
  driverId: string,
  config: AdkGenerateContentConfig | undefined,
): unknown {
  if (!config || !isPlainRecord(body)) {
    return body;
  }

  const temperature = typeof config.temperature === 'number' ? config.temperature : undefined;
  const maxOutputTokens =
    typeof config.maxOutputTokens === 'number' ? config.maxOutputTokens : undefined;
  const topP = typeof config.topP === 'number' ? config.topP : undefined;
  const stopSequences =
    Array.isArray(config.stopSequences) && config.stopSequences.length > 0
      ? config.stopSequences
      : undefined;

  if (
    temperature === undefined &&
    maxOutputTokens === undefined &&
    topP === undefined &&
    stopSequences === undefined
  ) {
    return body;
  }

  if (driverId === 'ollama') {
    const existingOptions = isPlainRecord(body['options']) ? body['options'] : {};
    return {
      ...body,
      options: {
        ...existingOptions,
        ...(temperature !== undefined ? { temperature } : {}),
        ...(maxOutputTokens !== undefined ? { num_predict: maxOutputTokens } : {}),
        ...(topP !== undefined ? { top_p: topP } : {}),
        ...(stopSequences !== undefined ? { stop: stopSequences } : {}),
      },
    };
  }

  if (driverId === 'anthropic') {
    return {
      ...body,
      ...(maxOutputTokens !== undefined ? { max_tokens: maxOutputTokens } : {}),
      ...(temperature !== undefined ? { temperature } : {}),
      ...(topP !== undefined ? { top_p: topP } : {}),
      ...(stopSequences !== undefined ? { stop_sequences: stopSequences } : {}),
    };
  }

  if (driverId === 'openai-responses') {
    return {
      ...body,
      ...(temperature !== undefined ? { temperature } : {}),
      ...(maxOutputTokens !== undefined ? { max_output_tokens: maxOutputTokens } : {}),
      ...(topP !== undefined ? { top_p: topP } : {}),
    };
  }

  return {
    ...body,
    ...(temperature !== undefined ? { temperature } : {}),
    ...(maxOutputTokens !== undefined ? { max_tokens: maxOutputTokens } : {}),
    ...(topP !== undefined ? { top_p: topP } : {}),
    ...(stopSequences !== undefined ? { stop: stopSequences } : {}),
  };
}

/**
 * Converts accumulated `AiWireUsage` token counts into ADK `LlmResponse.usageMetadata`.
 */
export function buildLlmUsageMetadata(
  inputTokens: number | undefined,
  outputTokens: number | undefined,
  totalTokens: number | undefined,
): AdkUsageMetadata | undefined {
  const computedTotal =
    totalTokens ??
    (inputTokens !== undefined || outputTokens !== undefined
      ? (inputTokens ?? 0) + (outputTokens ?? 0)
      : undefined);

  if (inputTokens === undefined && outputTokens === undefined && computedTotal === undefined) {
    return undefined;
  }

  return {
    ...(inputTokens !== undefined ? { promptTokenCount: inputTokens } : {}),
    ...(outputTokens !== undefined ? { candidatesTokenCount: outputTokens } : {}),
    ...(computedTotal !== undefined ? { totalTokenCount: computedTotal } : {}),
  };
}

/**
 * Merges a single `AiWireUsage` snapshot into running token counters.
 */
export function accumulateWireUsage(
  usage: AiWireUsage,
  current: {
    inputTokens: number | undefined;
    outputTokens: number | undefined;
    totalTokens: number | undefined;
  },
): void {
  if (typeof usage.inputTokens === 'number') {
    current.inputTokens = usage.inputTokens;
  }
  if (typeof usage.outputTokens === 'number') {
    current.outputTokens = usage.outputTokens;
  }
  if (typeof usage.contextUsage === 'number') {
    current.totalTokens = usage.contextUsage;
  }
}

/**
 * Converts normalized `AiCitation[]` collected from an `AiWireDriver` into ADK
 * `LlmResponse.groundingMetadata` (`groundingChunks` and optional `groundingSupports`).
 */
export function buildLlmGroundingMetadata(
  citations: readonly AiCitation[],
): AdkGroundingMetadata | undefined {
  if (citations.length === 0) {
    return undefined;
  }

  const groundingChunks: NonNullable<AdkGroundingMetadata['groundingChunks']> = [];
  const groundingSupports: NonNullable<AdkGroundingMetadata['groundingSupports']> = [];

  for (const citation of citations) {
    const url =
      typeof citation.url === 'string' && citation.url.length > 0 ? citation.url : undefined;
    const title =
      typeof citation.title === 'string' && citation.title.length > 0 ? citation.title : undefined;
    const snippet =
      typeof citation.snippet === 'string' && citation.snippet.length > 0
        ? citation.snippet
        : undefined;
    const startIndex = typeof citation.startIndex === 'number' ? citation.startIndex : undefined;
    const endIndex = typeof citation.endIndex === 'number' ? citation.endIndex : undefined;

    if (url === undefined && title === undefined && snippet === undefined) {
      continue;
    }

    const chunkIndex = groundingChunks.length;
    if (url !== undefined) {
      groundingChunks.push({
        web: {
          uri: url,
          ...(title !== undefined ? { title } : {}),
        },
      });
    } else {
      groundingChunks.push({
        retrievedContext: {
          ...(title !== undefined ? { title } : {}),
          ...(snippet !== undefined ? { text: snippet } : {}),
        },
      });
    }

    const hasSegmentSpan = startIndex !== undefined || endIndex !== undefined;
    const needsSnippetSupport = url !== undefined && snippet !== undefined;
    if (hasSegmentSpan || needsSnippetSupport) {
      groundingSupports.push({
        segment: {
          ...(startIndex !== undefined ? { startIndex } : {}),
          ...(endIndex !== undefined ? { endIndex } : {}),
          ...(snippet !== undefined ? { text: snippet } : {}),
        },
        groundingChunkIndices: [chunkIndex],
      });
    }
  }

  if (groundingChunks.length === 0) {
    return undefined;
  }

  return {
    groundingChunks,
    ...(groundingSupports.length > 0 ? { groundingSupports } : {}),
  };
}
