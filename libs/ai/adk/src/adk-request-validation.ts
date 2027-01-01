import type { Runner } from '@google/adk';
import type {
  AdkRequestContentPart,
  AdkRequestMessage,
  AdkRequestToolResult,
  AdkValidatedRequest,
} from './adk.types';

type AdkNewMessageContent = Parameters<Runner['runEphemeral']>[0]['newMessage'];
type AdkContentPart = NonNullable<NonNullable<AdkNewMessageContent>['parts']>[number];

const ALLOWED_ROLES = new Set<AdkRequestMessage['role']>(['system', 'user', 'assistant', 'tool']);
const DEFAULT_MAX_BODY_BYTES = 262_144; // 256 KiB
const DEFAULT_MAX_MESSAGES = 100;
const DEFAULT_MAX_MESSAGE_LENGTH = 32_000;
const DEFAULT_MAX_PARTS_PER_MESSAGE = 16;
const DEFAULT_MAX_MEDIA_PART_BYTES = 10 * 1024 * 1024; // 10 MiB
const DEFAULT_MAX_TOTAL_MEDIA_BYTES = 20 * 1024 * 1024; // 20 MiB
const DEFAULT_MAX_STATE_DELTA_KEYS = 32;
const DEFAULT_MAX_STATE_DELTA_DEPTH = 4;
const DEFAULT_MAX_STATE_DELTA_BYTES = 16 * 1024; // 16 KiB
const MAX_SESSION_ID_LENGTH = 256;
const MAX_TOOL_IDENTIFIER_LENGTH = 256;
const SAFE_SESSION_ID_PATTERN = /^[A-Za-z0-9._:@/-]+$/;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const ADK_REQUEST_CONFIRMATION_TOOL = 'adk_request_confirmation';
const FORBIDDEN_STATE_DELTA_PREFIX_PATTERN = /^(?:app|user|temp):/i;
const FORBIDDEN_STATE_DELTA_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const UTF8_ENCODER = new TextEncoder();
const DEFAULT_ALLOWED_CLIENT_TOOL_NAMES = [ADK_REQUEST_CONFIRMATION_TOOL] as const;

const DEFAULT_ALLOWED_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
] as const;

const DEFAULT_ALLOWED_AUDIO_MIME_TYPES = [
  'audio/wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'audio/flac',
  'audio/webm',
  'audio/aac',
  'audio/mp4',
] as const;

/** Validation error carrying an HTTP status code for safe JSON error responses. */
export class AdkRequestValidationError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'AdkRequestValidationError';
    this.status = status;
  }
}

export interface AdkRequestValidationLimits {
  readonly maxBodyBytes?: number;
  readonly maxMessages?: number;
  readonly maxMessageLength?: number;
  readonly maxPartsPerMessage?: number;
  readonly maxMediaPartBytes?: number;
  readonly maxTotalMediaBytes?: number;
  readonly allowedImageMimeTypes?: readonly string[];
  readonly allowedAudioMimeTypes?: readonly string[];
  readonly allowedStateDeltaKeys?: readonly string[];
  readonly maxStateDeltaKeys?: number;
  readonly maxStateDeltaDepth?: number;
  readonly maxStateDeltaBytes?: number;
  readonly allowedClientToolNames?: readonly string[];
}

export function resolveMaxBodyBytes(configured: number | undefined): number {
  const value = configured ?? DEFAULT_MAX_BODY_BYTES;
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(
      `Invalid "maxBodyBytes": expected a positive integer, received ${String(value)}.`,
    );
  }
  return value;
}

export function parseContentLengthHeader(
  raw: string | readonly string[] | null | undefined,
): number | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return undefined;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

