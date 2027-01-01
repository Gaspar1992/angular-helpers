import { isPlatformBrowser } from '@angular/common';
import type { AiEmbeddingVector } from '@angular-helpers/ai';
import type {
  AiVectorDocument,
  AiVectorMetadataFilter,
  AiVectorQueryOptions,
  AiVectorSearchResult,
  InMemoryVectorStore,
  InMemoryVectorStoreOptions,
  InMemoryVectorStorePersistenceOptions,
} from '../rag.types';
import { createAbortError } from '../utils/abort-utils';
import { cosineSimilarity } from '../utils/vector-math';

const DEFAULT_DB_NAME = 'angular-helpers-ai-vectors';
const DEFAULT_STORE_NAME = 'documents';
const DEFAULT_TOP_K = 5;

interface PersistedVectorRecord<TMetadata extends Record<string, unknown>> {
  readonly id: string;
  readonly content: string;
  readonly vector: Float32Array | number[];
  readonly metadata?: TMetadata;
}

function canUseIndexedDb(persistence?: InMemoryVectorStorePersistenceOptions): boolean {
  if (!persistence) {
    return false;
  }
  if (persistence.platformId !== undefined && !isPlatformBrowser(persistence.platformId)) {
    return false;
  }
  return typeof globalThis.indexedDB !== 'undefined' && globalThis.indexedDB !== null;
}

