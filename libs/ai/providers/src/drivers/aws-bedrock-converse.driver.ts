import type {
  AiChatMessage,
  AiFinishReason,
  AiPromptContentPart,
  AiPromptMessage,
  AiProvider,
  AiSessionOptions,
  AiToolCall,
  AnyAiToolDescriptor,
} from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { encodeImagePart, hasMediaParts, wirePartsToText } from '../media-encoding';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import {
  AiProviderUnsupportedModalityError,
  type AiStreamFormat,
  type AiWireChunk,
  type AiWireContentPart,
  type AiWireRequest,
  type AiWireSampling,
  type AiWireToolCallDelta,
  type AwsBedrockConverseProviderConfig,
  type AwsBedrockSignedRequest,
} from '../providers.types';
import { resolveAiSampling } from '../sampling';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveJsonSchemaConstraint, resolveToolInputSchema } from '../tool-utils';
import {
  buildMultimodalWireRequest,
  buildWireChunk,
  buildWireUsage,
  isPlainRecord,
  partitionSystemMessages,
} from './driver-utils';

const STRUCTURED_OUTPUT_TOOL_NAME = 'json_response';

interface BedrockWireMessage {
  readonly role: 'user' | 'assistant';
  content: Record<string, unknown>[];
}

function resolveBedrockImageFormat(mimeType: string): 'png' | 'jpeg' | 'gif' | 'webp' {
  const normalized = mimeType.toLowerCase().split(';')[0].trim();
  if (normalized === 'image/jpeg' || normalized === 'image/jpg') {
    return 'jpeg';
  }
  if (normalized === 'image/gif') {
    return 'gif';
  }
  if (normalized === 'image/webp') {
    return 'webp';
  }
  return 'png';
}

function serializeBedrockWireParts(parts: readonly AiWireContentPart[]): Record<string, unknown>[] {
  return parts.map((part) => {
    if (part.type === 'text') {
      return { text: part.text };
    }
    if (part.type === 'image') {
      return {
        image: {
          format: resolveBedrockImageFormat(part.mimeType),
          source: {
            bytes: part.data,
          },
        },
      };
    }
    throw new AiProviderUnsupportedModalityError('aws-bedrock-converse', 'audio');
  });
}

function serializeBedrockWireContent(
  content: string | readonly AiWireContentPart[],
): Record<string, unknown>[] {
  if (typeof content === 'string') {
    return content.length > 0 ? [{ text: content }] : [];
  }
  const hasMedia = content.some((part) => part.type !== 'text');
  if (!hasMedia) {
    const text = wirePartsToText(content);
    return text.length > 0 ? [{ text }] : [];
  }
  return serializeBedrockWireParts(content);
}

async function serializeBedrockParts(
  parts: readonly AiPromptContentPart[],
): Promise<Record<string, unknown>[]> {
  const blocks: Record<string, unknown>[] = [];
  for (const part of parts) {
    if (part.type === 'audio') {
      throw new AiProviderUnsupportedModalityError('aws-bedrock-converse', 'audio');
    }
    if (part.type === 'text') {
      blocks.push({ text: part.value });
    } else {
      const encoded = await encodeImagePart(part, 'aws-bedrock-converse');
      blocks.push({
        image: {
          format: resolveBedrockImageFormat(encoded.mimeType),
          source: {
            bytes: encoded.base64,
          },
        },
      });
    }
  }
  return blocks;
}

function assertNoBedrockAudio(parts: readonly AiPromptContentPart[] | undefined): void {
  if (parts?.some((part) => part.type === 'audio')) {
    throw new AiProviderUnsupportedModalityError('aws-bedrock-converse', 'audio');
  }
}

function appendBedrockToolResult(serialized: BedrockWireMessage[], msg: AiChatMessage): void {
  const block: Record<string, unknown> = {
    toolResult: {
      toolUseId: msg.toolResult?.toolCallId ?? msg.id,
      content: [{ text: msg.content }],
      ...(msg.toolResult?.isError ? { status: 'error' } : {}),
    },
  };
  const prev = serialized[serialized.length - 1];
  if (prev && prev.role === 'user') {
    prev.content.push(block);
  } else {
    serialized.push({ role: 'user', content: [block] });
  }
}

