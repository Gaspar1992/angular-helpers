import { InjectionToken, Injector, type Provider, inject } from '@angular/core';
import {
  AI_INTERCEPTORS,
  AI_MIDDLEWARE,
  type AiEmbeddingProvider,
  type AiFeature,
} from '@angular-helpers/ai';
import type {
  AiRegisteredEmbeddingProvider,
  EmbeddingProviderRegistration,
  NamedEmbeddingProviderConfig,
} from '../rag.types';
import {
  applyDiEmbeddingInterceptors,
  createFailoverEmbeddingProvider,
  resolveEmbeddingInterceptors,
} from '../utils/embedding-interceptors';

/** DI token for the default `AiEmbeddingProvider` configured via `withEmbeddingProvider()`. */
export const AI_EMBEDDING_PROVIDER = new InjectionToken<AiEmbeddingProvider>(
  'AI_EMBEDDING_PROVIDER',
);

/**
 * Multi-provider DI token for ordered `AiEmbeddingProvider` entries registered via
 * `withEmbeddingProvider()` or `withEmbeddingProviders()`.
 */
export const AI_EMBEDDING_PROVIDERS = new InjectionToken<readonly AiRegisteredEmbeddingProvider[]>(
  'AI_EMBEDDING_PROVIDERS',
);

function isNamedEmbeddingProviderConfig(
  value: EmbeddingProviderRegistration,
): value is NamedEmbeddingProviderConfig {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'provider' in value
  );
}

function createRegisteredEmbeddingProviderFactory(
  explicitId: string | undefined,
  providerOrFactory: AiEmbeddingProvider | (() => AiEmbeddingProvider),
): () => AiRegisteredEmbeddingProvider {
  return () => {
    const rawProvider =
      typeof providerOrFactory === 'function' ? providerOrFactory() : providerOrFactory;
    const resolvedId = explicitId ?? rawProvider.id ?? 'embedding';
    const interceptors = resolveEmbeddingInterceptors(
      inject(AI_INTERCEPTORS, { optional: true }),
      inject(AI_MIDDLEWARE, { optional: true }),
    );
    const injector = inject(Injector, { optional: true });

    return {
      id: resolvedId,
      provider: applyDiEmbeddingInterceptors(rawProvider, interceptors, injector, resolvedId),
    };
  };
}

function createDefaultEmbeddingProviderBinding(): Provider {
  return {
    provide: AI_EMBEDDING_PROVIDER,
    useFactory: (): AiEmbeddingProvider => {
      const entries = inject(AI_EMBEDDING_PROVIDERS);
      return createFailoverEmbeddingProvider(entries);
    },
  };
}

/**
 * Registers an `AiEmbeddingProvider` instance or factory with `provideAi()` so
 * `injectEmbedding()` and `injectRagRetriever()` can generate embeddings via DI.
 *
 * Registered providers are automatically wrapped with DI-configured `AI_INTERCEPTORS`
 * and `AI_MIDDLEWARE` hooks. Calling `withEmbeddingProvider()` multiple times registers
 * providers in failover order so subsequent providers handle non-abort failures.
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
): AiFeature;
/**
 * Registers a named `AiEmbeddingProvider` instance or factory with `provideAi()`
 * in the ordered `AI_EMBEDDING_PROVIDERS` failover chain.
 *
 * @example
 * ```ts
 * provideAi(
 *   withEmbeddingProvider('primary', () => createOpenAiEmbeddingProvider({ ... })),
 *   withEmbeddingProvider('backup', () => createGeminiEmbeddingProvider({ ... })),
 * )
 * ```
 */
export function withEmbeddingProvider(
  id: string,
  providerOrFactory: AiEmbeddingProvider | (() => AiEmbeddingProvider),
): AiFeature;
export function withEmbeddingProvider(
  idOrProviderOrFactory: string | AiEmbeddingProvider | (() => AiEmbeddingProvider),
  maybeProviderOrFactory?: AiEmbeddingProvider | (() => AiEmbeddingProvider),
): AiFeature {
  const isNamed = typeof idOrProviderOrFactory === 'string';
  const explicitId = isNamed ? idOrProviderOrFactory : undefined;
  const providerOrFactory = isNamed ? maybeProviderOrFactory! : idOrProviderOrFactory;

  return {
    kind: 'embedding-provider',
    providers: [
      {
        provide: AI_EMBEDDING_PROVIDERS,
        multi: true,
        useFactory: createRegisteredEmbeddingProviderFactory(explicitId, providerOrFactory),
      },
      createDefaultEmbeddingProviderBinding(),
    ],
  };
}

/**
 * Registers multiple `AiEmbeddingProvider` entries in ordered failover priority.
 * Each provider is wrapped with DI-configured `AI_INTERCEPTORS` and `AI_MIDDLEWARE`
 * hooks; when a provider fails with a non-abort error, the next provider is tried
 * automatically.
 *
 * @example
 * ```ts
 * provideAi(
 *   withEmbeddingProviders(
 *     { id: 'primary', provider: () => primaryEmbeddings },
 *     { id: 'backup', provider: () => backupEmbeddings },
 *   ),
 * )
 * ```
 */
export function withEmbeddingProviders(
  ...providers: readonly EmbeddingProviderRegistration[]
): AiFeature {
  if (providers.length === 0) {
    return {
      kind: 'embedding-provider',
      providers: [],
    };
  }

  return {
    kind: 'embedding-provider',
    providers: [
      ...providers.map((entry, index): Provider => {
        if (isNamedEmbeddingProviderConfig(entry)) {
          return {
            provide: AI_EMBEDDING_PROVIDERS,
            multi: true,
            useFactory: createRegisteredEmbeddingProviderFactory(entry.id, entry.provider),
          };
        }
        return {
          provide: AI_EMBEDDING_PROVIDERS,
          multi: true,
          useFactory: createRegisteredEmbeddingProviderFactory(
            typeof entry === 'function' ? undefined : (entry.id ?? `embedding-${index}`),
            entry,
          ),
        };
      }),
      createDefaultEmbeddingProviderBinding(),
    ],
  };
}

/**
 * Resolves the effective `AiEmbeddingProvider` within an Angular injection context,
 * applying DI-registered `AI_INTERCEPTORS` and `AI_MIDDLEWARE` once when not already
 * wrapped, and falling back to ordered `AI_EMBEDDING_PROVIDERS` failover when needed.
 *
 * @internal
 */
export function resolveInjectedEmbeddingProvider(
  explicitProvider?: AiEmbeddingProvider,
): AiEmbeddingProvider | null {
  const diProvider = inject(AI_EMBEDDING_PROVIDER, { optional: true });
  const diProviders = inject(AI_EMBEDDING_PROVIDERS, { optional: true });
  const interceptors = resolveEmbeddingInterceptors(
    inject(AI_INTERCEPTORS, { optional: true }),
    inject(AI_MIDDLEWARE, { optional: true }),
  );
  const injector = inject(Injector, { optional: true });

  const baseProvider =
    explicitProvider ??
    diProvider ??
    (diProviders && diProviders.length > 0 ? createFailoverEmbeddingProvider(diProviders) : null);

  if (!baseProvider) {
    return null;
  }

  return applyDiEmbeddingInterceptors(
    baseProvider,
    interceptors,
    injector,
    baseProvider.id ?? 'embedding',
  );
}
