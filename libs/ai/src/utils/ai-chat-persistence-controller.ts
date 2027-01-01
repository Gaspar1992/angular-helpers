import {
  DestroyRef,
  type EffectRef,
  Injector,
  type Signal,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import type {
  AiChatMessage,
  AiChatPersistenceAdapter,
  AiChatPersistenceErrorContext,
  AiChatPersistenceOptions,
  AiChatThreadId,
} from '../models/ai.types';
import { AI_CHAT_PERSISTENCE } from '../providers/ai.providers';
import { notifyChatPersistenceChanged } from './ai-chat-persistence-events';

export interface AiChatPersistenceControllerConfig {
  readonly threadId?: AiChatThreadId;
  readonly persistence?: AiChatPersistenceAdapter | AiChatPersistenceOptions | false;
  readonly onHydrate: (messages: readonly AiChatMessage[]) => void;
  readonly isDestroyed: () => boolean;
}

export interface AiChatPersistenceController {
  readonly persistenceError: Signal<unknown>;
  getActiveThreadId(): string | null;
  getLoadToken(): number;
  invalidatePendingLoads(): number;
  clearError(): void;
  saveIfCurrent(
    threadId: string | null,
    token: number,
    messages: readonly AiChatMessage[],
  ): Promise<void>;
  clearThread(): Promise<void>;
  destroy(): void;
}

function isPersistenceAdapter(value: unknown): value is AiChatPersistenceAdapter {
  return (
    typeof value === 'object' &&
    value !== null &&
    'load' in value &&
    typeof (value as { load?: unknown }).load === 'function' &&
    'save' in value &&
    typeof (value as { save?: unknown }).save === 'function'
  );
}

function normalizeThreadId(value: string | null | undefined): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * Shared internal persistence and thread-switching coordinator for `injectChat()`
 * and `injectAiAgent()`.
 *
 * Uses a monotonic load token to guarantee out-of-order async thread loads never
 * overwrite newer thread state, and catches all storage errors so persistence
 * failures never crash an active chat or agent turn.
 */
export function createAiChatPersistenceController(
  config: AiChatPersistenceControllerConfig,
): AiChatPersistenceController {
  const injector = inject(Injector);
  const destroyRef = inject(DestroyRef);
  const injectedAdapter = inject(AI_CHAT_PERSISTENCE, { optional: true });

  let adapter: AiChatPersistenceAdapter | null = null;
  let onError: ((error: unknown, context: AiChatPersistenceErrorContext) => void) | undefined;

  if (config.persistence === false) {
    adapter = null;
  } else if (isPersistenceAdapter(config.persistence)) {
    adapter = config.persistence;
  } else if (config.persistence) {
    adapter = config.persistence.adapter ?? injectedAdapter;
    onError = config.persistence.onError;
  } else {
    adapter = injectedAdapter;
  }

  const persistenceError = signal<unknown>(null);

  let loadToken = 0;
  let hasObservedThread = false;
  let lastObservedThreadId: string | null = null;
  let destroyed = false;
  let effectRef: EffectRef | null = null;

  function readThreadId(): string | null {
    const source = config.threadId;
    if (typeof source === 'function') {
      return normalizeThreadId(source());
    }
    return normalizeThreadId(source);
  }

  function getActiveThreadId(): string | null {
    if (typeof config.threadId === 'function') {
      return untracked(() => readThreadId());
    }
    return readThreadId();
  }

  function reportError(
    err: unknown,
    operation: AiChatPersistenceErrorContext['operation'],
    threadId: string,
  ): void {
    if (destroyed || config.isDestroyed()) {
      return;
    }
    persistenceError.set(err);
    try {
      onError?.(err, { operation, threadId });
    } catch {
      // Never allow an error callback to break chat or agent execution.
    }
  }

  function handleThreadChange(nextThreadId: string | null): void {
    if (hasObservedThread && nextThreadId === lastObservedThreadId) {
      return;
    }

    const isSwitch = hasObservedThread;
    hasObservedThread = true;
    lastObservedThreadId = nextThreadId;
    const token = ++loadToken;

    if (isSwitch) {
      config.onHydrate([]);
    }

    if (!nextThreadId || !adapter || destroyed || config.isDestroyed()) {
      return;
    }

    const activeAdapter = adapter;
    void (async () => {
      try {
        const loaded = await activeAdapter.load(nextThreadId);
        if (destroyed || config.isDestroyed() || token !== loadToken) {
          return;
        }
        persistenceError.set(null);
        if (loaded !== null) {
          config.onHydrate(loaded);
        }
      } catch (err) {
        if (destroyed || config.isDestroyed() || token !== loadToken) {
          return;
        }
        reportError(err, 'load', nextThreadId);
      }
    })();
  }

  if (typeof config.threadId === 'function') {
    effectRef = effect(
      () => {
        const nextThreadId = readThreadId();
        if (destroyed || config.isDestroyed()) {
          return;
        }
        untracked(() => {
          handleThreadChange(nextThreadId);
        });
      },
      { injector },
    );
  } else if (typeof config.threadId === 'string') {
    handleThreadChange(readThreadId());
  }

  function invalidatePendingLoads(): number {
    loadToken += 1;
    return loadToken;
  }

  async function saveIfCurrent(
    threadId: string | null,
    token: number,
    messages: readonly AiChatMessage[],
  ): Promise<void> {
    if (!adapter || !threadId || destroyed || config.isDestroyed() || token !== loadToken) {
      return;
    }
    try {
      await adapter.save(threadId, messages);
      notifyChatPersistenceChanged(adapter);
      if (!destroyed && !config.isDestroyed() && token === loadToken) {
        persistenceError.set(null);
      }
    } catch (err) {
      if (!destroyed && !config.isDestroyed() && token === loadToken) {
        reportError(err, 'save', threadId);
      }
    }
  }

  async function clearThread(): Promise<void> {
    const threadId = getActiveThreadId();
    if (!adapter || !threadId || destroyed || config.isDestroyed()) {
      return;
    }
    try {
      if (typeof adapter.delete === 'function') {
        await adapter.delete(threadId);
      } else {
        await adapter.save(threadId, []);
      }
      notifyChatPersistenceChanged(adapter);
      if (!destroyed && !config.isDestroyed()) {
        persistenceError.set(null);
      }
    } catch (err) {
      reportError(err, 'delete', threadId);
    }
  }

  function destroy(): void {
    if (destroyed) {
      return;
    }
    destroyed = true;
    loadToken += 1;
    effectRef?.destroy();
    effectRef = null;
    persistenceError.set(null);
  }

  destroyRef.onDestroy(() => {
    destroy();
  });

  return {
    persistenceError: persistenceError.asReadonly(),
    getActiveThreadId,
    getLoadToken: () => loadToken,
    invalidatePendingLoads,
    clearError: () => persistenceError.set(null),
    saveIfCurrent,
    clearThread,
    destroy,
  };
}