function buildBedrockAssistantToolMessage(
  msg: AiChatMessage,
  prefixBlocks: Record<string, unknown>[],
): BedrockWireMessage {
  const blocks = [...prefixBlocks];
  for (const call of msg.toolCalls!) {
    blocks.push({
      toolUse: {
        toolUseId: call.id,
        name: call.name,
        input: call.args ?? {},
      },
    });
  }
  return { role: 'assistant', content: blocks };
}

function serializeBedrockChatMessagesSync(
  chatMessages: readonly AiChatMessage[],
  systemBlocks: Record<string, unknown>[],
  normalizedChatParts?: Readonly<Record<string, readonly AiWireContentPart[]>>,
): BedrockWireMessage[] {
  const serialized: BedrockWireMessage[] = [];

  for (const msg of chatMessages) {
    if (msg.role === 'system') {
      if (msg.content.length > 0) {
        systemBlocks.push({ text: msg.content });
      }
      continue;
    }

    if (msg.role === 'tool') {
      appendBedrockToolResult(serialized, msg);
      continue;
    }

    const parts = normalizedChatParts?.[msg.id];
    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      const prefix =
        parts && parts.length > 0
          ? serializeBedrockWireParts(parts)
          : msg.content.length > 0
            ? [{ text: msg.content }]
            : [];
      serialized.push(buildBedrockAssistantToolMessage(msg, prefix));
      continue;
    }

    serialized.push({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: parts ? serializeBedrockWireContent(parts) : [{ text: msg.content }],
    });
  }

  return serialized;
}

async function serializeBedrockChatMessagesAsync(
  chatMessages: readonly AiChatMessage[],
  systemBlocks: Record<string, unknown>[],
): Promise<BedrockWireMessage[]> {
  const serialized: BedrockWireMessage[] = [];

  for (const msg of chatMessages) {
    if (msg.role === 'system') {
      assertNoBedrockAudio(msg.parts);
      if (msg.content.length > 0) {
        systemBlocks.push({ text: msg.content });
      }
      continue;
    }

    if (msg.role === 'tool') {
      appendBedrockToolResult(serialized, msg);
      continue;
    }

    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      const prefix = hasMediaParts(msg.parts)
        ? await serializeBedrockParts(msg.parts!)
        : msg.content.length > 0
          ? [{ text: msg.content }]
          : [];
      serialized.push(buildBedrockAssistantToolMessage(msg, prefix));
      continue;
    }

    serialized.push({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: hasMediaParts(msg.parts)
        ? await serializeBedrockParts(msg.parts!)
        : [{ text: msg.content }],
    });
  }

  return serialized;
}

async function serializeBedrockPromptMessagesAsync(
  messages: readonly AiPromptMessage[],
  systemBlocks: Record<string, unknown>[],
): Promise<BedrockWireMessage[]> {
  const serialized: BedrockWireMessage[] = [];
  for (const msg of messages) {
    if (msg.role === 'system') {
      if (Array.isArray(msg.content)) {
        assertNoBedrockAudio(msg.content);
      }
      const text = promptInputToText(msg);
      if (text.length > 0) {
        systemBlocks.push({ text });
      }
    } else if (Array.isArray(msg.content) && hasMediaParts(msg.content)) {
      serialized.push({
        role: msg.role === 'assistant' ? 'assistant' : 'user',
        content: await serializeBedrockParts(msg.content),
      });
    } else {
      serialized.push({
        role: msg.role === 'assistant' ? 'assistant' : 'user',
        content: [{ text: promptInputToText(msg) }],
      });
    }
  }
  return serialized;
}

