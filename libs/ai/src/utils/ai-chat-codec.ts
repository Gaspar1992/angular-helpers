import type {
  AiChatBinaryPartsPolicy,
  AiChatCodecOptions,
  AiChatMessage,
  AiChatRole,
  AiPromptAudioPart,
  AiPromptContentPart,
  AiPromptImagePart,
  AiSerializedChatMessage,
  AiSerializedChatMessages,
  AiToolCall,
  AiToolResult,
} from '../models/ai.types';

/** Current schema version emitted by `serializeChatMessages()`. */
export const AI_CHAT_PERSISTENCE_CODEC_VERSION = 1 as const;

const VALID_ROLES = new Set<AiChatRole>(['user', 'assistant', 'system', 'tool']);

function defaultBinaryPlaceholder(part: AiPromptImagePart | AiPromptAudioPart): string {
  return part.type === 'image' ? '[image attachment]' : '[audio attachment]';
}

function serializeParts(
  parts: readonly AiPromptContentPart[] | undefined,
  policy: AiChatBinaryPartsPolicy,
  binaryPlaceholder: (part: AiPromptImagePart | AiPromptAudioPart) => string,
): readonly AiPromptContentPart[] | undefined {
  if (!parts || parts.length === 0) {
    return undefined;
  }

  if (policy === 'preserve') {
    return parts.map((part) => ({ ...part }));
  }

  const serialized: AiPromptContentPart[] = [];
  for (const part of parts) {
    if (part.type === 'text') {
      serialized.push({ type: 'text', value: part.value });
    } else if (policy === 'placeholder') {
      serialized.push({ type: 'text', value: binaryPlaceholder(part) });
    }
  }

  return serialized.length > 0 ? serialized : undefined;
}

function serializeDate(value: Date): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  return new Date(0).toISOString();
}

