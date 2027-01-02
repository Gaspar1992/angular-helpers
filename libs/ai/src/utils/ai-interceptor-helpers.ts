import type {
  AiInterceptorOperation,
  AiInterceptorRequest,
  AiPromptInput,
  AiToolTurnInput,
} from '../models/ai.types';
import { promptInputToText } from './prompt-input';

/** @internal */
export function isStreamingAiOperation(operation: AiInterceptorOperation): boolean {
  return (
    operation === 'promptStreaming' ||
    operation === 'promptStructuredStreaming' ||
    operation === 'promptToolTurnStreaming'
  );
}

/** @internal */
export function isAsyncIterableValue(value: unknown): value is AsyncIterable<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Symbol.asyncIterator in value &&
    typeof (value as AsyncIterable<unknown>)[Symbol.asyncIterator] === 'function'
  );
}

/** @internal */
export function isThenableValue(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    'then' in value &&
    typeof (value as PromiseLike<unknown>).then === 'function'
  );
}

function isToolTurnInput(input: AiInterceptorRequest['input']): input is AiToolTurnInput {
  return (
    typeof input === 'object' &&
    input !== null &&
    !Array.isArray(input) &&
    'messages' in input &&
    Array.isArray((input as AiToolTurnInput).messages)
  );
}

/** @internal */
export function extractInterceptorInputText(input: AiInterceptorRequest['input']): string {
  if (typeof input === 'string') {
    return input;
  }
  if (Array.isArray(input)) {
    if (input.length === 0) {
      return '';
    }
    if (typeof input[0] === 'string') {
      return (input as readonly string[]).join('\n');
    }
    return promptInputToText(input as AiPromptInput);
  }
  if (isToolTurnInput(input)) {
    const parts: string[] = [];
    for (const msg of input.messages) {
      if (typeof msg.content === 'string' && msg.content.length > 0) {
        parts.push(msg.content);
      } else if (Array.isArray(msg.parts)) {
        for (const part of msg.parts) {
          if (part.type === 'text' && part.value.length > 0) {
            parts.push(part.value);
          }
        }
      }
    }
    return parts.join('\n');
  }
  return promptInputToText(input as AiPromptInput);
}
