import { DestroyRef, assertInInjectionContext, inject, signal } from '@angular/core';
import type {
  AiEmbeddingBatchResult,
  AiEmbeddingOptions,
  AiEmbeddingProvider,
  AiEmbeddingResult,
  AiEmbeddingUsage,
} from '@angular-helpers/ai';
import { AI_EMBEDDING_PROVIDER } from '../providers/rag.providers';
import type { AiEmbeddingHandle, InjectEmbeddingOptions } from '../rag.types';
import { isAbortError, linkAbortSignal } from '../utils/abort-utils';

/**
 * Signal-based Angular primitive for generating single and batch text embeddings
 * using the DI-configured `AI_EMBEDDING_PROVIDER` (or an explicit provider override).
 *
 * Automatically aborts stale in-flight requests when a new request starts and
 * cancels active requests on `DestroyRef` teardown.
 */
export function injectEmbedding(options: InjectEmbeddingOptions = {}): AiEmbeddingHandle {
  assertInInjectionContext(injectEmbedding);

  const destroyRef = inject(DestroyRef);
  const diProvider = inject(AI_EMBEDDING_PROVIDER, { optional: true });
  const provider: AiEmbeddingProvider | null = options.provider ?? diProvider;

  const isLoading = signal(false);
  const error = signal<unknown>(null);
  const result = signal<AiEmbeddingResult | null>(null);
  const results = signal<readonly AiEmbeddingResult[]>([]);
  const usage = signal<AiEmbeddingUsage | null>(null);

  let activeAbortController: AbortController | null = null;
  let activeRequestId = 0;
  let destroyed = false;

  function requireProvider(): AiEmbeddingProvider {
    if (!provider) {
      throw new Error(
        'injectEmbedding: no AiEmbeddingProvider configured. Register one with provideAi(withEmbeddingProvider(...)) or pass { provider }.',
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
    result.set(null);
    results.set([]);
    usage.set(null);
  }

  destroyRef.onDestroy(() => {
    destroyed = true;
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
  });

  async function embed(
    input: string,
    callOptions?: AiEmbeddingOptions,
  ): Promise<AiEmbeddingResult> {
    const resolvedProvider = requireProvider();

    if (activeAbortController) {
      activeAbortController.abort();
    }
    const requestId = ++activeRequestId;
    const controller = new AbortController();
    activeAbortController = controller;
    const unlinkSignal = linkAbortSignal(controller, callOptions?.signal);

    isLoading.set(true);
    error.set(null);

    try {
      const mergedOptions: AiEmbeddingOptions = {
        ...options.defaultOptions,
        ...callOptions,
        signal: controller.signal,
      };
      const embeddingResult = await resolvedProvider.embed(input, mergedOptions);
      if (!destroyed && activeRequestId === requestId) {
        result.set(embeddingResult);
        results.set([embeddingResult]);
        usage.set(embeddingResult.usage ?? null);
        isLoading.set(false);
      }
      return embeddingResult;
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

  async function embedBatch(
    inputs: readonly string[],
    callOptions?: AiEmbeddingOptions,
  ): Promise<AiEmbeddingBatchResult> {
    const resolvedProvider = requireProvider();

    if (activeAbortController) {
      activeAbortController.abort();
    }
    const requestId = ++activeRequestId;
    const controller = new AbortController();
    activeAbortController = controller;
    const unlinkSignal = linkAbortSignal(controller, callOptions?.signal);

    isLoading.set(true);
    error.set(null);

    try {
      const mergedOptions: AiEmbeddingOptions = {
        ...options.defaultOptions,
        ...callOptions,
        signal: controller.signal,
      };
      const batchResult = await resolvedProvider.embedBatch(inputs, mergedOptions);
      if (!destroyed && activeRequestId === requestId) {
        results.set(batchResult.results);
        result.set(batchResult.results[0] ?? null);
        usage.set(batchResult.usage ?? null);
        isLoading.set(false);
      }
      return batchResult;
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

  return {
    isLoading: isLoading.asReadonly(),
    error: error.asReadonly(),
    result: result.asReadonly(),
    results: results.asReadonly(),
    usage: usage.asReadonly(),
    embed,
    embedBatch,
    abort,
    clear,
  };
}
