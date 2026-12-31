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
  AiProvider,
  AiRegisteredProvider,
  AiRoutingPolicy,
  AnyAiToolDescriptor,
  WebStorageChatPersistenceOptions,
} from '../models/ai.types';
import { AiToolRegistry } from '../services/ai-tool-registry.service';

/** DI token for the built-in browser Prompt API provider. */
export const AI_BUILT_IN_PROVIDER = new InjectionToken<AiProvider>('AI_BUILT_IN_PROVIDER');

/** DI token for a user-supplied fallback AI provider (Firefox, Safari, unsupported GPUs). */
export const AI_FALLBACK_PROVIDER = new InjectionToken<AiProvider>('AI_FALLBACK_PROVIDER');

/** Multi-provider DI token for named AI providers registered via `withProvider()`. */
export const AI_PROVIDERS = new InjectionToken<readonly AiRegisteredProvider[]>('AI_PROVIDERS');

/** DI token for the default provider routing policy configured via `withRoutingPolicy()`. */
export const AI_ROUTING_POLICY = new InjectionToken<AiRoutingPolicy>('AI_ROUTING_POLICY');

/** DI token for the default chat/agent persistence adapter configured via `withChatPersistence()`. */
export const AI_CHAT_PERSISTENCE = new InjectionToken<AiChatPersistenceAdapter>(
  'AI_CHAT_PERSISTENCE',
);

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
        useFactory: () =>
          createBuiltInPromptProvider(
            inject(PLATFORM_ID),
            inject(AiToolRegistry, { optional: true }) ?? undefined,
          ),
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
        useFactory: factory,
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
          provider: factory(),
        }),
      },
    ],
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
