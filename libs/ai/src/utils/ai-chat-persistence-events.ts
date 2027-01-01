import type { AiChatPersistenceAdapter } from '../models/ai.types';

type PersistenceChangeListener = () => void;

const adapterListeners = new WeakMap<AiChatPersistenceAdapter, Set<PersistenceChangeListener>>();

/**
 * Registers a listener invoked whenever chat persistence mutates threads through
 * `adapter` (e.g., save, clear, or delete). Returns an unsubscribe function.
 */
export function subscribeChatPersistenceChanges(
  adapter: AiChatPersistenceAdapter,
  listener: PersistenceChangeListener,
): () => void {
  let listeners = adapterListeners.get(adapter);
  if (!listeners) {
    listeners = new Set();
    adapterListeners.set(adapter, listeners);
  }
  listeners.add(listener);

  return () => {
    const current = adapterListeners.get(adapter);
    if (!current) {
      return;
    }
    current.delete(listener);
    if (current.size === 0) {
      adapterListeners.delete(adapter);
    }
  };
}

/**
 * Notifies all subscribers attached to `adapter` that persisted thread metadata
 * may have changed. Optionally skips `skipListener` to avoid duplicate refreshes
 * when the caller already triggers its own refresh.
 */
export function notifyChatPersistenceChanged(
  adapter: AiChatPersistenceAdapter,
  skipListener?: PersistenceChangeListener,
): void {
  const listeners = adapterListeners.get(adapter);
  if (!listeners || listeners.size === 0) {
    return;
  }

  for (const listener of Array.from(listeners)) {
    if (listener === skipListener) {
      continue;
    }
    try {
      listener();
    } catch {
      // Isolate listener errors so persistence writes never break chat or agent flows.
    }
  }
}
