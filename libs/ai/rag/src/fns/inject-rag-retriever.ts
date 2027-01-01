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
import { createAbortError, isAbortError, linkAbortSignal } from '../utils/abort-utils';
import { chunkText } from '../utils/chunk-text';
import { formatRagContext } from '../utils/format-rag-context';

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

  const isLoading = signal(false);
  const error = signal<unknown>(null);
  const results = signal<readonly AiVectorSearchResult<TMetadata>[]>([]);
  const queryText = signal('');
  const context = computed(() => formatContextFn(results()));

  let activeAbortController: AbortController | null = null;
  let activeRequestId = 0;
  let destroyed = false;
  let effectRef: EffectRef | null = null;

  function requireProvider(): AiEmbeddingProvider {
    if (!provider) {
      throw new Error(
        'injectRagRetriever: no AiEmbeddingProvider configured. Register one with provideAi(withEmbeddingProvider(...)) or pass { provider }.',
      );
    }
    return provider;
  }

  function abort(): void {
    activeRequestId += 1;
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    isLoading.set(false);
  }

  function clear(): void {
    abort();
    error.set(null);
    results.set([]);
    queryText.set('');
  }

  async function retrieve(
    query: string,
    callOptions: AiVectorQueryOptions<TMetadata> = {},
  ): Promise<readonly AiVectorSearchResult<TMetadata>[]> {
    const resolvedProvider = requireProvider();

    if (activeAbortController) {
      activeAbortController.abort();
    }

    const requestId = ++activeRequestId;
    const controller = new AbortController();
    activeAbortController = controller;
    const unlinkSignal = linkAbortSignal(controller, callOptions.signal);

    queryText.set(query);

    if (query.trim().length === 0) {
      unlinkSignal();
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
      results.set([]);
      error.set(null);
      isLoading.set(false);
      return [];
    }

    isLoading.set(true);
    error.set(null);

    try {
      const embedOptions: AiEmbeddingOptions = {
        ...options.embeddingOptions,
        signal: controller.signal,
      };
      const embedded = await resolvedProvider.embed(query, embedOptions);
      if (controller.signal.aborted) {
        throw createAbortError(controller.signal.reason);
      }

      const matches = await options.store.query(embedded.vector, {
        topK: callOptions.topK ?? options.topK,
        minScore: callOptions.minScore ?? options.minScore,
        filter: callOptions.filter ?? options.filter,
        signal: controller.signal,
      });

      if (!destroyed && activeRequestId === requestId) {
        results.set(matches);
        isLoading.set(false);
      }
      return matches;
    } catch (err: unknown) {
      if (!destroyed && activeRequestId === requestId) {
        if (!isAbortError(err)) {
          error.set(err);
        }
        isLoading.set(false);
      }
      throw err;
    } finally {
      unlinkSignal();
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
    }
  }

  async function indexText(
    id: string,
    text: string,
    indexOptions: IndexTextOptions<TMetadata> = {},
  ): Promise<readonly AiVectorDocument<TMetadata>[]> {
    const resolvedProvider = requireProvider();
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
          abort();
          queryText.set(nextQuery ?? '');
          results.set([]);
          error.set(null);
          return;
        }
        void retrieve(nextQuery).catch(() => {
          // Errors are surfaced reactively via error() signal; aborts are expected on rapid changes.
        });
      });
    });
  }

  destroyRef.onDestroy(() => {
    destroyed = true;
    effectRef?.destroy();
    effectRef = null;
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
  });

  return {
    isLoading: isLoading.asReadonly(),
    error: error.asReadonly(),
    results: results.asReadonly(),
    context,
    queryText: queryText.asReadonly(),
    retrieve,
    indexText,
    buildGroundedPrompt,
    abort,
    clear,
  };
}
