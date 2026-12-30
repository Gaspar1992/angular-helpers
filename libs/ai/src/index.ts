export type {
  AiAgentApprovalContext,
  AiAgentHandle,
  AiAgentOptions,
  AiAgentPrepareStepContext,
  AiAgentPrepareStepResult,
  AiAgentStatus,
  AiAgentStep,
  AiAgentStepFinishEvent,
  AiAgentStepStartEvent,
  AiAgentStepStatus,
  AiAgentStopContext,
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
  AiResourceBaseOptions,
  AiResourceHandle,
  AiResourceOptions,
  AiResourceSchemaOptions,
  AiResourceSessionMode,
  AiResourceStatus,
  AiResourceTextOptions,
  AiRoutingPolicy,
  AiSamplingMode,
  AiSamplingPreset,
  AiSchema,
  AiSession,
  AiSessionOptions,
  AiStructuredObjectHandle,
  AiStructuredObjectOptions,
  AiStructuredObjectStatus,
  AiToolApprovalRequest,
  AiToolApprovalResponse,
  AiToolCall,
  AiToolDescriptor,
  AiToolResult,
  AiToolTurnInput,
  AnyAiToolDescriptor,
  DeepPartial,
  ExposeSignalAsToolOptions,
  InferAiSchema,
  InferJsonSchema,
  LanguageModelHandle,
  LanguageModelOptions,
} from './models/ai.types';

export type {
  AiSchemaValidationIssue,
  StandardSchemaV1,
  StandardSchemaV1FailureResult,
  StandardSchemaV1Issue,
  StandardSchemaV1PathSegment,
  StandardSchemaV1Props,
  StandardSchemaV1Result,
  StandardSchemaV1SuccessResult,
  StandardSchemaV1Types,
} from './utils/ai-schema';

export {
  AiSchemaValidationError,
  isStandardSchema,
  resolveJsonSchemaConstraint,
  validateAiSchema,
  validateJsonSchema,
} from './utils/ai-schema';
export {
  aiAvailabilityRank,
  collectRegisteredAiProviders,
  createAiSessionWithFailover,
  isReadyFirstRouting,
  orderAiProviderCandidates,
  resolveAiProviderFromCandidates,
  type AiProviderRoutingOptions,
  type CreateAiSessionWithFailoverConfig,
  type CreatedAiProviderSession,
  type ResolvedAiProviderCandidate,
} from './utils/ai-provider-routing';
export { defineAiTool } from './utils/define-ai-tool';
export { executeAiTool, wrapValidatedToolExecutor } from './utils/ai-tool-execution';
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
export { aiResource } from './fns/ai-resource';
export { injectAiAgent } from './fns/inject-ai-agent';
export { exposeSignalAsTool, provideAiTools, registerAiTool } from './fns/tool-lifecycle';