function buildBedrockEndpointUrl(
  config: AwsBedrockConverseProviderConfig,
  stream: boolean,
): string {
  const operation = stream ? 'converse-stream' : 'converse';
  const encodedModel = encodeURIComponent(config.model);

  if (config.baseUrl && config.baseUrl.trim().length > 0) {
    const base = trimTrailingSlash(config.baseUrl.trim());
    if (base.endsWith('/converse') || base.endsWith('/converse-stream')) {
      return base;
    }
    return `${base}/model/${encodedModel}/${operation}`;
  }

  const region = config.region?.trim();
  if (!region) {
    throw new Error(
      'AWS Bedrock Converse provider requires either a proxy "baseUrl" or an AWS "region" with a "signRequest" callback.',
    );
  }

  if (!config.signRequest && !config.getAuthHeaders) {
    throw new Error(
      'Direct AWS Bedrock Converse calls require a "signRequest" (or "getAuthHeaders") callback. Do not embed static AWS credentials in browser bundles; use a short-lived signer or a backend proxy "baseUrl".',
    );
  }

  return `https://bedrock-runtime.${region}.amazonaws.com/model/${encodedModel}/${operation}`;
}

function isSignedRequestObject(
  value: AwsBedrockSignedRequest | Record<string, string>,
): value is AwsBedrockSignedRequest {
  return (
    typeof value === 'object' &&
    value !== null &&
    'headers' in value &&
    typeof value.headers === 'object' &&
    value.headers !== null &&
    !Array.isArray(value.headers)
  );
}

function assembleBedrockRequest(
  config: AwsBedrockConverseProviderConfig,
  serializedMessages: BedrockWireMessage[],
  systemBlocks: Record<string, unknown>[],
  options: AiSessionOptions,
  samplingOverride: AiWireSampling | undefined,
  tools: readonly AnyAiToolDescriptor[] | undefined,
  responseConstraint: object | undefined,
  stream: boolean,
): AiWireRequest | Promise<AiWireRequest> {
  const url = buildBedrockEndpointUrl(config, stream);

  const inferenceConfig: Record<string, unknown> = {};
  if (typeof config.maxTokens === 'number' && Number.isFinite(config.maxTokens)) {
    inferenceConfig['maxTokens'] = config.maxTokens;
  }
  if (config.stopSequences && config.stopSequences.length > 0) {
    inferenceConfig['stopSequences'] = [...config.stopSequences];
  }

  const sampling = samplingOverride ?? resolveAiSampling(options.samplingMode);
  if (sampling) {
    if (sampling.temperature !== undefined) {
      inferenceConfig['temperature'] = Math.min(1, Math.max(0, sampling.temperature));
    }
    if (sampling.topP !== undefined) {
      inferenceConfig['topP'] = sampling.topP;
    }
  }

  const body: Record<string, unknown> = {
    messages: serializedMessages,
    ...(systemBlocks.length > 0 ? { system: systemBlocks } : {}),
    ...(Object.keys(inferenceConfig).length > 0 ? { inferenceConfig } : {}),
    ...(config.guardrailConfig ? { guardrailConfig: config.guardrailConfig } : {}),
    ...(config.additionalModelRequestFields
      ? { additionalModelRequestFields: config.additionalModelRequestFields }
      : {}),
  };

  if (tools && tools.length > 0) {
    body['toolConfig'] = {
      tools: tools.map((tool) => ({
        toolSpec: {
          name: tool.name,
          description: tool.description,
          inputSchema: {
            json: resolveToolInputSchema(tool),
          },
        },
      })),
    };
  } else if (responseConstraint) {
    body['toolConfig'] = {
      tools: [
        {
          toolSpec: {
            name: STRUCTURED_OUTPUT_TOOL_NAME,
            description: 'Return the structured JSON response matching the required schema.',
            inputSchema: {
              json: resolveJsonSchemaConstraint(responseConstraint),
            },
          },
        },
      ],
      toolChoice: {
        tool: {
          name: STRUCTURED_OUTPUT_TOOL_NAME,
        },
      },
    };
  }

  if (!config.signRequest) {
    return {
      url,
      method: 'POST',
      body,
    };
  }

  const signRequest = config.signRequest;
  const serializedBody = JSON.stringify(body);
  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...config.headers,
  };

  return Promise.resolve(
    signRequest({
      url,
      method: 'POST',
      headers: baseHeaders,
      body: serializedBody,
      ...(config.region !== undefined ? { region: config.region } : {}),
      service: 'bedrock',
    }),
  ).then((signed) => {
    if (isSignedRequestObject(signed)) {
      return {
        url: signed.url ?? url,
        method: 'POST',
        headers: signed.headers,
        body,
      };
    }
    return {
      url,
      method: 'POST',
      headers: signed,
      body,
    };
  });
}

