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
import { createRagRequestRunner, requireEmbeddingProvider } from '../utils/request-lifecycle';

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

  const runner = createRagRequestRunner(destroyRef);
  const result = signal<AiEmbeddingResult | null>(null);
  const results = signal<readonly AiEmbeddingResult[]>([]);
  const usage = signal<AiEmbeddingUsage | null>(null);

  function clear(): void {
    runner.abort();
    runner.clearError();
    result.set(null);
    results.set([]);
    usage.set(null);
  }

  async function embed(
    input: string,
    callOptions?: AiEmbeddingOptions,
  ): Promise<AiEmbeddingResult> {
    const resolvedProvider = requireEmbeddingProvider(provider, 'injectEmbedding');

    return runner.run(
      callOptions?.signal,
      (signal) => {
        const mergedOptions: AiEmbeddingOptions = {
          ...options.defaultOptions,
          ...callOptions,
          signal,
        };
        return resolvedProvider.embed(input, mergedOptions);
      },
      (embeddingResult) => {
        result.set(embeddingResult);
        results.set([embeddingResult]);
        usage.set(embeddingResult.usage ?? null);
      },
    );
  }

  async function embedBatch(
    inputs: readonly string[],
    callOptions?: AiEmbeddingOptions,
  ): Promise<AiEmbeddingBatchResult> {
    const resolvedProvider = requireEmbeddingProvider(provider, 'injectEmbedding');

    return runner.run(
      callOptions?.signal,
      (signal) => {
        const mergedOptions: AiEmbeddingOptions = {
          ...options.defaultOptions,
          ...callOptions,
          signal,
        };
        return resolvedProvider.embedBatch(inputs, mergedOptions);
      },
      (batchResult) => {
        results.set(batchResult.results);
        result.set(batchResult.results[0] ?? null);
        usage.set(batchResult.usage ?? null);
      },
    );
  }

  return {
    isLoading: runner.isLoading,
    error: runner.error,
    result: result.asReadonly(),
    results: results.asReadonly(),
    usage: usage.asReadonly(),
    embed,
    embedBatch,
    abort: runner.abort,
    clear,
  };
}
