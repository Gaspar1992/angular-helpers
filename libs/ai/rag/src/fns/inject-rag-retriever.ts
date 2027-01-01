import {
  DestroyRef,
  type EffectRef,
  assertInInjectionContext,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import type { AiEmbeddingOptions, AiEmbeddingProvider } from '@angular-helpers/ai';
import { AI_EMBEDDING_PROVIDER } from '../providers/rag.providers';
import type {
  AiRagRetrieverHandle,
  AiVectorDocument,
  AiVectorQueryOptions,
  AiVectorSearchResult,
  IndexTextOptions,
  InjectRagRetrieverOptions,
} from '../rag.types';
import { createAbortError } from '../utils/abort-utils';
import { chunkText } from '../utils/chunk-text';
import { formatRagContext } from '../utils/format-rag-context';
import { createRagRequestRunner, requireEmbeddingProvider } from '../utils/request-lifecycle';

/**
 * Signal-based RAG retrieval primitive that embeds queries, searches an `AiVectorStore`
 * for top-K nearest neighbors, formats retrieved context for `injectChat()` / `injectAiAgent()`,
 * aborts stale requests on rapid query changes, and cleans up on `DestroyRef`.
 */
export function injectRagRetriever<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
>(options: InjectRagRetrieverOptions<TMetadata>): AiRagRetrieverHandle<TMetadata> {
  assertInInjectionContext(injectRagRetriever);

  const destroyRef = inject(DestroyRef);
  const diProvider = inject(AI_EMBEDDING_PROVIDER, { optional: true });
  const provider: AiEmbeddingProvider | null = options.provider ?? diProvider;
  const formatContextFn =
    options.formatContext ??
    ((items: readonly AiVectorSearchResult<TMetadata>[]) => formatRagContext(items));

  let effectRef: EffectRef | null = null;
  const runner = createRagRequestRunner(destroyRef, () => {
    effectRef?.destroy();
    effectRef = null;
  });

  const results = signal<readonly AiVectorSearchResult<TMetadata>[]>([]);
  const queryText = signal('');
  const context = computed(() => formatContextFn(results()));

  function clear(): void {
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

        return options.store.query(embedded.vector, {
          topK: callOptions.topK ?? options.topK,
          minScore: callOptions.minScore ?? options.minScore,
          filter: callOptions.filter ?? options.filter,
          signal,
        });
      },
      (matches) => {
        results.set(matches);
      },
    );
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
    effectRef = effect(() => {
      const nextQuery = querySource();
      untracked(() => {
        if (nextQuery === undefined || nextQuery.trim().length === 0) {
          runner.abort();
          queryText.set(nextQuery ?? '');
          results.set([]);
          runner.clearError();
          return;
        }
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
    queryText: queryText.asReadonly(),
    retrieve,
    indexText,
    buildGroundedPrompt,
    abort: runner.abort,
    clear,
  };
}