async function readBoundedRequestText(req: Request, maxBodyBytes: number): Promise<string> {
  const contentLength = parseContentLengthHeader(req.headers.get('content-length'));
  if (contentLength !== undefined && contentLength > maxBodyBytes) {
    await req.body?.cancel().catch(() => undefined);
    throw new AdkRequestValidationError(
      `Request body exceeds maximum size of ${maxBodyBytes} bytes.`,
      413,
    );
  }

  if (req.body) {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (!value || value.byteLength === 0) {
          continue;
        }
        totalBytes += value.byteLength;
        if (totalBytes > maxBodyBytes) {
          await reader.cancel();
          throw new AdkRequestValidationError(
            `Request body exceeds maximum size of ${maxBodyBytes} bytes.`,
            413,
          );
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    const combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder().decode(combined);
  }

  const buffer = await req.arrayBuffer();
  if (buffer.byteLength > maxBodyBytes) {
    throw new AdkRequestValidationError(
      `Request body exceeds maximum size of ${maxBodyBytes} bytes.`,
      413,
    );
  }
  return new TextDecoder().decode(buffer);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isForbiddenStateDeltaKey(key: string): boolean {
  return (
    FORBIDDEN_STATE_DELTA_KEYS.has(key) || FORBIDDEN_STATE_DELTA_PREFIX_PATTERN.test(key.trim())
  );
}

function assertSafeStateDeltaValue(value: unknown, currentDepth: number, maxDepth: number): void {
  if (value === null || typeof value !== 'object') {
    return;
  }
  if (currentDepth >= maxDepth) {
    throw new AdkRequestValidationError(
      `"stateDelta" exceeds maximum nesting depth of ${maxDepth}.`,
    );
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      assertSafeStateDeltaValue(item, currentDepth + 1, maxDepth);
    }
    return;
  }
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_STATE_DELTA_KEYS.has(key)) {
      throw new AdkRequestValidationError(
        `Forbidden key "${key}" is not allowed inside "stateDelta".`,
      );
    }
    assertSafeStateDeltaValue((value as Record<string, unknown>)[key], currentDepth + 1, maxDepth);
  }
}

function validateStateDelta(
  raw: unknown,
  limits: AdkRequestValidationLimits,
): Record<string, unknown> | undefined {
  if (!isPlainObject(raw)) {
    throw new AdkRequestValidationError('"stateDelta" must be a plain JSON object.');
  }

  const keys = Object.keys(raw);
  if (keys.length === 0) {
    return undefined;
  }

  const maxKeys = limits.maxStateDeltaKeys ?? DEFAULT_MAX_STATE_DELTA_KEYS;
  const maxDepth = limits.maxStateDeltaDepth ?? DEFAULT_MAX_STATE_DELTA_DEPTH;
  const maxBytes = limits.maxStateDeltaBytes ?? DEFAULT_MAX_STATE_DELTA_BYTES;

  if (keys.length > maxKeys) {
    throw new AdkRequestValidationError(
      `Too many keys in "stateDelta": received ${keys.length}, maximum is ${maxKeys}.`,
    );
  }

  const allowedKeys =
    limits.allowedStateDeltaKeys !== undefined
      ? new Set(limits.allowedStateDeltaKeys.filter((key) => !isForbiddenStateDeltaKey(key)))
      : undefined;

  const sanitized: Record<string, unknown> = {};
  for (const key of keys) {
    if (FORBIDDEN_STATE_DELTA_KEYS.has(key)) {
      throw new AdkRequestValidationError(`Forbidden key "${key}" is not allowed in "stateDelta".`);
    }
    if (FORBIDDEN_STATE_DELTA_PREFIX_PATTERN.test(key.trim())) {
      throw new AdkRequestValidationError(
        `Scoped state key "${key}" is not allowed from untrusted clients.`,
      );
    }
    if (allowedKeys !== undefined && !allowedKeys.has(key)) {
      if (limits.allowedStateDeltaKeys!.length === 0) {
        throw new AdkRequestValidationError('Client "stateDelta" is not enabled on this endpoint.');
      }
      throw new AdkRequestValidationError(`Key "${key}" is not allowed in "stateDelta".`);
    }

    const value = raw[key];
    assertSafeStateDeltaValue(value, 1, maxDepth);
    sanitized[key] = value;
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(sanitized) ?? '';
  } catch {
    throw new AdkRequestValidationError('"stateDelta" must be JSON-serializable.');
  }

  const byteLength = UTF8_ENCODER.encode(serialized).byteLength;
  if (byteLength > maxBytes) {
    throw new AdkRequestValidationError(
      `"stateDelta" exceeds maximum serialized size of ${maxBytes} bytes.`,
    );
  }

  return sanitized;
}

