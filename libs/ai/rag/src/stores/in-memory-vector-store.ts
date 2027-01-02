import { isPlatformBrowser } from '@angular/common';
import { type AiEmbeddingVector, createAbortErrorFromReason } from '@angular-helpers/ai';
import type {
  AiVectorDocument,
  AiVectorQueryOptions,
  AiVectorSearchResult,
  InMemoryVectorStore,
  InMemoryVectorStoreOptions,
  InMemoryVectorStorePersistenceOptions,
} from '../rag.types';
import { fuseHybridBm25AndVector, resolveHybridOptions } from '../utils/bm25-search';
import { dotProduct, vectorMagnitude } from '../utils/vector-math';

const DEFAULT_DB_NAME = 'angular-helpers-ai-vectors';
const DEFAULT_STORE_NAME = 'documents';
const DEFAULT_TOP_K = 5;
const TOP_K_HEAP_THRESHOLD = 64;

interface PersistedVectorRecord<TMetadata extends Record<string, unknown>> {
  readonly id: string;
  readonly content: string;
  readonly vector: Float32Array | number[];
  readonly metadata?: TMetadata;
}

interface StoredVectorEntry<TMetadata extends Record<string, unknown>> {
  readonly document: AiVectorDocument<TMetadata>;
  readonly norm: number;
}

