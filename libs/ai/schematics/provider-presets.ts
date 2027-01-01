export const BUILT_IN_PROVIDER_PRESETS = [
  'http-proxy',
  'openai',
  'openai-responses',
  'gemini',
  'anthropic',
  'ollama',
  'vercel-ai',
  'adk-proxy',
] as const;

export type BuiltInProviderPreset = (typeof BUILT_IN_PROVIDER_PRESETS)[number];

export interface ProviderPresetSpec {
  readonly id: BuiltInProviderPreset;
  readonly factoryImport: string;
  readonly configTypeImport: string;
  readonly returnTypeImport?: 'AdkProxyProviderHandle';
  readonly callExpression: string;
  readonly description: string;
  readonly defaultEndpointKind: 'url' | 'baseUrl';
  readonly defaultModel?: string;
  readonly defaultBaseUrl?: string;
  readonly isLocalOnly?: boolean;
}

/**
 * Shared registry of all built-in `@angular-helpers/ai/providers` factories
 * used by both `ng-add` and `ai-provider` schematics.
 *
 * Cloud presets route through BFF paths by default so API keys never live in browser bundles.
 */
export const PROVIDER_PRESET_SPECS: Record<BuiltInProviderPreset, ProviderPresetSpec> = {
  'http-proxy': {
    id: 'http-proxy',
    factoryImport: 'createHttpProxyProvider',
    configTypeImport: 'HttpProxyProviderConfig',
    callExpression: "createHttpProxyProvider({ url: '/api/ai' })",
    description: 'BFF HTTP proxy endpoint (recommended for production browser apps)',
    defaultEndpointKind: 'url',
  },
  openai: {
    id: 'openai',
    factoryImport: 'createOpenAiCompatibleProvider',
    configTypeImport: 'OpenAiCompatibleProviderConfig',
    callExpression:
      "createOpenAiCompatibleProvider({ baseUrl: '/api/ai/openai', model: 'gpt-4o-mini' })",
    description: 'OpenAI-compatible wire driver routed through your BFF proxy',
    defaultEndpointKind: 'baseUrl',
    defaultModel: 'gpt-4o-mini',
  },
  'openai-responses': {
    id: 'openai-responses',
    factoryImport: 'createOpenAiResponsesProvider',
    configTypeImport: 'OpenAiResponsesProviderConfig',
    callExpression:
      "createOpenAiResponsesProvider({ baseUrl: '/api/ai/openai-responses', model: 'gpt-4o-mini' })",
    description: 'OpenAI Responses API (/v1/responses) wire driver routed through your BFF proxy',
    defaultEndpointKind: 'baseUrl',
    defaultModel: 'gpt-4o-mini',
  },
  gemini: {
    id: 'gemini',
    factoryImport: 'createGeminiProvider',
    configTypeImport: 'GeminiProviderConfig',
    callExpression:
      "createGeminiProvider({ baseUrl: '/api/ai/gemini', model: 'gemini-2.5-flash' })",
    description: 'Google Gemini wire driver routed through your BFF proxy',
    defaultEndpointKind: 'baseUrl',
    defaultModel: 'gemini-2.5-flash',
  },
  anthropic: {
    id: 'anthropic',
    factoryImport: 'createAnthropicProvider',
    configTypeImport: 'AnthropicProviderConfig',
    callExpression:
      "createAnthropicProvider({ baseUrl: '/api/ai/anthropic', model: 'claude-sonnet-4-5' })",
    description: 'Anthropic Messages wire driver routed through your BFF proxy',
    defaultEndpointKind: 'baseUrl',
    defaultModel: 'claude-sonnet-4-5',
  },
  ollama: {
    id: 'ollama',
    factoryImport: 'createOllamaProvider',
    configTypeImport: 'OllamaProviderConfig',
    callExpression:
      "createOllamaProvider({ baseUrl: 'http://localhost:11434', model: 'llama3.2' })",
    description: 'Local Ollama NDJSON wire driver',
    defaultEndpointKind: 'baseUrl',
    defaultBaseUrl: 'http://localhost:11434',
    defaultModel: 'llama3.2',
    isLocalOnly: true,
  },
  'vercel-ai': {
    id: 'vercel-ai',
    factoryImport: 'createVercelAiProvider',
    configTypeImport: 'VercelAiProviderConfig',
    callExpression: "createVercelAiProvider({ url: '/api/chat' })",
    description: 'Vercel AI SDK BFF streaming endpoint (UI Message Stream or Data Stream)',
    defaultEndpointKind: 'url',
  },
  'adk-proxy': {
    id: 'adk-proxy',
    factoryImport: 'createAdkProxyProvider',
    configTypeImport: 'AdkProxyProviderConfig',
    returnTypeImport: 'AdkProxyProviderHandle',
    callExpression: "createAdkProxyProvider({ url: '/api/ai/adk' })",
    description: 'Google ADK BFF SSE endpoint with client-safe session management',
    defaultEndpointKind: 'url',
  },
};
