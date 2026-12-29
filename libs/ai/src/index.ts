export type {
  AiAvailability,
  AiAvailabilityOptions,
  AiChatHandle,
  AiChatMessage,
  AiChatOptions,
  AiChatRole,
  AiChatStatus,
  AiExpectedModality,
  AiFeature,
  AiFeatureKind,
  AiLegacySamplingConfig,
  AiModalityType,
  AiPromptAudioPart,
  AiPromptAudioValue,
  AiPromptContentPart,
  AiPromptImagePart,
  AiPromptImageValue,
  AiPromptInput,
  AiPromptMessage,
  AiPromptOptions,
  AiPromptRole,
  AiPromptTextPart,
  AiProvider,
  AiProviderKind,
  AiSamplingMode,
  AiSamplingPreset,
  AiSession,
  AiSessionOptions,
  AiStructuredObjectHandle,
  AiStructuredObjectOptions,
  AiStructuredObjectStatus,
  AiToolDescriptor,
  AnyAiToolDescriptor,
  DeepPartial,
  InferJsonSchema,
  LanguageModelHandle,
  LanguageModelOptions,
} from './models/ai.types';
export type { PartialJsonStreamParser } from './utils/parse-partial-json';

export { defineAiTool } from './utils/define-ai-tool';
export { promptInputToText } from './utils/prompt-input';
export { createPartialJsonStreamParser, parsePartialJson } from './utils/parse-partial-json';
export { AiToolRegistry } from './services/ai-tool-registry.service';
export {
  createBuiltInPromptProvider,
  normalizeAiAvailability,
  normalizeAiSamplingMode,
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
export { injectChat } from './fns/inject-chat';
export { injectStructuredObject } from './fns/inject-structured-object';
