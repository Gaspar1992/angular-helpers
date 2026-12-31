import { isPlatformBrowser } from '@angular/common';
import type {
  AiChatMessage,
  AiChatPersistenceAdapter,
  WebStorageChatPersistenceOptions,
} from '../models/ai.types';
import { deserializeChatMessages, serializeChatMessages } from '../utils/ai-chat-codec';

const DEFAULT_KEY_PREFIX = '@angular-helpers/ai:chat:';

function resolveWebStorage(options: WebStorageChatPersistenceOptions): Storage | null {
  if (options.platformId !== undefined && !isPlatformBrowser(options.platformId)) {
    return null;
  }

  const backend = options.storage ?? 'localStorage';
  if (typeof backend !== 'string') {
    return backend;
  }

  if (typeof window === 'undefined') {
    return null;
  }

  try {
    return backend === 'sessionStorage' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Creates an SSR-safe `AiChatPersistenceAdapter` backed by `localStorage`,
 * `sessionStorage`, or a custom `Storage` implementation.
 *
 * Degrades cleanly to no-op behavior on the server when `platformId` indicates
 * a non-browser platform or when Web Storage is unavailable.
 */
export function createWebStorageChatPersistenceAdapter(
  options: WebStorageChatPersistenceOptions = {},
): AiChatPersistenceAdapter {
  const keyPrefix = options.keyPrefix ?? DEFAULT_KEY_PREFIX;
  const codecOptions = {
    ...(options.binaryParts !== undefined ? { binaryParts: options.binaryParts } : {}),
    ...(options.binaryPlaceholder !== undefined
      ? { binaryPlaceholder: options.binaryPlaceholder }
      : {}),
  };

  function getStorageKey(threadId: string): string {
    return `${keyPrefix}${threadId}`;
  }

  return {
    async load(threadId: string): Promise<readonly AiChatMessage[] | null> {
      const storage = resolveWebStorage(options);
      if (!storage) {
        return null;
      }

      const raw = storage.getItem(getStorageKey(threadId));
      if (raw === null) {
        return null;
      }

      return deserializeChatMessages(raw);
    },

    async save(threadId: string, messages: readonly AiChatMessage[]): Promise<void> {
      const storage = resolveWebStorage(options);
      if (!storage) {
        return;
      }

      const encoded = serializeChatMessages(messages, codecOptions);
      storage.setItem(getStorageKey(threadId), JSON.stringify(encoded));
    },

    async delete(threadId: string): Promise<void> {
      const storage = resolveWebStorage(options);
      if (!storage) {
        return;
      }

      storage.removeItem(getStorageKey(threadId));
    },

    async listThreads(): Promise<readonly string[]> {
      const storage = resolveWebStorage(options);
      if (!storage) {
        return [];
      }

      const threads: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key !== null && key.startsWith(keyPrefix)) {
          threads.push(key.slice(keyPrefix.length));
        }
      }
      return threads;
    },
  };
}
