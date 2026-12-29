import type { AiPromptInput, AiPromptMessage, AiSessionOptions } from '@angular-helpers/ai';
import type { AiSessionHistory } from './providers.types';

/**
 * Normalizes any `AiPromptInput` (plain string, single message, or message array)
 * into a list of `AiPromptMessage` entries.
 */
export function normalizePromptInputMessages(input: AiPromptInput): readonly AiPromptMessage[] {
  if (typeof input === 'string') {
    return [{ role: 'user', content: input }];
  }

  if (Array.isArray(input)) {
    return input.map((message) => ({
      role: message.role,
      content: Array.isArray(message.content) ? [...message.content] : message.content,
      ...(message.prefix !== undefined ? { prefix: message.prefix } : {}),
    }));
  }

  const single = input as AiPromptMessage;
  return [
    {
      role: single.role,
      content: Array.isArray(single.content) ? [...single.content] : single.content,
      ...(single.prefix !== undefined ? { prefix: single.prefix } : {}),
    },
  ];
}

function buildSeedMessages(
  systemPrompt?: string,
  initialPrompts?: readonly AiPromptMessage[],
): AiPromptMessage[] {
  const seed: AiPromptMessage[] = [];
  const hasInitial = Boolean(initialPrompts && initialPrompts.length > 0);
  const hasLeadingSystem = hasInitial && initialPrompts?.[0]?.role === 'system';

  if (systemPrompt && !hasLeadingSystem) {
    seed.push({ role: 'system', content: systemPrompt });
  }

  if (hasInitial && initialPrompts) {
    for (const message of initialPrompts) {
      seed.push({
        role: message.role,
        content: Array.isArray(message.content) ? [...message.content] : message.content,
        ...(message.prefix !== undefined ? { prefix: message.prefix } : {}),
      });
    }
  }

  return seed;
}

/**
 * Creates a per-session conversation history store for stateless HTTP or custom `AiProvider`
 * implementations so multi-turn chat (`injectChat`) replays prior turns even when the
 * underlying `AiSession` instance is reused across turns.
 */
export function createAiSessionHistory(
  options: Pick<AiSessionOptions, 'systemPrompt' | 'initialPrompts'> = {},
): AiSessionHistory {
  const messages: AiPromptMessage[] = buildSeedMessages(
    options.systemPrompt,
    options.initialPrompts,
  );

  return {
    getMessages(): readonly AiPromptMessage[] {
      return messages.slice();
    },

    buildRequestMessages(input: AiPromptInput): readonly AiPromptMessage[] {
      return [...messages, ...normalizePromptInputMessages(input)];
    },

    append(input: AiPromptInput): void {
      messages.push(...normalizePromptInputMessages(input));
    },

    commitTurn(input: AiPromptInput, assistantContent: string): void {
      messages.push(...normalizePromptInputMessages(input), {
        role: 'assistant',
        content: assistantContent,
      });
    },

    clone(): AiSessionHistory {
      return createAiSessionHistory({ initialPrompts: messages });
    },

    clear(): void {
      messages.length = 0;
    },
  };
}