function estimateBase64DecodedBytes(base64: string): number {
  let padding = 0;
  if (base64.endsWith('==')) {
    padding = 2;
  } else if (base64.endsWith('=')) {
    padding = 1;
  }
  return Math.floor((base64.length * 3) / 4) - padding;
}

function validateToolResult(
  raw: unknown,
  maxMessageLength: number,
  allowedClientToolNames: ReadonlySet<string>,
): AdkRequestToolResult {
  if (!isPlainObject(raw)) {
    throw new AdkRequestValidationError('"toolResult" must be a JSON object.');
  }

  const rawId = raw['toolCallId'];
  if (
    typeof rawId !== 'string' ||
    rawId.trim().length === 0 ||
    rawId.length > MAX_TOOL_IDENTIFIER_LENGTH
  ) {
    throw new AdkRequestValidationError(
      '"toolResult.toolCallId" must be a non-empty string up to 256 characters.',
    );
  }

  const rawName = raw['name'];
  if (
    typeof rawName !== 'string' ||
    rawName.trim().length === 0 ||
    rawName.length > MAX_TOOL_IDENTIFIER_LENGTH
  ) {
    throw new AdkRequestValidationError(
      '"toolResult.name" must be a non-empty string up to 256 characters.',
    );
  }

  const error = raw['error'];
  if (error !== undefined && (typeof error !== 'string' || error.length > maxMessageLength)) {
    throw new AdkRequestValidationError(
      `"toolResult.error" must be a string up to ${maxMessageLength} characters.`,
    );
  }

  const isError = raw['isError'];
  if (isError !== undefined && typeof isError !== 'boolean') {
    throw new AdkRequestValidationError('"toolResult.isError" must be a boolean.');
  }

  const denied = raw['denied'];
  if (denied !== undefined && typeof denied !== 'boolean') {
    throw new AdkRequestValidationError('"toolResult.denied" must be a boolean.');
  }

  const denialReason = raw['denialReason'];
  if (
    denialReason !== undefined &&
    (typeof denialReason !== 'string' || denialReason.length > maxMessageLength)
  ) {
    throw new AdkRequestValidationError(
      `"toolResult.denialReason" must be a string up to ${maxMessageLength} characters.`,
    );
  }

  if (raw['output'] !== undefined) {
    let serialized: string;
    try {
      serialized = JSON.stringify(raw['output']) ?? '';
    } catch {
      throw new AdkRequestValidationError('"toolResult.output" must be JSON-serializable.');
    }
    if (serialized.length > maxMessageLength) {
      throw new AdkRequestValidationError(
        `"toolResult.output" exceeds maximum length of ${maxMessageLength} characters.`,
      );
    }
  }

  const trimmedId = rawId.trim();
  const trimmedName = rawName.trim();
  if (!allowedClientToolNames.has(trimmedName)) {
    throw new AdkRequestValidationError(`Tool result for "${trimmedName}" is not allowed.`, 403);
  }

  return {
    toolCallId: trimmedId,
    name: trimmedName,
    ...(raw['output'] !== undefined ? { output: raw['output'] } : {}),
    ...(error !== undefined ? { error } : {}),
    ...(isError !== undefined ? { isError } : {}),
    ...(denied !== undefined ? { denied } : {}),
    ...(denialReason !== undefined ? { denialReason } : {}),
  };
}

