import { assertInInjectionContext, signal } from '@angular/core';
import type { AiChatHandle, AiChatMessage, AiChatOptions } from '../models/ai.types';
import { createAiStreamController } from '../utils/ai-stream-controller';

let fallbackIdCounter = 0;

function defaultGenerateId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  fallbackIdCounter += 1;
  return `ai-msg-${fallbackIdCounter}`;
}

/**
 * Signal-first multi-turn streaming chat primitive backed by either the browser's
 * built-in Prompt API or a configured fallback provider.
 *
 * Sessions are never auto-created in the constructor or an `effect()` so Chrome's
 * user-gesture requirement for `'downloadable'` models is always respected.
 * Call `prepare()` or `sendMessage()` from a user interaction.
 */
export function injectChat(options: AiChatOptions = {}): AiChatHandle {
  assertInInjectionContext(injectChat);

  const generateId = options.generateId ?? defaultGenerateId;

  const messages = signal<readonly AiChatMessage[]>(
    options.initialMessages ? [...options.initialMessages] : [],
  );

  const stream = createAiStreamController('injectChat', options);

  function clear(): void {
    stream.reset();
    messages.set([]);
    stream.resetSession();
  }

  async function streamAssistantTurn(promptInput: string): Promise<AiChatMessage | null> {
    let assistantMessage: AiChatMessage | null = null;

    return stream.run(
      async (session, signal, markStreaming) => {
        const assistantId = generateId();
        let accumulated = '';

        for await (const chunk of session.promptStreaming(promptInput, { signal })) {
          if (signal.aborted) {
            return assistantMessage;
          }
          accumulated += chunk;
          if (!assistantMessage) {
            markStreaming();
            assistantMessage = {
              id: assistantId,
              role: 'assistant',
              content: accumulated,
              createdAt: new Date(),
            };
            messages.update((current) => [...current, assistantMessage as AiChatMessage]);
          } else {
            const updated: AiChatMessage = {
              ...assistantMessage,
              content: accumulated,
            };
            assistantMessage = updated;
            messages.update((current) =>
              current.map((msg) => (msg.id === assistantId ? updated : msg)),
            );
          }
        }

        if (signal.aborted) {
          return assistantMessage;
        }

        if (!assistantMessage) {
          assistantMessage = {
            id: assistantId,
            role: 'assistant',
            content: '',
            createdAt: new Date(),
          };
          messages.update((current) => [...current, assistantMessage as AiChatMessage]);
        }

        return assistantMessage;
      },
      () => assistantMessage,
    );
  }

  async function sendMessage(content: string): Promise<AiChatMessage | null> {
    if (stream.isDestroyed()) {
      stream.fail(new Error('injectChat: handle has been destroyed.'));
    }

    const userMessage: AiChatMessage = {
      id: generateId(),
      role: 'user',
      content,
      createdAt: new Date(),
    };
    messages.update((current) => [...current, userMessage]);

    return streamAssistantTurn(content);
  }

  async function regenerate(): Promise<AiChatMessage | null> {
    if (stream.isDestroyed()) {
      stream.fail(new Error('injectChat: handle has been destroyed.'));
    }

    const current = messages();
    if (current.length === 0) {
      return null;
    }

    let trimmed = current;
    if (trimmed[trimmed.length - 1]?.role === 'assistant') {
      trimmed = trimmed.slice(0, -1);
      messages.set(trimmed);
    }

    let lastUserMessage: AiChatMessage | undefined;
    for (let i = trimmed.length - 1; i >= 0; i--) {
      if (trimmed[i].role === 'user') {
        lastUserMessage = trimmed[i];
        break;
      }
    }

    if (!lastUserMessage) {
      return null;
    }

    return streamAssistantTurn(lastUserMessage.content);
  }

  return {
    messages: messages.asReadonly(),
    status: stream.status,
    error: stream.error,
    availability: stream.availability,
    providerKind: stream.providerKind,
    downloadProgress: stream.downloadProgress,
    prepare: stream.prepare,
    sendMessage,
    regenerate,
    stop: stream.stop,
    clear,
    destroy: stream.destroy,
  };
}
