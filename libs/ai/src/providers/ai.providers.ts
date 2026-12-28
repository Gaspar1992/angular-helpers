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
import type { AiFeature, AiProvider, AnyAiToolDescriptor } from '../models/ai.types';
import { AiToolRegistry } from '../services/ai-tool-registry.service';

/** DI token for the built-in browser Prompt API provider. */
export const AI_BUILT_IN_PROVIDER = new InjectionToken<AiProvider>('AI_BUILT_IN_PROVIDER');

/** DI token for a user-supplied fallback AI provider (Firefox, Safari, unsupported GPUs). */
export const AI_FALLBACK_PROVIDER = new InjectionToken<AiProvider>('AI_FALLBACK_PROVIDER');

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
