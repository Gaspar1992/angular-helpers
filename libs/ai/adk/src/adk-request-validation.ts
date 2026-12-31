import type { Runner } from '@google/adk';
import type { AdkRequestMessage, AdkValidatedRequest } from './adk.types';

type AdkNewMessageContent = Parameters<Runner['runEphemeral']>[0]['newMessage'];

const ALLOWED_ROLES = new Set<AdkRequestMessage['role']>(['system', 'user', 'assistant', 'tool']);
const DEFAULT_MAX_MESSAGES = 100;
const DEFAULT_MAX_MESSAGE_LENGTH = 32_000;
const MAX_SESSION_ID_LENGTH = 256;
const SAFE_SESSION_ID_PATTERN = /^[A-Za-z0-9._:@/-]+$/;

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
  readonly maxMessages?: number;
  readonly maxMessageLength?: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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
  if (req.method.toUpperCase() !== 'POST') {
    throw new AdkRequestValidationError('Method not allowed. Use POST.', 405);
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    throw new AdkRequestValidationError('Invalid JSON request body.');
  }

  if (!isPlainObject(rawBody)) {
    throw new AdkRequestValidationError('Request body must be a JSON object.');
  }

  const maxMessages = limits.maxMessages ?? DEFAULT_MAX_MESSAGES;
  const maxMessageLength = limits.maxMessageLength ?? DEFAULT_MAX_MESSAGE_LENGTH;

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
      const content = entry['content'];
      if (typeof role !== 'string' || !ALLOWED_ROLES.has(role as AdkRequestMessage['role'])) {
        throw new AdkRequestValidationError(
          'Each message must have a valid "role" ("system", "user", "assistant", or "tool").',
        );
      }
      if (typeof content !== 'string') {
        throw new AdkRequestValidationError('Each message must have a string "content".');
      }
      if (content.length > maxMessageLength) {
        throw new AdkRequestValidationError(
          `Message content exceeds maximum length of ${maxMessageLength} characters.`,
        );
      }
      messages.push({ role: role as AdkRequestMessage['role'], content });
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

  let stateDelta: Record<string, unknown> | undefined;
  if (rawBody['stateDelta'] !== undefined) {
    if (!isPlainObject(rawBody['stateDelta'])) {
      throw new AdkRequestValidationError('"stateDelta" must be a plain JSON object.');
    }
    stateDelta = rawBody['stateDelta'];
  }

  return {
    messages,
    ...(sessionId !== undefined ? { sessionId } : {}),
    stream,
    stateless,
    ...(stateDelta !== undefined ? { stateDelta } : {}),
  };
}

/**
 * Converts validated request messages into a Google GenAI `Content` object for ADK's `newMessage`.
 *
 * - In stateful mode, ADK's session service retains prior turns, so only the latest user message
 *   (falling back to the last message) is sent as `newMessage`.
 * - In stateless mode, if multiple messages are supplied, system/history context is combined
 *   so single-turn `runEphemeral` requests retain full prompt context.
 */
export function buildAdkUserContent(
  messages: readonly AdkRequestMessage[],
  stateless: boolean,
): AdkNewMessageContent {
  if (!stateless || messages.length === 1) {
    const latestUser = [...messages].reverse().find((m) => m.role === 'user');
    const chosen = latestUser ?? messages[messages.length - 1];
    return {
      role: 'user',
      parts: [{ text: chosen?.content ?? '' }],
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

  return {
    role: 'user',
    parts: [{ text }],
  };
}
