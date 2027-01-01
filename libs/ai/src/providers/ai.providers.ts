import {
  type EnvironmentProviders,
  InjectionToken,
  Injector,
  PLATFORM_ID,
  inject,
  makeEnvironmentProviders,
  provideEnvironmentInitializer,
} from '@angular/core';
import { createBuiltInPromptProvider } from '../adapters/built-in-prompt.adapter';
import { createWebStorageChatPersistenceAdapter } from '../adapters/web-storage-chat-persistence.adapter';
import type {
  AiChatPersistenceAdapter,
  AiFeature,
  AiInterceptorFn,
  AiProvider,
  AiProviderMiddleware,
  AiRegisteredProvider,
  AiRoutingPolicy,
  AiSsrSupportOptions,
  AnyAiToolDescriptor,
  WebStorageChatPersistenceOptions,
} from '../models/ai.types';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
import { applyDiAiInterceptors } from '../utils/ai-interceptors';
import { adaptAiMiddlewareToInterceptor, resolveDiAiInterceptors } from '../utils/ai-middleware';

/** DI token for the built-in browser Prompt API provider. */
export const AI_BUILT_IN_PROVIDER = new InjectionToken<AiProvider>('AI_BUILT_IN_PROVIDER');

/** DI token for a user-supplied fallback AI provider (Firefox, Safari, unsupported GPUs). */
export const AI_FALLBACK_PROVIDER = new InjectionToken<AiProvider>('AI_FALLBACK_PROVIDER');

/** Multi-provider DI token for named AI providers registered via `withProvider()`. */
export const AI_PROVIDERS = new InjectionToken<readonly AiRegisteredProvider[]>('AI_PROVIDERS');

/** DI token for the default provider routing policy configured via `withRoutingPolicy()`. */
export const AI_ROUTING_POLICY = new InjectionToken<AiRoutingPolicy>('AI_ROUTING_POLICY');

/** Multi-provider DI token for functional AI interceptors registered via `withAiInterceptors()`. */
export const AI_INTERCEPTORS = new InjectionToken<readonly AiInterceptorFn[]>('AI_INTERCEPTORS');

/** DI token for the default chat/agent persistence adapter configured via `withChatPersistence()`. */
export const AI_CHAT_PERSISTENCE = new InjectionToken<AiChatPersistenceAdapter>(
  'AI_CHAT_PERSISTENCE',
);

/** Multi-provider DI token for `AiProviderMiddleware` hooks registered via `withMiddleware()`. */
export const AI_MIDDLEWARE = new InjectionToken<readonly AiProviderMiddleware[]>('AI_MIDDLEWARE');

/**
 * DI token controlling whether remote AI providers may execute during server-side rendering (SSR).
 * Defaults to `false` so existing SSR applications never incur unintended server-side LLM calls.
 */
export const AI_SSR_SUPPORT = new InjectionToken<boolean>('AI_SSR_SUPPORT', {
  providedIn: 'root',
  factory: () => false,
});

/**
 * DI token for the default timeout in milliseconds guarding server-side `aiResource()` execution
 * inside `PendingTasks.run()`. Configured optionally via `withSsrSupport({ timeoutMs })`.
 */
export const AI_SSR_TIMEOUT_MS = new InjectionToken<number>('AI_SSR_TIMEOUT_MS');

/**
 * Opts remote AI providers into server-side rendering (SSR) execution and enables
 * `aiResource()` server rendering with `PendingTasks` and `TransferState` hydration.
 *
 * Browser-only `'built-in'` providers always remain `'unavailable'` on the server.
 * Individual handles can still opt out with `{ ssr: false }`.
 */
export function withSsrSupport(options?: AiSsrSupportOptions): AiFeature {
  return {
    kind: 'ssr-support',
    providers: [
      {
        provide: AI_SSR_SUPPORT,
        useValue: true,
      },
      ...(options?.timeoutMs !== undefined
        ? [
            {
              provide: AI_SSR_TIMEOUT_MS,
              useValue: options.timeoutMs,
            },
          ]
        : []),
    ],
  };
}

/**
 * Configures `@angular-helpers/ai` using functional `with*()` features.
 */
export function provideAi(...features: AiFeature[]): EnvironmentProviders {
  return makeEnvironmentProviders(features.flatMap((feature) => feature.providers));
}

/**
 * Enables the browser-native Prompt API adapter (`window.LanguageModel`).
 * Automatically reports `'unavailable'` on SSR and non-Chromium browsers.
 */
export function withBuiltInPrompt(): AiFeature {
  return {
    kind: 'built-in-prompt',
    providers: [
      {
        provide: AI_BUILT_IN_PROVIDER,
        useFactory: () => {
          const provider = createBuiltInPromptProvider(
            inject(PLATFORM_ID),
            inject(AiToolRegistry, { optional: true }) ?? undefined,
          );
          return applyDiAiInterceptors(
            provider,
            resolveDiAiInterceptors(
              inject(AI_INTERCEPTORS, { optional: true }),
              inject(AI_MIDDLEWARE, { optional: true }),
            ),
            inject(Injector, { optional: true }),
            'built-in',
          );
        },
      },
    ],
  };
}

/**
 * Registers a custom fallback `AiProvider` factory used whenever the built-in
 * Prompt API is unavailable or not configured.
 */