function mapBedrockStopReason(raw: unknown): AiFinishReason | undefined {
  if (typeof raw !== 'string' || raw.length === 0) {
    return undefined;
  }
  switch (raw) {
    case 'end_turn':
    case 'stop_sequence':
      return 'stop';
    case 'max_tokens':
      return 'length';
    case 'tool_use':
      return 'tool-calls';
    case 'content_filtered':
    case 'guardrail_intervened':
      return 'content-filter';
    default:
      return 'other';
  }
}

function parseBedrockUsage(
  rawUsage: unknown,
  contextWindow?: number,
): ReturnType<typeof buildWireUsage> {
  if (!isPlainRecord(rawUsage)) {
    return undefined;
  }
  const inputTokens =
    typeof rawUsage['inputTokens'] === 'number' ? rawUsage['inputTokens'] : undefined;
  const outputTokens =
    typeof rawUsage['outputTokens'] === 'number' ? rawUsage['outputTokens'] : undefined;
  const totalTokens =
    typeof rawUsage['totalTokens'] === 'number' ? rawUsage['totalTokens'] : undefined;

  return buildWireUsage({
    inputTokens,
    outputTokens,
    contextUsage: totalTokens,
    contextWindow,
    deriveContextUsageFromTotal: true,
  });
}

function extractBedrockEventPayload(frame: Record<string, unknown>): {
  eventName?: string;
  payload: Record<string, unknown>;
  isException: boolean;
  exceptionType?: string;
} {
  const messageType = typeof frame['messageType'] === 'string' ? frame['messageType'] : undefined;
  const exceptionType =
    typeof frame['exceptionType'] === 'string' ? frame['exceptionType'] : undefined;
  const eventName = typeof frame['event'] === 'string' ? frame['event'] : undefined;
  const data = frame['data'];

  if (messageType === 'exception' || exceptionType !== undefined) {
    return {
      eventName,
      payload: isPlainRecord(data) ? data : frame,
      isException: true,
      exceptionType,
    };
  }

  if (eventName !== undefined && isPlainRecord(data)) {
    return { eventName, payload: data, isException: false };
  }

  const knownEvents = [
    'contentBlockStart',
    'contentBlockDelta',
    'contentBlockStop',
    'messageStart',
    'messageStop',
    'metadata',
  ];
  for (const key of knownEvents) {
    const nested = frame[key];
    if (isPlainRecord(nested)) {
      return { eventName: key, payload: nested, isException: false };
    }
  }

  const knownExceptions = [
    'internalServerException',
    'modelStreamErrorException',
    'throttlingException',
    'validationException',
    'serviceUnavailableException',
  ];
  for (const key of knownExceptions) {
    const nested = frame[key];
    if (isPlainRecord(nested)) {
      return { eventName: key, payload: nested, isException: true, exceptionType: key };
    }
  }

  return { payload: frame, isException: false };
}

