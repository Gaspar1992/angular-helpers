import { isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  type EffectRef,
  PLATFORM_ID,
  PendingTasks,
  type StateKey,
  TransferState,
  assertInInjectionContext,
  computed,
  effect,
  inject,
  makeStateKey,
  signal,
  untracked,
} from '@angular/core';
import {
  AI_SSR_SUPPORT,
  AI_SSR_TIMEOUT_MS,
  type AiEmbeddingOptions,
  type AiEmbeddingProvider,
} from '@angular-helpers/ai';
import { resolveInjectedEmbeddingProvider } from '../providers/rag.providers';
import type {
  AiRagRetrieverHandle,
  AiVectorDocument,
  AiVectorMetadataFilter,
  AiVectorQueryOptions,
  AiVectorSearchResult,
  IndexTextOptions,
  InjectRagRetrieverOptions,
} from '../rag.types';
import { createAbortError } from '../utils/abort-utils';
import { chunkText } from '../utils/chunk-text';
import { formatRagContext, toRagCitations } from '../utils/format-rag-context';
import { createRagRequestRunner, requireEmbeddingProvider } from '../utils/request-lifecycle';

const DEFAULT_SSR_TIMEOUT_MS = 10_000;
const TRANSFER_KEY_PREFIX = '@angular-helpers/ai:rag:';

interface RagRetrieverTransferPayload<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly query: string;
  readonly results: readonly AiVectorSearchResult<TMetadata>[];
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function isPlainJsonSerializable(value: unknown, seen = new Set<object>()): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (typeof value !== 'object') {
    return false;
  }
  if (seen.has(value)) {
    return false;
  }

  if (Array.isArray(value)) {
    seen.add(value);
    for (const item of value) {
      if (!isPlainJsonSerializable(item, seen)) {
        seen.delete(value);
        return false;
      }
    }
    seen.delete(value);
    return true;
  }

  const proto = Object.getPrototypeOf(value) as unknown;
  if (proto !== Object.prototype && proto !== null) {
    return false;
  }

  seen.add(value);
  for (const propValue of Object.values(value)) {
    if (propValue !== undefined && !isPlainJsonSerializable(propValue, seen)) {
      seen.delete(value);
      return false;
    }
  }
  seen.delete(value);
  return true;
}

function fingerprintFilter<TMetadata extends Record<string, unknown>>(
  filter: AiVectorMetadataFilter<TMetadata> | undefined,
): string {
  if (filter === undefined) {
    return '';
  }
  if (typeof filter === 'function') {
    return 'fn';
  }
  if (!isPlainJsonSerializable(filter)) {
    return 'obj';
  }
  const keys = Object.keys(filter).sort();
  return keys.map((key) => `${key}=${JSON.stringify(filter[key])}`).join('&');
}

function resolveRagTransferStateKey<TMetadata extends Record<string, unknown>>(
  options: InjectRagRetrieverOptions<TMetadata>,
  query: string,
): StateKey<RagRetrieverTransferPayload<TMetadata>> {
  if (options.transferKey !== undefined && options.transferKey.length > 0) {
    return makeStateKey<RagRetrieverTransferPayload<TMetadata>>(options.transferKey);
  }

  const canonical = [
    options.embeddingOptions?.model ?? '',
    options.embeddingOptions?.dimensions !== undefined
      ? String(options.embeddingOptions.dimensions)
      : '',
    options.topK !== undefined ? String(options.topK) : '',
    options.minScore !== undefined ? String(options.minScore) : '',
    fingerprintFilter(options.filter),
    options.hybrid ? 'hybrid' : '',
    query,
  ].join('\u001f');
  return makeStateKey<RagRetrieverTransferPayload<TMetadata>>(
    `${TRANSFER_KEY_PREFIX}${fnv1aHex(canonical)}`,
  );
}

function serializeSearchResultsForTransfer<TMetadata extends Record<string, unknown>>(
  matches: readonly AiVectorSearchResult<TMetadata>[],
): readonly AiVectorSearchResult<TMetadata>[] | null {
  const serialized: AiVectorSearchResult<TMetadata>[] = [];

  for (const match of matches) {
    if (
      typeof match.score !== 'number' ||
      !Number.isFinite(match.score) ||
      typeof match.document.id !== 'string' ||
      typeof match.document.content !== 'string'
    ) {
      return null;
    }

    const vector = Array.from(match.document.vector);
    for (const component of vector) {
      if (typeof component !== 'number' || !Number.isFinite(component)) {
        return null;
      }
    }

    if (
      match.document.metadata !== undefined &&
      !isPlainJsonSerializable(match.document.metadata)
    ) {
      return null;
    }

    serialized.push({
      score: match.score,
      document: {
        id: match.document.id,
        content: match.document.content,
        vector,
        ...(match.document.metadata !== undefined ? { metadata: match.document.metadata } : {}),
      },
    });
  }

  return serialized;
}

