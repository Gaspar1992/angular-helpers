import type { AiEmbeddingVector } from '@angular-helpers/ai';
import {
  type AiVectorDocument,
  type AiVectorMetadataFilter,
  type AiVectorQueryOptions,
  type AiVectorSearchResult,
  type AiVectorStore,
  cosineSimilarity,
} from '@angular-helpers/ai/rag';

const DEFAULT_TOP_K = 5;

/** Recorded `query()` invocation on a `MockVectorStore`. */
export interface MockVectorStoreQueryCall<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly vector: AiEmbeddingVector;
  readonly options?: AiVectorQueryOptions<TMetadata>;
}

/** Recorded operation on a `MockVectorStore`. */
export type MockVectorStoreCall<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> =
  | { readonly method: 'upsert'; readonly documents: readonly AiVectorDocument<TMetadata>[] }
  | {
      readonly method: 'query';
      readonly vector: AiEmbeddingVector;
      readonly options?: AiVectorQueryOptions<TMetadata>;
    }
  | { readonly method: 'delete'; readonly ids: readonly string[] }
  | { readonly method: 'clear' }
  | { readonly method: 'get'; readonly id: string }
  | { readonly method: 'count' };

/** Static or dynamic search results override accepted by `createMockVectorStore()`. */
export type MockVectorStoreSearchResults<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> =
  | readonly AiVectorSearchResult<TMetadata>[]
  | ((
      vector: AiEmbeddingVector,
      options?: AiVectorQueryOptions<TMetadata>,
    ) =>
      | readonly AiVectorSearchResult<TMetadata>[]
      | Promise<readonly AiVectorSearchResult<TMetadata>[]>);

/** Configuration options for `createMockVectorStore()`. */
export interface MockVectorStoreOptions<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> {
  /** Optional documents pre-populated in memory without recording an `upsert()` call. */
  readonly initialDocuments?: readonly AiVectorDocument<TMetadata>[];
  /**
   * Optional static search results or custom query handler returned by `query()`.
   * When omitted, `query()` scores stored documents deterministically via `scoreFn`
   * (or cosine similarity by default).
   */
  readonly searchResults?: MockVectorStoreSearchResults<TMetadata>;
  /** Optional custom deterministic scoring function used when querying stored documents. */
  readonly scoreFn?: (
    queryVector: AiEmbeddingVector,
    document: AiVectorDocument<TMetadata>,
  ) => number;
  /** Optional error thrown by `upsert()`. Can also be updated via `setUpsertError()`. */
  readonly upsertError?: unknown;
  /** Optional error thrown by `query()`. Can also be updated via `setQueryError()`. */
  readonly queryError?: unknown;
  /** Optional error thrown by `delete()`. Can also be updated via `setDeleteError()`. */
  readonly deleteError?: unknown;
}

/** Runner-agnostic mock `AiVectorStore` returned by `createMockVectorStore()`. */
export interface MockVectorStore<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> extends AiVectorStore<TMetadata> {
  /** All recorded store operations in call order. */
  readonly calls: readonly MockVectorStoreCall<TMetadata>[];
  /** Recorded `upsert()` document batches in call order. */
  readonly upsertCalls: readonly (readonly AiVectorDocument<TMetadata>[])[];
  /** Recorded `query()` invocations in call order. */
  readonly queryCalls: readonly MockVectorStoreQueryCall<TMetadata>[];
  /** Recorded `delete()` ID lists in call order. */
  readonly deleteCalls: readonly (readonly string[])[];
  /** Overrides or clears (`undefined`) configured `query()` search results. */
  setSearchResults(results: MockVectorStoreSearchResults<TMetadata> | undefined): void;
  /** Sets or clears (`null`/`undefined`) an error thrown by subsequent `upsert()` calls. */
  setUpsertError(error: unknown): void;
  /** Sets or clears (`null`/`undefined`) an error thrown by subsequent `query()` calls. */
  setQueryError(error: unknown): void;
  /** Sets or clears (`null`/`undefined`) an error thrown by subsequent `delete()` calls. */
  setDeleteError(error: unknown): void;
  /** Returns a defensive snapshot of all currently stored documents. */
  snapshot(): readonly AiVectorDocument<TMetadata>[];
  /** Clears recorded call history and optionally clears stored documents. */
  reset(clearDocuments?: boolean): void;
}

