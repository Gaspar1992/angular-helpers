import { assertInInjectionContext, signal } from '@angular/core';
import type {
  AiChatHandle,
  AiChatMessage,
  AiChatMessagesUpdater,
  AiChatOptions,
  AiChatRegenerateOptions,
  AiChatSendMessageOptions,
  AiChatStatus,
  AiCitation,
  AiPromptInput,
  AiPromptMessage,
  AiPromptOptions,
} from '../models/ai.types';
import {
  type StreamingMessageUpdater,
  type StreamingTextUpdater,
  createContextMetrics,
  createFallbackIdGenerator,
  createStreamingMessageUpdater,
  createStreamingTextUpdater,
  invokeLifecycleCallback,
  mergeUniqueCitations,
  resolveInitialPrompts,
} from '../utils/ai-chat-helpers';
import { createAiChatPersistenceController } from '../utils/ai-chat-persistence-controller';
import { isAbortError } from '../utils/abort-utils';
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
  const streamingReasoning = signal<string>('');
  const streamingCitations = signal<readonly AiCitation[]>([]);
  const error = signal<unknown>(null);
  const {
    contextUsage,
    contextWindow,
    contextUtilization,
    lastTurnUsage,
    cumulativeUsage,
    syncContextMetrics,
  } = createContextMetrics();

  let activeAbortController: AbortController | null = null;
  let activeStreamUpdater: StreamingMessageUpdater | null = null;
  let activeReasoningUpdater: StreamingTextUpdater | null = null;
  let turnEpoch = 0;
  let hasCleared = false;

  function resetStreamingMetadata(): void {
    if (activeReasoningUpdater) {
      activeReasoningUpdater.cancel();
      activeReasoningUpdater = null;
    }
    streamingReasoning.set('');
    streamingCitations.set([]);
  }

  function abortActiveRequest(flushBufferedChunks: boolean): void {
    if (activeStreamUpdater) {
      if (flushBufferedChunks) {
        activeStreamUpdater.flush();
      } else {
        activeStreamUpdater.cancel();
      }
      activeStreamUpdater = null;
    }
    resetStreamingMetadata();
    turnEpoch += 1;
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    const currentStatus = status();
    if (currentStatus === 'submitted' || currentStatus === 'streaming') {
      status.set('ready');
    }
  }

  function stop(): void {
    abortActiveRequest(true);
    if (controller.hasPendingSession()) {
      controller.abortPendingSession();
    }
  }

  const controller = createAiSessionController('injectChat', options, stop);

  function hydrateMessages(nextMessages: readonly AiChatMessage[]): void {
    abortActiveRequest(false);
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

  function setMessages(next: AiChatMessagesUpdater): void {
    const turnThreadId = persistence.getActiveThreadId();
    const turnLoadToken = persistence.invalidatePendingLoads();
    persistence.clearError();
    const resolved = typeof next === 'function' ? next(messages()) : next;
    hydrateMessages(resolved);
    void persistence.saveIfCurrent(turnThreadId, turnLoadToken, messages());
  }

  function destroy(): void {
    persistence.destroy();
    stop();
    syncContextMetrics(null);
    controller.destroy();
  }

  function clearError(): void {
    error.set(null);
    if (status() === 'error') {
      status.set('ready');
    }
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
      if (!isAbortError(err)) {
        error.set(err);
        status.set('error');
        await invokeLifecycleCallback(options.onError, err);
      }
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
    abortActiveRequest(false);

    const abortController = new AbortController();
    activeAbortController = abortController;
    const myEpoch = ++turnEpoch;
    const isStale = (): boolean =>
      abortController.signal.aborted || myEpoch !== turnEpoch || controller.isDestroyed();

    status.set('submitted');

    let streamUpdater: StreamingMessageUpdater | null = null;
    let reasoningUpdater: StreamingTextUpdater | null = null;

    try {
      const session = await controller.ensureSession(initialPrompts);
      if (isStale()) {
        return null;
      }
      syncContextMetrics(session);

      const assistantId = generateId();
      let assistantMessage: AiChatMessage | null = null;
      let turnCitations: readonly AiCitation[] = [];

      const currentReasoningUpdater = createStreamingTextUpdater({
        target: streamingReasoning,
        onFirstChunk: () => {
          if (!isStale() && status() === 'submitted') {
            status.set('streaming');
          }
        },
        canWrite: () => !isStale(),
      });
      reasoningUpdater = currentReasoningUpdater;
      activeReasoningUpdater = currentReasoningUpdater;

      const promptOptions: AiPromptOptions = {
        signal: abortController.signal,
        onReasoningDelta: (delta) => {
          if (isStale() || delta.length === 0) {
            return;
          }
          currentReasoningUpdater.appendDelta(delta);
        },
        onCitation: (citation) => {
          if (isStale()) {
            return;
          }
          const nextCitations = mergeUniqueCitations(turnCitations, [citation]);
          if (nextCitations !== turnCitations) {
            turnCitations = nextCitations;
            streamingCitations.set(turnCitations);
          }
        },
      };

      const resolveTurnMetadata = (): {
        readonly reasoning?: string;
        readonly citations?: readonly AiCitation[];
      } => {
        const turnReasoning = currentReasoningUpdater.getText();
        const finalReasoning =
          turnReasoning.length > 0
            ? turnReasoning
            : typeof session.lastTurnReasoning === 'string' && session.lastTurnReasoning.length > 0
              ? session.lastTurnReasoning
              : undefined;
        const finalCitations =
          session.lastTurnCitations && session.lastTurnCitations.length > 0
            ? mergeUniqueCitations(turnCitations, session.lastTurnCitations)
            : turnCitations;
        return {
          ...(finalReasoning !== undefined ? { reasoning: finalReasoning } : {}),
          ...(finalCitations.length > 0 ? { citations: finalCitations } : {}),
        };
      };

      if (typeof session.promptStreaming === 'function') {
        const updater = createStreamingMessageUpdater({
          messages,
          messageId: assistantId,
          onFirstChunk: () => {
            if (!isStale()) {
              status.set('streaming');
            }
          },
          onFlush: () => {
            if (!isStale()) {
              syncContextMetrics(session);
            }
          },
          canWrite: () => !isStale(),
        });
        streamUpdater = updater;
        activeStreamUpdater = updater;

        for await (const chunk of session.promptStreaming(promptInput, promptOptions)) {
          if (isStale()) {
            return updater.getMessage();
          }
          updater.appendChunk(chunk);
        }

        if (isStale()) {
          return updater.getMessage();
        }

        const turnMetadata = resolveTurnMetadata();
        assistantMessage = updater.flush();
        if (!assistantMessage) {
          assistantMessage = {
            id: assistantId,
            role: 'assistant',
            content: '',
            ...turnMetadata,
            createdAt: new Date(),
          };
          messages.update((current) => [...current, assistantMessage as AiChatMessage]);
        } else if (turnMetadata.reasoning !== undefined || turnMetadata.citations !== undefined) {
          assistantMessage = updater.replaceMessage({
            ...assistantMessage,
            ...turnMetadata,
          });
        }
      } else {
        const responseText = await session.prompt(promptInput, promptOptions);
        if (isStale()) {
          return null;
        }
        const turnMetadata = resolveTurnMetadata();
        assistantMessage = {
          id: assistantId,
          role: 'assistant',
          content: responseText,
          ...turnMetadata,
          createdAt: new Date(),
        };
        messages.update((current) => [...current, assistantMessage as AiChatMessage]);
      }

      if (isStale()) {
        return null;
      }

      resetStreamingMetadata();
      syncContextMetrics(session);
      status.set('ready');
      await persistence.saveIfCurrent(turnThreadId, turnLoadToken, messages());
      await invokeLifecycleCallback(options.onFinish, {
        message: assistantMessage,
        messages: messages(),
        isAbort: false,
      });
      return assistantMessage;
    } catch (err) {
      if (isStale() || isAbortError(err)) {
        if (activeAbortController === abortController && myEpoch === turnEpoch) {
          status.set('ready');
        }
        return streamUpdater?.getMessage() ?? null;
      }
      streamUpdater?.flush();
      error.set(err);
      status.set('error');
      await invokeLifecycleCallback(options.onError, err);
      throw err;
    } finally {
      streamUpdater?.cancel();
      if (activeStreamUpdater === streamUpdater) {
        activeStreamUpdater = null;
      }
      reasoningUpdater?.cancel();
      if (activeReasoningUpdater === reasoningUpdater) {
        activeReasoningUpdater = null;
      }
      if (activeAbortController === abortController) {
        resetStreamingMetadata();
        activeAbortController = null;
      }
    }
  }

  async function editMessage(
    messageId: string,
    input: AiPromptInput,
  ): Promise<AiChatMessage | null> {
    if (controller.isDestroyed()) {
      const destroyedError = new Error('injectChat: handle has been destroyed.');
      error.set(destroyedError);
      status.set('error');
      await invokeLifecycleCallback(options.onError, destroyedError);
      throw destroyedError;
    }

    const current = messages();
    const targetIndex = current.findIndex((m) => m.id === messageId);
    if (targetIndex === -1) {
      throw new Error(`injectChat: message "${messageId}" was not found.`);
    }

    const target = current[targetIndex];
    if (target.role !== 'user') {
      throw new Error(
        `injectChat: only user messages can be edited (message "${messageId}" has role "${target.role}").`,
      );
    }

    const turnThreadId = persistence.getActiveThreadId();
    const turnLoadToken = persistence.invalidatePendingLoads();
    abortActiveRequest(false);

    const parts = extractPromptContentParts(input);
    const updatedUserMessage: AiChatMessage = {
      id: target.id,
      role: 'user',
      content: promptInputToText(input),
      ...(parts ? { parts } : {}),
      createdAt: new Date(),
    };
    const priorMessages = current.slice(0, targetIndex);
    messages.set([...priorMessages, updatedUserMessage]);

    syncContextMetrics(null);
    controller.resetSession();

    return streamAssistantTurn(
      input,
      resolveInitialPrompts(priorMessages, hasCleared),
      turnThreadId,
      turnLoadToken,
    );
  }

  async function sendMessage(
    input: AiPromptInput,
    sendOptions?: AiChatSendMessageOptions,
  ): Promise<AiChatMessage | null> {
    if (sendOptions?.messageId !== undefined) {
      return editMessage(sendOptions.messageId, input);
    }

    if (controller.isDestroyed()) {
      const destroyedError = new Error('injectChat: handle has been destroyed.');
      error.set(destroyedError);
      status.set('error');
      await invokeLifecycleCallback(options.onError, destroyedError);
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

  async function regenerate(
    regenerateOptions?: AiChatRegenerateOptions,
  ): Promise<AiChatMessage | null> {
    if (controller.isDestroyed()) {
      const destroyedError = new Error('injectChat: handle has been destroyed.');
      error.set(destroyedError);
      status.set('error');
      await invokeLifecycleCallback(options.onError, destroyedError);
      throw destroyedError;
    }

    const current = messages();
    if (current.length === 0) {
      return null;
    }

    let targetUserIndex = -1;

    if (regenerateOptions?.messageId !== undefined) {
      const targetIndex = current.findIndex((m) => m.id === regenerateOptions.messageId);
      if (targetIndex === -1) {
        throw new Error(`injectChat: message "${regenerateOptions.messageId}" was not found.`);
      }

      const target = current[targetIndex];
      if (target.role === 'user') {
        targetUserIndex = targetIndex;
      } else if (target.role === 'assistant') {
        for (let i = targetIndex - 1; i >= 0; i -= 1) {
          if (current[i].role === 'user') {
            targetUserIndex = i;
            break;
          }
        }
      } else {
        return null;
      }
    } else {
      let trimmedEnd = current.length;
      if (current[trimmedEnd - 1]?.role === 'assistant') {
        trimmedEnd -= 1;
      }
      for (let i = trimmedEnd - 1; i >= 0; i -= 1) {
        if (current[i].role === 'user') {
          targetUserIndex = i;
          break;
        }
      }
    }

    if (targetUserIndex === -1) {
      return null;
    }

    const turnThreadId = persistence.getActiveThreadId();
    const turnLoadToken = persistence.invalidatePendingLoads();
    abortActiveRequest(false);

    const nextMessages = current.slice(0, targetUserIndex + 1);
    messages.set(nextMessages);

    const targetUserMessage = nextMessages[targetUserIndex];
    const priorMessages = nextMessages.slice(0, targetUserIndex);

    syncContextMetrics(null);
    controller.resetSession();

    const replayInput: AiPromptInput =
      targetUserMessage.parts && targetUserMessage.parts.length > 0
        ? [{ role: 'user', content: targetUserMessage.parts }]
        : targetUserMessage.content;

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
    streamingReasoning: streamingReasoning.asReadonly(),
    streamingCitations: streamingCitations.asReadonly(),
    error: error.asReadonly(),
    persistenceError: persistence.persistenceError,
    availability: controller.availability,
    providerKind: controller.providerKind,
    activeProviderId: controller.activeProviderId,
    downloadProgress: controller.downloadProgress,
    contextUsage,
    contextWindow,
    contextUtilization,
    lastTurnUsage,
    cumulativeUsage,
    prepare,
    sendMessage,
    regenerate,
    setMessages,
    editMessage,
    clearError,
    stop,
    clear,
    destroy,
  };
}
