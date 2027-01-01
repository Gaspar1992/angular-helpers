import type { EnvironmentProviders } from '@angular/core';
import {
  provideAi,
  withBuiltInPrompt,
  withChatPersistence,
  withFallbackProvider,
  withToolRegistry,
} from '@angular-helpers/ai';
import { withTaskPromptFallback } from '@angular-helpers/ai/tasks';
import {
  createDemoFallbackProvider,
  createSimulatedAiProvider,
  type SimulatedAiProviderOptions,
} from './ai-demo-fallback.core';

export { createSimulatedAiProvider, type SimulatedAiProviderOptions };

/**
 * Configures `@angular-helpers/ai` for interactive demos with browser-native
 * Prompt API detection (`withBuiltInPrompt()`), task prompt fallback
 * (`withTaskPromptFallback()`), and the deterministic simulated fallback
 * provider (`withFallbackProvider()`).
 */
export function provideAiDemo(options?: SimulatedAiProviderOptions): EnvironmentProviders {
  return provideAi(
    withBuiltInPrompt(),
    withFallbackProvider(() =>
      options ? createSimulatedAiProvider(options) : createDemoFallbackProvider(),
    ),
    withToolRegistry(),
    withTaskPromptFallback(),
    withChatPersistence(),
  );
}
