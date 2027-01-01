import { LLMRegistry, type BaseLlmType } from '@google/adk';
import {
  anthropicWireDriver,
  ollamaWireDriver,
  openAiResponsesWireDriver,
  openAiWireDriver,
  type AiBaseHttpProviderConfig,
  type AiWireDriver,
  type AnthropicProviderConfig,
  type OllamaProviderConfig,
  type OpenAiCompatibleProviderConfig,
  type OpenAiResponsesProviderConfig,
} from '@angular-helpers/ai/providers';
import { AdkWireDriverLlm } from './adk-wire-driver-llm';

/** Configuration for `createAdkAnthropicModel()`. */
export type AdkAnthropicModelConfig = AnthropicProviderConfig;

/** Configuration for `createAdkOpenAiModel()`. */
export type AdkOpenAiModelConfig = OpenAiCompatibleProviderConfig;

/** Configuration for `createAdkOpenAiResponsesModel()`. */
export type AdkOpenAiResponsesModelConfig = OpenAiResponsesProviderConfig;

/** Configuration for `createAdkOllamaModel()`. */
export type AdkOllamaModelConfig = OllamaProviderConfig;

/** Options for registering a wire-driver model class with `@google/adk`'s `LLMRegistry`. */
export interface RegisterAdkWireModelOptions<TConfig extends AiBaseHttpProviderConfig> {
  /** Wire protocol driver from `@angular-helpers/ai/providers` (or a custom `AiWireDriver`). */
  readonly driver: AiWireDriver<TConfig>;
  /**
   * Unanchored regex patterns (or pattern strings) matched by `LLMRegistry.resolve(model)`.
   * Note: ADK wraps each pattern in `^(?:...)$`, so pass unanchored patterns such as `/claude-.+/`.
   */
  readonly supportedModels: ReadonlyArray<string | RegExp>;
  /**
   * Base provider config shared by all models resolved through this registration (excluding `model`,
   * which is supplied dynamically by `LLMRegistry.newLlm(model)`).
   */
  readonly config?: Omit<TConfig, 'model'>;
  /**
   * Optional prefix stripped from the resolved model string before sending it to the wire API
   * (for example `'openai/'` turns `'openai/gpt-4o'` into `'gpt-4o'`).
   */
  readonly stripPrefix?: string | RegExp;
}

/** Options for `registerAdkAnthropicModels()`. */
export interface RegisterAdkAnthropicModelsOptions extends Omit<AnthropicProviderConfig, 'model'> {
  /** Optional custom `LLMRegistry` patterns. Default: `[/claude-.+/, /anthropic\/.+/]`. */
  readonly supportedModels?: ReadonlyArray<string | RegExp>;
}

/** Options for `registerAdkOpenAiModels()`. */
export interface RegisterAdkOpenAiModelsOptions extends Omit<
  OpenAiCompatibleProviderConfig,
  'model'
> {
  /**
   * Optional custom `LLMRegistry` patterns.
   * Default: `[/openai\/.+/, /gpt-.+/, /o[134](?:-.+)?/, /chatgpt-.+/]`.
   */
  readonly supportedModels?: ReadonlyArray<string | RegExp>;
}

/** Options for `registerAdkOpenAiResponsesModels()`. */
export interface RegisterAdkOpenAiResponsesModelsOptions extends Omit<
  OpenAiResponsesProviderConfig,
  'model'
> {
  /**
   * Optional custom `LLMRegistry` patterns.
   * Default: `[/openai-responses\/.+/]`.
   */
  readonly supportedModels?: ReadonlyArray<string | RegExp>;
}

/** Options for `registerAdkOllamaModels()`. */
export interface RegisterAdkOllamaModelsOptions extends Omit<OllamaProviderConfig, 'model'> {
  /** Optional custom `LLMRegistry` patterns. Default: `[/ollama\/.+/]`. */
  readonly supportedModels?: ReadonlyArray<string | RegExp>;
}

