import type { ServiceDoc } from '../models/doc-meta.model';

export const AI_SERVICES: ServiceDoc[] = [
  {
    id: 'provide-ai',
    name: 'provideAi',
    apiName: 'LanguageModel / Prompt API',
    description:
      'Configures `@angular-helpers/ai` at the application or route environment level using composable `with*()` feature providers (`withBuiltInPrompt`, `withFallbackProvider`, `withToolRegistry`, `withWebMcpBridge`).',
    scope: 'provided',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    methods: [
      {
        name: 'provideAi',
        signature: 'provideAi(...features: AiFeature[]): EnvironmentProviders',
        description:
          'Combines one or more `AiFeature` descriptors into Angular `EnvironmentProviders` for `bootstrapApplication()` or route-level providers.',
        returns: 'EnvironmentProviders',
      },
    ],
    example: `import type { ApplicationConfig } from '@angular/core';
import {
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withToolRegistry,
  type AiProvider,
} from '@angular-helpers/ai';
import { withWebMcpBridge } from '@angular-helpers/ai/webmcp';

declare const myCloudAiProvider: AiProvider;

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withFallbackProvider(() => myCloudAiProvider),
      withToolRegistry(),
      withWebMcpBridge(),
    ),
  ],
};`,
    browserSupport: 'Chrome 138+ (Prompt API) with pluggable fallback for Firefox, Safari, and SSR',
    requiresSecureContext: false,
    notes: [
      'Tree-shakable functional provider API following Angular 20–22 `provide*()` conventions.',
      'Safe to register during SSR — browser-only features degrade gracefully without throwing.',
    ],
  },
  {
    id: 'with-built-in-prompt',
    name: 'withBuiltInPrompt',
    apiName: 'window.LanguageModel',
    description:
      'Enables the browser-native Prompt API adapter (`window.LanguageModel`, with legacy `globalThis.ai.languageModel` fallback) inside `provideAi()`.',
    scope: 'provided',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    methods: [
      {
        name: 'withBuiltInPrompt',
        signature: 'withBuiltInPrompt(): AiFeature',
        description:
          'Registers `AI_BUILT_IN_PROVIDER` backed by `createBuiltInPromptProvider(inject(PLATFORM_ID))`.',
        returns: 'AiFeature',
      },
    ],
    example: `import { provideAi, withBuiltInPrompt } from '@angular-helpers/ai';

export const appConfig = {
  providers: [provideAi(withBuiltInPrompt())],
};`,
    browserSupport:
      'Chrome 138+ with Gemini Nano enabled; reports unavailable on SSR/other browsers',
    requiresSecureContext: true,
    notes: [
      'Automatically reports `"unavailable"` during Server-Side Rendering and in browsers without `window.LanguageModel`.',
      'Combine with `withFallbackProvider()` to transparently route unsupported browsers to a server or cloud LLM.',
    ],
  },
  {
    id: 'with-fallback-provider',
    name: 'withFallbackProvider',
    apiName: 'AiProvider',
    description:
      'Registers a custom fallback `AiProvider` factory used automatically whenever the browser built-in Prompt API is unavailable or not configured.',
    scope: 'provided',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    methods: [
      {
        name: 'withFallbackProvider',
        signature: 'withFallbackProvider(factory: () => AiProvider): AiFeature',
        description:
          'Provides `AI_FALLBACK_PROVIDER` via a factory function executed in Angular DI context (so `inject(HttpClient)` works inside the factory).',
        returns: 'AiFeature',
      },
    ],
    example: `import { PLATFORM_ID, inject, type ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withFallbackProvider } from '@angular-helpers/ai';
import { createHttpProxyProvider } from '@angular-helpers/ai/providers';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withFallbackProvider(() =>
        createHttpProxyProvider({
          endpoint: '/api/ai/chat',
          platformId: inject(PLATFORM_ID),
          credentials: 'same-origin',
          getAuthHeaders: async () => ({
            'X-Requested-With': 'angular-helpers',
          }),
        }),
      ),
    ),
  ],
};`,
    browserSupport: 'All modern browsers & SSR',
    requiresSecureContext: false,
    notes: [
      'The factory runs inside Angular DI, enabling `inject(PLATFORM_ID)`, auth services, or configuration tokens.',
      '`createHttpProxyProvider()` streams SSE, NDJSON, or plain-text chunks while preserving `systemPrompt`, multi-turn history, `AbortSignal`, and `responseConstraint` schemas.',
      'Security: Never embed secret cloud LLM API keys in client-side Angular bundles. Always route production browser traffic through a backend proxy endpoint that keeps API keys on the server.',
    ],
  },
  {
    id: 'with-tool-registry',
    name: 'withToolRegistry',
    apiName: 'AiToolRegistry',
    description:
      'Initializes the DI-scoped `AiToolRegistry` inside `provideAi()` and optionally pre-registers a list of typed AI tools at environment startup.',
    scope: 'provided',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    methods: [
      {
        name: 'withToolRegistry',
        signature: 'withToolRegistry(initialTools?: readonly AnyAiToolDescriptor[]): AiFeature',
        description:
          'Provides `AiToolRegistry` and registers any `initialTools` via `provideEnvironmentInitializer()` with the active `Injector`.',
        returns: 'AiFeature',
      },
    ],
    example: `import { provideAi, withBuiltInPrompt, withToolRegistry, defineAiTool } from '@angular-helpers/ai';

const searchDocsTool = defineAiTool({
  name: 'search_docs',
  description: 'Search Angular Helpers documentation',
  inputSchema: {
    type: 'object',
    properties: { query: { type: 'string' } },
    required: ['query'],
  } as const,
  execute: ({ query }) => ({ query, matches: [] }),
});

export const appConfig = {
  providers: [provideAi(withBuiltInPrompt(), withToolRegistry([searchDocsTool]))],
};`,
    browserSupport: 'All modern browsers & SSR',
    requiresSecureContext: false,
    notes: [
      'Tools registered here are automatically available to both `injectLanguageModel({ tools: "registered" })` and `withWebMcpBridge()`.',
    ],
  },
  {
    id: 'inject-language-model',
    name: 'injectLanguageModel',
    apiName: 'LanguageModel',
    description:
      'Signal-first handle for inbound LLM inference backed by either the browser built-in Prompt API (`window.LanguageModel`) or a configured fallback provider.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    methods: [
      {
        name: 'injectLanguageModel',
        signature: 'injectLanguageModel(options?: LanguageModelOptions): LanguageModelHandle',
        description:
          'Creates a reactive handle exposing `availability`, `providerKind`, `downloadProgress`, `isGenerating`, `text`, `error`, `contextUsage`, `contextWindow`, and `contextOverflow` signals plus `prepare()`, `prompt()`, `promptStreaming()`, `promptStructured()`, `measureContextUsage()`, `append()`, `abort()`, `reset()`, `clone()`, and `destroy()`.',
        returns: 'LanguageModelHandle',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectLanguageModel } from '@angular-helpers/ai';

@Component({
  selector: 'app-ai-summarizer',
  template: \`
    <p>Status: {{ model.availability() }} ({{ model.providerKind() }})</p>
    <button (click)="summarize()" [disabled]="model.isGenerating()">Summarize</button>
    @if (model.text()) {
      <pre>{{ model.text() }}</pre>
    }
  \`,
})
export class AiSummarizerComponent {
  readonly model = injectLanguageModel({
    systemPrompt: 'Summarize the provided text in 2 concise bullet points.',
    tools: 'registered',
  });

  async summarize(): Promise<void> {
    await this.model.promptStreaming('Angular signals provide fine-grained reactivity...');
  }
}`,
    browserSupport: 'Chrome 138+ (built-in Prompt API) or any browser via withFallbackProvider()',
    requiresSecureContext: true,
    notes: [
      'Must be called in an Angular injection context; automatically aborts in-flight prompts and destroys the active session via `DestroyRef`.',
      'Sessions are never auto-created in the constructor or an `effect()` so Chrome user-gesture requirements for `"downloadable"` models are always respected.',
      'Pass `tools: "registered"` to bind all tools currently registered in `AiToolRegistry`.',
    ],
  },
  {
    id: 'inject-chat',
    name: 'injectChat',
    apiName: 'LanguageModel / Chat',
    description:
      'Signal-first multi-turn streaming chat primitive backed by either the browser built-in Prompt API or a configured fallback provider.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    methods: [
      {
        name: 'injectChat',
        signature: 'injectChat(options?: AiChatOptions): AiChatHandle',
        description:
          'Creates a reactive chat handle exposing `messages`, `status`, `error`, `availability`, `providerKind`, `downloadProgress`, `contextUsage`, `contextWindow`, and `contextUtilization` signals plus `prepare()`, `sendMessage()`, `regenerate()`, `stop()`, `clear()`, and `destroy()`.',
        returns: 'AiChatHandle',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectChat } from '@angular-helpers/ai';

@Component({
  selector: 'app-ai-chat',
  template: \`
    @for (msg of chat.messages(); track msg.id) {
      <p><strong>{{ msg.role }}:</strong> {{ msg.content }}</p>
    }
    <button (click)="send()" [disabled]="chat.status() === 'streaming'">Send</button>
  \`,
})
export class AiChatComponent {
  readonly chat = injectChat({
    systemPrompt: 'You are a concise Angular assistant.',
  });

  async send(): Promise<void> {
    await this.chat.sendMessage('Explain Angular signals in one sentence.');
  }
}`,
    browserSupport: 'Chrome 138+ (built-in Prompt API) or any browser via withFallbackProvider()',
    requiresSecureContext: true,
    notes: [
      'Must be called in an Angular injection context; automatically aborts active streams and destroys the session via `DestroyRef`.',
      'Sessions are never auto-created in the constructor or an `effect()` — call `prepare()` or `sendMessage()` from a user interaction.',
    ],
  },
  {
    id: 'inject-structured-object',
    name: 'injectStructuredObject',
    apiName: 'LanguageModel / Structured JSON',
    description:
      'Signal-first structured JSON output primitive backed by the browser built-in Prompt API or a configured fallback provider, with automatic TypeScript type inference from a `const` JSON Schema.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    methods: [
      {
        name: 'injectStructuredObject',
        signature:
          'injectStructuredObject<const Schema extends object>(options: AiStructuredObjectOptions<Schema>): AiStructuredObjectHandle<InferJsonSchema<Schema>>',
        description:
          'Creates a reactive structured-output handle exposing `object`, `isLoading`, `status`, `error`, `availability`, `providerKind`, and `downloadProgress` signals plus `prepare()`, `submit()`, `stop()`, `clear()`, and `destroy()`.',
        returns: 'AiStructuredObjectHandle<InferJsonSchema<Schema>>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectStructuredObject } from '@angular-helpers/ai';

const SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    highlights: { type: 'array', items: { type: 'string' } },
  },
  required: ['title', 'highlights'],
} as const;

@Component({
  selector: 'app-ai-structured',
  template: \`
    <button (click)="extract()" [disabled]="result.isLoading()">Extract</button>
    @if (result.object(); as data) {
      <h3>{{ data.title }}</h3>
    }
  \`,
})
export class AiStructuredComponent {
  readonly result = injectStructuredObject({ schema: SUMMARY_SCHEMA });

  async extract(): Promise<void> {
    await this.result.submit('Summarize Angular signals and zoneless change detection.');
  }
}`,
    browserSupport: 'Chrome 138+ (built-in Prompt API) or any browser via withFallbackProvider()',
    requiresSecureContext: true,
    notes: [
      'Streams progressive `DeepPartial<Output>` updates when the active session supports `promptStructuredStreaming`, falling back seamlessly to `promptStructured` otherwise.',
      'Must be called in an Angular injection context; automatically cleans up via `DestroyRef`.',
    ],
  },
  {
    id: 'ai-tool-registry',
    name: 'AiToolRegistry',
    apiName: 'AiToolRegistry',
    description:
      'DI-scoped registry of AI tools shared between inbound prompting (`injectLanguageModel`) and outbound exposure (`@angular-helpers/ai/webmcp`).',
    scope: 'root',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    methods: [
      {
        name: 'register',
        signature: 'register(tool: AnyAiToolDescriptor, injector?: Injector): void',
        description:
          'Registers or replaces a tool descriptor, optionally capturing its DI injector.',
        returns: 'void',
      },
      {
        name: 'unregister',
        signature: 'unregister(name: string): void',
        description: 'Unregisters a tool by name if present.',
        returns: 'void',
      },
      {
        name: 'get',
        signature: 'get(name: string): AnyAiToolDescriptor | undefined',
        description: 'Returns the registered descriptor for `name`, if any.',
        returns: 'AnyAiToolDescriptor | undefined',
      },
      {
        name: 'has',
        signature: 'has(name: string): boolean',
        description: 'Checks whether a tool with `name` is currently registered.',
        returns: 'boolean',
      },
      {
        name: 'execute',
        signature: 'execute(name: string, args: unknown, client?: unknown): Promise<unknown>',
        description:
          'Executes a registered tool by name inside its captured DI injector when available. Throws if no tool is registered under `name`.',
        returns: 'Promise<unknown>',
      },
      {
        name: 'clear',
        signature: 'clear(): void',
        description: 'Removes all registered tools.',
        returns: 'void',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { AiToolRegistry, defineAiTool } from '@angular-helpers/ai';

@Component({
  selector: 'app-tool-inspector',
  template: \`
    <p>Registered tools: {{ registry.tools().length }}</p>
  \`,
})
export class ToolInspectorComponent {
  readonly registry = inject(AiToolRegistry);

  registerPing(): void {
    this.registry.register(
      defineAiTool({
        name: 'ping',
        description: 'Health check tool',
        execute: () => ({ ok: true }),
      }),
    );
  }
}`,
    browserSupport: 'All modern browsers & SSR',
    requiresSecureContext: false,
    notes: [
      'Exposes a reactive `tools` computed signal (`Signal<readonly AnyAiToolDescriptor[]>`) that updates whenever tools are registered or unregistered.',
      'Captures an optional `Injector` per tool so `execute()` runs inside `runInInjectionContext()`.',
    ],
  },
  {
    id: 'define-ai-tool',
    name: 'defineAiTool',
    apiName: 'AiToolDescriptor',
    description:
      'Defines a strongly-typed AI tool descriptor once so it can be reused by both `AiToolRegistry` (in-page prompting) and `@angular-helpers/ai/webmcp`.',
    scope: 'helper',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    methods: [
      {
        name: 'defineAiTool',
        signature:
          'defineAiTool<const InputSchema extends object, const OutputSchema extends object>(tool: AiToolDescriptor<InputSchema, OutputSchema>): AiToolDescriptor<InputSchema, OutputSchema>',
        description:
          'Validates non-empty `name` and `description` and preserves literal `const` JSON Schema types so `execute(args)` receives inferred argument types.',
        returns: 'AiToolDescriptor<InputSchema, OutputSchema>',
      },
    ],
    example: `import { defineAiTool } from '@angular-helpers/ai';

export const filterProductsTool = defineAiTool({
  name: 'filter_products',
  description: 'Filters catalog items by category and maximum price',
  inputSchema: {
    type: 'object',
    properties: {
      category: { type: 'string' },
      maxPrice: { type: 'number' },
    },
    required: ['category'],
  } as const,
  execute: ({ category, maxPrice }) => ({
    category,
    maxPrice: maxPrice ?? 100,
  }),
});`,
    browserSupport: 'All modern browsers & SSR',
    requiresSecureContext: false,
    notes: [
      'Uses TypeScript `const` type parameters to infer `execute(args)` parameter types directly from `inputSchema` without external schema libraries.',
      'Throws immediately if `name` or `description` is empty or whitespace-only.',
    ],
  },
  {
    id: 'create-built-in-prompt-provider',
    name: 'createBuiltInPromptProvider',
    apiName: 'window.LanguageModel',
    description:
      'Creates an `AiProvider` adapter over the browser built-in Prompt API (`window.LanguageModel`, falling back to legacy `globalThis.ai.languageModel`).',
    scope: 'helper',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    methods: [
      {
        name: 'createBuiltInPromptProvider',
        signature:
          'createBuiltInPromptProvider(platformId: object, toolRegistry?: AiToolRegistry): AiProvider',
        description:
          'Returns an SSR-safe `AiProvider` that probes native availability, streams model download progress, optionally resolves registered tools via `toolRegistry`, and supports `prompt()`, `promptStreaming()`, and `promptStructured()`.',
        returns: 'AiProvider',
      },
    ],
    example: `import { PLATFORM_ID, inject } from '@angular/core';
import { AiToolRegistry, createBuiltInPromptProvider } from '@angular-helpers/ai';

const provider = createBuiltInPromptProvider(
  inject(PLATFORM_ID),
  inject(AiToolRegistry, { optional: true }) ?? undefined,
);
export const status = await provider.availability();`,
    browserSupport: 'Chrome 138+ (built-in Prompt API); returns unavailable on SSR/other browsers',
    requiresSecureContext: true,
    notes: [
      'Used internally by `withBuiltInPrompt()`; exposed directly for custom provider composition or unit testing.',
      'Normalizes both modern (`available` / `downloadable` / `downloading` / `unavailable`) and legacy (`readily` / `after-download` / `no`) Chrome Prompt API states.',
    ],
  },
  {
    id: 'normalize-ai-availability',
    name: 'normalizeAiAvailability',
    apiName: 'AiAvailability',
    description:
      'Normalizes both modern Chrome Prompt API availability literals (`unavailable | downloadable | downloading | available`) and legacy literals (`no | after-download | readily`) to `AiAvailability`.',
    scope: 'helper',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    methods: [
      {
        name: 'normalizeAiAvailability',
        signature: 'normalizeAiAvailability(raw: unknown): AiAvailability',
        description:
          'Maps raw browser capability strings to the canonical `AiAvailability` union, defaulting unknown values to `"unavailable"`.',
        returns: 'AiAvailability',
      },
      {
        name: 'normalizeAiSamplingMode',
        signature: 'normalizeAiSamplingMode(mode: AiSamplingMode): AiSamplingPreset',
        description:
          'Normalizes a W3C sampling mode string or numeric configuration into a canonical `AiSamplingPreset`.',
        returns: 'AiSamplingPreset',
      },
      {
        name: 'promptInputToText',
        signature: 'promptInputToText(input: AiPromptInput): string',
        description:
          'Flattens a plain string or multimodal `AiPromptInput` message list into its concatenated text representation.',
        returns: 'string',
      },
    ],
    example: `import {
  normalizeAiAvailability,
  normalizeAiSamplingMode,
  promptInputToText,
} from '@angular-helpers/ai';

normalizeAiAvailability('readily'); // 'available'
normalizeAiAvailability('after-download'); // 'downloadable'
normalizeAiAvailability('unknown'); // 'unavailable'

normalizeAiSamplingMode('greedy'); // 'most-predictable'
normalizeAiSamplingMode({ temperature: 0.2 }); // 'predictable'

promptInputToText([
  { role: 'user', content: [{ type: 'text', value: 'Summarize Angular signals.' }] },
]); // 'Summarize Angular signals.'`,
    browserSupport: 'All modern browsers & SSR',
    requiresSecureContext: false,
    notes: [
      'Pure, framework-agnostic helper useful when building custom `AiProvider` adapters or normalizing browser capability telemetry.',
    ],
  },
  {
    id: 'create-partial-json-stream-parser',
    name: 'createPartialJsonStreamParser',
    apiName: 'PartialJsonStreamParser',
    description:
      'Zero-dependency incremental JSON parser exported from `@angular-helpers/ai` so custom and built-in providers can implement progressive `promptStructuredStreaming()` updates in linear time.',
    scope: 'helper',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    methods: [
      {
        name: 'createPartialJsonStreamParser',
        signature: 'createPartialJsonStreamParser<T>(): PartialJsonStreamParser<T>',
        description:
          'Creates a stateful streaming JSON parser whose `push(chunk)` method repairs incomplete strings, numbers, arrays, and objects without reparsing prior chunks.',
        returns: 'PartialJsonStreamParser<T>',
      },
      {
        name: 'parsePartialJson',
        signature: 'parsePartialJson<T>(raw: string): T | undefined',
        description:
          'One-shot helper that parses a complete or truncated JSON string and returns `undefined` if the prefix is not valid JSON.',
        returns: 'T | undefined',
      },
    ],
    example: `import { createPartialJsonStreamParser, parsePartialJson } from '@angular-helpers/ai';

const parser = createPartialJsonStreamParser<{ title?: string; tags?: string[] }>();
parser.push('{"title":"Ang'); // { title: 'Ang' }
parser.push('ular","tags":["ai"]}'); // { title: 'Angular', tags: ['ai'] }

export const snapshot = parsePartialJson<{ ok: boolean }>('{"ok":true');`,
    browserSupport: 'All modern browsers & SSR',
    requiresSecureContext: false,
    notes: [
      'Uses structural sharing along unchanged subtrees so Angular signals only re-emit when parsed content changes.',
      'Useful when authoring custom `AiProvider` adapters that stream JSON deltas from internal gateways.',
    ],
  },
  {
    id: 'create-http-proxy-provider',
    name: 'createHttpProxyProvider',
    apiName: 'HttpProxyProvider',
    description:
      'Zero-dependency `AiProvider` adapter for calling your own backend AI proxy endpoint with custom headers, async auth header resolvers, request mappers, per-session multi-turn history, and SSE, NDJSON, or plain-text streaming.',
    scope: 'helper',
    importPath: '@angular-helpers/ai/providers',
    category: 'prompt-api',
    methods: [
      {
        name: 'createHttpProxyProvider',
        signature: 'createHttpProxyProvider(options: HttpProxyProviderOptions): AiProvider',
        description:
          'Creates an SSR-safe fallback `AiProvider` that forwards `systemPrompt`, `initialPrompts`, multi-turn history, `samplingMode`, `AbortSignal`, and `responseConstraint` schemas to your backend proxy.',
        returns: 'AiProvider',
      },
      {
        name: 'AiProviderHttpError',
        signature:
          'new AiProviderHttpError(status: number, statusText: string, body: string, message?: string)',
        description:
          'Typed error thrown on non-2xx HTTP responses, exposing `status`, `statusText`, and response `body`.',
        returns: 'AiProviderHttpError',
      },
    ],
    example: `import { PLATFORM_ID, inject, type ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withFallbackProvider } from '@angular-helpers/ai';
import { createHttpProxyProvider } from '@angular-helpers/ai/providers';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withFallbackProvider(() =>
        createHttpProxyProvider({
          endpoint: '/api/ai/chat',
          platformId: inject(PLATFORM_ID),
          streamFormat: 'auto',
          getAuthHeaders: async () => ({ Authorization: 'Bearer <short-lived-session-token>' }),
        }),
      ),
    ),
  ],
};`,
    browserSupport: 'All modern browsers & SSR (Angular 20–22)',
    requiresSecureContext: false,
    notes: [
      'Recommended for production browser applications so secret cloud LLM API keys stay safely on your backend server.',
      'Automatically detects `text/event-stream` (SSE), `application/x-ndjson` (NDJSON), `application/json`, and plain-text streams.',
      'Maintains per-session conversation history so `injectChat()` replays prior turns across requests.',
    ],
  },
  {
    id: 'create-open-ai-compatible-provider',
    name: 'createOpenAiCompatibleProvider',
    apiName: 'OpenAiCompatibleProvider',
    description:
      'Zero-dependency `AiProvider` adapter for OpenAI-compatible `/v1/chat/completions` endpoints (Ollama, LM Studio, OpenAI, OpenRouter, vLLM) using standard Web `fetch` and `ReadableStream` SSE parsing.',
    scope: 'helper',
    importPath: '@angular-helpers/ai/providers',
    category: 'prompt-api',
    methods: [
      {
        name: 'createOpenAiCompatibleProvider',
        signature:
          'createOpenAiCompatibleProvider(options: OpenAiCompatibleProviderOptions): AiProvider',
        description:
          'Creates an SSR-safe `AiProvider` supporting streaming SSE chat, `AbortSignal` cancellation, per-session multi-turn history, sampling mode mapping, and structured JSON Schema streaming.',
        returns: 'AiProvider',
      },
    ],
    example: `import { PLATFORM_ID, inject, type ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withFallbackProvider } from '@angular-helpers/ai';
import { createOpenAiCompatibleProvider } from '@angular-helpers/ai/providers';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withFallbackProvider(() =>
        createOpenAiCompatibleProvider({
          baseUrl: 'http://localhost:11434/v1',
          model: 'llama3.2',
          platformId: inject(PLATFORM_ID),
        }),
      ),
    ),
  ],
};`,
    browserSupport: 'All modern browsers & SSR (Angular 20–22)',
    requiresSecureContext: false,
    notes: [
      'Security warning: Never embed secret cloud API keys (such as OpenAI `sk-...` keys) in client-side Angular bundles. Use `createOpenAiCompatibleProvider()` directly in the browser only for local development (Ollama / LM Studio) or short-lived, user-scoped tokens; use `createHttpProxyProvider()` with a backend proxy for production apps.',
      'Tree-shakable secondary entry point (`@angular-helpers/ai/providers`) with zero third-party SDK dependencies.',
    ],
  },
  {
    id: 'create-ai-session-history',
    name: 'createAiSessionHistory',
    apiName: 'AiSessionHistory',
    description:
      'Reusable per-session conversation history helper exported from `@angular-helpers/ai/providers` for custom stateless HTTP `AiProvider` implementations.',
    scope: 'helper',
    importPath: '@angular-helpers/ai/providers',
    category: 'prompt-api',
    methods: [
      {
        name: 'createAiSessionHistory',
        signature:
          "createAiSessionHistory(options?: Pick<AiSessionOptions, 'systemPrompt' | 'initialPrompts'>): AiSessionHistory",
        description:
          'Creates a turn store with `buildRequestMessages()`, `commitTurn()`, `append()`, `clone()`, `clear()`, and `getMessages()` so multi-turn chat replays prior turns cleanly.',
        returns: 'AiSessionHistory',
      },
    ],
    example: `import { createAiSessionHistory } from '@angular-helpers/ai/providers';

const history = createAiSessionHistory({ systemPrompt: 'Be concise.' });
export const payloadMessages = history.buildRequestMessages('Hello!');
history.commitTurn('Hello!', 'Hi there!');`,
    browserSupport: 'All modern browsers & SSR (Angular 20–22)',
    requiresSecureContext: false,
    notes: [
      'Prevents partial or aborted turns from polluting session history by keeping `buildRequestMessages()` pure until `commitTurn()` succeeds.',
    ],
  },
  {
    id: 'provide-ai-tools',
    name: 'provideAiTools',
    apiName: 'WebMCP / provideExperimentalWebMcpTools',
    description:
      'Provides a list of AI tools tied to the lifecycle of the associated `Injector`, registering them in `AiToolRegistry` and exposing them via Angular 22 `provideExperimentalWebMcpTools()`.',
    scope: 'provided',
    importPath: '@angular-helpers/ai/webmcp',
    category: 'webmcp',
    methods: [
      {
        name: 'provideAiTools',
        signature: 'provideAiTools(tools: readonly AnyAiToolDescriptor[]): EnvironmentProviders',
        description:
          'Registers `tools` in `AiToolRegistry` with automatic `DestroyRef` cleanup and wires them into Angular 22 experimental WebMCP tools.',
        returns: 'EnvironmentProviders',
      },
    ],
    example: `import type { Routes } from '@angular/router';
import { defineAiTool } from '@angular-helpers/ai';
import { provideAiTools } from '@angular-helpers/ai/webmcp';

const filterProductsTool = defineAiTool({
  name: 'filter_products',
  description: 'Filters catalog items by category',
  inputSchema: {
    type: 'object',
    properties: { category: { type: 'string' } },
    required: ['category'],
  } as const,
  execute: ({ category }) => ({ category, matches: [] }),
});

export const routes: Routes = [
  {
    path: 'catalog',
    providers: [provideAiTools([filterProductsTool])],
    children: [],
  },
];`,
    browserSupport:
      'Angular 22+ with WebMCP-capable browsers; safe no-op on SSR and non-WebMCP browsers',
    requiresSecureContext: true,
    notes: [
      'Requires Angular v22 (`@angular-helpers/ai/webmcp` secondary entry point).',
      'Automatically unregisters all provided tools from `AiToolRegistry` when the route or environment injector is destroyed.',
    ],
  },
  {
    id: 'with-web-mcp-bridge',
    name: 'withWebMcpBridge',
    apiName: 'WebMCP / declareExperimentalWebMcpTool',
    description:
      'Enables bridging registered `AiToolRegistry` tools to Angular 22 experimental WebMCP runtime (`declareExperimentalWebMcpTool`) on browser platforms.',
    scope: 'provided',
    importPath: '@angular-helpers/ai/webmcp',
    category: 'webmcp',
    methods: [
      {
        name: 'withWebMcpBridge',
        signature: 'withWebMcpBridge(): AiFeature',
        description:
          'Returns an `AiFeature` for `provideAi()` that bridges all registered `AiToolRegistry` tools to the browser WebMCP runtime when supported.',
        returns: 'AiFeature',
      },
    ],
    example: `import { provideAi, withBuiltInPrompt, withToolRegistry } from '@angular-helpers/ai';
import { withWebMcpBridge } from '@angular-helpers/ai/webmcp';

export const appConfig = {
  providers: [
    provideAi(withBuiltInPrompt(), withToolRegistry(), withWebMcpBridge()),
  ],
};`,
    browserSupport: 'Angular 22+ with WebMCP-capable browsers; safe no-op during SSR',
    requiresSecureContext: true,
    notes: [
      'Requires Angular v22 (`@angular-helpers/ai/webmcp` secondary entry point).',
      'Checks for native WebMCP (`document.modelContext`, `window.toolManager`, or `navigator.modelContext`) before bridging.',
    ],
  },
  {
    id: 'register-ai-tool',
    name: 'registerAiTool',
    apiName: 'WebMCP / declareExperimentalWebMcpTool',
    description:
      'Registers an AI tool scoped to the current injection context, auto-unregistering on `DestroyRef.onDestroy()` and declaring it with Angular 22 WebMCP when available.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/webmcp',
    category: 'webmcp',
    methods: [
      {
        name: 'registerAiTool',
        signature:
          'registerAiTool<const InputSchema extends object>(tool: AiToolDescriptor<InputSchema>): void',
        description:
          'Registers a component- or directive-scoped AI tool in `AiToolRegistry` and bridges it to `declareExperimentalWebMcpTool()` in WebMCP-capable browsers.',
        returns: 'void',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { registerAiTool } from '@angular-helpers/ai/webmcp';

@Component({
  selector: 'app-cart',
  template: '<p>Items: {{ count() }}</p>',
})
export class CartComponent {
  readonly count = signal(0);

  constructor() {
    registerAiTool({
      name: 'add_to_cart',
      description: 'Adds a quantity of items to the active cart',
      inputSchema: {
        type: 'object',
        properties: { quantity: { type: 'number' } },
        required: ['quantity'],
      } as const,
      execute: ({ quantity }) => {
        this.count.update((n) => n + quantity);
        return { count: this.count() };
      },
    });
  }
}`,
    browserSupport: 'Angular 22+ with WebMCP-capable browsers; safe no-op for WebMCP on SSR',
    requiresSecureContext: true,
    notes: [
      'Requires Angular v22 (`@angular-helpers/ai/webmcp` secondary entry point).',
      'Must be called in an Angular injection context; automatically cleans up when the component is destroyed.',
    ],
  },
  {
    id: 'expose-signal-as-tool',
    name: 'exposeSignalAsTool',
    apiName: 'WebMCP / Signal Snapshot Tool',
    description:
      'Exposes a readonly Angular `Signal<T>` as a zero-input snapshot AI tool scoped to the current injection context for inbound prompts and external WebMCP agents.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/webmcp',
    category: 'webmcp',
    methods: [
      {
        name: 'exposeSignalAsTool',
        signature: 'exposeSignalAsTool<T>(options: ExposeSignalAsToolOptions<T>): void',
        description:
          'Registers a zero-argument AI tool that returns the current value of `options.source()` and automatically unregisters on `DestroyRef.onDestroy()`.',
        returns: 'void',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { exposeSignalAsTool } from '@angular-helpers/ai/webmcp';

@Component({
  selector: 'app-dashboard-filters',
  template: '<p>Active region: {{ region() }}</p>',
})
export class DashboardFiltersComponent {
  readonly region = signal<'us' | 'eu' | 'apac'>('eu');

  constructor() {
    exposeSignalAsTool({
      name: 'get_active_region',
      description: 'Returns the currently selected dashboard region filter',
      source: this.region,
    });
  }
}`,
    browserSupport: 'Angular 22+ with WebMCP-capable browsers; SSR-safe',
    requiresSecureContext: true,
    notes: [
      'Requires Angular v22 (`@angular-helpers/ai/webmcp` secondary entry point).',
      'Delegates to `registerAiTool()` with an empty object `inputSchema` and optional `outputSchema`.',
    ],
  },
  {
    id: 'inject-web-mcp-support',
    name: 'injectWebMcpSupport',
    apiName: 'WebMCP / navigator.modelContext',
    description:
      'SSR-safe runtime capability probe for browser WebMCP support and a reactive signal listing all currently registered tool names.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/webmcp',
    category: 'webmcp',
    methods: [
      {
        name: 'injectWebMcpSupport',
        signature: 'injectWebMcpSupport(): WebMcpSupportHandle',
        description:
          'Returns `{ isSupported: Signal<boolean>, registeredTools: Signal<readonly string[]> }` without throwing during SSR.',
        returns: 'WebMcpSupportHandle',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectWebMcpSupport } from '@angular-helpers/ai/webmcp';

@Component({
  selector: 'app-webmcp-status',
  template: \`
    <p>WebMCP supported: {{ webmcp.isSupported() }}</p>
    <p>Registered tools: {{ webmcp.registeredTools().join(', ') }}</p>
  \`,
})
export class WebMcpStatusComponent {
  readonly webmcp = injectWebMcpSupport();
}`,
    browserSupport: 'Angular 22+ with WebMCP-capable browsers; reports false on SSR/other browsers',
    requiresSecureContext: true,
    notes: [
      'Requires Angular v22 (`@angular-helpers/ai/webmcp` secondary entry point).',
      'Detects `document.modelContext`, `window.toolManager`, or `navigator.modelContext` safely on browser platforms only.',
    ],
  },
];
