import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, PLATFORM_ID, assertInInjectionContext, inject, signal } from '@angular/core';
import type { AiChatThreadsHandle, AiChatThreadsOptions } from '../models/ai.types';
import { AI_CHAT_PERSISTENCE } from '../providers/ai.providers';
import {
  notifyChatPersistenceChanged,
  subscribeChatPersistenceChanges,
} from '../utils/ai-chat-persistence-events';

/**
 * Opt-in reactive primitive backed by `AI_CHAT_PERSISTENCE` (or an explicit adapter
 * override) that tracks persisted thread IDs, loading state, and non-fatal storage
 * errors while automatically refreshing when threads are saved, cleared, or deleted.
 *
 * Degrades cleanly to no-op behavior during Angular SSR when `PLATFORM_ID` is not
 * a browser platform.
 */
export function injectChatThreads(options: AiChatThreadsOptions = {}): AiChatThreadsHandle {
  assertInInjectionContext(injectChatThreads);

  const platformId = inject(PLATFORM_ID);
  const destroyRef = inject(DestroyRef);
  const injectedAdapter = inject(AI_CHAT_PERSISTENCE, { optional: true });
  const adapter = options.adapter ?? injectedAdapter;
  const isBrowser = isPlatformBrowser(platformId);

  const threads = signal<readonly string[]>([]);
  const isLoading = signal(false);
  const error = signal<unknown>(null);

  let destroyed = false;
  let refreshToken = 0;
  let pendingOperations = 0;

  function beginOperation(): void {
    pendingOperations += 1;
    isLoading.set(true);
  }

  function endOperation(): void {
    pendingOperations = Math.max(0, pendingOperations - 1);
    if (!destroyed && pendingOperations === 0) {
      isLoading.set(false);
    }
  }

  function reportError(err: unknown): void {
    if (destroyed) {
      return;
    }
    error.set(err);
    try {
      options.onError?.(err);
    } catch {
      // Never allow an error callback to break thread management.
    }
  }

  async function refresh(): Promise<readonly string[]> {
    if (!isBrowser || !adapter || typeof adapter.listThreads !== 'function' || destroyed) {
      return threads();
    }

    const token = ++refreshToken;
    beginOperation();
    try {
      const listed = await adapter.listThreads();
      if (destroyed || token !== refreshToken) {
        return threads();
      }
      const snapshot = [...listed];
      threads.set(snapshot);
      error.set(null);
      return snapshot;
    } catch (err) {
      if (!destroyed && token === refreshToken) {
        reportError(err);
      }
      return threads();
    } finally {
      endOperation();
    }
  }

  const onPersistenceChanged = (): void => {
    void refresh();
  };

  async function deleteThread(threadId: string): Promise<void> {
    if (!isBrowser || !adapter || !threadId || destroyed) {
      return;
    }

    beginOperation();
    try {
      if (typeof adapter.delete === 'function') {
        await adapter.delete(threadId);
      } else {
        await adapter.save(threadId, []);
      }
      if (destroyed) {
        return;
      }
      error.set(null);
      notifyChatPersistenceChanged(adapter, onPersistenceChanged);
      await refresh();
    } catch (err) {
      if (!destroyed) {
        reportError(err);
      }
    } finally {
      endOperation();
    }
  }

  function clearError(): void {
    error.set(null);
  }

  let unsubscribe: (() => void) | null = null;
  if (isBrowser && adapter) {
    unsubscribe = subscribeChatPersistenceChanges(adapter, onPersistenceChanged);
    if (typeof adapter.listThreads === 'function') {
      void refresh();
    }
  }

  destroyRef.onDestroy(() => {
    destroyed = true;
    refreshToken += 1;
    unsubscribe?.();
    unsubscribe = null;
  });

  return {
    threads: threads.asReadonly(),
    isLoading: isLoading.asReadonly(),
    error: error.asReadonly(),
    refresh,
    deleteThread,
    clearError,
  };
}
