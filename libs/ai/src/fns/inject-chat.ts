import { assertInInjectionContext, signal } from '@angular/core';
import type {
  AiChatHandle,
  AiChatMessage,
  AiChatOptions,
  AiChatStatus,
  AiPromptInput,
  AiPromptMessage,
} from '../models/ai.types';
import {
  type StreamingMessageUpdater,
  createContextMetrics,
  createFallbackIdGenerator,
  createStreamingMessageUpdater,
  resolveInitialPrompts,
} from '../utils/ai-chat-helpers';
import { createAiChatPersistenceController } from '../utils/ai-chat-persistence-controller';
import { createAiSessionController } from '../utils/ai-session-controller';
import { extractPromptContentParts, promptInputToText } from '../utils/prompt-input';

const defaultGenerateId = createFallbackIdGenerator('ai-msg-');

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
  const { contextUsage, contextWindow, contextUtilization, syncContextMetrics } =
    createContextMetrics();

  let activeAbortController: AbortController | null = null;
  let activeStreamUpdater: StreamingMessageUpdater | null = null;
  let hasCleared = false;

  function stop(): void {
    if (activeStreamUpdater) {
      activeStreamUpdater.flush();
      activeStreamUpdater = null;
    }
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

  function hydrateMessages(nextMessages: readonly AiChatMessage[]): void {
    if (activeStreamUpdater) {
      activeStreamUpdater.cancel();
      activeStreamUpdater = null;
    }
    stop();
    hasCleared = true;
    messages.set([...nextMessages]);
    error.set(null);
    status.set('ready');
    syncContextMetrics(null);
    controller.resetSession();
  }

  const persistence = createAiChatPersistenceController({
    threadId: options.threadId,
    persistence: options.persistence,
    onHydrate: hydrateMessages,
    isDestroyed: () => controller.isDestroyed(),
  });

  function setMessages(nextMessages: readonly AiChatMessage[]): void {
    persistence.invalidatePendingLoads();
    persistence.clearError();
    hydrateMessages(nextMessages);
  }

  function destroy(): void {
    persistence.destroy();
    stop();
    syncContextMetrics(null);
    controller.destroy();
  }

  function clear(): void {
    persistence.invalidatePendingLoads();
    hydrateMessages([]);
    void persistence.clearThread();
  }

  async function prepare(): Promise<void> {
    error.set(null);
    try {
      const session = await controller.ensureSession(resolveInitialPrompts(messages(), hasCleared));
      syncContextMetrics(session);
    } catch (err) {
      error.set(err);
      status.set('error');
      throw err;
    }
  }

  async function streamAssistantTurn(
    promptInput: AiPromptInput,
    initialPrompts: readonly AiPromptMessage[] | undefined,
    turnThreadId: string | null,
    turnLoadToken: number,
  ): Promise<AiChatMessage | null> {
    error.set(null);
    if (activeStreamUpdater) {
      activeStreamUpdater.flush();
      activeStreamUpdater = null;
    }
    activeAbortController?.abort();
    const abortController = new AbortController();
    activeAbortController = abortController;
    status.set('submitted');

    let streamUpdater: StreamingMessageUpdater | null = null;

    try {
      const session = await controller.ensureSession(initialPrompts);
      syncContextMetrics(session);
      if (abortController.signal.aborted) {
        return null;
      }

      const assistantId = generateId();
      const updater = createStreamingMessageUpdater({
        messages,
        messageId: assistantId,
        onFirstChunk: () => {
          status.set('streaming');
        },
        onFlush: () => {
          syncContextMetrics(session);
        },
        canWrite: () => !abortController.signal.aborted,
      });
      streamUpdater = updater;
      activeStreamUpdater = updater;

      for await (const chunk of session.promptStreaming(promptInput, {
        signal: abortController.signal,
      })) {
        if (abortController.signal.aborted) {
          return updater.flush();
        }
        updater.appendChunk(chunk);
      }

      if (abortController.signal.aborted) {
        return updater.flush();
      }

      let assistantMessage = updater.flush();
      if (!assistantMessage) {
        assistantMessage = {
          id: assistantId,
          role: 'assistant',
          content: '',
          createdAt: new Date(),
        };
        messages.update((current) => [...current, assistantMessage as AiChatMessage]);
      }

      syncContextMetrics(session);
      status.set('ready');
      await persistence.saveIfCurrent(turnThreadId, turnLoadToken, messages());
      return assistantMessage;
    } catch (err) {
      const flushedMessage = streamUpdater?.flush() ?? null;
      if (abortController.signal.aborted) {
        if (activeAbortController === abortController) {
          status.set('ready');
        }
        return flushedMessage;
      }
      error.set(err);
      status.set('error');
      throw err;
    } finally {
      streamUpdater?.cancel();
      if (activeStreamUpdater === streamUpdater) {
        activeStreamUpdater = null;
      }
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

    const turnThreadId = persistence.getActiveThreadId();
    const turnLoadToken = persistence.invalidatePendingLoads();
    const priorMessages = messages();
    const parts = extractPromptContentParts(input);
    const userMessage: AiChatMessage = {
      id: generateId(),
      role: 'user',
      content: promptInputToText(input),
      ...(parts ? { parts } : {}),
      createdAt: new Date(),
    };
    messages.update((current) => [...current, userMessage]);

    return streamAssistantTurn(
      input,
      resolveInitialPrompts(priorMessages, hasCleared),
      turnThreadId,
      turnLoadToken,
    );
  }

  async function regenerate(): Promise<AiChatMessage | null> {
    if (controller.isDestroyed()) {
      const destroyedError = new Error('injectChat: handle has been destroyed.');
      error.set(destroyedError);
      status.set('error');
      throw destroyedError;
    }

    const turnThreadId = persistence.getActiveThreadId();
    const turnLoadToken = persistence.invalidatePendingLoads();

    if (activeStreamUpdater) {
      activeStreamUpdater.cancel();
      activeStreamUpdater = null;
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

    let lastUserIndex = -1;
    for (let i = trimmed.length - 1; i >= 0; i--) {
      if (trimmed[i].role === 'user') {
        lastUserIndex = i;
        break;
      }
    }

    if (lastUserIndex === -1) {
      return null;
    }

    const lastUserMessage = trimmed[lastUserIndex];
    const priorMessages = trimmed.slice(0, lastUserIndex);

    activeAbortController?.abort();
    activeAbortController = null;
    controller.resetSession();

    const replayInput: AiPromptInput =
      lastUserMessage.parts && lastUserMessage.parts.length > 0
        ? [{ role: 'user', content: lastUserMessage.parts }]
        : lastUserMessage.content;

    return streamAssistantTurn(
      replayInput,
      resolveInitialPrompts(priorMessages, hasCleared),
      turnThreadId,
      turnLoadToken,
    );
  }

  return {
    messages: messages.asReadonly(),
    status: status.asReadonly(),
    error: error.asReadonly(),
    persistenceError: persistence.persistenceError,
    availability: controller.availability,
    providerKind: controller.providerKind,
    activeProviderId: controller.activeProviderId,
    downloadProgress: controller.downloadProgress,
    contextUsage,
    contextWindow,
    contextUtilization,
    prepare,
    sendMessage,
    regenerate,
    setMessages,
    stop,
    clear,
    destroy,
  };
}