function isRagTransferPayload<TMetadata extends Record<string, unknown>>(
  value: unknown,
): value is RagRetrieverTransferPayload<TMetadata> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'query' in value &&
    typeof (value as { query?: unknown }).query === 'string' &&
    'results' in value &&
    Array.isArray((value as { results?: unknown }).results)
  );
}

function writeRagTransferState<TMetadata extends Record<string, unknown>>(
  transferState: TransferState,
  options: InjectRagRetrieverOptions<TMetadata>,
  query: string,
  matches: readonly AiVectorSearchResult<TMetadata>[],
): void {
  const serializedResults = serializeSearchResultsForTransfer(matches);
  if (serializedResults === null) {
    return;
  }
  const key = resolveRagTransferStateKey(options, query);
  transferState.set(key, {
    query,
    results: serializedResults,
  });
}

/**
 * Signal-based RAG retrieval primitive that embeds queries, searches an `AiVectorStore`
 * for top-K nearest neighbors, formats retrieved context for `injectChat()` / `injectAiAgent()`,
 * aborts stale requests on rapid query changes, supports SSR gating with `PendingTasks` and
 * `TransferState` hydration, and cleans up on `DestroyRef`.
 */
export function injectRagRetriever<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
>(options: InjectRagRetrieverOptions<TMetadata>): AiRagRetrieverHandle<TMetadata> {
  assertInInjectionContext(injectRagRetriever);

  const destroyRef = inject(DestroyRef);
  const platformId = inject(PLATFORM_ID);
  const isBrowser = isPlatformBrowser(platformId);
  const globalSsrSupport = inject(AI_SSR_SUPPORT, { optional: true }) ?? false;
  const globalSsrTimeoutMs = inject(AI_SSR_TIMEOUT_MS, { optional: true });
  const transferState = inject(TransferState, { optional: true });
  const pendingTasks = inject(PendingTasks, { optional: true });
  const ssrEnabled = options.ssr ?? globalSsrSupport;
  const effectiveSsrTimeoutMs =
    options.ssrTimeoutMs ?? globalSsrTimeoutMs ?? DEFAULT_SSR_TIMEOUT_MS;

  const provider: AiEmbeddingProvider | null = resolveInjectedEmbeddingProvider(options.provider);
  const formatContextFn =
    options.formatContext ??
    ((items: readonly AiVectorSearchResult<TMetadata>[]) => formatRagContext(items));
  const formatCitationsFn =
    options.formatCitations ??
    ((items: readonly AiVectorSearchResult<TMetadata>[]) => toRagCitations(items));

  let effectRef: EffectRef | null = null;
  let destroyed = false;
  const runner = createRagRequestRunner(destroyRef, () => {
    destroyed = true;
    effectRef?.destroy();
    effectRef = null;
  });

  const results = signal<readonly AiVectorSearchResult<TMetadata>[]>([]);
  const queryText = signal('');
  const context = computed(() => formatContextFn(results()));
  const citations = computed(() => formatCitationsFn(results()));

  let hydratedInitialQuery: string | null = null;

  // Hydrate synchronously from TransferState before the initial effect() runs to prevent
  // loading flashes, layout shifts, and duplicate initial embedding calls on the browser.
  if (isBrowser && transferState && options.query) {
    const initialQuery = untracked(() => options.query!());
    if (initialQuery !== undefined && initialQuery.trim().length > 0) {
      const transferKey = resolveRagTransferStateKey(options, initialQuery);
      if (transferState.hasKey(transferKey)) {
        const transferred = transferState.get(transferKey, null);
        transferState.remove(transferKey);
        if (isRagTransferPayload<TMetadata>(transferred)) {
          results.set(transferred.results);
          queryText.set(transferred.query);
          hydratedInitialQuery = initialQuery;
        }
      }
    }
  }

  function clear(): void {
    hydratedInitialQuery = null;
    runner.abort();
    runner.clearError();
    results.set([]);
    queryText.set('');
  }

  async function retrieve(
    query: string,
    callOptions: AiVectorQueryOptions<TMetadata> = {},
  ): Promise<readonly AiVectorSearchResult<TMetadata>[]> {
    const resolvedProvider = requireEmbeddingProvider(provider, 'injectRagRetriever');

    if (query.trim().length === 0) {
      runner.abort();
      queryText.set(query);
      results.set([]);
      runner.clearError();
      return [];
    }

    queryText.set(query);

    return runner.run(
      callOptions.signal,
      async (signal) => {
        const embedOptions: AiEmbeddingOptions = {
          ...options.embeddingOptions,
          signal,
        };
        const embedded = await resolvedProvider.embed(query, embedOptions);
        if (signal.aborted) {
          throw createAbortError(signal.reason);
        }

        const effectiveHybrid = callOptions.hybrid ?? options.hybrid;
        const effectiveRerank = callOptions.rerank ?? options.rerank;
        const effectiveQueryText =
          callOptions.queryText ?? (effectiveHybrid || effectiveRerank ? query : undefined);

        return options.store.query(embedded.vector, {
          topK: callOptions.topK ?? options.topK,
          minScore: callOptions.minScore ?? options.minScore,
          filter: callOptions.filter ?? options.filter,
          ...(effectiveQueryText !== undefined ? { queryText: effectiveQueryText } : {}),
          ...(effectiveHybrid !== undefined ? { hybrid: effectiveHybrid } : {}),
          ...(effectiveRerank !== undefined ? { rerank: effectiveRerank } : {}),
          signal,
        });
      },
      (matches) => {
        results.set(matches);
      },
    );
  }

  async function deleteExistingChunksForId(id: string): Promise<void> {
    await options.store.delete(id);
    if (typeof options.store.deleteByPrefix === 'function') {
      await options.store.deleteByPrefix(`${id}#`);
    }
  }

  async function indexText(
    id: string,
    text: string,
    indexOptions: IndexTextOptions<TMetadata> = {},
  ): Promise<readonly AiVectorDocument<TMetadata>[]> {
    const resolvedProvider = requireEmbeddingProvider(provider, 'injectRagRetriever');
    const chunks =
      indexOptions.chunking === false
        ? text.trim().length > 0
          ? [{ index: 0, content: text.trim(), start: 0, end: text.trim().length }]
          : []
        : chunkText(text, indexOptions.chunking);

    if (chunks.length === 0) {
      await deleteExistingChunksForId(id);
      return [];
    }

    const embedOptions: AiEmbeddingOptions = {
      ...options.embeddingOptions,
      ...indexOptions.embeddingOptions,
    };
    const batch = await resolvedProvider.embedBatch(
      chunks.map((chunk) => chunk.content),
      embedOptions,
    );

    const docs: AiVectorDocument<TMetadata>[] = chunks.map((chunk, idx) => ({
      id: chunks.length === 1 ? id : `${id}#${chunk.index}`,
      content: chunk.content,
      vector: batch.vectors[idx],
      ...(indexOptions.metadata !== undefined ? { metadata: indexOptions.metadata } : {}),
    }));

    await deleteExistingChunksForId(id);
    await options.store.upsert(docs);
    return docs;
  }

  function buildGroundedPrompt(
    userPrompt: string,
    overrideResults?: readonly AiVectorSearchResult<TMetadata>[],
  ): string {
    const formatted = formatContextFn(overrideResults ?? results());
    if (!formatted) {
      return userPrompt;
    }
    return `Use the following retrieved context to answer the user request.\n\nContext:\n${formatted}\n\nUser request:\n${userPrompt}`;
  }

  if (options.query) {
    const querySource = options.query;
    effectRef = effect((onCleanup) => {
      const nextQuery = querySource();

      if ((!isBrowser && !ssrEnabled) || destroyed) {
        return;
      }

      if (nextQuery === undefined || nextQuery.trim().length === 0) {
        untracked(() => {
          hydratedInitialQuery = null;
          runner.abort();
          queryText.set(nextQuery ?? '');
          results.set([]);
          runner.clearError();
        });
        return;
      }

      if (!isBrowser) {
        const abortController = new AbortController();
        onCleanup(() => {
          abortController.abort();
        });

        const runSsrTask = async (): Promise<void> => {
          let timeoutId: ReturnType<typeof setTimeout> | null = null;
          const timeoutPromise =
            effectiveSsrTimeoutMs > 0
              ? new Promise<'timeout'>((resolve) => {
                  timeoutId = setTimeout(() => {
                    abortController.abort();
                    runner.abort();
                    resolve('timeout');
                  }, effectiveSsrTimeoutMs);
                })
              : null;

          const workPromise = untracked(async (): Promise<void> => {
            const matches = await retrieve(nextQuery, { signal: abortController.signal });
            if (!destroyed && !abortController.signal.aborted && transferState) {
              writeRagTransferState(transferState, options, nextQuery, matches);
            }
          }).catch(() => undefined);

          try {
            if (timeoutPromise) {
              await Promise.race([workPromise, timeoutPromise]);
            } else {
              await workPromise;
            }
          } finally {
            if (timeoutId !== null) {
              clearTimeout(timeoutId);
            }
          }
        };

        if (pendingTasks) {
          pendingTasks.run(runSsrTask);
        } else {
          void runSsrTask();
        }
        return;
      }

      if (hydratedInitialQuery !== null && nextQuery === hydratedInitialQuery) {
        hydratedInitialQuery = null;
        return;
      }
      hydratedInitialQuery = null;

      untracked(() => {
        void retrieve(nextQuery).catch(() => {
          // Errors are surfaced reactively via error() signal; aborts are expected on rapid changes.
        });
      });
    });
  }

  return {
    isLoading: runner.isLoading,
    error: runner.error,
    results: results.asReadonly(),
    context,
    citations,
    queryText: queryText.asReadonly(),
    retrieve,
    indexText,
    buildGroundedPrompt,
    abort: runner.abort,
    clear,
  };
}
