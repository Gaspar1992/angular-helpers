import type { AiPromptContentPart, AiPromptInput, AiPromptMessage } from '../models/ai.types';

function messageContentToText(content: AiPromptMessage['content']): string {
  if (typeof content === 'string') {
    return content;
  }

  const textParts: string[] = [];
  for (const part of content) {
    if (part.type === 'text') {
      textParts.push(part.value);
    }
  }
  return textParts.join('\n');
}

/**
 * Normalizes any `AiPromptInput` (plain string, single message, or multimodal message array)
 * into plain text by concatenating text content and omitting binary image/audio parts.
 *
 * Useful for custom fallback `AiProvider` implementations that only support text prompts.
 */
export function promptInputToText(input: AiPromptInput): string {
  if (typeof input === 'string') {
    return input;
  }

  if (Array.isArray(input)) {
    const texts: string[] = [];
    for (const message of input) {
      const text = messageContentToText(message.content);
      if (text.length > 0) {
        texts.push(text);
      }
    }
    return texts.join('\n');
  }

  return messageContentToText((input as AiPromptMessage).content);
}

/**
 * Extracts multimodal `AiPromptContentPart[]` from an `AiPromptInput` when any message
 * contains structured content parts. Returns `undefined` for plain string inputs or
 * messages with string-only content.
 */
export function extractPromptContentParts(
  input: AiPromptInput,
): readonly AiPromptContentPart[] | undefined {
  if (typeof input === 'string') {
    return undefined;
  }

  if (Array.isArray(input)) {
    const hasParts = input.some((message) => Array.isArray(message.content));
    if (!hasParts) {
      return undefined;
    }

    const parts: AiPromptContentPart[] = [];
    for (const message of input) {
      if (Array.isArray(message.content)) {
        parts.push(...message.content);
      } else if (message.content.length > 0) {
        parts.push({ type: 'text', value: message.content });
      }
    }
    return parts.length > 0 ? parts : undefined;
  }

  const single = input as AiPromptMessage;
  if (Array.isArray(single.content) && single.content.length > 0) {
    return [...single.content];
  }

  return undefined;
}