function readEnv(name: string): string | undefined {
  if (typeof process === 'undefined' || !process.env) {
    return undefined;
  }
  const value = process.env[name];
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

function stripModelPrefix(model: string, prefix: string | RegExp | undefined): string {
  if (prefix === undefined) {
    return model;
  }
  if (typeof prefix === 'string') {
    return model.startsWith(prefix) ? model.slice(prefix.length) : model;
  }
  return model.replace(prefix, '');
}

/**
 * Creates a Google ADK `BaseLlm` backed by any `@angular-helpers/ai/providers` `AiWireDriver`.
 */
export function createAdkWireModel<TConfig extends AiBaseHttpProviderConfig>(
  driver: AiWireDriver<TConfig>,
  config: TConfig & { readonly model: string },
): AdkWireDriverLlm<TConfig> {
  return new AdkWireDriverLlm<TConfig>({
    model: config.model,
    driver,
    config,
  });
}

/**
 * Creates a Google ADK `BaseLlm` backed by Anthropic's Messages API (`/v1/messages`)
 * via `anthropicWireDriver`.
 *
 * Falls back to `process.env.ANTHROPIC_API_KEY` when `apiKey` is omitted.
 */
export function createAdkAnthropicModel(
  config: AdkAnthropicModelConfig,
): AdkWireDriverLlm<AnthropicProviderConfig> {
  const apiKey = config.apiKey ?? readEnv('ANTHROPIC_API_KEY');
  const resolvedConfig: AnthropicProviderConfig = {
    ...config,
    ...(apiKey !== undefined ? { apiKey } : {}),
  };
  return createAdkWireModel(anthropicWireDriver, resolvedConfig);
}

/**
 * Creates a Google ADK `BaseLlm` backed by any OpenAI-compatible `/v1/chat/completions` endpoint
 * (OpenAI, LM Studio, vLLM, Groq, Together, OpenRouter, Mistral, Azure OpenAI, or Ollama `/v1`)
 * via `openAiWireDriver`.
 *
 * Falls back to `process.env.OPENAI_API_KEY` when both `apiKey` and `baseUrl` are omitted.
 */
export function createAdkOpenAiModel(
  config: AdkOpenAiModelConfig,
): AdkWireDriverLlm<OpenAiCompatibleProviderConfig> {
  const apiKey = config.apiKey ?? (config.baseUrl ? undefined : readEnv('OPENAI_API_KEY'));
  const resolvedConfig: OpenAiCompatibleProviderConfig = {
    ...config,
    ...(apiKey !== undefined ? { apiKey } : {}),
  };
  return createAdkWireModel(openAiWireDriver, resolvedConfig);
}

/**
 * Creates a Google ADK `BaseLlm` backed by the OpenAI Responses API (`/v1/responses`)
 * via `openAiResponsesWireDriver`.
 *
 * Falls back to `process.env.OPENAI_API_KEY` when both `apiKey` and `baseUrl` are omitted.
 */
export function createAdkOpenAiResponsesModel(
  config: AdkOpenAiResponsesModelConfig,
): AdkWireDriverLlm<OpenAiResponsesProviderConfig> {
  const apiKey = config.apiKey ?? (config.baseUrl ? undefined : readEnv('OPENAI_API_KEY'));
  const resolvedConfig: OpenAiResponsesProviderConfig = {
    ...config,
    ...(apiKey !== undefined ? { apiKey } : {}),
  };
  return createAdkWireModel(openAiResponsesWireDriver, resolvedConfig);
}

/**
 * Creates a Google ADK `BaseLlm` backed by a local Ollama instance (`/api/chat` NDJSON)
 * via `ollamaWireDriver`. Defaults `baseUrl` to `http://localhost:11434` and requires no API key.
 */
export function createAdkOllamaModel(
  config: AdkOllamaModelConfig,
): AdkWireDriverLlm<OllamaProviderConfig> {
  return createAdkWireModel(ollamaWireDriver, config);
}

/**
 * Registers a wire-driver `BaseLlm` subclass with `@google/adk`'s `LLMRegistry`, allowing
 * `LlmAgent` instances to resolve models by string pattern (e.g. `claude-*`, `openai/*`, `ollama/*`).
 */
export function registerAdkWireModel<TConfig extends AiBaseHttpProviderConfig>(
  options: RegisterAdkWireModelOptions<TConfig>,
): BaseLlmType {
  const { driver, supportedModels, config, stripPrefix } = options;

  class RegisteredWireDriverLlm extends AdkWireDriverLlm<TConfig> {
    static override readonly supportedModels: Array<string | RegExp> = [...supportedModels];

    constructor({ model }: { model: string }) {
      const wireModel = stripModelPrefix(model, stripPrefix);
      const mergedConfig = {
        ...config,
        model: wireModel,
      } as TConfig;
      super({
        model,
        wireModel,
        driver,
        config: mergedConfig,
      });
    }
  }

  LLMRegistry.register(RegisteredWireDriverLlm);
  return RegisteredWireDriverLlm;
}

const DEFAULT_ANTHROPIC_PATTERNS: ReadonlyArray<RegExp> = [/claude-.+/, /anthropic\/.+/];
const DEFAULT_OPENAI_PATTERNS: ReadonlyArray<RegExp> = [
  /openai\/.+/,
  /gpt-.+/,
  /o[134](?:-.+)?/,
  /chatgpt-.+/,
];
const DEFAULT_OPENAI_RESPONSES_PATTERNS: ReadonlyArray<RegExp> = [/openai-responses\/.+/];
const DEFAULT_OLLAMA_PATTERNS: ReadonlyArray<RegExp> = [/ollama\/.+/];

/**
 * Registers Anthropic Claude models (`claude-*`, `anthropic/*`) with `@google/adk`'s `LLMRegistry`.
 */
export function registerAdkAnthropicModels(
  options: RegisterAdkAnthropicModelsOptions = {},
): BaseLlmType {
  const { supportedModels, ...providerConfig } = options;
  const apiKey = providerConfig.apiKey ?? readEnv('ANTHROPIC_API_KEY');
  return registerAdkWireModel<AnthropicProviderConfig>({
    driver: anthropicWireDriver,
    supportedModels: supportedModels ?? DEFAULT_ANTHROPIC_PATTERNS,
    stripPrefix: /^anthropic\//,
    config: {
      ...providerConfig,
      ...(apiKey !== undefined ? { apiKey } : {}),
    },
  });
}

/**
 * Registers OpenAI and OpenAI-compatible models (`openai/*`, `gpt-*`, `o1*`, `o3*`, `o4*`, `chatgpt-*`)
 * with `@google/adk`'s `LLMRegistry`.
 */
export function registerAdkOpenAiModels(options: RegisterAdkOpenAiModelsOptions = {}): BaseLlmType {
  const { supportedModels, ...providerConfig } = options;
  const apiKey =
    providerConfig.apiKey ?? (providerConfig.baseUrl ? undefined : readEnv('OPENAI_API_KEY'));
  return registerAdkWireModel<OpenAiCompatibleProviderConfig>({
    driver: openAiWireDriver,
    supportedModels: supportedModels ?? DEFAULT_OPENAI_PATTERNS,
    stripPrefix: /^openai\//,
    config: {
      ...providerConfig,
      ...(apiKey !== undefined ? { apiKey } : {}),
    },
  });
}

/**
 * Registers OpenAI Responses API models (`openai-responses/*`) with `@google/adk`'s `LLMRegistry`.
 *
 * Falls back to `process.env.OPENAI_API_KEY` when both `apiKey` and `baseUrl` are omitted.
 */
export function registerAdkOpenAiResponsesModels(
  options: RegisterAdkOpenAiResponsesModelsOptions = {},
): BaseLlmType {
  const { supportedModels, ...providerConfig } = options;
  const apiKey =
    providerConfig.apiKey ?? (providerConfig.baseUrl ? undefined : readEnv('OPENAI_API_KEY'));
  return registerAdkWireModel<OpenAiResponsesProviderConfig>({
    driver: openAiResponsesWireDriver,
    supportedModels: supportedModels ?? DEFAULT_OPENAI_RESPONSES_PATTERNS,
    stripPrefix: /^openai-responses\//,
    config: {
      ...providerConfig,
      ...(apiKey !== undefined ? { apiKey } : {}),
    },
  });
}

/**
 * Registers local Ollama models (`ollama/*`) with `@google/adk`'s `LLMRegistry`.
 */
export function registerAdkOllamaModels(options: RegisterAdkOllamaModelsOptions = {}): BaseLlmType {
  const { supportedModels, ...providerConfig } = options;
  return registerAdkWireModel<OllamaProviderConfig>({
    driver: ollamaWireDriver,
    supportedModels: supportedModels ?? DEFAULT_OLLAMA_PATTERNS,
    stripPrefix: /^ollama\//,
    config: providerConfig,
  });
}