interface MediaValidationContext {
  readonly maxMessageLength: number;
  readonly maxPartsPerMessage: number;
  readonly maxMediaPartBytes: number;
  readonly maxTotalMediaBytes: number;
  readonly allowedImageMimeTypes: ReadonlySet<string>;
  readonly allowedAudioMimeTypes: ReadonlySet<string>;
  totalMediaBytes: number;
}

function validateMessageParts(
  rawParts: unknown,
  mediaCtx: MediaValidationContext,
): AdkRequestContentPart[] {
  if (!Array.isArray(rawParts)) {
    throw new AdkRequestValidationError('Message "parts" must be an array.');
  }
  if (rawParts.length > mediaCtx.maxPartsPerMessage) {
    throw new AdkRequestValidationError(
      `Too many message parts: received ${rawParts.length}, maximum is ${mediaCtx.maxPartsPerMessage}.`,
    );
  }

  const parts: AdkRequestContentPart[] = [];
  for (const rawPart of rawParts) {
    if (!isPlainObject(rawPart)) {
      throw new AdkRequestValidationError('Each entry in message "parts" must be an object.');
    }
    const type = rawPart['type'];
    if (type === 'text') {
      const value = rawPart['value'];
      if (typeof value !== 'string') {
        throw new AdkRequestValidationError('Text parts must include a string "value".');
      }
      if (value.length > mediaCtx.maxMessageLength) {
        throw new AdkRequestValidationError(
          `Text part exceeds maximum length of ${mediaCtx.maxMessageLength} characters.`,
        );
      }
      parts.push({ type: 'text', value });
      continue;
    }

    if (type === 'image' || type === 'audio') {
      const rawMimeType = rawPart['mimeType'];
      if (typeof rawMimeType !== 'string' || rawMimeType.trim().length === 0) {
        throw new AdkRequestValidationError(
          `Media part of type "${type}" must include a non-empty string "mimeType".`,
        );
      }
      const mimeType = rawMimeType.trim().toLowerCase();
      const allowlist =
        type === 'image' ? mediaCtx.allowedImageMimeTypes : mediaCtx.allowedAudioMimeTypes;
      if (!allowlist.has(mimeType)) {
        throw new AdkRequestValidationError(`Unsupported ${type} MIME type "${mimeType}".`);
      }

      const data = rawPart['data'];
      if (
        typeof data !== 'string' ||
        data.length === 0 ||
        data.length % 4 !== 0 ||
        !BASE64_PATTERN.test(data)
      ) {
        throw new AdkRequestValidationError(
          `Media part of type "${type}" must include valid base64 "data".`,
        );
      }

      const decodedBytes = estimateBase64DecodedBytes(data);
      if (decodedBytes <= 0) {
        throw new AdkRequestValidationError(`Media part of type "${type}" must not be empty.`);
      }
      if (decodedBytes > mediaCtx.maxMediaPartBytes) {
        throw new AdkRequestValidationError(
          `Media part of type "${type}" exceeds maximum size of ${mediaCtx.maxMediaPartBytes} bytes.`,
        );
      }
      mediaCtx.totalMediaBytes += decodedBytes;
      if (mediaCtx.totalMediaBytes > mediaCtx.maxTotalMediaBytes) {
        throw new AdkRequestValidationError(
          `Total media payload exceeds maximum size of ${mediaCtx.maxTotalMediaBytes} bytes.`,
        );
      }

      parts.push({ type, mimeType, data });
      continue;
    }

    throw new AdkRequestValidationError(
      'Each message part must have a valid "type" ("text", "image", or "audio").',
    );
  }

  return parts;
}

/**
 * Validates and sanitizes an optional `sessionId` string.
 * Rejects control characters, whitespace, path traversal (`..`), and overly long IDs.
 */