export function withFallbackProvider(factory: () => AiProvider): AiFeature {
  return {
    kind: 'fallback-provider',
    providers: [
      {
        provide: AI_FALLBACK_PROVIDER,
        useFactory: () => {
          const provider = factory();
          return applyDiAiInterceptors(
            provider,
            resolveDiAiInterceptors(
              inject(AI_INTERCEPTORS, { optional: true }),
              inject(AI_MIDDLEWARE, { optional: true }),
            ),
            inject(Injector, { optional: true }),
            provider.id ?? 'fallback',
          );
        },
      },
    ],
  };
}

/**
 * Registers a named `AiProvider` factory in the multi-provider `AI_PROVIDERS` registry.
 * Multiple `withProvider()` calls can be combined in `provideAi()` and targeted via
 * `withRoutingPolicy()` or per-handle `{ provider: id }`.
 */
export function withProvider(id: string, factory: () => AiProvider): AiFeature {
  return {
    kind: 'provider',
    providers: [
      {
        provide: AI_PROVIDERS,
        multi: true,
        useFactory: (): AiRegisteredProvider => ({
          id,
          provider: applyDiAiInterceptors(
            factory(),
            resolveDiAiInterceptors(
              inject(AI_INTERCEPTORS, { optional: true }),
              inject(AI_MIDDLEWARE, { optional: true }),
            ),
            inject(Injector, { optional: true }),
            id,
          ),
        }),
      },
    ],
  };
}

/**
 * Registers one or more `AiProviderMiddleware` hooks in the unified interception pipeline.
 * Registered middleware is adapted to `AiInterceptorFn` and executes in registration order
 * alongside `withAiInterceptors()` across built-in, fallback, named providers, and task
 * prompt fallbacks.
 *
 * For new code, prefer `withAiInterceptors()` with functional `AiInterceptorFn` handlers.
 */
export function withMiddleware(...middlewares: AiProviderMiddleware[]): AiFeature {
  return {
    kind: 'middleware',
    providers: middlewares.flatMap((middleware) => [
      {
        provide: AI_MIDDLEWARE,
        multi: true,
        useValue: middleware,
      },
      {
        provide: AI_INTERCEPTORS,
        multi: true,
        useValue: adaptAiMiddlewareToInterceptor(middleware),
      },
    ]),
  };
}

/**
 * Configures the default provider routing policy used when resolving AI providers.
 * Supports `'built-in-first'` (default), `'ready-first'`, `'fallback-first'`,
 * or an explicit ordered list of provider IDs.
 */
export function withRoutingPolicy(policy: AiRoutingPolicy): AiFeature {
  return {
    kind: 'routing-policy',
    providers: [
      {
        provide: AI_ROUTING_POLICY,
        useValue: policy,
      },
    ],
  };
}

/**
 * Initializes the DI-scoped `AiToolRegistry` and optionally pre-registers tools.
 */
export function withToolRegistry(initialTools: readonly AnyAiToolDescriptor[] = []): AiFeature {
  return {
    kind: 'tool-registry',
    providers: [
      AiToolRegistry,
      ...(initialTools.length > 0
        ? [
            provideEnvironmentInitializer(() => {
              const registry = inject(AiToolRegistry);
              const injector = inject(Injector);
              for (const tool of initialTools) {
                registry.register(tool, injector);
              }
            }),
          ]
        : []),
    ],
  };
}

/**
 * Registers one or more functional AI interceptors in the multi-provider `AI_INTERCEPTORS`
 * token inside `provideAi()`. Interceptors execute in registration order on request entry
 * and in reverse order on response exit across all `@angular-helpers/ai` primitives.
 */
export function withAiInterceptors(...interceptors: AiInterceptorFn[]): AiFeature {
  return {
    kind: 'interceptors',
    providers: interceptors.map((interceptor) => ({
      provide: AI_INTERCEPTORS,
      multi: true,
      useValue: interceptor,
    })),
  };
}

function isChatPersistenceAdapter(value: unknown): value is AiChatPersistenceAdapter {
  return (
    typeof value === 'object' &&
    value !== null &&
    'load' in value &&
    typeof (value as { load?: unknown }).load === 'function' &&
    'save' in value &&
    typeof (value as { save?: unknown }).save === 'function'
  );
}

/**
 * Configures the default `AiChatPersistenceAdapter` used by `injectChat()` and
 * `injectAiAgent()` handles that specify a `threadId`.
 *
 * Accepts Web Storage options (defaulting to SSR-safe `localStorage`), a custom
 * `AiChatPersistenceAdapter`, or a DI factory returning an adapter.
 */
export function withChatPersistence(
  config?:
    | WebStorageChatPersistenceOptions
    | AiChatPersistenceAdapter
    | (() => AiChatPersistenceAdapter),
): AiFeature {
  return {
    kind: 'chat-persistence',
    providers: [
      {
        provide: AI_CHAT_PERSISTENCE,
        useFactory: (): AiChatPersistenceAdapter => {
          if (typeof config === 'function') {
            return config();
          }
          if (isChatPersistenceAdapter(config)) {
            return config;
          }
          return createWebStorageChatPersistenceAdapter({
            ...config,
            platformId: config?.platformId ?? inject(PLATFORM_ID),
          });
        },
      },
    ],
  };
}
