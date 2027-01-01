import { isPlatformBrowser } from '@angular/common';
import type {
  AiChatMessage,
  AiChatPersistenceAdapter,
  IndexedDbChatPersistenceOptions,
} from '../models/ai.types';
import { deserializeChatMessages, serializeChatMessages } from '../utils/ai-chat-codec';

const DEFAULT_DB_NAME = '@angular-helpers/ai';
const DEFAULT_STORE_NAME = 'chat-threads';
const DEFAULT_DB_VERSION = 1;

function resolveIndexedDbFactory(options: IndexedDbChatPersistenceOptions): IDBFactory | null {
  if (options.platformId !== undefined && !isPlatformBrowser(options.platformId)) {
    return null;
  }

  if (options.indexedDB) {
    return options.indexedDB;
  }

  if (typeof globalThis.indexedDB === 'undefined') {
    return null;
  }

  try {
    return globalThis.indexedDB;
  } catch {
    return null;
  }
}

function toIdbError(error: DOMException | null | undefined, fallbackMessage: string): Error {
  return error ?? new Error(fallbackMessage);
}

/**
 * Creates a tree-shakeable, SSR-safe `AiChatPersistenceAdapter` backed by browser
 * IndexedDB.
 *
 * Defaults `binaryParts` to `'preserve'` so `Blob`, `ArrayBuffer`, `Uint8Array`,
 * and other structured-cloneable multimodal attachments are stored natively without
 * hitting Web Storage size quotas. Degrades cleanly to no-op behavior on the server
 * when `platformId` indicates a non-browser platform or when IndexedDB is unavailable.
 */
export function createIndexedDbChatPersistenceAdapter(
  options: IndexedDbChatPersistenceOptions = {},
): AiChatPersistenceAdapter {
  const dbName = options.dbName ?? DEFAULT_DB_NAME;
  const storeName = options.storeName ?? DEFAULT_STORE_NAME;
  const version = options.version ?? DEFAULT_DB_VERSION;
  const codecOptions = {
    binaryParts: options.binaryParts ?? 'preserve',
    ...(options.binaryPlaceholder !== undefined
      ? { binaryPlaceholder: options.binaryPlaceholder }
      : {}),
  };

  let dbPromise: Promise<IDBDatabase> | null = null;

  function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
    if (dbPromise) {
      return dbPromise;
    }

    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try {
        request = factory.open(dbName, version);
      } catch (err) {
        dbPromise = null;
        reject(err);
        return;
      }

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName);
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        dbPromise = null;
        reject(toIdbError(request.error, `Failed to open IndexedDB database "${dbName}".`));
      };

      request.onblocked = () => {
        dbPromise = null;
        reject(new Error(`IndexedDB database "${dbName}" open request was blocked.`));
      };
    });

    return dbPromise;
  }

  function runReadTransaction<T>(
    factory: IDBFactory,
    execute: (store: IDBObjectStore) => IDBRequest<T>,
    fallbackErrorMessage: string,
  ): Promise<T> {
    return openDatabase(factory).then(
      (db) =>
        new Promise<T>((resolve, reject) => {
          let tx: IDBTransaction;
          let request: IDBRequest<T>;
          try {
            tx = db.transaction(storeName, 'readonly');
            request = execute(tx.objectStore(storeName));
          } catch (err) {
            reject(err);
            return;
          }

          let settled = false;
          const fail = (err: unknown): void => {
            if (!settled) {
              settled = true;
              reject(err);
            }
          };

          request.onsuccess = () => {
            if (!settled) {
              settled = true;
              resolve(request.result);
            }
          };
          request.onerror = () => {
            fail(toIdbError(request.error, fallbackErrorMessage));
          };
          tx.onerror = () => {
            fail(toIdbError(tx.error ?? request.error, fallbackErrorMessage));
          };
          tx.onabort = () => {
            fail(toIdbError(tx.error ?? request.error, fallbackErrorMessage));
          };
        }),
    );
  }

  function runWriteTransaction<T>(
    factory: IDBFactory,
    execute: (store: IDBObjectStore) => IDBRequest<T>,
    fallbackErrorMessage: string,
  ): Promise<void> {
    return openDatabase(factory).then(
      (db) =>
        new Promise<void>((resolve, reject) => {
          let tx: IDBTransaction;
          let request: IDBRequest<T>;
          try {
            tx = db.transaction(storeName, 'readwrite');
            request = execute(tx.objectStore(storeName));
          } catch (err) {
            reject(err);
            return;
          }

          let settled = false;
          const fail = (err: unknown): void => {
            if (!settled) {
              settled = true;
              reject(err);
            }
          };

          request.onerror = () => {
            fail(toIdbError(request.error, fallbackErrorMessage));
          };
          tx.oncomplete = () => {
            if (!settled) {
              settled = true;
              resolve();
            }
          };
          tx.onerror = () => {
            fail(toIdbError(tx.error ?? request.error, fallbackErrorMessage));
          };
          tx.onabort = () => {
            fail(toIdbError(tx.error ?? request.error, fallbackErrorMessage));
          };
        }),
    );
  }

  return {
    async load(threadId: string): Promise<readonly AiChatMessage[] | null> {
      const factory = resolveIndexedDbFactory(options);
      if (!factory) {
        return null;
      }

      const raw = await runReadTransaction<unknown>(
        factory,
        (store) => store.get(threadId),
        `Failed to load thread "${threadId}" from IndexedDB.`,
      );
      if (raw === undefined || raw === null) {
        return null;
      }

      return deserializeChatMessages(raw);
    },

    async save(threadId: string, messages: readonly AiChatMessage[]): Promise<void> {
      const factory = resolveIndexedDbFactory(options);
      if (!factory) {
        return;
      }

      const encoded = serializeChatMessages(messages, codecOptions);
      await runWriteTransaction(
        factory,
        (store) => store.put(encoded, threadId),
        `Failed to save thread "${threadId}" to IndexedDB.`,
      );
    },

    async delete(threadId: string): Promise<void> {
      const factory = resolveIndexedDbFactory(options);
      if (!factory) {
        return;
      }

      await runWriteTransaction(
        factory,
        (store) => store.delete(threadId),
        `Failed to delete thread "${threadId}" from IndexedDB.`,
      );
    },

    async listThreads(): Promise<readonly string[]> {
      const factory = resolveIndexedDbFactory(options);
      if (!factory) {
        return [];
      }

      const keys = await runReadTransaction<IDBValidKey[]>(
        factory,
        (store) => store.getAllKeys(),
        'Failed to list threads from IndexedDB.',
      );

      return keys.filter((key): key is string => typeof key === 'string');
    },
  };
}
