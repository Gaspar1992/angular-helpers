export type {
  AiAgentHandle,
  AiAgentOptions,
  AiAgentStatus,
  AiAgentStep,
  AiAgentStepStatus,
  AiAgentToolCallEvent,
  AiAgentTurnResult,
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
  AiRegisteredProvider,
  AiRoutingPolicy,
  AiSamplingMode,
  AiSamplingPreset,
  AiSession,
  AiSessionOptions,
  AiStructuredObjectHandle,
  AiStructuredObjectOptions,
  AiStructuredObjectStatus,
  AiToolCall,
  AiToolDescriptor,
  AiToolResult,
  AiToolTurnInput,
  AnyAiToolDescriptor,
  DeepPartial,
  ExposeSignalAsToolOptions,
  InferJsonSchema,
  LanguageModelHandle,
  LanguageModelOptions,
} from './models/ai.types';

export { defineAiTool } from './utils/define-ai-tool';
export { promptInputToText } from './utils/prompt-input';
export {
  createPartialJsonStreamParser,
  parsePartialJson,
  type PartialJsonStreamParser,
} from './utils/parse-partial-json';
export { AiToolRegistry } from './services/ai-tool-registry.service';
export {
  createBuiltInPromptProvider,
  normalizeAiAvailability,
  normalizeAiSamplingMode,
} from './adapters/built-in-prompt.adapter';
export {
  AI_BUILT_IN_PROVIDER,
  AI_FALLBACK_PROVIDER,
  AI_PROVIDERS,
  AI_ROUTING_POLICY,
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withProvider,
  withRoutingPolicy,
  withToolRegistry,
} from './providers/ai.providers';
export { injectLanguageModel } from './fns/inject-language-model';
export { injectChat } from './fns/inject-chat';
export { injectStructuredObject } from './fns/inject-structured-object';
export { injectAiAgent } from './fns/inject-ai-agent';
export { exposeSignalAsTool, provideAiTools, registerAiTool } from './fns/tool-lifecycle';