export function sanitizeSessionId(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (typeof raw !== 'string') {
    throw new AdkRequestValidationError('Invalid "sessionId": expected a non-empty string.');
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (
    trimmed.length > MAX_SESSION_ID_LENGTH ||
    trimmed.includes('..') ||
    !SAFE_SESSION_ID_PATTERN.test(trimmed)
  ) {
    throw new AdkRequestValidationError(
      'Invalid "sessionId": must be 1–256 safe identifier characters without path traversal.',
    );
  }
  return trimmed;
}

/**
 * Parses and validates an incoming Web `Request` payload for an ADK endpoint.
 * Intentionally ignores any client-supplied `userId`, `apiKey`, or credential fields.
 */
export async function validateAdkRequest(
  req: Request,
  limits: AdkRequestValidationLimits = {},
): Promise<AdkValidatedRequest> {
  const maxBodyBytes = resolveMaxBodyBytes(limits.maxBodyBytes);

  if (req.method.toUpperCase() !== 'POST') {
    throw new AdkRequestValidationError('Method not allowed. Use POST.', 405);
  }

  let rawText: string;
  try {
    rawText = await readBoundedRequestText(req, maxBodyBytes);
  } catch (error: unknown) {
    if (error instanceof AdkRequestValidationError) {
      throw error;
    }
    throw new AdkRequestValidationError('Invalid JSON request body.');
  }

  let rawBody: unknown;
  try {
    rawBody = JSON.parse(rawText);
  } catch {
    throw new AdkRequestValidationError('Invalid JSON request body.');
  }

  if (!isPlainObject(rawBody)) {
    throw new AdkRequestValidationError('Request body must be a JSON object.');
  }

  const maxMessages = limits.maxMessages ?? DEFAULT_MAX_MESSAGES;
  const maxMessageLength = limits.maxMessageLength ?? DEFAULT_MAX_MESSAGE_LENGTH;
  const mediaCtx: MediaValidationContext = {
    maxMessageLength,
    maxPartsPerMessage: limits.maxPartsPerMessage ?? DEFAULT_MAX_PARTS_PER_MESSAGE,
    maxMediaPartBytes: limits.maxMediaPartBytes ?? DEFAULT_MAX_MEDIA_PART_BYTES,
    maxTotalMediaBytes: limits.maxTotalMediaBytes ?? DEFAULT_MAX_TOTAL_MEDIA_BYTES,
    allowedImageMimeTypes: new Set(
      (limits.allowedImageMimeTypes ?? DEFAULT_ALLOWED_IMAGE_MIME_TYPES).map((m) =>
        m.trim().toLowerCase(),
      ),
    ),
    allowedAudioMimeTypes: new Set(
      (limits.allowedAudioMimeTypes ?? DEFAULT_ALLOWED_AUDIO_MIME_TYPES).map((m) =>
        m.trim().toLowerCase(),
      ),
    ),
    totalMediaBytes: 0,
  };
  const allowedClientToolNames = new Set(
    (limits.allowedClientToolNames ?? DEFAULT_ALLOWED_CLIENT_TOOL_NAMES)
      .map((name) => name.trim())
      .filter((name) => name.length > 0),
  );
  const seenToolCallIds = new Set<string>();

  const messages: AdkRequestMessage[] = [];
  if (rawBody['messages'] !== undefined) {
    if (!Array.isArray(rawBody['messages']) || rawBody['messages'].length === 0) {
      throw new AdkRequestValidationError('"messages" must be a non-empty array.');
    }
    if (rawBody['messages'].length > maxMessages) {
      throw new AdkRequestValidationError(
        `Too many messages: received ${rawBody['messages'].length}, maximum is ${maxMessages}.`,
      );
    }

    for (const entry of rawBody['messages']) {
      if (!isPlainObject(entry)) {
        throw new AdkRequestValidationError('Each entry in "messages" must be an object.');
      }
      const role = entry['role'];
      const rawContent = entry['content'];
      if (typeof role !== 'string' || !ALLOWED_ROLES.has(role as AdkRequestMessage['role'])) {
        throw new AdkRequestValidationError(
          'Each message must have a valid "role" ("system", "user", "assistant", or "tool").',
        );
      }

      const parts =
        entry['parts'] !== undefined ? validateMessageParts(entry['parts'], mediaCtx) : undefined;
      const toolResult =
        entry['toolResult'] !== undefined
          ? validateToolResult(entry['toolResult'], maxMessageLength, allowedClientToolNames)
          : undefined;
      if (toolResult !== undefined) {
        if (seenToolCallIds.has(toolResult.toolCallId)) {
          throw new AdkRequestValidationError(
            `Duplicate "toolResult.toolCallId" "${toolResult.toolCallId}" in request.`,
          );
        }
        seenToolCallIds.add(toolResult.toolCallId);
      }

      let content: string;
      if (typeof rawContent === 'string') {
        if (rawContent.length > maxMessageLength) {
          throw new AdkRequestValidationError(
            `Message content exceeds maximum length of ${maxMessageLength} characters.`,
          );
        }
        content = rawContent;
      } else if (
        rawContent === undefined &&
        (toolResult !== undefined || (parts && parts.length > 0))
      ) {
        content = '';
      } else {
        throw new AdkRequestValidationError('Each message must have a string "content".');
      }

      messages.push({
        role: role as AdkRequestMessage['role'],
        content,
        ...(parts && parts.length > 0 ? { parts } : {}),
        ...(toolResult !== undefined ? { toolResult } : {}),
      });
    }
  } else if (typeof rawBody['prompt'] === 'string') {
    const prompt = rawBody['prompt'];
    if (prompt.trim().length === 0) {
      throw new AdkRequestValidationError('"prompt" must be a non-empty string.');
    }
    if (prompt.length > maxMessageLength) {
      throw new AdkRequestValidationError(
        `Prompt exceeds maximum length of ${maxMessageLength} characters.`,
      );
    }
    messages.push({ role: 'user', content: prompt });
  } else {
    throw new AdkRequestValidationError(
      'Request body must include a non-empty "messages" array or "prompt" string.',
    );
  }

  const rawSessionId = rawBody['sessionId'] ?? req.headers.get('x-adk-session-id') ?? undefined;
  const sessionId = sanitizeSessionId(rawSessionId);

  const stream = rawBody['stream'] === undefined ? true : Boolean(rawBody['stream']);
  const stateless = rawBody['stateless'] === true;

  const stateDelta =
    rawBody['stateDelta'] !== undefined
      ? validateStateDelta(rawBody['stateDelta'], limits)
      : undefined;

  return {
    messages,
    ...(sessionId !== undefined ? { sessionId } : {}),
    stream,
    stateless,
    ...(stateDelta !== undefined ? { stateDelta } : {}),
  };
}

function buildConfirmationResponsePayload(
  toolResult: AdkRequestToolResult,
): Record<string, unknown> {
  if (toolResult.denied === true || toolResult.isError === true) {
    return {
      confirmed: false,
      ...(toolResult.denialReason ? { hint: toolResult.denialReason } : {}),
      ...(toolResult.error ? { error: toolResult.error } : {}),
    };
  }

  const output = toolResult.output;
  if (isPlainObject(output)) {
    const confirmed =
      typeof output['confirmed'] === 'boolean'
        ? output['confirmed']
        : typeof output['approved'] === 'boolean'
          ? output['approved']
          : true;
    return {
      ...output,
      confirmed,
    };
  }

  if (typeof output === 'boolean') {
    return { confirmed: output };
  }

  return {
    confirmed: true,
    ...(output !== undefined ? { payload: output } : {}),
  };
}

function buildFunctionResponsePayload(toolResult: AdkRequestToolResult): Record<string, unknown> {
  if (toolResult.name === ADK_REQUEST_CONFIRMATION_TOOL) {
    return buildConfirmationResponsePayload(toolResult);
  }

  if (toolResult.denied === true) {
    return {
      denied: true,
      ...(toolResult.denialReason ? { reason: toolResult.denialReason } : {}),
    };
  }

  if (toolResult.isError === true) {
    return {
      error: toolResult.error ?? 'Tool execution failed.',
    };
  }

  if (isPlainObject(toolResult.output)) {
    return toolResult.output;
  }

  return {
    result: toolResult.output ?? null,
  };
}

function collectTrailingToolResultMessages(
  messages: readonly AdkRequestMessage[],
): readonly AdkRequestMessage[] {
  const trailing: AdkRequestMessage[] = [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.role === 'tool' && msg.toolResult !== undefined) {
      trailing.push(msg);
    } else {
      break;
    }
  }
  trailing.reverse();
  return trailing;
}