function parseBedrockConverseFrame(
  frame: string | Record<string, unknown>,
  config: AwsBedrockConverseProviderConfig,
): AiWireChunk | null {
  if (typeof frame === 'string') {
    return null;
  }

  const { eventName, payload, isException, exceptionType } = extractBedrockEventPayload(frame);

  if (isException) {
    const message =
      typeof payload['message'] === 'string' && payload['message'].length > 0
        ? payload['message']
        : `AWS Bedrock Converse stream error (${exceptionType ?? 'exception'}).`;
    return {
      error: {
        message,
        ...(exceptionType !== undefined ? { code: exceptionType, type: exceptionType } : {}),
        raw: frame,
      },
    };
  }

  // 1. ConverseStream: contentBlockStart
  if (eventName === 'contentBlockStart') {
    const start = isPlainRecord(payload['start']) ? payload['start'] : undefined;
    const toolUse = start && isPlainRecord(start['toolUse']) ? start['toolUse'] : undefined;
    if (
      toolUse &&
      typeof toolUse['name'] === 'string' &&
      toolUse['name'] !== STRUCTURED_OUTPUT_TOOL_NAME
    ) {
      const index =
        typeof payload['contentBlockIndex'] === 'number' ? payload['contentBlockIndex'] : 0;
      const id =
        typeof toolUse['toolUseId'] === 'string' && toolUse['toolUseId'].length > 0
          ? toolUse['toolUseId']
          : undefined;
      return buildWireChunk(undefined, [], undefined, undefined, [
        {
          index,
          ...(id !== undefined ? { id } : {}),
          name: toolUse['name'],
        },
      ]);
    }
    return null;
  }

  // 2. ConverseStream: contentBlockDelta
  if (eventName === 'contentBlockDelta') {
    const delta = isPlainRecord(payload['delta']) ? payload['delta'] : undefined;
    if (!delta) {
      return null;
    }

    const text = typeof delta['text'] === 'string' ? delta['text'] : undefined;
    const toolCallDeltas: AiWireToolCallDelta[] = [];
    let reasoning: string | undefined;

    if (isPlainRecord(delta['toolUse']) && typeof delta['toolUse']['input'] === 'string') {
      const inputDelta = delta['toolUse']['input'];
      if (inputDelta.length > 0) {
        const index =
          typeof payload['contentBlockIndex'] === 'number' ? payload['contentBlockIndex'] : 0;
        toolCallDeltas.push({
          index,
          argumentsDelta: inputDelta,
        });
      }
    }

    if (isPlainRecord(delta['reasoningContent'])) {
      const reasoningContent = delta['reasoningContent'];
      if (typeof reasoningContent['text'] === 'string' && reasoningContent['text'].length > 0) {
        reasoning = reasoningContent['text'];
      }
    }

    return buildWireChunk(text, [], undefined, undefined, toolCallDeltas, reasoning);
  }

  // 3. ConverseStream: messageStop
  if (eventName === 'messageStop') {
    const finishReason = mapBedrockStopReason(payload['stopReason']);
    return buildWireChunk(undefined, [], undefined, finishReason);
  }

  // 4. ConverseStream: metadata (usage)
  if (eventName === 'metadata') {
    const usage = parseBedrockUsage(payload['usage'], config.contextWindow);
    return buildWireChunk(undefined, [], usage);
  }

  // 5. Non-streaming Converse JSON response: { output: { message: { content: [...] } }, stopReason, usage }
  const output = isPlainRecord(payload['output']) ? payload['output'] : undefined;
  const message = output && isPlainRecord(output['message']) ? output['message'] : undefined;
  const contentBlocks = Array.isArray(message?.['content']) ? message['content'] : [];

  const textParts: string[] = [];
  const reasoningParts: string[] = [];
  const toolCalls: AiToolCall[] = [];

  for (const rawBlock of contentBlocks) {
    if (!isPlainRecord(rawBlock)) {
      continue;
    }
    if (typeof rawBlock['text'] === 'string') {
      textParts.push(rawBlock['text']);
    } else if (
      isPlainRecord(rawBlock['toolUse']) &&
      typeof rawBlock['toolUse']['name'] === 'string'
    ) {
      const tu = rawBlock['toolUse'];
      if (tu['name'] === STRUCTURED_OUTPUT_TOOL_NAME) {
        textParts.push(JSON.stringify(tu['input'] ?? {}));
      } else {
        toolCalls.push({
          id: typeof tu['toolUseId'] === 'string' ? tu['toolUseId'] : '',
          name: tu['name'] as string,
          args: parseToolArgs(tu['input']),
        });
      }
    } else if (isPlainRecord(rawBlock['reasoningContent'])) {
      const rc = rawBlock['reasoningContent'];
      const reasoningText = isPlainRecord(rc['reasoningText']) ? rc['reasoningText'] : undefined;
      if (typeof reasoningText?.['text'] === 'string' && reasoningText['text'].length > 0) {
        reasoningParts.push(reasoningText['text']);
      } else if (typeof rc['text'] === 'string' && rc['text'].length > 0) {
        reasoningParts.push(rc['text']);
      }
    }
  }

  const combinedText = textParts.join('');
  const combinedReasoning = reasoningParts.join('');
  const finishReason = mapBedrockStopReason(payload['stopReason']);
  const usage = parseBedrockUsage(payload['usage'], config.contextWindow);

  return buildWireChunk(
    combinedText.length > 0 ? combinedText : undefined,
    toolCalls,
    usage,
    finishReason,
    [],
    combinedReasoning.length > 0 ? combinedReasoning : undefined,
  );
}

