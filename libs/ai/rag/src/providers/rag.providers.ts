import { InjectionToken } from '@angular/core';
import type { AiEmbeddingProvider, AiFeature } from '@angular-helpers/ai';

/** DI token for the default `AiEmbeddingProvider` configured via `withEmbeddingProvider()`. */
export const AI_EMBEDDING_PROVIDER = new InjectionToken<AiEmbeddingProvider>(
  'AI_EMBEDDING_PROVIDER',
);

/**
 * Registers an `AiEmbeddingProvider` instance or factory with `provideAi()` so
 * `injectEmbedding()` and `injectRagRetriever()` can generate embeddings via DI.
 *
 * @example
 * ```ts
 * provideAi(
 *   withEmbeddingProvider(() => createOpenAiEmbeddingProvider({
 *     baseUrl: '/api/ai/v1',
 *     model: 'text-embedding-3-small',
 *   })),
 * )
 * ```
 */
export function withEmbeddingProvider(
  providerOrFactory: AiEmbeddingProvider | (() => AiEmbeddingProvider),
): AiFeature {
  return {
    kind: 'embedding-provider',
    providers: [
      typeof providerOrFactory === 'function'
        ? {
            provide: AI_EMBEDDING_PROVIDER,
            useFactory: providerOrFactory,
          }
        : {
            provide: AI_EMBEDDING_PROVIDER,
            useValue: providerOrFactory,
          },
    ],
  };
}
