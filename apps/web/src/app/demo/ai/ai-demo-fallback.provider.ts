import type { EnvironmentProviders } from '@angular/core';
import {
  provideAi,
  withBuiltInPrompt,
  withChatPersistence,
  withFallbackProvider,
  withSsrSupport,
  withToolRegistry,
} from '@angular-helpers/ai';
import { withEmbeddingProvider } from '@angular-helpers/ai/rag';
import { withTaskPromptFallback } from '@angular-helpers/ai/tasks';
import {
  createDemoEmbeddingProvider,
  createDemoFallbackProvider,
  createSimulatedAiProvider,
  createSimulatedEmbeddingProvider,
  type SimulatedAiProviderOptions,
  type SimulatedEmbeddingProviderOptions,
} from './ai-demo-fallback.core';

export {
  createDemoEmbeddingProvider,
  createSimulatedAiProvider,
  createSimulatedEmbeddingProvider,
  type SimulatedAiProviderOptions,
  type SimulatedEmbeddingProviderOptions,
};

/**
 * Configures `@angular-helpers/ai` for interactive demos with browser-native
 * Prompt API detection (`withBuiltInPrompt()`), task prompt fallback
 * (`withTaskPromptFallback()`), deterministic simulated embeddings
 * (`withEmbeddingProvider()`), SSR support diagnostics (`withSsrSupport()`),
 * and the deterministic simulated fallback provider (`withFallbackProvider()`).
 */
export function provideAiDemo(options?: SimulatedAiProviderOptions): EnvironmentProviders {
  return provideAi(
    withBuiltInPrompt(),
    withFallbackProvider(() =>
      options ? createSimulatedAiProvider(options) : createDemoFallbackProvider(),
    ),
    withEmbeddingProvider(() => createDemoEmbeddingProvider()),
    withSsrSupport({ timeoutMs: 8_000 }),
    withToolRegistry(),
    withTaskPromptFallback(),
    withChatPersistence(),
  );
}