function runIdbTransaction<T>(
  db: IDBDatabase,
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let requestResult: T | undefined;
    const req = executor(store);
    if (req) {
      req.onsuccess = () => {
        requestResult = req.result;
      };
      req.onerror = () => {
        reject(req.error ?? new Error('IndexedDB request failed.'));
      };
    }
    tx.oncomplete = () => resolve(requestResult);
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

function matchesMetadataFilter<TMetadata extends Record<string, unknown>>(
  doc: AiVectorDocument<TMetadata>,
  filter?: AiVectorMetadataFilter<TMetadata>,
): boolean {
  if (!filter) {
    return true;
  }
  if (typeof filter === 'function') {
    return filter(doc.metadata, doc);
  }
  const metadata = doc.metadata;
  if (!metadata) {
    return Object.keys(filter).length === 0;
  }
  for (const [key, expected] of Object.entries(filter)) {
    if (expected === undefined) {
      continue;
    }
    if (metadata[key] !== expected) {
      return false;
    }
  }
  return true;
}

/**
 * Creates a deterministic in-memory `AiVectorStore` with cosine similarity top-K ranking,
 * metadata filtering, and optional SSR-safe IndexedDB persistence.
 *
 * When `persistence` is configured on SSR (`!isPlatformBrowser(platformId)` or when
 * `indexedDB` is unavailable), persistence degrades cleanly to an in-memory no-op.
 */
export function createInMemoryVectorStore<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
>(options: InMemoryVectorStoreOptions = {}): InMemoryVectorStore<TMetadata> {
  const docs = new Map<string, AiVectorDocument<TMetadata>>();
  const persistence = options.persistence;
  const dbName = persistence?.dbName ?? DEFAULT_DB_NAME;
  const storeName = persistence?.storeName ?? DEFAULT_STORE_NAME;

  let hydrated = false;
  let hydrationPromise: Promise<void> | null = null;
  let dbPromise: Promise<IDBDatabase> | null = null;

  function getDb(): Promise<IDBDatabase> {
    if (dbPromise) {
      return dbPromise;
    }

    let request: IDBOpenDBRequest;
    try {
      request = globalThis.indexedDB.open(dbName, 1);
    } catch (err) {
      return Promise.reject(err);
    }

    const pending = new Promise<IDBDatabase>((resolve, reject) => {
      const invalidate = (): void => {
        if (dbPromise === pending) {
          dbPromise = null;
        }
      };

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName, { keyPath: 'id' });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          invalidate();
        };
        db.onclose = () => {
          invalidate();
        };
        resolve(db);
      };

      request.onerror = () => {
        invalidate();
        reject(request.error ?? new Error('Failed to open IndexedDB store.'));
      };

      request.onblocked = () => {
        invalidate();
        reject(new Error(`IndexedDB database "${dbName}" open request was blocked.`));
      };
    });

    dbPromise = pending;
    return pending;
  }

  async function withDb<T>(operation: (db: IDBDatabase) => Promise<T>): Promise<T | undefined> {
    if (!canUseIndexedDb(persistence)) {
      return undefined;
    }
    const db = await getDb();
    return operation(db);
  }

  async function hydrate(): Promise<void> {
    if (hydrated || !canUseIndexedDb(persistence)) {
      hydrated = true;
      return;
    }
    if (!hydrationPromise) {
      hydrationPromise = (async () => {
        const records = await withDb((db) =>
          runIdbTransaction<PersistedVectorRecord<TMetadata>[]>(
            db,
            storeName,
            'readonly',
            (store) => store.getAll() as IDBRequest<PersistedVectorRecord<TMetadata>[]>,
          ),
        );
        if (records) {
          for (const record of records) {
            if (!docs.has(record.id)) {
              docs.set(record.id, {
                id: record.id,
                content: record.content,
                vector:
                  record.vector instanceof Float32Array
                    ? record.vector
                    : new Float32Array(record.vector),
                ...(record.metadata !== undefined ? { metadata: record.metadata } : {}),
              });
            }
          }
        }
        hydrated = true;
      })().finally(() => {
        hydrationPromise = null;
      });
    }
    await hydrationPromise;
  }

  async function ensureHydrated(): Promise<void> {
    if (!hydrated && canUseIndexedDb(persistence)) {
      await hydrate();
    }
  }

  return {
    hydrate,
    async upsert(
      documents: AiVectorDocument<TMetadata> | readonly AiVectorDocument<TMetadata>[],
    ): Promise<void> {
      await ensureHydrated();
      const batch = Array.isArray(documents)
        ? (documents as readonly AiVectorDocument<TMetadata>[])
        : [documents as AiVectorDocument<TMetadata>];

      for (const doc of batch) {
        docs.set(doc.id, {
          ...doc,
          vector:
            doc.vector instanceof Float32Array ? new Float32Array(doc.vector) : [...doc.vector],
        });
      }

      if (batch.length > 0 && canUseIndexedDb(persistence)) {
        await withDb((db) =>
          runIdbTransaction(db, storeName, 'readwrite', (store) => {
            for (const doc of batch) {
              const record: PersistedVectorRecord<TMetadata> = {
                id: doc.id,
                content: doc.content,
                vector:
                  doc.vector instanceof Float32Array ? doc.vector : new Float32Array(doc.vector),
                ...(doc.metadata !== undefined ? { metadata: doc.metadata } : {}),
              };
              store.put(record);
            }
          }),
        );
      }
    },

    async query(
      vector: AiEmbeddingVector,
      queryOptions: AiVectorQueryOptions<TMetadata> = {},
    ): Promise<readonly AiVectorSearchResult<TMetadata>[]> {
      if (queryOptions.signal?.aborted) {
        throw createAbortError(queryOptions.signal.reason);
      }
      await ensureHydrated();
      if (queryOptions.signal?.aborted) {
        throw createAbortError(queryOptions.signal.reason);
      }

      const topK = queryOptions.topK ?? DEFAULT_TOP_K;
      if (topK <= 0) {
        return [];
      }

      const minScore = queryOptions.minScore;
      const scored: AiVectorSearchResult<TMetadata>[] = [];

      for (const doc of docs.values()) {
        if (!matchesMetadataFilter(doc, queryOptions.filter)) {
          continue;
        }
        const score = cosineSimilarity(vector, doc.vector);
        if (minScore !== undefined && score < minScore) {
          continue;
        }
        scored.push({ document: doc, score });
      }

      scored.sort((a, b) => {
        if (b.score !== a.score) {
          return b.score - a.score;
        }
        return a.document.id.localeCompare(b.document.id);
      });

      return scored.slice(0, topK);
    },

    async delete(ids: string | readonly string[]): Promise<void> {
      await ensureHydrated();
      const idList = Array.isArray(ids) ? (ids as readonly string[]) : [ids as string];
      for (const id of idList) {
        docs.delete(id);
      }
      if (idList.length > 0 && canUseIndexedDb(persistence)) {
        await withDb((db) =>
          runIdbTransaction(db, storeName, 'readwrite', (store) => {
            for (const id of idList) {
              store.delete(id);
            }
          }),
        );
      }
    },

    async clear(): Promise<void> {
      docs.clear();
      hydrated = true;
      if (canUseIndexedDb(persistence)) {
        await withDb((db) =>
          runIdbTransaction(db, storeName, 'readwrite', (store) => {
            store.clear();
          }),
        );
      }
    },

    async get(id: string): Promise<AiVectorDocument<TMetadata> | undefined> {
      await ensureHydrated();
      return docs.get(id);
    },

    async count(): Promise<number> {
      await ensureHydrated();
      return docs.size;
    },
  };
}
