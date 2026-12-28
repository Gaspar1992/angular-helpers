export type {
  AiAvailability,
  AiAvailabilityOptions,
  AiExpectedModality,
  AiFeature,
  AiFeatureKind,
  AiModalityType,
  AiPromptInput,
  AiPromptMessage,
  AiPromptOptions,
  AiPromptRole,
  AiProvider,
  AiProviderKind,
  AiSamplingMode,
  AiSession,
  AiSessionOptions,
  AiToolDescriptor,
  AnyAiToolDescriptor,
  InferJsonSchema,
  LanguageModelHandle,
  LanguageModelOptions,
} from './models/ai.types';

export { defineAiTool } from './utils/define-ai-tool';
export { AiToolRegistry } from './services/ai-tool-registry.service';
export {
  createBuiltInPromptProvider,
  normalizeAiAvailability,
} from './adapters/built-in-prompt.adapter';
export {
  AI_BUILT_IN_PROVIDER,
  AI_FALLBACK_PROVIDER,
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withToolRegistry,
} from './providers/ai.providers';
export { injectLanguageModel } from './fns/inject-language-model';
