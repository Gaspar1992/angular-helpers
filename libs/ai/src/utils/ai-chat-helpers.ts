import { type Signal, type WritableSignal, computed, signal } from '@angular/core';
import type {
  AiChatMessage,
  AiCitation,
  AiCumulativeUsage,
  AiPromptMessage,
  AiSession,
  AiTurnUsage,
} from '../models/ai.types';

export interface AiContextMetrics {
  readonly contextUsage: Signal<number | null>;
  readonly contextWindow: Signal<number | null>;
  readonly contextUtilization: Signal<number | null>;
  readonly lastTurnUsage: Signal<AiTurnUsage | null>;
  readonly cumulativeUsage: Signal<AiCumulativeUsage | null>;
  syncContextMetrics(session: AiSession | null): void;
  restoreUsageMetrics(snapshot: {
    readonly lastTurnUsage?: AiTurnUsage | null;
    readonly cumulativeUsage?: AiCumulativeUsage | null;
  }): void;
}

export interface StreamingMessageUpdaterOptions {
  readonly messages: WritableSignal<readonly AiChatMessage[]>;
  readonly messageId: string | (() => string);
  readonly onFirstChunk?: () => void;
  readonly onFlush?: () => void;
  readonly canWrite?: () => boolean;
}

export interface StreamingMessageUpdater {
  setContent(content: string): void;
  appendChunk(chunk: string): void;
  flush(): AiChatMessage | null;
  cancel(): void;
  replaceMessage(nextMessage: AiChatMessage): AiChatMessage;
  getMessage(): AiChatMessage | null;
}

/**
 * Immutably replaces a message matching `updated.id`, checking the tail slot first in O(1)
 * and falling back to a reverse scan only if the target message moved from the tail.
 */
export function replaceMessageById(
  messages: readonly AiChatMessage[],
  updated: AiChatMessage,
): readonly AiChatMessage[] {
  const len = messages.length;
  if (len === 0) {
    return messages;
  }
  const lastIdx = len - 1;
  if (messages[lastIdx].id === updated.id) {
    const next = messages.slice();
    next[lastIdx] = updated;
    return next;
  }
  for (let i = lastIdx - 1; i >= 0; i -= 1) {
    if (messages[i].id === updated.id) {
      const next = messages.slice();
      next[i] = updated;
      return next;
    }
  }
  return messages;
}

export interface StreamingTextUpdaterOptions {
  readonly target: WritableSignal<string>;
  readonly onFirstChunk?: () => void;
  readonly onFlush?: () => void;
  readonly canWrite?: () => boolean;
}

export interface StreamingTextUpdater {
  appendDelta(delta: string): void;
  setText(text: string): void;
  flush(): string;
  cancel(): void;
  getText(): string;
}

interface FrameFlushScheduler {
  schedule(): void;
  cancel(): void;
}

function createFrameFlushScheduler(onFlush: () => void): FrameFlushScheduler {
  let cancelScheduled: (() => void) | null = null;
  let scheduleToken = 0;

  function cancel(): void {
    scheduleToken += 1;
    if (cancelScheduled) {
      const cancelFn = cancelScheduled;
      cancelScheduled = null;
      cancelFn();
    }
  }

  function schedule(): void {
    if (cancelScheduled) {
      return;
    }
    const token = ++scheduleToken;
    const run = (): void => {
      if (token !== scheduleToken) {
        return;
      }
      cancelScheduled = null;
      onFlush();
    };

    if (typeof globalThis.requestAnimationFrame === 'function') {
      const frameId = globalThis.requestAnimationFrame(run);
      cancelScheduled = () => {
        if (typeof globalThis.cancelAnimationFrame === 'function') {
          globalThis.cancelAnimationFrame(frameId);
        }
      };
    } else if (typeof globalThis.setTimeout === 'function') {
      const timerId = globalThis.setTimeout(run, 0);
      cancelScheduled = () => {
        globalThis.clearTimeout(timerId);
      };
    } else {
      queueMicrotask(run);
      cancelScheduled = () => undefined;
    }
  }

  return {
    schedule,
    cancel,
  };
}

/**
 * Coalesces rapid streaming text updates into at most one signal write per animation frame
 * (or timer/microtask fallback when `requestAnimationFrame` is unavailable), while appending
 * the first chunk immediately and updating the assistant message at the tail slot in O(1).
 */
