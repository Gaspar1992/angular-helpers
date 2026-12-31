import type { AiFinishReason, AiPromptMessage, AiToolCall } from '@angular-helpers/ai';
import type { AiWireChunk, AiWireUsage } from '../providers.types';
import { promptInputToText } from '../session-history';

/**
 * Maps plain `AiPromptMessage` entries into `{ role, content }` objects using `promptInputToText`.
 */
export function mapPlainPromptMessages(
  messages: readonly AiPromptMessage[],
): Array<{ readonly role: AiPromptMessage['role']; readonly content: string }> {
  return messages.map((msg) => ({
    role: msg.role,
    content: promptInputToText(msg),
  }));
}

/**
 * Assembles a normalized `AiWireChunk` from parsed frame components, returning `null`
 * when text, tool calls, usage, and finish reason are all absent.
 */
export function buildWireChunk(
  text: string | undefined,
  toolCalls: readonly AiToolCall[] = [],
  usage?: AiWireUsage,
  finishReason?: AiFinishReason,
): AiWireChunk | null {
  if (
    text === undefined &&
    toolCalls.length === 0 &&
    usage === undefined &&
    finishReason === undefined
  ) {
    return null;
  }

  return {
    ...(text !== undefined ? { text } : {}),
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
    ...(usage !== undefined ? { usage } : {}),
    ...(finishReason !== undefined ? { finishReason } : {}),
  };
}
