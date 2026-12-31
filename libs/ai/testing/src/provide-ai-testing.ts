import {
  type EnvironmentProviders,
  type Provider,
  inject,
  makeEnvironmentProviders,
} from '@angular/core';
import {
  AI_BUILT_IN_PROVIDER,
  AI_FALLBACK_PROVIDER,
  AI_PROVIDERS,
  AI_ROUTING_POLICY,
  type AiRegisteredProvider,
} from '@angular-helpers/ai';
import { AI_TESTING_CONFIG, AiTestingController } from './ai-testing-controller';
import type { AiTestingConfig } from './ai-testing.types';

/**
 * Configures `TestBed` with deterministic AI testing provider(s) and an injectable
 * `AiTestingController` without requiring any browser `window.LanguageModel` global.
 *
 * By default registers `AI_FALLBACK_PROVIDER` with `'available'` status.
 * Pass `{ providerKind: 'built-in' }` to register `AI_BUILT_IN_PROVIDER` instead.
 * Pass `{ providers, routingPolicy }` to register named providers via `AI_PROVIDERS`
 * and an optional `AI_ROUTING_POLICY` for testing multi-provider routing and failover.
 */
export function provideAiTesting(config: AiTestingConfig = {}): EnvironmentProviders {
  const providers: Provider[] = [
    {
      provide: AI_TESTING_CONFIG,
      useValue: config,
    },
    AiTestingController,
  ];

  if (config.routingPolicy !== undefined) {
    providers.push({
      provide: AI_ROUTING_POLICY,
      useValue: config.routingPolicy,
    });
  }

  if (config.providers && config.providers.length > 0) {
    for (const entry of config.providers) {
      providers.push({
        provide: AI_PROVIDERS,
        multi: true,
        useFactory: (): AiRegisteredProvider => ({
          id: entry.id,
          provider: inject(AiTestingController).createTestingProvider(entry.id),
        }),
      });
    }
  } else {
    const providerToken =
      config.providerKind === 'built-in' ? AI_BUILT_IN_PROVIDER : AI_FALLBACK_PROVIDER;

    providers.push({
      provide: providerToken,
      useFactory: () => inject(AiTestingController).createTestingProvider(),
    });
  }

  return makeEnvironmentProviders(providers);
}