export function createStreamingMessageUpdater(
  options: StreamingMessageUpdaterOptions,
): StreamingMessageUpdater {
  const { messages, messageId, onFirstChunk, onFlush, canWrite } = options;

  let currentMessage: AiChatMessage | null = null;
  let bufferedContent = '';
  let hasPendingContent = false;
  const scheduler = createFrameFlushScheduler(() => {
    flush();
  });

  function cancel(): void {
    scheduler.cancel();
  }

  function flush(): AiChatMessage | null {
    scheduler.cancel();
    if (!hasPendingContent || !currentMessage) {
      return currentMessage;
    }
    if (canWrite && !canWrite()) {
      hasPendingContent = false;
      return currentMessage;
    }
    hasPendingContent = false;
    if (currentMessage.content === bufferedContent) {
      return currentMessage;
    }
    const updated: AiChatMessage = {
      ...currentMessage,
      content: bufferedContent,
    };
    currentMessage = updated;
    messages.update((current) => replaceMessageById(current, updated));
    onFlush?.();
    return updated;
  }

  function setContent(content: string): void {
    if (canWrite && !canWrite()) {
      return;
    }
    bufferedContent = content;

    if (!currentMessage) {
      onFirstChunk?.();
      currentMessage = {
        id: typeof messageId === 'function' ? messageId() : messageId,
        role: 'assistant',
        content,
        createdAt: new Date(),
      };
      hasPendingContent = false;
      messages.update((current) => [...current, currentMessage as AiChatMessage]);
      onFlush?.();
      return;
    }

    if (currentMessage.content === content && !hasPendingContent) {
      return;
    }

    hasPendingContent = true;
    scheduler.schedule();
  }

  function appendChunk(chunk: string): void {
    setContent(bufferedContent + chunk);
  }

  function replaceMessage(nextMessage: AiChatMessage): AiChatMessage {
    cancel();
    hasPendingContent = false;
    bufferedContent = nextMessage.content;
    currentMessage = nextMessage;
    messages.update((current) => replaceMessageById(current, nextMessage));
    return nextMessage;
  }

  return {
    setContent,
    appendChunk,
    flush,
    cancel,
    replaceMessage,
    getMessage: () => currentMessage,
  };
}

/**
 * Coalesces rapid streaming string signal writes (such as reasoning deltas) into at most one
 * signal write per animation frame (or timer/microtask fallback when `requestAnimationFrame` is
 * unavailable), while flushing the first non-empty delta immediately.
 */
export function createStreamingTextUpdater(
  options: StreamingTextUpdaterOptions,
): StreamingTextUpdater {
  const { target, onFirstChunk, onFlush, canWrite } = options;

  let bufferedText = '';
  let lastWrittenText = '';
  let hasFlushedFirstChunk = false;
  let hasPendingText = false;
  const scheduler = createFrameFlushScheduler(() => {
    flush();
  });

  function cancel(): void {
    scheduler.cancel();
  }

  function flush(): string {
    scheduler.cancel();
    if (!hasPendingText) {
      return bufferedText;
    }
    if (canWrite && !canWrite()) {
      hasPendingText = false;
      return bufferedText;
    }
    hasPendingText = false;
    if (lastWrittenText === bufferedText) {
      return bufferedText;
    }
    lastWrittenText = bufferedText;
    target.set(bufferedText);
    onFlush?.();
    return bufferedText;
  }

  function setText(text: string): void {
    if (canWrite && !canWrite()) {
      return;
    }

    if (!hasFlushedFirstChunk) {
      if (text.length === 0) {
        return;
      }
      hasFlushedFirstChunk = true;
      bufferedText = text;
      lastWrittenText = text;
      hasPendingText = false;
      onFirstChunk?.();
      target.set(text);
      onFlush?.();
      return;
    }

    bufferedText = text;
    if (lastWrittenText === text && !hasPendingText) {
      return;
    }

    hasPendingText = true;
    scheduler.schedule();
  }

  function appendDelta(delta: string): void {
    if (delta.length === 0) {
      return;
    }
    setText(bufferedText + delta);
  }

  return {
    appendDelta,
    setText,
    flush,
    cancel,
    getText: () => bufferedText,
  };
}