function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error) {
    return reason;
  }
  const error = new Error(
    typeof reason === 'string' && reason.length > 0 ? reason : 'The operation was aborted.',
  );
  error.name = 'AbortError';
  return error;
}

function normalizeError(err: unknown): unknown {
  if (
    err instanceof Error ||
    (typeof DOMException !== 'undefined' && err instanceof DOMException)
  ) {
    return err;
  }
  return new Error(String(err));
}

function cloneVector(vector: AiEmbeddingVector): Float32Array | number[] {
  return vector instanceof Float32Array ? new Float32Array(vector) : [...vector];
}

function cloneDocument<TMetadata extends Record<string, unknown>>(
  doc: AiVectorDocument<TMetadata>,
): AiVectorDocument<TMetadata> {
  return {
    ...doc,
    vector: cloneVector(doc.vector),
    ...(doc.metadata !== undefined ? { metadata: { ...doc.metadata } } : {}),
  };
}

function matchesMetadataFilter<TMetadata extends Record<string, unknown>>(
  doc: AiVectorDocument<TMetadata>,
  filter?: AiVectorMetadataFilter<TMetadata>,
): boolean {
  if (filter === undefined) {
    return true;
  }
  if (typeof filter === 'function') {
    return filter(doc.metadata, doc);
  }
  const keys = Object.keys(filter);
  if (keys.length === 0) {
    return true;
  }
  if (!doc.metadata) {
    return false;
  }
  for (const key of keys) {
    const expected = filter[key];
    if (expected !== undefined && doc.metadata[key] !== expected) {
      return false;
    }
  }
  return true;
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

/**
 * Creates a test-runner-agnostic mock `AiVectorStore` with zero Vitest, Jest, or Jasmine
 * coupling. Records `upsert`, `query`, `delete`, `clear`, `get`, and `count` calls and
 * supports configurable search results or deterministic cosine similarity ranking.
 */
export function createMockVectorStore<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
>(options: MockVectorStoreOptions<TMetadata> = {}): MockVectorStore<TMetadata> {
  const docs = new Map<string, AiVectorDocument<TMetadata>>();
  const calls: MockVectorStoreCall<TMetadata>[] = [];
  const upsertCalls: (readonly AiVectorDocument<TMetadata>[])[] = [];
  const queryCalls: MockVectorStoreQueryCall<TMetadata>[] = [];
  const deleteCalls: (readonly string[])[] = [];

  let configuredSearchResults: MockVectorStoreSearchResults<TMetadata> | undefined =
    options.searchResults;
  const scoreFn = options.scoreFn ?? ((queryVec, doc) => cosineSimilarity(queryVec, doc.vector));
  let upsertError: unknown = options.upsertError;
  let queryError: unknown = options.queryError;
  let deleteError: unknown = options.deleteError;

  if (options.initialDocuments) {
    for (const doc of options.initialDocuments) {
      docs.set(doc.id, cloneDocument(doc));
    }
  }

  return {
    get calls(): readonly MockVectorStoreCall<TMetadata>[] {
      return calls;
    },
    get upsertCalls(): readonly (readonly AiVectorDocument<TMetadata>[])[] {
      return upsertCalls;
    },
    get queryCalls(): readonly MockVectorStoreQueryCall<TMetadata>[] {
      return queryCalls;
    },
    get deleteCalls(): readonly (readonly string[])[] {
      return deleteCalls;
    },
    setSearchResults(results: MockVectorStoreSearchResults<TMetadata> | undefined): void {
      configuredSearchResults = results;
    },
    setUpsertError(error: unknown): void {
      upsertError = error;
    },
    setQueryError(error: unknown): void {
      queryError = error;
    },
    setDeleteError(error: unknown): void {
      deleteError = error;
    },
    snapshot(): readonly AiVectorDocument<TMetadata>[] {
      return [...docs.values()].map(cloneDocument);
    },
    reset(clearDocuments = false): void {
      calls.length = 0;
      upsertCalls.length = 0;
      queryCalls.length = 0;
      deleteCalls.length = 0;
      if (clearDocuments) {
        docs.clear();
      }
    },

    async upsert(
      documents: AiVectorDocument<TMetadata> | readonly AiVectorDocument<TMetadata>[],
    ): Promise<void> {
      const batch = (
        Array.isArray(documents)
          ? (documents as readonly AiVectorDocument<TMetadata>[])
          : [documents as AiVectorDocument<TMetadata>]
      ).map(cloneDocument);

      calls.push({ method: 'upsert', documents: batch });
      upsertCalls.push(batch);

      if (upsertError !== undefined && upsertError !== null) {
        throw normalizeError(upsertError);
      }

      for (const doc of batch) {
        docs.set(doc.id, cloneDocument(doc));
      }
    },

    async query(
      vector: AiEmbeddingVector,
      queryOptions?: AiVectorQueryOptions<TMetadata>,
    ): Promise<readonly AiVectorSearchResult<TMetadata>[]> {
      const recordedVector = cloneVector(vector);
      calls.push({
        method: 'query',
        vector: recordedVector,
        ...(queryOptions !== undefined ? { options: queryOptions } : {}),
      });
      queryCalls.push({
        vector: recordedVector,
        ...(queryOptions !== undefined ? { options: queryOptions } : {}),
      });

      if (queryOptions?.signal?.aborted) {
        throw createAbortError(queryOptions.signal.reason);
      }
      if (queryError !== undefined && queryError !== null) {
        throw normalizeError(queryError);
      }

      if (typeof configuredSearchResults === 'function') {
        return configuredSearchResults(recordedVector, queryOptions);
      }

      const minScore = queryOptions?.minScore;
      const filter = queryOptions?.filter;

      if (configuredSearchResults !== undefined) {
        const filtered = configuredSearchResults
          .filter((entry) => matchesMetadataFilter(entry.document, filter))
          .filter((entry) => minScore === undefined || entry.score >= minScore)
          .sort(compareSearchResults);

        if (queryOptions?.topK === undefined) {
          return filtered;
        }
        if (!(queryOptions.topK > 0)) {
          return [];
        }
        return filtered.slice(0, Math.floor(queryOptions.topK));
      }

      const topK = queryOptions?.topK ?? DEFAULT_TOP_K;
      if (!(topK > 0) || docs.size === 0) {
        return [];
      }

      const scored: AiVectorSearchResult<TMetadata>[] = [];
      for (const doc of docs.values()) {
        if (!matchesMetadataFilter(doc, filter)) {
          continue;
        }
        const score = scoreFn(recordedVector, doc);
        if (minScore !== undefined && score < minScore) {
          continue;
        }
        scored.push({ document: cloneDocument(doc), score });
      }

      scored.sort(compareSearchResults);
      const limit = Number.isFinite(topK) ? Math.floor(topK) : scored.length;
      return scored.slice(0, limit);
    },

    async delete(ids: string | readonly string[]): Promise<void> {
      const idList = Array.isArray(ids) ? [...(ids as readonly string[])] : [ids as string];
      calls.push({ method: 'delete', ids: idList });
      deleteCalls.push(idList);

      if (deleteError !== undefined && deleteError !== null) {
        throw normalizeError(deleteError);
      }

      for (const id of idList) {
        docs.delete(id);
      }
    },

    async clear(): Promise<void> {
      calls.push({ method: 'clear' });
      docs.clear();
    },

    async get(id: string): Promise<AiVectorDocument<TMetadata> | undefined> {
      calls.push({ method: 'get', id });
      const stored = docs.get(id);
      return stored ? cloneDocument(stored) : undefined;
    },

    async count(): Promise<number> {
      calls.push({ method: 'count' });
      return docs.size;
    },
  };
}
