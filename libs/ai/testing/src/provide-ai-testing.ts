import { type EnvironmentProviders, inject, makeEnvironmentProviders } from '@angular/core';
import { AI_BUILT_IN_PROVIDER, AI_FALLBACK_PROVIDER } from '@angular-helpers/ai';
import { AI_TESTING_CONFIG, AiTestingController } from './ai-testing-controller';
import type { AiTestingConfig } from './ai-testing.types';

/**
 * Configures `TestBed` with a deterministic AI testing provider and an injectable
 * `AiTestingController` without requiring any browser `window.LanguageModel` global.
 *
 * By default registers `AI_FALLBACK_PROVIDER` with `'available'` status.
 * Pass `{ providerKind: 'built-in' }` to register `AI_BUILT_IN_PROVIDER` instead.
 */
export function provideAiTesting(config: AiTestingConfig = {}): EnvironmentProviders {
  const providerToken =
    config.providerKind === 'built-in' ? AI_BUILT_IN_PROVIDER : AI_FALLBACK_PROVIDER;

  return makeEnvironmentProviders([
    {
      provide: AI_TESTING_CONFIG,
      useValue: config,
    },
    AiTestingController,
    {
      provide: providerToken,
      useFactory: () => inject(AiTestingController).createTestingProvider(),
    },
  ]);
}