export function toPromptMessages(
  chatMessages: readonly AiChatMessage[],
): readonly AiPromptMessage[] {
  return chatMessages.map(({ role, content, parts }) => ({
    role: role === 'tool' ? 'user' : role,
    content: parts && parts.length > 0 ? [...parts] : content,
  }));
}

export async function invokeLifecycleCallback<T>(
  callback: ((arg: T) => void | Promise<void>) | undefined,
  arg: T,
): Promise<void> {
  if (!callback) {
    return;
  }
  try {
    await callback(arg);
  } catch {
    // Isolate user lifecycle callback errors so handle state remains consistent.
  }
}

export function resolveInitialPrompts(
  priorMessages: readonly AiChatMessage[],
  hasCleared: boolean,
): readonly AiPromptMessage[] | undefined {
  if (priorMessages.length > 0) {
    return toPromptMessages(priorMessages);
  }
  return hasCleared ? [] : undefined;
}

function getChatCitationKey(citation: AiCitation): string {
  if (typeof citation.id === 'string' && citation.id.length > 0) {
    const hasSpan = citation.startIndex !== undefined || citation.endIndex !== undefined;
    return hasSpan
      ? `id:${citation.id}|${citation.startIndex ?? ''}|${citation.endIndex ?? ''}`
      : `id:${citation.id}`;
  }
  return [
    citation.url ?? '',
    citation.title ?? '',
    citation.startIndex ?? '',
    citation.endIndex ?? '',
    citation.snippet ?? '',
  ].join('|');
}

/** Merges incoming citations into an existing list while deduplicating equivalent entries. */
export function mergeUniqueCitations(
  existing: readonly AiCitation[],
  incoming: readonly AiCitation[],
): readonly AiCitation[] {
  if (incoming.length === 0) {
    return existing;
  }
  const seen = new Set(existing.map(getChatCitationKey));
  let next: AiCitation[] | null = null;
  for (const citation of incoming) {
    const key = getChatCitationKey(citation);
    if (!seen.has(key)) {
      seen.add(key);
      if (!next) {
        next = [...existing];
      }
      next.push(citation);
    }
  }
  return next ?? existing;
}

export function createFallbackIdGenerator(prefix: string): () => string {
  let counter = 0;

  return (): string => {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
    counter += 1;
    return `${prefix}${counter}`;
  };
}

export function createContextMetrics(): AiContextMetrics {
  const contextUsage = signal<number | null>(null);
  const contextWindow = signal<number | null>(null);
  const lastTurnUsage = signal<AiTurnUsage | null>(null);
  const cumulativeUsage = signal<AiCumulativeUsage | null>(null);
  const contextUtilization = computed<number | null>(() => {
    const usage = contextUsage();
    const windowSize = contextWindow();
    if (usage === null || windowSize === null || windowSize <= 0) {
      return null;
    }
    return Math.min(1, Math.max(0, usage / windowSize));
  });

  function syncContextMetrics(session: AiSession | null): void {
    if (!session) {
      contextUsage.set(null);
      contextWindow.set(null);
      lastTurnUsage.set(null);
      cumulativeUsage.set(null);
      return;
    }
    contextUsage.set(typeof session.contextUsage === 'number' ? session.contextUsage : null);
    contextWindow.set(typeof session.contextWindow === 'number' ? session.contextWindow : null);
    lastTurnUsage.set(session.lastTurnUsage ? { ...session.lastTurnUsage } : null);
    cumulativeUsage.set(session.cumulativeUsage ? { ...session.cumulativeUsage } : null);
  }

  function restoreUsageMetrics(snapshot: {
    readonly lastTurnUsage?: AiTurnUsage | null;
    readonly cumulativeUsage?: AiCumulativeUsage | null;
  }): void {
    if (snapshot.lastTurnUsage !== undefined) {
      lastTurnUsage.set(snapshot.lastTurnUsage ? { ...snapshot.lastTurnUsage } : null);
    }
    if (snapshot.cumulativeUsage !== undefined) {
      cumulativeUsage.set(snapshot.cumulativeUsage ? { ...snapshot.cumulativeUsage } : null);
    }
  }

  return {
    contextUsage: contextUsage.asReadonly(),
    contextWindow: contextWindow.asReadonly(),
    contextUtilization,
    lastTurnUsage: lastTurnUsage.asReadonly(),
    cumulativeUsage: cumulativeUsage.asReadonly(),
    syncContextMetrics,
    restoreUsageMetrics,
  };
}
