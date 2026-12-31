import type { AiPromptInput, AiPromptMessage } from '@angular-helpers/ai';

/**
 * Internal helper normalizing an `AiPromptMessage` to plain text, keeping
 * `@angular-helpers/ai/providers` free of top-level runtime imports from
 * `@angular-helpers/ai` (and `@angular/core`/`@angular/common`).
 */
export function promptInputToText(input: AiPromptMessage): string {
  const { content } = input;
  if (typeof content === 'string') {
    return content;
  }
  return content
    .filter(
      (part): part is { readonly type: 'text'; readonly value: string } => part.type === 'text',
    )
    .map((part) => part.value)
    .join('\n');
}

export interface AiSessionHistory {
  getMessages(nextInput?: AiPromptInput): readonly AiPromptMessage[];
  snapshot(): readonly AiPromptMessage[];
  commitTurn(userInput: AiPromptInput, assistantText: string): void;
  append(input: AiPromptInput): void;
  clone(): AiSessionHistory;
}

function normalizePromptInput(input: AiPromptInput): AiPromptMessage[] {
  if (typeof input === 'string') {
    return [{ role: 'user', content: input }];
  }
  if (Array.isArray(input)) {
    return input.map((msg) => ({ ...msg }));
  }
  return [{ ...(input as AiPromptMessage) }];
}

/**
 * Per-session multi-turn conversation history helper.
 * Ensures aborted or failed turns are never committed into subsequent requests.
 */
export function createAiSessionHistory(
  systemPrompt?: string,
  initialPrompts?: readonly AiPromptMessage[],
): AiSessionHistory {
  const entries: AiPromptMessage[] = [];

  if (systemPrompt && systemPrompt.trim().length > 0) {
    entries.push({ role: 'system', content: systemPrompt });
  }
  if (initialPrompts && initialPrompts.length > 0) {
    for (const msg of initialPrompts) {
      entries.push({ ...msg });
    }
  }

  return {
    getMessages(nextInput?: AiPromptInput): readonly AiPromptMessage[] {
      if (nextInput === undefined) {
        return entries.map((msg) => ({ ...msg }));
      }
      return [...entries.map((msg) => ({ ...msg })), ...normalizePromptInput(nextInput)];
    },
    snapshot(): readonly AiPromptMessage[] {
      return entries.map((msg) => ({ ...msg }));
    },
    commitTurn(userInput: AiPromptInput, assistantText: string): void {
      for (const msg of normalizePromptInput(userInput)) {
        entries.push({ role: msg.role, content: promptInputToText(msg) });
      }
      entries.push({ role: 'assistant', content: assistantText });
    },
    append(input: AiPromptInput): void {
      for (const msg of normalizePromptInput(input)) {
        entries.push(msg);
      }
    },
    clone(): AiSessionHistory {
      return createAiSessionHistory(undefined, entries);
    },
  };
}
