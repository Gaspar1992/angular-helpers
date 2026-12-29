import { assertInInjectionContext, signal } from '@angular/core';
import type {
  AiChatHandle,
  AiChatMessage,
  AiChatOptions,
  AiChatStatus,
  AiPromptInput,
} from '../models/ai.types';
import { createAiSessionController } from '../utils/ai-session-controller';
import { extractPromptContentParts, promptInputToText } from '../utils/prompt-input';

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
  const status = signal<AiChatStatus>('ready');
  const error = signal<unknown>(null);

  let activeAbortController: AbortController | null = null;

  function stop(): void {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    const currentStatus = status();
    if (currentStatus === 'submitted' || currentStatus === 'streaming') {
      status.set('ready');
    }
  }

  const controller = createAiSessionController('injectChat', options, stop);

  function destroy(): void {
    controller.destroy();
  }

  function clear(): void {
    stop();
    messages.set([]);
    error.set(null);
    status.set('ready');
    controller.resetSession();
  }

  async function prepare(): Promise<void> {
    error.set(null);
    try {
      await controller.ensureSession();
    } catch (err) {
      error.set(err);
      status.set('error');
      throw err;
    }
  }

  async function streamAssistantTurn(promptInput: AiPromptInput): Promise<AiChatMessage | null> {
    error.set(null);
    activeAbortController?.abort();
    const abortController = new AbortController();
    activeAbortController = abortController;
    status.set('submitted');

    let assistantMessage: AiChatMessage | null = null;

    try {
      const session = await controller.ensureSession();
      if (abortController.signal.aborted) {
        return null;
      }

      const assistantId = generateId();
      let accumulated = '';

      for await (const chunk of session.promptStreaming(promptInput, {
        signal: abortController.signal,
      })) {
        if (abortController.signal.aborted) {
          return assistantMessage;
        }
        accumulated += chunk;
        if (!assistantMessage) {
          status.set('streaming');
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

      if (abortController.signal.aborted) {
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

      status.set('ready');
      return assistantMessage;
    } catch (err) {
      if (abortController.signal.aborted) {
        if (activeAbortController === abortController) {
          status.set('ready');
        }
        return assistantMessage;
      }
      error.set(err);
      status.set('error');
      throw err;
    } finally {
      if (activeAbortController === abortController) {
        activeAbortController = null;
      }
    }
  }

  async function sendMessage(input: AiPromptInput): Promise<AiChatMessage | null> {
    if (controller.isDestroyed()) {
      const destroyedError = new Error('injectChat: handle has been destroyed.');
      error.set(destroyedError);
      status.set('error');
      throw destroyedError;
    }

    const parts = extractPromptContentParts(input);
    const userMessage: AiChatMessage = {
      id: generateId(),
      role: 'user',
      content: promptInputToText(input),
      ...(parts ? { parts } : {}),
      createdAt: new Date(),
    };
    messages.update((current) => [...current, userMessage]);

    return streamAssistantTurn(input);
  }

  async function regenerate(): Promise<AiChatMessage | null> {
    if (controller.isDestroyed()) {
      const destroyedError = new Error('injectChat: handle has been destroyed.');
      error.set(destroyedError);
      status.set('error');
      throw destroyedError;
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

    const replayInput: AiPromptInput =
      lastUserMessage.parts && lastUserMessage.parts.length > 0
        ? [{ role: 'user', content: lastUserMessage.parts }]
        : lastUserMessage.content;

    return streamAssistantTurn(replayInput);
  }

  return {
    messages: messages.asReadonly(),
    status: status.asReadonly(),
    error: error.asReadonly(),
    availability: controller.availability,
    providerKind: controller.providerKind,
    downloadProgress: controller.downloadProgress,
    prepare,
    sendMessage,
    regenerate,
    stop,
    clear,
    destroy,
  };
}