/**
 * Protocol driver for AWS Bedrock Converse (`/model/{modelId}/converse`) and
 * ConverseStream (`/model/{modelId}/converse-stream`) endpoints.
 *
 * Supports binary AWS EventStream (`application/vnd.amazon.eventstream`), SSE/NDJSON
 * proxy streams, non-streaming JSON responses, native tool use, structured outputs,
 * and an injectable `signRequest` callback for SigV4 or custom proxy authentication.
 */
export const awsBedrockConverseWireDriver =
  defineAiProviderDriver<AwsBedrockConverseProviderConfig>({
    id: 'aws-bedrock-converse',
    streamFormat: 'aws-eventstream',
    supportsToolCalling: true,
    supportedModalities: ['text', 'image'],
    resolveStreamFormat(response, _config, stream): AiStreamFormat {
      if (!stream) {
        return 'json';
      }
      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      if (contentType.includes('application/vnd.amazon.eventstream')) {
        return 'aws-eventstream';
      }
      if (contentType.includes('text/event-stream')) {
        return 'sse';
      }
      if (contentType.includes('ndjson')) {
        return 'ndjson';
      }
      if (contentType.includes('application/json')) {
        return 'json';
      }
      return 'aws-eventstream';
    },
    buildRequest(ctx) {
      const systemBlocks: Record<string, unknown>[] = [];

      const built = buildMultimodalWireRequest<
        AwsBedrockConverseProviderConfig,
        BedrockWireMessage[]
      >(ctx, {
        serializeChatSync: (chatMessages, normalizedChatParts) =>
          serializeBedrockChatMessagesSync(chatMessages, systemBlocks, normalizedChatParts),
        serializeNormalized: (normalizedMessages) =>
          partitionSystemMessages(
            normalizedMessages,
            systemBlocks,
            (msg) => ({
              text: typeof msg.content === 'string' ? msg.content : wirePartsToText(msg.content),
            }),
            (msg) => ({
              role: msg.role === 'assistant' ? 'assistant' : 'user',
              content: serializeBedrockWireContent(msg.content),
            }),
          ),
        serializePlainPrompt: (messages) =>
          partitionSystemMessages(
            messages,
            systemBlocks,
            (msg) => ({ text: promptInputToText(msg) }),
            (msg) => ({
              role: msg.role === 'assistant' ? 'assistant' : 'user',
              content: [{ text: promptInputToText(msg) }],
            }),
          ),
        serializeChatAsync: (chatMessages) =>
          serializeBedrockChatMessagesAsync(chatMessages, systemBlocks),
        serializePromptAsync: (messages) =>
          serializeBedrockPromptMessagesAsync(messages, systemBlocks),
        assemble: (serializedMessages) =>
          assembleBedrockRequest(
            ctx.config,
            serializedMessages,
            systemBlocks,
            ctx.options,
            ctx.sampling,
            ctx.tools,
            ctx.responseConstraint,
            ctx.stream,
          ) as AiWireRequest,
      });

      return built;
    },
    parseFrame(frame, config) {
      return parseBedrockConverseFrame(frame, config);
    },
  });

/**
 * Creates an `AiProvider` targeting AWS Bedrock Converse and ConverseStream APIs.
 */
export function createAwsBedrockConverseProvider(
  config: AwsBedrockConverseProviderConfig,
): AiProvider {
  return createAiProvider(awsBedrockConverseWireDriver, config);
}