interface CompiledObjectFilter {
  readonly hasOwnKeys: boolean;
  readonly keys: readonly string[];
  readonly values: readonly unknown[];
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

function compileObjectFilter<TMetadata extends Record<string, unknown>>(
  filter: Partial<TMetadata>,
): CompiledObjectFilter {
  const ownKeys = Object.keys(filter);
  const keys: string[] = [];
  const values: unknown[] = [];
  for (let i = 0; i < ownKeys.length; i += 1) {
    const key = ownKeys[i];
    const expected = filter[key];
    if (expected !== undefined) {
      keys.push(key);
      values.push(expected);
    }
  }
  return {
    hasOwnKeys: ownKeys.length > 0,
    keys,
    values,
  };
}

function matchesCompiledObjectFilter<TMetadata extends Record<string, unknown>>(
  metadata: TMetadata | undefined,
  compiled: CompiledObjectFilter,
): boolean {
  if (!metadata) {
    return !compiled.hasOwnKeys;
  }
  const { keys, values } = compiled;
  for (let i = 0; i < keys.length; i += 1) {
    if (metadata[keys[i]] !== values[i]) {
      return false;
    }
  }
  return true;
}

function cosineSimilarityWithNorms(
  a: AiEmbeddingVector,
  normA: number,
  b: AiEmbeddingVector,
  normB: number,
): number {
  if (a.length !== b.length) {
    throw new RangeError(
      `cosineSimilarity: vector dimensions must match (received ${a.length} and ${b.length}).`,
    );
  }
  if (a.length === 0) {
    return 0;
  }
  const denom = normA * normB;
  if (denom === 0) {
    return 0;
  }
  return dotProduct(a, b) / denom;
}

function compareSearchResults<TMetadata extends Record<string, unknown>>(
  a: AiVectorSearchResult<TMetadata>,
  b: AiVectorSearchResult<TMetadata>,
): number {
  if (b.score !== a.score) {
    return b.score - a.score;
  }
  return a.document.id.localeCompare(b.document.id);
}

function isCandidateBetter<TMetadata extends Record<string, unknown>>(
  score: number,
  id: string,
  other: AiVectorSearchResult<TMetadata>,
): boolean {
  if (score !== other.score) {
    return score > other.score;
  }
  return id.localeCompare(other.document.id) < 0;
}

function insertBoundedSorted<TMetadata extends Record<string, unknown>>(
  results: AiVectorSearchResult<TMetadata>[],
  limit: number,
  document: AiVectorDocument<TMetadata>,
  score: number,
): void {
  const len = results.length;
  if (len === limit && !isCandidateBetter(score, document.id, results[len - 1])) {
    return;
  }
  const entry: AiVectorSearchResult<TMetadata> = { document, score };
  let insertAt = len < limit ? len : len - 1;
  if (len < limit) {
    results.push(entry);
  }
  while (insertAt > 0 && isCandidateBetter(score, document.id, results[insertAt - 1])) {
    results[insertAt] = results[insertAt - 1];
    insertAt -= 1;
  }
  results[insertAt] = entry;
}

function heapSiftUp<TMetadata extends Record<string, unknown>>(
  heap: AiVectorSearchResult<TMetadata>[],
  startIndex: number,
): void {
  let index = startIndex;
  const item = heap[index];
  while (index > 0) {
    const parentIndex = (index - 1) >> 1;
    const parent = heap[parentIndex];
    if (compareSearchResults(item, parent) <= 0) {
      break;
    }
    heap[index] = parent;
    index = parentIndex;
  }
  heap[index] = item;
}

function heapSiftDown<TMetadata extends Record<string, unknown>>(
  heap: AiVectorSearchResult<TMetadata>[],
  startIndex: number,
): void {
  const len = heap.length;
  let index = startIndex;
  const item = heap[index];
  while (true) {
    const left = (index << 1) + 1;
    if (left >= len) {
      break;
    }
    const right = left + 1;
    let worstChild = left;
    if (right < len && compareSearchResults(heap[right], heap[left]) > 0) {
      worstChild = right;
    }
    if (compareSearchResults(item, heap[worstChild]) >= 0) {
      break;
    }
    heap[index] = heap[worstChild];
    index = worstChild;
  }
  heap[index] = item;
}

function insertBoundedHeap<TMetadata extends Record<string, unknown>>(
  heap: AiVectorSearchResult<TMetadata>[],
  limit: number,
  document: AiVectorDocument<TMetadata>,
  score: number,
): void {
  if (heap.length < limit) {
    heap.push({ document, score });
    heapSiftUp(heap, heap.length - 1);
    return;
  }
  if (!isCandidateBetter(score, document.id, heap[0])) {
    return;
  }
  heap[0] = { document, score };
  heapSiftDown(heap, 0);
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
  const docs = new Map<string, StoredVectorEntry<TMetadata>>();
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
              const storedVector =
                record.vector instanceof Float32Array
                  ? record.vector
                  : new Float32Array(record.vector);
              docs.set(record.id, {
                document: {
                  id: record.id,
                  content: record.content,
                  vector: storedVector,
                  ...(record.metadata !== undefined ? { metadata: record.metadata } : {}),
                },
                norm: vectorMagnitude(storedVector),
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
        const storedVector =
          doc.vector instanceof Float32Array ? new Float32Array(doc.vector) : [...doc.vector];
        docs.set(doc.id, {
          document: {
            ...doc,
            vector: storedVector,
          },
          norm: vectorMagnitude(storedVector),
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
        throw createAbortErrorFromReason(queryOptions.signal.reason);
      }
      await ensureHydrated();
      if (queryOptions.signal?.aborted) {
        throw createAbortErrorFromReason(queryOptions.signal.reason);
      }

      const topK = queryOptions.topK ?? DEFAULT_TOP_K;
      if (!(topK > 0)) {
        return [];
      }
      const limit = Number.isFinite(topK) ? Math.floor(topK) : docs.size;
      if (limit <= 0 || docs.size === 0) {
        return [];
      }

      const minScore = queryOptions.minScore;
      const filter = queryOptions.filter;
      const filterFn = typeof filter === 'function' ? filter : null;
      const compiledObjectFilter =
        filter && typeof filter !== 'function' ? compileObjectFilter(filter) : null;
      const activeObjectFilter = compiledObjectFilter?.hasOwnKeys ? compiledObjectFilter : null;

      const queryNorm = vectorMagnitude(vector);
      const hybridConfig = resolveHybridOptions(queryOptions.hybrid, queryOptions.queryText);

      let rankedResults: AiVectorSearchResult<TMetadata>[];

      if (hybridConfig) {
        const vectorCandidates: AiVectorSearchResult<TMetadata>[] = [];
        for (const entry of docs.values()) {
          const doc = entry.document;
          if (filterFn) {
            if (!filterFn(doc.metadata, doc)) {
              continue;
            }
          } else if (activeObjectFilter) {
            if (!matchesCompiledObjectFilter(doc.metadata, activeObjectFilter)) {
              continue;
            }
          }

          const score = cosineSimilarityWithNorms(vector, queryNorm, doc.vector, entry.norm);
          vectorCandidates.push({ document: doc, score });
        }

        const fused = fuseHybridBm25AndVector(vectorCandidates, hybridConfig);
        rankedResults =
          minScore !== undefined ? fused.filter((item) => item.score >= minScore) : fused;
        if (!queryOptions.rerank && rankedResults.length > limit) {
          rankedResults = rankedResults.slice(0, limit);
        }
      } else {
        const useHeap = limit > TOP_K_HEAP_THRESHOLD;
        const top: AiVectorSearchResult<TMetadata>[] = [];

        for (const entry of docs.values()) {
          const doc = entry.document;
          if (filterFn) {
            if (!filterFn(doc.metadata, doc)) {
              continue;
            }
          } else if (activeObjectFilter) {
            if (!matchesCompiledObjectFilter(doc.metadata, activeObjectFilter)) {
              continue;
            }
          }

          const score = cosineSimilarityWithNorms(vector, queryNorm, doc.vector, entry.norm);
          if (minScore !== undefined && score < minScore) {
            continue;
          }

          if (useHeap) {
            insertBoundedHeap(top, limit, doc, score);
          } else {
            insertBoundedSorted(top, limit, doc, score);
          }
        }

        if (useHeap) {
          top.sort(compareSearchResults);
        }
        rankedResults = top;
      }

      if (queryOptions.rerank) {
        const effectiveQueryText = hybridConfig?.queryText ?? queryOptions.queryText;
        const reranked = await queryOptions.rerank(rankedResults, {
          queryText: effectiveQueryText,
          vector,
          topK: limit,
          signal: queryOptions.signal,
        });
        if (queryOptions.signal?.aborted) {
          throw createAbortErrorFromReason(queryOptions.signal.reason);
        }
        return reranked.length > limit ? reranked.slice(0, limit) : reranked;
      }

      return rankedResults;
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

    async deleteByPrefix(prefix: string): Promise<void> {
      await ensureHydrated();
      const matchingIds: string[] = [];
      for (const id of docs.keys()) {
        if (id.startsWith(prefix)) {
          matchingIds.push(id);
        }
      }
      if (matchingIds.length === 0) {
        return;
      }
      for (const id of matchingIds) {
        docs.delete(id);
      }
      if (canUseIndexedDb(persistence)) {
        await withDb((db) =>
          runIdbTransaction(db, storeName, 'readwrite', (store) => {
            for (const id of matchingIds) {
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
      return docs.get(id)?.document;
    },

    async count(): Promise<number> {
      await ensureHydrated();
      return docs.size;
    },
  };
}