function buildPartsForMessage(msg: AdkRequestMessage | undefined): AdkContentPart[] {
  if (!msg) {
    return [{ text: '' }];
  }

  if (msg.parts && msg.parts.length > 0) {
    const parts: AdkContentPart[] = [];
    let hasTextPart = false;

    for (const part of msg.parts) {
      if (part.type === 'text') {
        if (part.value.length > 0) {
          hasTextPart = true;
          parts.push({ text: part.value });
        }
      } else {
        parts.push({
          inlineData: {
            mimeType: part.mimeType,
            data: part.data,
          },
        });
      }
    }

    if (!hasTextPart && msg.content.length > 0) {
      parts.unshift({ text: msg.content });
    }

    return parts.length > 0 ? parts : [{ text: '' }];
  }

  return [{ text: msg.content }];
}

/**
 * Converts validated request messages into a Google GenAI `Content` object for ADK's `newMessage`.
 *
 * - In stateful mode, trailing `tool` messages carrying `toolResult` are mapped to ADK
 *   `functionResponse` parts (including `adk_request_confirmation` HITL resume). Otherwise,
 *   the latest `user` message (falling back to the last message) is converted into text and
 *   `inlineData` parts.
 * - In stateless mode, `functionResponse` parts are never emitted; single-message requests
 *   preserve their content parts directly while multi-message requests combine system/history
 *   context into text and preserve any validated `image` / `audio` parts as `inlineData`.
 */