function deserializeDate(value: unknown): Date {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? new Date(0) : new Date(value.getTime());
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return new Date(0);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deserializeParts(rawParts: unknown): readonly AiPromptContentPart[] | undefined {
  if (!Array.isArray(rawParts) || rawParts.length === 0) {
    return undefined;
  }

  const result: AiPromptContentPart[] = [];
  for (const rawPart of rawParts) {
    if (!isPlainRecord(rawPart) || typeof rawPart['type'] !== 'string') {
      continue;
    }
    const type = rawPart['type'];
    if (type === 'text' && typeof rawPart['value'] === 'string') {
      result.push({ type: 'text', value: rawPart['value'] });
    } else if (type === 'image' && 'value' in rawPart && rawPart['value'] !== undefined) {
      result.push({ type: 'image', value: rawPart['value'] as AiPromptImagePart['value'] });
    } else if (type === 'audio' && 'value' in rawPart && rawPart['value'] !== undefined) {
      result.push({ type: 'audio', value: rawPart['value'] as AiPromptAudioPart['value'] });
    }
  }

  return result.length > 0 ? result : undefined;
}

function deserializeToolCalls(rawCalls: unknown): readonly AiToolCall[] | undefined {
  if (!Array.isArray(rawCalls) || rawCalls.length === 0) {
    return undefined;
  }

  const calls: AiToolCall[] = [];
  for (const rawCall of rawCalls) {
    if (
      !isPlainRecord(rawCall) ||
      typeof rawCall['id'] !== 'string' ||
      typeof rawCall['name'] !== 'string'
    ) {
      continue;
    }
    calls.push({
      id: rawCall['id'],
      name: rawCall['name'],
      args: isPlainRecord(rawCall['args']) ? { ...rawCall['args'] } : {},
    });
  }

  return calls.length > 0 ? calls : undefined;
}

function deserializeToolResult(rawResult: unknown): AiToolResult | undefined {
  if (
    !isPlainRecord(rawResult) ||
    typeof rawResult['toolCallId'] !== 'string' ||
    typeof rawResult['name'] !== 'string'
  ) {
    return undefined;
  }

  return {
    toolCallId: rawResult['toolCallId'],
    name: rawResult['name'],
    ...('output' in rawResult && rawResult['output'] !== undefined
      ? { output: rawResult['output'] }
      : {}),
    ...(typeof rawResult['error'] === 'string' ? { error: rawResult['error'] } : {}),
    ...(typeof rawResult['isError'] === 'boolean' ? { isError: rawResult['isError'] } : {}),
    ...(typeof rawResult['denied'] === 'boolean' ? { denied: rawResult['denied'] } : {}),
    ...(typeof rawResult['denialReason'] === 'string'
      ? { denialReason: rawResult['denialReason'] }
      : {}),
  };
}

/**
 * Serializes `AiChatMessage` history into a versioned envelope with ISO-8601
 * timestamps and configurable handling for binary multimodal `parts`.
 */
export function serializeChatMessages(
  messages: readonly AiChatMessage[],
  options: AiChatCodecOptions = {},
): AiSerializedChatMessages {
  const policy: AiChatBinaryPartsPolicy = options.binaryParts ?? 'strip';
  const placeholderFn = options.binaryPlaceholder ?? defaultBinaryPlaceholder;

  const serializedMessages: AiSerializedChatMessage[] = messages.map((msg) => {
    const parts = serializeParts(msg.parts, policy, placeholderFn);
    return {
      id: msg.id,
      role: msg.role,
      content: msg.content,
      ...(parts ? { parts } : {}),
      ...(msg.toolCalls && msg.toolCalls.length > 0
        ? {
            toolCalls: msg.toolCalls.map((call) => ({
              id: call.id,
              name: call.name,
              args: { ...call.args },
            })),
          }
        : {}),
      ...(msg.toolResult ? { toolResult: { ...msg.toolResult } } : {}),
      createdAt: serializeDate(msg.createdAt),
    };
  });

  return {
    version: AI_CHAT_PERSISTENCE_CODEC_VERSION,
    messages: serializedMessages,
  };
}

/**
 * Deserializes a versioned `AiSerializedChatMessages` envelope (or JSON string)
 * back into `AiChatMessage[]` with valid `Date` instances for `createdAt`.
 */
export function deserializeChatMessages(payload: unknown): readonly AiChatMessage[] {
  let parsed: unknown = payload;
  if (typeof payload === 'string') {
    parsed = JSON.parse(payload);
  }

  if (!isPlainRecord(parsed)) {
    throw new Error('Invalid serialized chat messages payload: expected an object.');
  }

  const version = parsed['version'];
  if (version !== AI_CHAT_PERSISTENCE_CODEC_VERSION) {
    throw new Error(`Unsupported serialized chat messages version: ${String(version)}.`);
  }

  const rawMessages = parsed['messages'];
  if (!Array.isArray(rawMessages)) {
    throw new Error('Invalid serialized chat messages payload: "messages" must be an array.');
  }

  const messages: AiChatMessage[] = [];
  for (const raw of rawMessages) {
    if (
      !isPlainRecord(raw) ||
      typeof raw['id'] !== 'string' ||
      typeof raw['role'] !== 'string' ||
      !VALID_ROLES.has(raw['role'] as AiChatRole) ||
      typeof raw['content'] !== 'string'
    ) {
      throw new Error('Invalid serialized chat message entry.');
    }

    const parts = deserializeParts(raw['parts']);
    const toolCalls = deserializeToolCalls(raw['toolCalls']);
    const toolResult = deserializeToolResult(raw['toolResult']);

    messages.push({
      id: raw['id'],
      role: raw['role'] as AiChatRole,
      content: raw['content'],
      ...(parts ? { parts } : {}),
      ...(toolCalls ? { toolCalls } : {}),
      ...(toolResult ? { toolResult } : {}),
      createdAt: deserializeDate(raw['createdAt']),
    });
  }

  return messages;
}