export function buildAdkUserContent(
  messages: readonly AdkRequestMessage[],
  stateless: boolean,
): AdkNewMessageContent {
  if (!stateless) {
    const trailingToolResults = collectTrailingToolResultMessages(messages);
    if (trailingToolResults.length > 0) {
      const parts: AdkContentPart[] = trailingToolResults.map((msg) => ({
        functionResponse: {
          id: msg.toolResult!.toolCallId,
          name: msg.toolResult!.name,
          response: buildFunctionResponsePayload(msg.toolResult!),
        },
      }));
      return {
        role: 'user',
        parts,
      };
    }

    const latestUser = [...messages].reverse().find((m) => m.role === 'user');
    const chosen = latestUser ?? messages[messages.length - 1];
    return {
      role: 'user',
      parts: buildPartsForMessage(chosen),
    };
  }

  if (messages.length === 1) {
    return {
      role: 'user',
      parts: buildPartsForMessage(messages[0]),
    };
  }

  const text = messages
    .map((msg) => {
      if (msg.role === 'system') {
        return `System: ${msg.content}`;
      }
      if (msg.role === 'assistant') {
        return `Assistant: ${msg.content}`;
      }
      if (msg.role === 'tool') {
        return `Tool: ${msg.content}`;
      }
      return `User: ${msg.content}`;
    })
    .join('\n\n');

  const parts: AdkContentPart[] = [{ text }];
  for (const msg of messages) {
    if (!msg.parts) {
      continue;
    }
    for (const part of msg.parts) {
      if (part.type === 'image' || part.type === 'audio') {
        parts.push({
          inlineData: {
            mimeType: part.mimeType,
            data: part.data,
          },
        });
      }
    }
  }

  return {
    role: 'user',
    parts,
  };
}
