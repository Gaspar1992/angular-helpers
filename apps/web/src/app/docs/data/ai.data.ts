import type { ServiceDoc } from '../models/doc-meta.model';

export const AI_SERVICES: ServiceDoc[] = [
  {
    id: 'provide-ai',
    name: 'provideAi',
    symbolKind: 'function',
    apiName: 'LanguageModel / Prompt API',
    description:
      'Configures `@angular-helpers/ai` at the application or route environment level using composable `with*()` feature providers (`withBuiltInPrompt`, `withFallbackProvider`, `withProvider`, `withRoutingPolicy`, `withToolRegistry`, `withWebMcpBridge`).',
    scope: 'provided',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    ssrSupport: 'ssr-safe',
    related: [
      'with-built-in-prompt',
      'with-fallback-provider',
      'with-provider',
      'with-routing-policy',
      'with-tool-registry',
      'inject-language-model',
      'with-web-mcp-bridge',
    ],
    methods: [
      {
        name: 'provideAi',
        signature: 'provideAi(...features: AiFeature[]): EnvironmentProviders',
        description:
          'Combines one or more `AiFeature` descriptors into Angular `EnvironmentProviders` for `bootstrapApplication()` or route-level providers.',
        returns: 'EnvironmentProviders',
      },
      {
        name: 'withChatPersistence',
        signature:
          'withChatPersistence(config?: WebStorageChatPersistenceOptions | AiChatPersistenceAdapter | (() => AiChatPersistenceAdapter)): AiFeature',
        description:
          'Configures the default `AI_CHAT_PERSISTENCE` adapter used by `injectChat()` and `injectAiAgent()` handles that specify a `threadId` (defaults to SSR-safe `localStorage`).',
        returns: 'AiFeature',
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
    symbolKind: 'function',
    apiName: 'window.LanguageModel',
    description:
      'Enables the browser-native Prompt API adapter (`window.LanguageModel`, with legacy `globalThis.ai.languageModel` fallback) inside `provideAi()`.',
    scope: 'provided',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    ssrSupport: 'ssr-noop',
    related: [
      'provide-ai',
      'with-fallback-provider',
      'create-built-in-prompt-provider',
      'inject-language-model',
    ],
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
    symbolKind: 'function',
    apiName: 'AiProvider',
    description:
      'Registers a custom fallback `AiProvider` factory used automatically whenever the browser built-in Prompt API is unavailable or not configured.',
    scope: 'provided',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    ssrSupport: 'ssr-safe',
    related: [
      'provide-ai',
      'with-built-in-prompt',
      'inject-language-model',
      'inject-chat',
      'inject-structured-object',
    ],
    methods: [
      {
        name: 'withFallbackProvider',
        signature: 'withFallbackProvider(factory: () => AiProvider): AiFeature',
        description:
          'Provides `AI_FALLBACK_PROVIDER` via a factory function executed in Angular DI context (so `inject(HttpClient)` works inside the factory).',
        returns: 'AiFeature',
      },
    ],
    example: `import { inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import {
  provideAi,
  promptInputToText,
  withBuiltInPrompt,
  withFallbackProvider,
  type AiPromptInput,
  type AiProvider,
  type AiSession,
} from '@angular-helpers/ai';

function createCloudProvider(): AiProvider {
  const http = inject(HttpClient);
  return {
    kind: 'fallback',
    availability: async () => 'available',
    createSession: async (): Promise<AiSession> => {
      const prompt = (input: AiPromptInput): Promise<string> =>
        firstValueFrom(
          http.post('/api/ai', { prompt: promptInputToText(input) }, { responseType: 'text' }),
        );

      return {
        prompt,
        async *promptStreaming(input: AiPromptInput) {
          yield await prompt(input);
        },
        promptStructured: <T>(input: AiPromptInput, responseConstraint: object): Promise<T> =>
          firstValueFrom(
            http.post<T>('/api/ai/structured', {
              prompt: promptInputToText(input),
              responseConstraint,
            }),
          ),
        destroy: () => undefined,
      };
    },
  };
}

export const appConfig = {
  providers: [provideAi(withBuiltInPrompt(), withFallbackProvider(createCloudProvider))],
};`,
    browserSupport: 'All modern browsers & SSR',
    requiresSecureContext: false,
    notes: [
      'The factory runs inside Angular DI, enabling `inject()` for `HttpClient`, configuration tokens, or auth services.',
      'When `withBuiltInPrompt()` is also configured, `injectLanguageModel()` prefers the built-in provider and falls back seamlessly when unavailable.',
    ],
    guides: [
      {
        title: 'Streaming BFF Proxy Fallback with createHttpProxyProvider',
        description:
          'Prefer Chrome on-device inference via `withBuiltInPrompt()` and fall back seamlessly to a streaming Server-Sent Events (SSE) backend-for-frontend (BFF) proxy using `createHttpProxyProvider()`—keeping cloud API keys strictly on the server while remaining SSR-safe and zoneless.',
        files: [
          {
            name: 'app.config.ts',
            language: 'ts',
            content: `import type { ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withFallbackProvider } from '@angular-helpers/ai';
import { createHttpProxyProvider } from '@angular-helpers/ai/providers';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withFallbackProvider(() =>
        createHttpProxyProvider({
          url: '/api/ai/chat',
          streamFormat: 'sse',
          credentials: 'include',
        }),
      ),
    ),
  ],
};`,
          },
          {
            name: 'ai-proxy.handler.ts',
            language: 'ts',
            content: `interface ProxyChatBody {
  readonly messages?: ReadonlyArray<{ readonly role: string; readonly content: string }>;
  readonly model?: string;
}

interface ProxyEnv {
  readonly OPENAI_API_KEY: string;
}

/**
 * Web-standard streaming BFF route handler (Angular SSR, Express, or Edge).
 * Cloud API keys stay on the server and are never bundled into Angular clients.
 */
export async function handleAiProxy(request: Request, env: ProxyEnv): Promise<Response> {
  const payload = (await request.json()) as ProxyChatBody;

  const upstream = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: \`Bearer \${env.OPENAI_API_KEY}\`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: payload.model ?? 'gpt-4.1-mini',
      messages: payload.messages ?? [],
      stream: true,
    }),
    signal: request.signal,
  });

  if (!upstream.ok || !upstream.body) {
    return new Response(JSON.stringify({ error: 'Upstream AI request failed' }), {
      status: upstream.status || 502,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let buffer = '';
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data: ')) continue;
            const data = trimmed.slice(6);
            if (data === '[DONE]') {
              controller.enqueue(encoder.encode('data: [DONE]\\n\\n'));
              continue;
            }
            const parsed = JSON.parse(data) as {
              readonly choices?: ReadonlyArray<{
                readonly delta?: { readonly content?: string };
              }>;
            };
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) {
              controller.enqueue(encoder.encode(\`data: \${JSON.stringify({ delta })}\\n\\n\`));
            }
          }
        }
      } finally {
        reader.releaseLock();
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
    },
  });
}`,
          },
          {
            name: 'hybrid-assistant.component.ts',
            language: 'ts',
            content: `import { Component, signal } from '@angular/core';
import { injectLanguageModel } from '@angular-helpers/ai';

@Component({
  selector: 'app-hybrid-assistant',
  templateUrl: './hybrid-assistant.component.html',
})
export class HybridAssistantComponent {
  readonly promptText = signal('Explain Angular zoneless change detection in two bullets.');
  readonly model = injectLanguageModel({
    systemPrompt: 'Provide concise, accurate Angular engineering answers.',
  });

  onPromptInput(event: Event): void {
    this.promptText.set((event.target as HTMLTextAreaElement).value);
  }

  async run(): Promise<void> {
    const input = this.promptText().trim();
    if (!input) return;
    await this.model.promptStreaming(input);
  }
}`,
          },
          {
            name: 'hybrid-assistant.component.html',
            language: 'html',
            content: `<section aria-label="Hybrid AI Assistant">
  <p>
    Provider: <strong>{{ model.providerKind() }}</strong> ·
    Availability: <strong>{{ model.availability() }}</strong>
  </p>

  <label for="hybrid-prompt">Prompt</label>
  <textarea
    id="hybrid-prompt"
    rows="3"
    [value]="promptText()"
    (input)="onPromptInput($event)"
  ></textarea>

  <div>
    @if (model.availability() === 'downloadable') {
      <button type="button" (click)="model.prepare()">Download on-device model</button>
    }
    <button type="button" (click)="run()" [disabled]="model.isGenerating()">
      {{ model.isGenerating() ? 'Streaming…' : 'Run prompt' }}
    </button>
    @if (model.isGenerating()) {
      <button type="button" (click)="model.abort()">Abort</button>
    }
  </div>

  @if (model.text()) {
    <pre aria-live="polite">{{ model.text() }}</pre>
  }
</section>`,
          },
        ],
      },
    ],
  },
  {
    id: 'with-provider',
    name: 'withProvider',
    symbolKind: 'function',
    apiName: 'AI_PROVIDERS',
    description:
      'Registers a named `AiProvider` factory in the multi-provider `AI_PROVIDERS` DI token inside `provideAi()`. Combine multiple `withProvider()` calls to register local and cloud models, then select them via `withRoutingPolicy()` or per-handle `{ provider: id }` overrides.',
    scope: 'provided',
    importPath: '@angular-helpers/ai',
    releaseChannel: 'next',
    category: 'prompt-api',
    ssrSupport: 'ssr-safe',
    related: [
      'provide-ai',
      'with-routing-policy',
      'with-fallback-provider',
      'builtin-ai-providers',
      'inject-language-model',
    ],
    methods: [
      {
        name: 'withProvider',
        signature: 'withProvider(id: string, factory: () => AiProvider): AiFeature',
        description:
          'Registers a named `{ id, provider }` entry into the `AI_PROVIDERS` multi-provider DI token using a factory executed in Angular DI context.',
        returns: 'AiFeature',
      },
    ],
    example: `import type { ApplicationConfig } from '@angular/core';
import {
  injectLanguageModel,
  provideAi,
  withBuiltInPrompt,
  withProvider,
  withRoutingPolicy,
} from '@angular-helpers/ai';
import {
  createOllamaProvider,
  createOpenAiCompatibleProvider,
} from '@angular-helpers/ai/providers';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withProvider('ollama', () =>
        createOllamaProvider({ model: 'llama3.2', probeAvailability: true }),
      ),
      withProvider('openai', () =>
        createOpenAiCompatibleProvider({ baseUrl: '/api/openai/v1', model: 'gpt-4.1-mini' }),
      ),
      withRoutingPolicy(['ollama', 'openai']),
    ),
  ],
};

// Target a specific registered provider on any handle:
export function createOpenAiHandle() {
  return injectLanguageModel({ provider: 'openai' });
}`,
    browserSupport: 'All modern browsers + SSR (Node)',
    requiresSecureContext: false,
    notes: [
      'Populates the `AI_PROVIDERS` (`InjectionToken<readonly AiRegisteredProvider[]>`) multi-provider token.',
      'The `factory` callback runs inside Angular DI context, so `inject()` calls (such as `inject(HttpClient)`) work cleanly.',
      'Override the global routing policy on any `injectLanguageModel()`, `injectChat()`, `injectStructuredObject()`, or `aiResource()` call with `{ provider: "openai" }`.',
    ],
    guides: [
      {
        title: 'Multi-Provider Failover & Per-Handle Provider Overrides',
        description:
          'Register Chrome built-in Prompt API alongside local Ollama and a proxied cloud BFF provider with `withProvider()`. Use automatic failover by default and pin specific handles to `{ provider: "cloud" }` when complex reasoning is required.',
        files: [
          {
            name: 'app.config.ts',
            language: 'ts',
            content: `import type { ApplicationConfig } from '@angular/core';
import {
  provideAi,
  withBuiltInPrompt,
  withProvider,
  withRoutingPolicy,
} from '@angular-helpers/ai';
import { createHttpProxyProvider, createOllamaProvider } from '@angular-helpers/ai/providers';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withProvider('ollama', () =>
        createOllamaProvider({ model: 'llama3.2', probeAvailability: true }),
      ),
      withProvider('cloud', () =>
        createHttpProxyProvider({
          url: '/api/ai/chat',
          streamFormat: 'sse',
          credentials: 'include',
        }),
      ),
      withRoutingPolicy(['ollama', 'cloud']),
    ),
  ],
};`,
          },
          {
            name: 'provider-failover.component.ts',
            language: 'ts',
            content: `import { Component, signal } from '@angular/core';
import { injectLanguageModel } from '@angular-helpers/ai';

@Component({
  selector: 'app-provider-failover',
  templateUrl: './provider-failover.component.html',
})
export class ProviderFailoverComponent {
  readonly promptText = signal('Draft release notes for an Angular 22 upgrade.');

  /** Follows the global failover chain (built-in -> ollama -> cloud). */
  readonly autoModel = injectLanguageModel({
    systemPrompt: 'Write concise, accurate release notes.',
  });

  /** Pins this handle directly to the proxied cloud provider. */
  readonly cloudModel = injectLanguageModel({
    provider: 'cloud',
    systemPrompt: 'Write thorough architectural release notes.',
  });

  onPromptInput(event: Event): void {
    this.promptText.set((event.target as HTMLTextAreaElement).value);
  }

  async runAuto(): Promise<void> {
    const input = this.promptText().trim();
    if (!input) return;
    await this.autoModel.promptStreaming(input);
  }

  async runCloud(): Promise<void> {
    const input = this.promptText().trim();
    if (!input) return;
    await this.cloudModel.promptStreaming(input);
  }
}`,
          },
          {
            name: 'provider-failover.component.html',
            language: 'html',
            content: `<section aria-label="Multi-Provider Failover">
  <label for="failover-prompt">Prompt</label>
  <textarea
    id="failover-prompt"
    rows="3"
    [value]="promptText()"
    (input)="onPromptInput($event)"
  ></textarea>

  <div>
    <button type="button" (click)="runAuto()" [disabled]="autoModel.isGenerating()">
      Run with failover ({{ autoModel.providerKind() }})
    </button>
    <button type="button" (click)="runCloud()" [disabled]="cloudModel.isGenerating()">
      Pin to cloud ({{ cloudModel.availability() }})
    </button>
  </div>

  @if (autoModel.text()) {
    <h3>Auto-routed output</h3>
    <pre aria-live="polite">{{ autoModel.text() }}</pre>
  }

  @if (cloudModel.text()) {
    <h3>Pinned cloud output</h3>
    <pre aria-live="polite">{{ cloudModel.text() }}</pre>
  }
</section>`,
          },
        ],
      },
    ],
  },
  {
    id: 'with-routing-policy',
    name: 'withRoutingPolicy',
    symbolKind: 'function',
    apiName: 'AI_ROUTING_POLICY',
    description:
      'Configures the default provider routing policy stored in the `AI_ROUTING_POLICY` DI token inside `provideAi()`. Controls how built-in browser models, fallback providers, and named `withProvider()` entries are prioritized and failed over.',
    scope: 'provided',
    importPath: '@angular-helpers/ai',
    releaseChannel: 'next',
    category: 'prompt-api',
    ssrSupport: 'ssr-safe',
    related: [
      'provide-ai',
      'with-provider',
      'with-built-in-prompt',
      'with-fallback-provider',
      'inject-language-model',
    ],
    methods: [
      {
        name: 'withRoutingPolicy',
        signature: 'withRoutingPolicy(policy: AiRoutingPolicy): AiFeature',
        description:
          'Provides `AI_ROUTING_POLICY` with `"built-in-first"` (default), `"ready-first"`, `"fallback-first"`, or an explicit ordered `readonly string[]` of provider IDs.',
        returns: 'AiFeature',
      },
    ],
    example: `import type { ApplicationConfig } from '@angular/core';
import {
  injectLanguageModel,
  provideAi,
  withBuiltInPrompt,
  withProvider,
  withRoutingPolicy,
  type AiRoutingPolicy,
} from '@angular-helpers/ai';
import {
  createGeminiProvider,
  createOllamaProvider,
} from '@angular-helpers/ai/providers';

const policy: AiRoutingPolicy = ['ollama', 'gemini'];

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withProvider('ollama', () => createOllamaProvider({ model: 'llama3.2' })),
      withProvider('gemini', () =>
        createGeminiProvider({ baseUrl: '/api/gemini/v1beta', model: 'gemini-2.5-flash' }),
      ),
      withRoutingPolicy(policy),
    ),
  ],
};

// Override policy or pin a single provider per handle:
export function createReadyFirstHandle() {
  return injectLanguageModel({ routingPolicy: 'ready-first' });
}`,
    browserSupport: 'All modern browsers + SSR (Node)',
    requiresSecureContext: false,
    notes: [
      'Provides the `AI_ROUTING_POLICY` (`InjectionToken<AiRoutingPolicy>`) token read by AI handles during provider resolution.',
      'Policy strategies: `"built-in-first"` prefers Chrome Prompt API before fallbacks; `"ready-first"` prefers any `"available"` provider before `"downloading"`/`"downloadable"`; `"fallback-first"` prefers cloud/fallback providers first; an explicit `readonly string[]` tries named provider IDs in order.',
      'Individual handles can override the default policy via `{ routingPolicy }` or target a single registered provider via `{ provider: id }`.',
    ],
    guides: [
      {
        title: 'Ready-First Failover with Explicit Policy & Provider Overrides',
        description:
          'Configure `withRoutingPolicy("ready-first")` so users get immediate responses from Chrome Prompt API, local Ollama, or a proxied cloud model without blocking on cold downloads, while individual handles can override the order or pin a single provider.',
        files: [
          {
            name: 'app.config.ts',
            language: 'ts',
            content: `import type { ApplicationConfig } from '@angular/core';
import {
  provideAi,
  withBuiltInPrompt,
  withProvider,
  withRoutingPolicy,
} from '@angular-helpers/ai';
import {
  createOllamaProvider,
  createOpenAiCompatibleProvider,
} from '@angular-helpers/ai/providers';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withProvider('ollama', () =>
        createOllamaProvider({ model: 'llama3.2', probeAvailability: true }),
      ),
      withProvider('cloud', () =>
        createOpenAiCompatibleProvider({
          baseUrl: '/api/openai/v1',
          model: 'gpt-4.1-mini',
          credentials: 'include',
        }),
      ),
      withRoutingPolicy('ready-first'),
    ),
  ],
};`,
          },
          {
            name: 'routing-workbench.component.ts',
            language: 'ts',
            content: `import { Component, signal } from '@angular/core';
import { injectLanguageModel } from '@angular-helpers/ai';

@Component({
  selector: 'app-routing-workbench',
  templateUrl: './routing-workbench.component.html',
})
export class RoutingWorkbenchComponent {
  readonly promptText = signal('Summarize the trade-offs of on-device vs. cloud LLMs.');

  /** Uses the global 'ready-first' policy across built-in, Ollama, and proxied cloud. */
  readonly readyFirst = injectLanguageModel();

  /** Overrides policy to prefer local Ollama first, failing over to proxied cloud. */
  readonly localFirst = injectLanguageModel({
    routingPolicy: ['ollama', 'cloud'],
  });

  /** Pins directly to the proxied cloud provider with failover disabled. */
  readonly pinnedCloud = injectLanguageModel({
    provider: 'cloud',
  });

  onPromptInput(event: Event): void {
    this.promptText.set((event.target as HTMLTextAreaElement).value);
  }

  async runAll(): Promise<void> {
    const input = this.promptText().trim();
    if (!input) return;
    await Promise.all([
      this.readyFirst.promptStreaming(input),
      this.localFirst.promptStreaming(input),
      this.pinnedCloud.promptStreaming(input),
    ]);
  }
}`,
          },
          {
            name: 'routing-workbench.component.html',
            language: 'html',
            content: `<section aria-label="AI Routing Policy Workbench">
  <label for="routing-prompt">Prompt</label>
  <textarea
    id="routing-prompt"
    rows="3"
    [value]="promptText()"
    (input)="onPromptInput($event)"
  ></textarea>

  <button
    type="button"
    (click)="runAll()"
    [disabled]="readyFirst.isGenerating() || localFirst.isGenerating() || pinnedCloud.isGenerating()"
  >
    Compare routing strategies
  </button>

  <article>
    <h3>Ready-first ({{ readyFirst.providerKind() }} · {{ readyFirst.availability() }})</h3>
    <pre aria-live="polite">{{ readyFirst.text() }}</pre>
  </article>

  <article>
    <h3>Local-first [ollama, cloud] ({{ localFirst.providerKind() }})</h3>
    <pre aria-live="polite">{{ localFirst.text() }}</pre>
  </article>

  <article>
    <h3>Pinned cloud ({{ pinnedCloud.providerKind() }})</h3>
    <pre aria-live="polite">{{ pinnedCloud.text() }}</pre>
  </article>
</section>`,
          },
        ],
      },
    ],
  },
  {
    id: 'with-tool-registry',
    name: 'withToolRegistry',
    symbolKind: 'function',
    apiName: 'AiToolRegistry',
    description:
      'Initializes the DI-scoped `AiToolRegistry` inside `provideAi()` and optionally pre-registers a list of typed AI tools at environment startup.',
    scope: 'provided',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    ssrSupport: 'ssr-safe',
    related: [
      'provide-ai',
      'ai-tool-registry',
      'define-ai-tool',
      'inject-language-model',
      'with-web-mcp-bridge',
    ],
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
    symbolKind: 'function',
    apiName: 'LanguageModel',
    description:
      'Signal-first handle for inbound LLM inference backed by either the browser built-in Prompt API (`window.LanguageModel`) or a configured fallback provider.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    ssrSupport: 'ssr-noop',
    related: [
      'provide-ai',
      'with-fallback-provider',
      'inject-chat',
      'inject-structured-object',
      'ai-tool-registry',
    ],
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
    guides: [
      {
        title: 'Deterministic Unit Testing with provideAiTesting and AiTestingController',
        description:
          'Test zoneless Angular components that call `injectLanguageModel()`, `injectChat()`, or `injectStructuredObject()` without downloading browser models, making network calls, or writing custom mock providers by registering `provideAiTesting()` and inspecting requests with `AiTestingController` from `@angular-helpers/ai/testing`.',
        files: [
          {
            name: 'summarizer.component.ts',
            language: 'ts',
            content: `import { Component } from '@angular/core';
import { injectLanguageModel } from '@angular-helpers/ai';

@Component({
  selector: 'app-summarizer',
  template: '<p data-testid="output">{{ model.text() }}</p>',
})
export class SummarizerComponent {
  readonly model = injectLanguageModel({
    systemPrompt: 'Summarize in one sentence.',
  });
}`,
          },
          {
            name: 'summarizer.component.spec.ts',
            language: 'ts',
            content: `import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AiTestingController, provideAiTesting } from '@angular-helpers/ai/testing';
import { SummarizerComponent } from './summarizer.component';

describe('SummarizerComponent', () => {
  it('streams deterministic output using provideAiTesting and AiTestingController', async () => {
    TestBed.configureTestingModule({
      imports: [SummarizerComponent],
      providers: [provideAiTesting({ contextUsage: 120, contextWindow: 4096 })],
    });

    const controller = TestBed.inject(AiTestingController);
    const fixture = TestBed.createComponent(SummarizerComponent);
    fixture.detectChanges();

    const promptPromise = fixture.componentInstance.model.promptStreaming('Explain signals');
    await Promise.resolve();

    const req = controller.expectOne('Explain signals');
    req.emitChunk('Angular ');
    req.emitChunk('signals rock.');
    req.complete();

    await promptPromise;
    fixture.detectChanges();

    expect(fixture.componentInstance.model.providerKind()).toBe('fallback');
    expect(fixture.componentInstance.model.text()).toBe('Angular signals rock.');
    expect(fixture.nativeElement.textContent).toContain('Angular signals rock.');

    controller.verify();
  });
});`,
          },
        ],
      },
    ],
  },
  {
    id: 'inject-chat',
    name: 'injectChat',
    symbolKind: 'function',
    apiName: 'LanguageModel / Chat',
    description:
      'Signal-first multi-turn streaming chat primitive backed by either the browser built-in Prompt API or a configured fallback provider.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    ssrSupport: 'ssr-noop',
    related: [
      'provide-ai',
      'with-fallback-provider',
      'inject-language-model',
      'inject-structured-object',
    ],
    methods: [
      {
        name: 'injectChat',
        signature: 'injectChat(options?: AiChatOptions): AiChatHandle',
        description:
          'Creates a reactive chat handle exposing `messages`, `status`, `error`, `persistenceError`, `availability`, `providerKind`, `downloadProgress`, `contextUsage`, `contextWindow`, and `contextUtilization` signals along with `prepare()`, `sendMessage()`, `regenerate()`, `setMessages()`, `stop()`, `clear()`, and `destroy()`.',
        returns: 'AiChatHandle',
      },
      {
        name: 'serializeChatMessages',
        signature:
          'serializeChatMessages(messages: readonly AiChatMessage[], options?: AiChatCodecOptions): AiSerializedChatMessages',
        description:
          'Serializes `AiChatMessage` history into a versioned envelope with ISO-8601 timestamps and configurable binary `parts` policies (`"strip" | "placeholder" | "preserve"`).',
        returns: 'AiSerializedChatMessages',
      },
      {
        name: 'deserializeChatMessages',
        signature: 'deserializeChatMessages(payload: unknown): readonly AiChatMessage[]',
        description:
          'Deserializes a versioned `AiSerializedChatMessages` envelope or JSON string back into `AiChatMessage[]` with valid `Date` instances.',
        returns: 'readonly AiChatMessage[]',
      },
      {
        name: 'createWebStorageChatPersistenceAdapter',
        signature:
          'createWebStorageChatPersistenceAdapter(options?: WebStorageChatPersistenceOptions): AiChatPersistenceAdapter',
        description:
          'Creates an SSR-safe `AiChatPersistenceAdapter` backed by `localStorage`, `sessionStorage`, or a custom `Storage` implementation.',
        returns: 'AiChatPersistenceAdapter',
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
    guides: [
      {
        title: 'Streaming Chat with Abort & Context Budget Tracking',
        description:
          'Build a zoneless, SSR-safe multi-turn chat interface using `injectChat()` with live token streaming, mid-flight cancellation via `stop()`, message regeneration, and a reactive context budget indicator driven by `contextUsage()` and `contextWindow()`.',
        files: [
          {
            name: 'streaming-chat.component.ts',
            language: 'ts',
            content: `import { Component, computed, signal } from '@angular/core';
import { injectChat } from '@angular-helpers/ai';

@Component({
  selector: 'app-streaming-chat',
  templateUrl: './streaming-chat.component.html',
})
export class StreamingChatComponent {
  readonly draft = signal('');

  readonly chat = injectChat({
    systemPrompt: 'You are a concise Angular 20-22 engineering assistant.',
  });

  readonly isBusy = computed(
    () => this.chat.status() === 'submitted' || this.chat.status() === 'streaming',
  );

  readonly contextPercent = computed(() => {
    const used = this.chat.contextUsage();
    const total = this.chat.contextWindow();
    return used === null || !total ? null : Math.round((used / total) * 100);
  });

  async send(): Promise<void> {
    const message = this.draft().trim();
    if (!message || this.isBusy()) return;
    this.draft.set('');
    await this.chat.sendMessage(message);
  }
}`,
          },
          {
            name: 'streaming-chat.component.html',
            language: 'html',
            content: `<section aria-label="AI Streaming Chat">
  <header>
    <span>Provider: {{ chat.providerKind() }} · Status: {{ chat.status() }}</span>
    @if (contextPercent(); as pct) {
      <label for="context-budget">Context budget: {{ pct }}%</label>
      <progress id="context-budget" [value]="pct" max="100"></progress>
    }
  </header>

  <div role="log" aria-live="polite">
    @for (msg of chat.messages(); track msg.id) {
      <article>
        <strong>{{ msg.role }}:</strong>
        <p>{{ msg.content }}</p>
      </article>
    } @empty {
      <p>Ask a question to start a session.</p>
    }
  </div>

  <div>
    <label for="chat-draft">Message</label>
    <input
      id="chat-draft"
      type="text"
      [value]="draft()"
      (input)="draft.set($any($event.target).value)"
      (keydown.enter)="send()"
    />

    @if (isBusy()) {
      <button type="button" (click)="chat.stop()">Stop</button>
    } @else {
      <button type="button" (click)="send()" [disabled]="!draft().trim()">Send</button>
    }

    <button
      type="button"
      (click)="chat.regenerate()"
      [disabled]="isBusy() || chat.messages().length === 0"
    >
      Regenerate
    </button>
    <button type="button" (click)="chat.clear()" [disabled]="chat.messages().length === 0">
      Clear
    </button>
  </div>
</section>`,
          },
        ],
      },
    ],
  },
  {
    id: 'inject-structured-object',
    name: 'injectStructuredObject',
    symbolKind: 'function',
    apiName: 'LanguageModel / Structured JSON',
    description:
      'Signal-first structured JSON output primitive backed by the browser built-in Prompt API or a configured fallback provider, with automatic TypeScript type inference and runtime validation from a `const` JSON Schema or Standard Schema v1 validator.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    ssrSupport: 'ssr-noop',
    related: ['provide-ai', 'with-fallback-provider', 'inject-language-model', 'inject-chat'],
    methods: [
      {
        name: 'injectStructuredObject',
        signature:
          'injectStructuredObject<const Schema extends AiSchema>(options: AiStructuredObjectOptions<Schema>): AiStructuredObjectHandle<InferAiSchema<Schema>>',
        description:
          'Creates a reactive structured-output handle exposing `object`, `isLoading`, `status`, `error`, `availability`, `providerKind`, and `downloadProgress` signals plus `prepare()`, `submit()`, `stop()`, `clear()`, and `destroy()`.',
        returns: 'AiStructuredObjectHandle<InferAiSchema<Schema>>',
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
      'Validates final payloads at runtime against either a `const` JSON Schema or a Standard Schema v1 validator (Zod, Valibot, ArkType), throwing `AiSchemaValidationError` on mismatch.',
      'Must be called in an Angular injection context; automatically cleans up via `DestroyRef`.',
    ],
    guides: [
      {
        title: 'Structured JSON Extraction into Angular Reactive Forms',
        description:
          'Extract strongly typed fields from unstructured user notes using a `const` JSON Schema with `injectStructuredObject()` and patch them directly into an Angular `FormGroup` with zero external schema dependencies.',
        files: [
          {
            name: 'invoice-extractor.component.ts',
            language: 'ts',
            content: `import { Component, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { injectStructuredObject } from '@angular-helpers/ai';

const INVOICE_SCHEMA = {
  type: 'object',
  properties: {
    vendor: { type: 'string' },
    total: { type: 'number' },
    currency: { type: 'string' },
    dueDate: { type: 'string' },
  },
  required: ['vendor', 'total', 'currency'],
} as const;

@Component({
  selector: 'app-invoice-extractor',
  imports: [ReactiveFormsModule],
  templateUrl: './invoice-extractor.component.html',
})
export class InvoiceExtractorComponent {
  readonly rawNotes = signal(
    'Invoice from Acme Cloud Services for 249.50 USD due on 2026-01-31.',
  );

  readonly extractor = injectStructuredObject({
    schema: INVOICE_SCHEMA,
    systemPrompt: 'Extract invoice fields accurately as JSON.',
  });

  readonly form = new FormGroup({
    vendor: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    total: new FormControl(0, { nonNullable: true, validators: [Validators.min(0)] }),
    currency: new FormControl('USD', { nonNullable: true, validators: [Validators.required] }),
    dueDate: new FormControl('', { nonNullable: true }),
  });

  async extractIntoForm(): Promise<void> {
    const notes = this.rawNotes().trim();
    if (!notes) return;

    const result = await this.extractor.submit(notes);
    if (result) {
      this.form.patchValue({
        vendor: result.vendor,
        total: result.total,
        currency: result.currency,
        dueDate: result.dueDate ?? '',
      });
    }
  }
}`,
          },
          {
            name: 'invoice-extractor.component.html',
            language: 'html',
            content: `<section aria-label="Invoice Extraction Form">
  <label for="invoice-notes">Paste unstructured invoice text</label>
  <textarea
    id="invoice-notes"
    rows="3"
    [value]="rawNotes()"
    (input)="rawNotes.set($any($event.target).value)"
  ></textarea>

  <div>
    <button type="button" (click)="extractIntoForm()" [disabled]="extractor.isLoading()">
      {{ extractor.isLoading() ? 'Extracting…' : 'Extract into form' }}
    </button>
    @if (extractor.isLoading()) {
      <button type="button" (click)="extractor.stop()">Cancel</button>
    }
  </div>

  <form [formGroup]="form">
    <label for="vendor-input">Vendor</label>
    <input id="vendor-input" type="text" formControlName="vendor" />

    <label for="total-input">Total</label>
    <input id="total-input" type="number" formControlName="total" />

    <label for="currency-input">Currency</label>
    <input id="currency-input" type="text" formControlName="currency" />

    <label for="due-date-input">Due Date</label>
    <input id="due-date-input" type="text" formControlName="dueDate" />
  </form>
</section>`,
          },
        ],
      },
    ],
  },
  {
    id: 'ai-resource',
    name: 'aiResource',
    symbolKind: 'function',
    apiName: 'LanguageModel / Reactive Resource',
    description:
      'Declarative, signal-driven AI resource primitive that automatically reruns and aborts in-flight prompts when signal inputs change, isolates each execution in a stateless session by default (`sessionMode: "stateless"`), skips execution when `request()` returns `undefined`, and supports runtime schema validation via `const` JSON Schema or Standard Schema v1.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai',
    releaseChannel: 'next',
    category: 'prompt-api',
    ssrSupport: 'ssr-noop',
    related: [
      'provide-ai',
      'with-fallback-provider',
      'inject-structured-object',
      'inject-language-model',
    ],
    methods: [
      {
        name: 'aiResource',
        signature:
          'aiResource<const Schema extends AiSchema>(options: AiResourceSchemaOptions<Schema>): AiResourceHandle<InferAiSchema<Schema>>',
        description:
          'Creates a signal-driven AI resource exposing `value`, `partialValue`, `status`, `isLoading`, `error`, `availability`, `providerKind`, and `downloadProgress` signals plus `hasValue()`, `prepare()`, `reload()`, `stop()`, `clear()`, and `destroy()`.',
        returns: 'AiResourceHandle<InferAiSchema<Schema>>',
      },
    ],
    example: `import { Component, input } from '@angular/core';
import { aiResource } from '@angular-helpers/ai';

const SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    bullets: { type: 'array', items: { type: 'string' } },
  },
  required: ['title', 'bullets'],
} as const;

@Component({
  selector: 'app-doc-summary',
  template: \`
    @if (summary.isLoading()) {
      <p>Summarizing…</p>
    } @else if (summary.value(); as data) {
      <h3>{{ data.title }}</h3>
    }
  \`,
})
export class DocSummaryComponent {
  readonly documentText = input<string | undefined>();

  readonly summary = aiResource({
    request: () => this.documentText(),
    schema: SUMMARY_SCHEMA,
  });
}`,
    browserSupport: 'Chrome 138+ (built-in Prompt API) or any browser via withFallbackProvider()',
    requiresSecureContext: true,
    notes: [
      'Defaults to `sessionMode: "stateless"`: keeps the cached base session pristine, clones it per execution (or creates a fresh session when the provider omits `clone()`), and destroys each ephemeral session on completion, error, abort, or host `DestroyRef` cleanup so reactive reloads keep payload size and context usage constant.',
      'Set `sessionMode: "stateful"` to opt in to reusing one active session across reactive updates and `reload()` calls; calling `clear()` resets retained session state in both modes.',
      'Automatically aborts in-flight prompts via `AbortController` whenever `request()` emits a new value or the host `DestroyRef` runs.',
      'Preserves Chrome user-gesture rules: when `availability()` is `"downloadable"`, waits for an explicit `prepare()` or `reload()` call instead of auto-downloading inside a signal reaction.',
      'Throws and stores `AiSchemaValidationError` when structured payloads fail JSON Schema or Standard Schema v1 validation.',
    ],
    guides: [
      {
        title: 'Standard Schema v1 Validation, Error Recovery & Stateless Isolation',
        description:
          'Validate `aiResource()` outputs with a Standard Schema v1 validator (`StandardSchemaV1`, compatible with Zod, Valibot, or ArkType), recover cleanly from `AiSchemaValidationError`, and keep reactive reloads isolated with `sessionMode: "stateless"`.',
        files: [
          {
            name: 'ticket-schema.ts',
            language: 'ts',
            content: `import type { StandardSchemaV1 } from '@angular-helpers/ai';

export interface TicketTriage {
  readonly priority: 'low' | 'medium' | 'high';
  readonly summary: string;
  readonly tags: readonly string[];
}

const PRIORITIES = new Set<TicketTriage['priority']>(['low', 'medium', 'high']);

/**
 * Standard Schema v1 validator (same \`~standard\` contract implemented by Zod,
 * Valibot, and ArkType) with zero external runtime dependencies.
 */
export const ticketTriageSchema: StandardSchemaV1<unknown, TicketTriage> = {
  '~standard': {
    version: 1,
    vendor: 'angular-helpers-example',
    validate(value: unknown) {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return { issues: [{ message: 'Expected a JSON object' }] };
      }

      const record = value as Record<string, unknown>;
      const issues: Array<{ readonly message: string; readonly path: readonly string[] }> = [];

      if (
        typeof record['priority'] !== 'string' ||
        !PRIORITIES.has(record['priority'] as TicketTriage['priority'])
      ) {
        issues.push({
          path: ['priority'],
          message: 'Priority must be "low", "medium", or "high"',
        });
      }

      if (typeof record['summary'] !== 'string' || record['summary'].trim().length === 0) {
        issues.push({ path: ['summary'], message: 'Summary must be a non-empty string' });
      }

      if (
        !Array.isArray(record['tags']) ||
        !record['tags'].every((tag) => typeof tag === 'string')
      ) {
        issues.push({ path: ['tags'], message: 'Tags must be an array of strings' });
      }

      if (issues.length > 0) {
        return { issues };
      }

      return {
        value: {
          priority: record['priority'] as TicketTriage['priority'],
          summary: (record['summary'] as string).trim(),
          tags: record['tags'] as readonly string[],
        },
      };
    },
  },
};`,
          },
          {
            name: 'ticket-triage.component.ts',
            language: 'ts',
            content: `import { Component, computed, signal } from '@angular/core';
import { AiSchemaValidationError, aiResource } from '@angular-helpers/ai';
import { ticketTriageSchema } from './ticket-schema';

@Component({
  selector: 'app-ticket-triage',
  templateUrl: './ticket-triage.component.html',
})
export class TicketTriageComponent {
  readonly ticketText = signal(
    'Checkout returns HTTP 500 when applying a promo code on mobile Safari.',
  );

  /**
   * Each ticket edit aborts any in-flight run and executes in a fresh stateless
   * session so previous tickets never leak into the next triage result.
   */
  readonly triage = aiResource({
    request: () => {
      const trimmed = this.ticketText().trim();
      return trimmed ? \`Triage this support ticket:\\n\${trimmed}\` : undefined;
    },
    schema: ticketTriageSchema,
    sessionMode: 'stateless',
    systemPrompt:
      'Classify support tickets into JSON with priority ("low" | "medium" | "high"), summary, and tags.',
  });

  readonly validationIssues = computed(() => {
    const err = this.triage.error();
    return err instanceof AiSchemaValidationError ? err.issues : [];
  });

  onTicketInput(event: Event): void {
    this.ticketText.set((event.target as HTMLTextAreaElement).value);
  }
}`,
          },
          {
            name: 'ticket-triage.component.html',
            language: 'html',
            content: `<section aria-label="AI Ticket Triage">
  <label for="ticket-input">Support ticket</label>
  <textarea
    id="ticket-input"
    rows="3"
    [value]="ticketText()"
    (input)="onTicketInput($event)"
  ></textarea>

  <div>
    @if (triage.availability() === 'downloadable') {
      <button type="button" (click)="triage.prepare()">Download model</button>
    }
    <button type="button" (click)="triage.reload()" [disabled]="triage.isLoading()">
      Re-run triage
    </button>
    @if (triage.isLoading()) {
      <button type="button" (click)="triage.stop()">Cancel</button>
    }
  </div>

  @if (validationIssues().length > 0) {
    <div role="alert">
      <p>Model output failed schema validation:</p>
      <ul>
        @for (issue of validationIssues(); track issue.message) {
          <li>{{ issue.message }}</li>
        }
      </ul>
      <button type="button" (click)="triage.reload()">Retry validation</button>
    </div>
  } @else if (triage.value(); as result) {
    <article aria-live="polite">
      <h3>Priority: {{ result.priority }}</h3>
      <p>{{ result.summary }}</p>
      <ul>
        @for (tag of result.tags; track tag) {
          <li>{{ tag }}</li>
        }
      </ul>
    </article>
  }
</section>`,
          },
        ],
      },
    ],
  },
  {
    id: 'inject-ai-agent',
    name: 'injectAiAgent',
    symbolKind: 'function',
    apiName: 'LanguageModel / Agent Tool Loop',
    description:
      'Signal-first multi-step tool-calling agent primitive backed by the browser built-in Prompt API or a configured fallback provider, executing tools via `AiToolRegistry` or explicit descriptors inside Angular DI.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai',
    releaseChannel: 'next',
    category: 'prompt-api',
    ssrSupport: 'ssr-noop',
    related: ['provide-ai', 'with-fallback-provider', 'inject-chat', 'inject-language-model'],
    methods: [
      {
        name: 'injectAiAgent',
        signature: 'injectAiAgent(options?: AiAgentOptions): AiAgentHandle',
        description:
          'Creates a reactive agent handle exposing `messages`, `steps`, `status`, `activeToolCall`, `activeToolCalls`, `pendingApprovals`, `error`, `persistenceError`, `availability`, `providerKind`, `downloadProgress`, `contextUsage`, `contextWindow`, and `contextUtilization` signals plus `prepare()`, `run()`, `respondToToolApproval()`, `setMessages()`, `stop()`, `clear()`, and `destroy()`.',
        returns: 'AiAgentHandle',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectAiAgent } from '@angular-helpers/ai';

@Component({
  selector: 'app-ai-agent',
  template: \`
    <p>Status: {{ agent.status() }}</p>
    @if (agent.activeToolCalls().length > 1) {
      <p>Calling {{ agent.activeToolCalls().length }} tools…</p>
    } @else if (agent.activeToolCall(); as tool) {
      <p>Calling tool: {{ tool.name }}</p>
    }
    <button (click)="ask()" [disabled]="agent.status() !== 'ready'">Run agent</button>
    @for (msg of agent.messages(); track msg.id) {
      <p><strong>{{ msg.role }}:</strong> {{ msg.content }}</p>
    }
  \`,
})
export class AiAgentComponent {
  readonly agent = injectAiAgent({
    systemPrompt: 'Use registered tools to answer user requests accurately.',
    tools: 'registered',
    maxSteps: 5,
    toolConcurrency: 4,
  });

  async ask(): Promise<void> {
    await this.agent.run('Find the latest Angular signals documentation.');
  }
}`,
    browserSupport: 'Chrome 138+ (built-in Prompt API) or any browser via withFallbackProvider()',
    requiresSecureContext: true,
    notes: [
      'Must be called in an Angular injection context; automatically aborts active runs and destroys the session via `DestroyRef`.',
      'Uses `session.promptToolTurn()` when implemented by the active provider and falls back automatically to a `session.promptStructured()` tool-loop adapter otherwise.',
      'Captures per-tool execution errors as structured tool results so the model can recover on the next turn, and enforces `maxSteps` (default `5`) deterministically.',
      'Set `toolConcurrency` (default `1`; accepts positive integers or `Infinity`) to run independent tool calls in a turn concurrently while keeping `messages()`, `steps()`, and `onToolCall` hooks in deterministic `toolCalls` order. Bind to `activeToolCalls()` to display all in-flight tools (`activeToolCall()` remains derived as `activeToolCalls()[0] ?? null`).',
    ],
    guides: [
      {
        title: 'Human-in-the-Loop Tool Approval & Concurrent Execution',
        description:
          'Define safe read-only tools alongside sensitive mutations gated with `needsApproval`, render `agent.pendingApprovals()` so operators can approve or reject each call, and run independent tool calls concurrently with `toolConcurrency`.',
        files: [
          {
            name: 'support-tools.ts',
            language: 'ts',
            content: `import { defineAiTool } from '@angular-helpers/ai';

export const lookupOrderTool = defineAiTool({
  name: 'lookup_order',
  description: 'Fetch order status and total amount by order ID.',
  inputSchema: {
    type: 'object',
    properties: {
      orderId: { type: 'string' },
    },
    required: ['orderId'],
  } as const,
  needsApproval: false,
  execute: async ({ orderId }) => ({
    orderId,
    status: 'delivered',
    amountUsd: 129,
  }),
});

export const issueRefundTool = defineAiTool({
  name: 'issue_refund',
  description: 'Issue a customer refund for an existing order.',
  inputSchema: {
    type: 'object',
    properties: {
      orderId: { type: 'string' },
      amountUsd: { type: 'number' },
      reason: { type: 'string' },
    },
    required: ['orderId', 'amountUsd', 'reason'],
  } as const,
  needsApproval: ({ amountUsd }) => amountUsd > 50,
  execute: async ({ orderId, amountUsd, reason }) => ({
    refunded: true,
    orderId,
    amountUsd,
    reason,
  }),
});`,
          },
          {
            name: 'approval-agent.component.ts',
            language: 'ts',
            content: `import { JsonPipe } from '@angular/common';
import { Component, signal } from '@angular/core';
import { injectAiAgent } from '@angular-helpers/ai';
import { issueRefundTool, lookupOrderTool } from './support-tools';

@Component({
  selector: 'app-approval-agent',
  imports: [JsonPipe],
  templateUrl: './approval-agent.component.html',
})
export class ApprovalAgentComponent {
  readonly promptText = signal('Check order ORD-402 and refund $129 for a damaged item.');

  readonly agent = injectAiAgent({
    systemPrompt: 'Help support operators inspect orders and issue approved refunds.',
    tools: [lookupOrderTool, issueRefundTool],
    toolConcurrency: 2,
    maxSteps: 5,
  });

  onPromptInput(event: Event): void {
    this.promptText.set((event.target as HTMLTextAreaElement).value);
  }

  async run(): Promise<void> {
    const input = this.promptText().trim();
    if (!input) return;
    await this.agent.run(input);
  }

  approve(toolCallId: string): void {
    this.agent.respondToToolApproval({ toolCallId, approved: true });
  }

  reject(toolCallId: string): void {
    this.agent.respondToToolApproval({
      toolCallId,
      approved: false,
      reason: 'Operator rejected refund request.',
    });
  }
}`,
          },
          {
            name: 'approval-agent.component.html',
            language: 'html',
            content: `<section aria-label="Support Approval Agent">
  <p>Status: <strong>{{ agent.status() }}</strong></p>

  <label for="agent-prompt">Operator request</label>
  <textarea
    id="agent-prompt"
    rows="2"
    [value]="promptText()"
    (input)="onPromptInput($event)"
  ></textarea>

  <div>
    <button type="button" (click)="run()" [disabled]="agent.status() !== 'ready'">
      Run agent
    </button>
    @if (agent.status() !== 'ready') {
      <button type="button" (click)="agent.stop()">Stop</button>
    }
  </div>

  @if (agent.activeToolCalls().length > 0) {
    <p aria-live="polite">
      Running {{ agent.activeToolCalls().length }} tool(s)…
    </p>
  }

  @if (agent.pendingApprovals().length > 0) {
    <div role="region" aria-label="Pending Tool Approvals">
      <h3>Approval required</h3>
      @for (pending of agent.pendingApprovals(); track pending.toolCallId) {
        <div>
          <p>
            Tool: <strong>{{ pending.toolCall.name }}</strong>
          </p>
          <pre>{{ pending.toolCall.args | json }}</pre>
          <button type="button" (click)="approve(pending.toolCallId)">Approve</button>
          <button type="button" (click)="reject(pending.toolCallId)">Reject</button>
        </div>
      }
    </div>
  }

  @for (msg of agent.messages(); track msg.id) {
    <p><strong>{{ msg.role }}:</strong> {{ msg.content }}</p>
  }
</section>`,
          },
        ],
      },
    ],
  },
  {
    id: 'ai-tool-registry',
    name: 'AiToolRegistry',
    symbolKind: 'service',
    apiName: 'AiToolRegistry',
    description:
      'DI-scoped registry of AI tools shared between inbound prompting (`injectLanguageModel`) and outbound exposure (`@angular-helpers/ai/webmcp`).',
    scope: 'root',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    ssrSupport: 'ssr-safe',
    related: [
      'with-tool-registry',
      'define-ai-tool',
      'inject-language-model',
      'provide-ai-tools',
      'register-ai-tool',
    ],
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
    symbolKind: 'function',
    apiName: 'AiToolDescriptor',
    description:
      'Defines a strongly-typed AI tool descriptor once so it can be reused by both `AiToolRegistry` (in-page prompting) and `@angular-helpers/ai/webmcp`.',
    scope: 'helper',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    ssrSupport: 'ssr-safe',
    related: ['with-tool-registry', 'ai-tool-registry', 'provide-ai-tools', 'register-ai-tool'],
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
    symbolKind: 'function',
    apiName: 'window.LanguageModel',
    description:
      'Creates an `AiProvider` adapter over the browser built-in Prompt API (`window.LanguageModel`, falling back to legacy `globalThis.ai.languageModel`).',
    scope: 'helper',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    ssrSupport: 'ssr-noop',
    related: [
      'with-built-in-prompt',
      'normalize-ai-availability',
      'with-fallback-provider',
      'inject-language-model',
    ],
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
    symbolKind: 'function',
    apiName: 'AiAvailability',
    description:
      'Normalizes both modern Chrome Prompt API availability literals (`unavailable | downloadable | downloading | available`) and legacy literals (`no | after-download | readily`) to `AiAvailability`.',
    scope: 'helper',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    ssrSupport: 'ssr-safe',
    related: ['create-built-in-prompt-provider', 'with-built-in-prompt', 'inject-language-model'],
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
    id: 'with-task-prompt-fallback',
    name: 'withTaskPromptFallback',
    symbolKind: 'function',
    apiName: 'AiTaskPromptFallback',
    description:
      'Opts all `@angular-helpers/ai/tasks` primitives into prompt-based fallback via the configured `AiProvider` whenever native W3C Built-in AI globals and custom task adapters are unavailable.',
    scope: 'provided',
    importPath: '@angular-helpers/ai/tasks',
    releaseChannel: 'next',
    category: 'ai-tasks',
    ssrSupport: 'ssr-safe',
    related: ['provide-ai', 'inject-summarizer', 'inject-translator', 'inject-writer'],
    methods: [
      {
        name: 'withTaskPromptFallback',
        signature: 'withTaskPromptFallback(): AiFeature',
        description:
          'Provides `AI_TASK_PROMPT_FALLBACK` set to `true` for `provideAi()`. Individual task handles can still opt out via `{ fallback: "none" }` or supply custom adapters via `AI_SUMMARIZER_ADAPTER`, `AI_TRANSLATOR_ADAPTER`, `AI_LANGUAGE_DETECTOR_ADAPTER`, `AI_WRITER_ADAPTER`, or `AI_REWRITER_ADAPTER`.',
        returns: 'AiFeature',
      },
    ],
    example: `import type { ApplicationConfig } from '@angular/core';
import {
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  type AiProvider,
} from '@angular-helpers/ai';
import { withTaskPromptFallback } from '@angular-helpers/ai/tasks';

declare const myCloudAiProvider: AiProvider;

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withFallbackProvider(() => myCloudAiProvider),
      withTaskPromptFallback(),
    ),
  ],
};`,
    browserSupport: 'All modern browsers & SSR (Angular 20–22)',
    requiresSecureContext: false,
    notes: [
      'Prompt fallback is opt-in by default so applications never incur silent cloud token costs.',
      'Custom per-task DI tokens (`AI_SUMMARIZER_ADAPTER`, `AI_TRANSLATOR_ADAPTER`, `AI_LANGUAGE_DETECTOR_ADAPTER`, `AI_WRITER_ADAPTER`, `AI_REWRITER_ADAPTER`) take precedence over prompt fallback.',
    ],
    guides: [
      {
        title: 'Opt-In W3C AI Task Pipeline with Explicit Prepare Triggers',
        description:
          'Chain `injectLanguageDetector()`, `injectTranslator()`, and `injectSummarizer()` with `withTaskPromptFallback()` so native W3C browser APIs run when available and degrade cleanly to your configured `AiProvider` otherwise, while honoring Chrome user-gesture `prepare()` rules.',
        files: [
          {
            name: 'app.config.ts',
            language: 'ts',
            content: `import type { ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withFallbackProvider } from '@angular-helpers/ai';
import { createHttpProxyProvider } from '@angular-helpers/ai/providers';
import { withTaskPromptFallback } from '@angular-helpers/ai/tasks';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withFallbackProvider(() =>
        createHttpProxyProvider({
          url: '/api/ai/chat',
          streamFormat: 'sse',
          credentials: 'include',
        }),
      ),
      withTaskPromptFallback(),
    ),
  ],
};`,
          },
          {
            name: 'task-pipeline.component.ts',
            language: 'ts',
            content: `import { Component, computed, signal } from '@angular/core';
import {
  injectLanguageDetector,
  injectSummarizer,
  injectTranslator,
} from '@angular-helpers/ai/tasks';

@Component({
  selector: 'app-task-pipeline',
  templateUrl: './task-pipeline.component.html',
})
export class TaskPipelineComponent {
  readonly sourceText = signal(
    'Angular 22 mejora el rendimiento sin Zone.js y ofrece señales reactivas de primera clase para aplicaciones web modernas.',
  );

  readonly detector = injectLanguageDetector({ expectedInputLanguages: ['es', 'en'] });
  readonly translator = injectTranslator({ sourceLanguage: 'es', targetLanguage: 'en' });
  readonly summarizer = injectSummarizer({
    type: 'key-points',
    format: 'markdown',
    length: 'short',
  });

  readonly needsDownload = computed(
    () =>
      this.detector.availability() === 'downloadable' ||
      this.translator.availability() === 'downloadable' ||
      this.summarizer.availability() === 'downloadable',
  );

  readonly isRunning = computed(
    () =>
      this.detector.isGenerating() ||
      this.translator.isGenerating() ||
      this.summarizer.isGenerating(),
  );

  onSourceInput(event: Event): void {
    this.sourceText.set((event.target as HTMLTextAreaElement).value);
  }

  /** Must be triggered from a user click so Chrome permits on-device model downloads. */
  async prepareModels(): Promise<void> {
    if (this.detector.availability() === 'downloadable') {
      await this.detector.prepare();
    }
    if (this.translator.availability() === 'downloadable') {
      await this.translator.prepare();
    }
    if (this.summarizer.availability() === 'downloadable') {
      await this.summarizer.prepare();
    }
  }

  async runPipeline(): Promise<void> {
    const text = this.sourceText().trim();
    if (!text) return;

    await this.detector.detect(text);
    const detected = this.detector.topLanguage()?.detectedLanguage;
    const englishText =
      detected && detected !== 'en' ? await this.translator.translate(text) : text;

    await this.summarizer.summarizeStreaming(englishText);
  }
}`,
          },
          {
            name: 'task-pipeline.component.html',
            language: 'html',
            content: `<section aria-label="Multilingual AI Task Pipeline">
  <label for="pipeline-source">Input text</label>
  <textarea
    id="pipeline-source"
    rows="3"
    [value]="sourceText()"
    (input)="onSourceInput($event)"
  ></textarea>

  <div>
    @if (needsDownload()) {
      <button type="button" (click)="prepareModels()">Prepare on-device task models</button>
    }
    <button type="button" (click)="runPipeline()" [disabled]="isRunning()">
      {{ isRunning() ? 'Processing…' : 'Detect, translate & summarize' }}
    </button>
  </div>

  @if (detector.topLanguage(); as top) {
    <p>
      Detected language: <strong>{{ top.detectedLanguage }}</strong>
      ({{ detector.providerKind() }})
    </p>
  }

  @if (translator.text()) {
    <h3>English translation ({{ translator.providerKind() }})</h3>
    <p>{{ translator.text() }}</p>
  }

  @if (summarizer.text()) {
    <h3>Key points ({{ summarizer.providerKind() }})</h3>
    <pre aria-live="polite">{{ summarizer.text() }}</pre>
  }
</section>`,
          },
        ],
      },
    ],
  },
  {
    id: 'inject-summarizer',
    name: 'injectSummarizer',
    symbolKind: 'function',
    apiName: 'window.Summarizer',
    description:
      'Signal-first, SSR-safe handle for the W3C Summarizer API (`window.Summarizer`) with custom DI adapter (`AI_SUMMARIZER_ADAPTER`) and opt-in `AiProvider` prompt fallback.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/tasks',
    releaseChannel: 'next',
    category: 'ai-tasks',
    ssrSupport: 'ssr-noop',
    related: ['with-task-prompt-fallback', 'provide-ai', 'inject-writer', 'inject-rewriter'],
    methods: [
      {
        name: 'injectSummarizer',
        signature: 'injectSummarizer(options?: AiSummarizerOptions): AiSummarizerHandle',
        description:
          'Returns a reactive handle exposing `availability`, `providerKind`, `downloadProgress`, `isGenerating`, `text`, and `error` signals plus `prepare()`, `summarize()`, `summarizeStreaming()`, `abort()`, `reset()`, and `destroy()`.',
        returns: 'AiSummarizerHandle',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectSummarizer } from '@angular-helpers/ai/tasks';

@Component({
  selector: 'app-article-summary',
  template: \`
    <button (click)="run()" [disabled]="summarizer.isGenerating()">Summarize</button>
    @if (summarizer.text()) {
      <p>{{ summarizer.text() }}</p>
    }
  \`,
})
export class ArticleSummaryComponent {
  readonly summarizer = injectSummarizer({
    type: 'key-points',
    length: 'short',
    fallback: 'prompt',
  });

  async run(): Promise<void> {
    await this.summarizer.summarizeStreaming('Long knowledge base article content...');
  }
}`,
    browserSupport: 'Chrome 138+ (window.Summarizer) or any browser via opt-in fallback',
    requiresSecureContext: true,
    notes: [
      'Sessions are never auto-created in the constructor or an `effect()` so Chrome user-gesture gates are respected.',
      'Automatically aborts in-flight work and destroys the native session on `DestroyRef.onDestroy()`.',
    ],
  },
  {
    id: 'inject-translator',
    name: 'injectTranslator',
    symbolKind: 'function',
    apiName: 'window.Translator',
    description:
      'Signal-first, SSR-safe handle for the W3C Translator API (`window.Translator`) with custom DI adapter (`AI_TRANSLATOR_ADAPTER`) and opt-in `AiProvider` prompt fallback.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/tasks',
    releaseChannel: 'next',
    category: 'ai-tasks',
    ssrSupport: 'ssr-noop',
    related: [
      'with-task-prompt-fallback',
      'provide-ai',
      'inject-language-detector',
      'inject-summarizer',
    ],
    methods: [
      {
        name: 'injectTranslator',
        signature: 'injectTranslator(options: AiTranslatorOptions): AiTranslatorHandle',
        description:
          'Returns a reactive handle exposing `availability`, `providerKind`, `downloadProgress`, `isGenerating`, `text`, and `error` signals plus `prepare()`, `translate()`, `translateStreaming()`, `abort()`, `reset()`, and `destroy()`.',
        returns: 'AiTranslatorHandle',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectTranslator } from '@angular-helpers/ai/tasks';

@Component({
  selector: 'app-message-translator',
  template: \`
    <button (click)="translate()" [disabled]="translator.isGenerating()">Translate</button>
    @if (translator.text()) {
      <p>{{ translator.text() }}</p>
    }
  \`,
})
export class MessageTranslatorComponent {
  readonly translator = injectTranslator({
    sourceLanguage: 'en',
    targetLanguage: 'es',
    fallback: 'prompt',
  });

  async translate(): Promise<void> {
    await this.translator.translate('Hello, how can we help you today?');
  }
}`,
    browserSupport: 'Chrome 138+ (window.Translator) or any browser via opt-in fallback',
    requiresSecureContext: true,
    notes: [
      'Supports both `translate()` and `translateStreaming()` with automatic single-chunk fallback when streaming is unavailable.',
      'Returns `"unavailable"` on SSR without touching `window`.',
    ],
  },
  {
    id: 'inject-language-detector',
    name: 'injectLanguageDetector',
    symbolKind: 'function',
    apiName: 'window.LanguageDetector',
    description:
      'Signal-first, SSR-safe handle for the W3C LanguageDetector API (`window.LanguageDetector`) with custom DI adapter (`AI_LANGUAGE_DETECTOR_ADAPTER`) and opt-in structured-prompt fallback.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/tasks',
    releaseChannel: 'next',
    category: 'ai-tasks',
    ssrSupport: 'ssr-noop',
    related: ['with-task-prompt-fallback', 'provide-ai', 'inject-translator', 'inject-summarizer'],
    methods: [
      {
        name: 'injectLanguageDetector',
        signature:
          'injectLanguageDetector(options?: AiLanguageDetectorOptions): AiLanguageDetectorHandle',
        description:
          'Returns a reactive handle exposing `availability`, `providerKind`, `downloadProgress`, `isGenerating`, `results`, `topLanguage`, and `error` signals plus `prepare()`, `detect()`, `abort()`, `reset()`, and `destroy()`.',
        returns: 'AiLanguageDetectorHandle',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectLanguageDetector } from '@angular-helpers/ai/tasks';

@Component({
  selector: 'app-language-detector',
  template: \`
    <button (click)="check()" [disabled]="detector.isGenerating()">Detect</button>
    @if (detector.topLanguage(); as top) {
      <p>{{ top.detectedLanguage }} ({{ top.confidence }})</p>
    }
  \`,
})
export class LanguageDetectorComponent {
  readonly detector = injectLanguageDetector({ fallback: 'prompt' });

  async check(): Promise<void> {
    await this.detector.detect('Bonjour tout le monde');
  }
}`,
    browserSupport: 'Chrome 138+ (window.LanguageDetector) or any browser via opt-in fallback',
    requiresSecureContext: true,
    notes: [
      'When prompt fallback is enabled, uses `promptStructured()` to return BCP-47 language candidates sorted descending by confidence.',
      'Automatically cleans up on `DestroyRef.onDestroy()`.',
    ],
  },
  {
    id: 'inject-writer',
    name: 'injectWriter',
    symbolKind: 'function',
    apiName: 'window.Writer',
    description:
      'Signal-first, SSR-safe handle for the W3C Writer API (`window.Writer`) with custom DI adapter (`AI_WRITER_ADAPTER`) and opt-in `AiProvider` prompt fallback.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/tasks',
    releaseChannel: 'next',
    category: 'ai-tasks',
    ssrSupport: 'ssr-noop',
    related: ['with-task-prompt-fallback', 'provide-ai', 'inject-rewriter', 'inject-summarizer'],
    methods: [
      {
        name: 'injectWriter',
        signature: 'injectWriter(options?: AiWriterOptions): AiWriterHandle',
        description:
          'Returns a reactive handle exposing `availability`, `providerKind`, `downloadProgress`, `isGenerating`, `text`, and `error` signals plus `prepare()`, `write()`, `writeStreaming()`, `abort()`, `reset()`, and `destroy()`.',
        returns: 'AiWriterHandle',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectWriter } from '@angular-helpers/ai/tasks';

@Component({
  selector: 'app-draft-writer',
  template: \`
    <button (click)="draft()" [disabled]="writer.isGenerating()">Draft</button>
    @if (writer.text()) {
      <pre>{{ writer.text() }}</pre>
    }
  \`,
})
export class DraftWriterComponent {
  readonly writer = injectWriter({
    tone: 'formal',
    length: 'short',
    fallback: 'prompt',
  });

  async draft(): Promise<void> {
    await this.writer.writeStreaming('Write a brief release announcement for Angular 22 support.');
  }
}`,
    browserSupport: 'Chrome 138+ (window.Writer) or any browser via opt-in fallback',
    requiresSecureContext: true,
    notes: [
      'Supports optional `sharedContext` at creation time and per-call `{ context }` overrides.',
      'SSR-safe and respects Chrome user-gesture activation.',
    ],
  },
  {
    id: 'inject-rewriter',
    name: 'injectRewriter',
    symbolKind: 'function',
    apiName: 'window.Rewriter',
    description:
      'Signal-first, SSR-safe handle for the W3C Rewriter API (`window.Rewriter`) with custom DI adapter (`AI_REWRITER_ADAPTER`) and opt-in `AiProvider` prompt fallback.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/tasks',
    releaseChannel: 'next',
    category: 'ai-tasks',
    ssrSupport: 'ssr-noop',
    related: ['with-task-prompt-fallback', 'provide-ai', 'inject-writer', 'inject-summarizer'],
    methods: [
      {
        name: 'injectRewriter',
        signature: 'injectRewriter(options?: AiRewriterOptions): AiRewriterHandle',
        description:
          'Returns a reactive handle exposing `availability`, `providerKind`, `downloadProgress`, `isGenerating`, `text`, and `error` signals plus `prepare()`, `rewrite()`, `rewriteStreaming()`, `abort()`, `reset()`, and `destroy()`.',
        returns: 'AiRewriterHandle',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectRewriter } from '@angular-helpers/ai/tasks';

@Component({
  selector: 'app-tone-rewriter',
  template: \`
    <button (click)="polish()" [disabled]="rewriter.isGenerating()">Rewrite</button>
    @if (rewriter.text()) {
      <p>{{ rewriter.text() }}</p>
    }
  \`,
})
export class ToneRewriterComponent {
  readonly rewriter = injectRewriter({
    tone: 'more-formal',
    length: 'shorter',
    fallback: 'prompt',
  });

  async polish(): Promise<void> {
    await this.rewriter.rewriteStreaming('hey can u check this pr real quick?');
  }
}`,
    browserSupport: 'Chrome 138+ (window.Rewriter) or any browser via opt-in fallback',
    requiresSecureContext: true,
    notes: [
      'Supports `tone`, `format`, `length`, and `sharedContext` options plus per-call `{ context }`.',
      'SSR-safe and cleans up sessions automatically via `DestroyRef`.',
    ],
  },
  {
    id: 'provide-ai-tools',
    name: 'provideAiTools',
    symbolKind: 'function',
    apiName: 'WebMCP / provideExperimentalWebMcpTools',
    description:
      'Provides a list of AI tools tied to the lifecycle of the associated `Injector`, registering them in `AiToolRegistry` and exposing them via Angular 22 `provideExperimentalWebMcpTools()`.',
    scope: 'provided',
    importPath: '@angular-helpers/ai/webmcp',
    category: 'webmcp',
    ssrSupport: 'ssr-noop',
    related: [
      'define-ai-tool',
      'ai-tool-registry',
      'with-web-mcp-bridge',
      'register-ai-tool',
      'inject-web-mcp-support',
    ],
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
    symbolKind: 'function',
    apiName: 'WebMCP / declareExperimentalWebMcpTool',
    description:
      'Enables bridging registered `AiToolRegistry` tools to Angular 22 experimental WebMCP runtime (`declareExperimentalWebMcpTool`) on browser platforms.',
    scope: 'provided',
    importPath: '@angular-helpers/ai/webmcp',
    category: 'webmcp',
    ssrSupport: 'ssr-noop',
    related: [
      'provide-ai',
      'with-tool-registry',
      'provide-ai-tools',
      'register-ai-tool',
      'inject-web-mcp-support',
    ],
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
    guides: [
      {
        title: 'Angular 22 WebMCP Tool & Signal Exposure',
        description:
          'Bridge `AiToolRegistry` to Angular 22 WebMCP in `app.config.ts` with `withWebMcpBridge()`, then register component-scoped actions and readonly signal snapshots that automatically clean up on `DestroyRef` and degrade safely during SSR.',
        files: [
          {
            name: 'app.config.ts',
            language: 'ts',
            content: `import type { ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withToolRegistry } from '@angular-helpers/ai';
import { withWebMcpBridge } from '@angular-helpers/ai/webmcp';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(withBuiltInPrompt(), withToolRegistry(), withWebMcpBridge()),
  ],
};`,
          },
          {
            name: 'catalog-agent.component.ts',
            language: 'ts',
            content: `import { Component, signal } from '@angular/core';
import {
  exposeSignalAsTool,
  injectWebMcpSupport,
  registerAiTool,
} from '@angular-helpers/ai/webmcp';

@Component({
  selector: 'app-catalog-agent',
  templateUrl: './catalog-agent.component.html',
})
export class CatalogAgentComponent {
  readonly category = signal('all');
  readonly maxPrice = signal(250);
  readonly webmcp = injectWebMcpSupport();

  constructor() {
    exposeSignalAsTool({
      name: 'get_catalog_filters',
      description: 'Returns the currently active catalog category filter',
      source: this.category,
    });

    registerAiTool({
      name: 'set_catalog_filters',
      description: 'Updates the active catalog category and optional maximum price',
      inputSchema: {
        type: 'object',
        properties: {
          category: { type: 'string' },
          maxPrice: { type: 'number' },
        },
        required: ['category'],
      } as const,
      execute: ({ category, maxPrice }) => {
        this.category.set(category);
        if (typeof maxPrice === 'number') {
          this.maxPrice.set(maxPrice);
        }
        return { category: this.category(), maxPrice: this.maxPrice() };
      },
    });
  }
}`,
          },
          {
            name: 'catalog-agent.component.html',
            language: 'html',
            content: `<section aria-label="WebMCP Catalog Agent">
  <p>
    WebMCP runtime:
    <strong>{{ webmcp.isSupported() ? 'Supported' : 'Unavailable (SSR / fallback)' }}</strong>
  </p>
  <p>Active category: <strong>{{ category() }}</strong> · Max price: {{ maxPrice() }}</p>

  <h3>Registered tools</h3>
  <ul>
    @for (toolName of webmcp.registeredTools(); track toolName) {
      <li><code>{{ toolName }}</code></li>
    }
  </ul>
</section>`,
          },
        ],
      },
    ],
  },
  {
    id: 'register-ai-tool',
    name: 'registerAiTool',
    symbolKind: 'function',
    apiName: 'WebMCP / declareExperimentalWebMcpTool',
    description:
      'Registers an AI tool scoped to the current injection context, auto-unregistering on `DestroyRef.onDestroy()` and declaring it with Angular 22 WebMCP when available.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/webmcp',
    category: 'webmcp',
    ssrSupport: 'ssr-noop',
    related: [
      'define-ai-tool',
      'ai-tool-registry',
      'provide-ai-tools',
      'expose-signal-as-tool',
      'inject-web-mcp-support',
    ],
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
    symbolKind: 'function',
    apiName: 'WebMCP / Signal Snapshot Tool',
    description:
      'Exposes a readonly Angular `Signal<T>` as a zero-input snapshot AI tool scoped to the current injection context for inbound prompts and external WebMCP agents.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/webmcp',
    category: 'webmcp',
    ssrSupport: 'ssr-noop',
    related: ['register-ai-tool', 'provide-ai-tools', 'ai-tool-registry', 'inject-web-mcp-support'],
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
    symbolKind: 'function',
    apiName: 'WebMCP / navigator.modelContext',
    description:
      'SSR-safe runtime capability probe for browser WebMCP support and a reactive signal listing all currently registered tool names.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/webmcp',
    category: 'webmcp',
    ssrSupport: 'ssr-safe',
    related: [
      'with-web-mcp-bridge',
      'provide-ai-tools',
      'register-ai-tool',
      'expose-signal-as-tool',
    ],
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
  {
    id: 'create-ai-provider',
    name: 'createAiProvider',
    symbolKind: 'function',
    apiName: 'AI Providers / Abstract Factory',
    description:
      'Abstract Factory that turns any `AiWireDriver<TConfig>` (built-in or custom via `defineAiProviderDriver()`) into a full `@angular-helpers/ai` `AiProvider` with multi-turn history, streaming, abort rollback, partial JSON parsing, token usage tracking, and SSR safety.',
    scope: 'provided',
    importPath: '@angular-helpers/ai/providers',
    releaseChannel: 'next',
    category: 'ai-providers',
    ssrSupport: 'ssr-safe',
    related: ['builtin-ai-providers', 'with-fallback-provider'],
    methods: [
      {
        name: 'createAiProvider',
        signature:
          'createAiProvider<TConfig extends AiBaseHttpProviderConfig>(driver: AiWireDriver<TConfig>, config: TConfig): AiProvider',
        description:
          'Instantiates an `AiProvider` backed by the given `AiWireDriver` protocol adapter and typed configuration.',
        returns: 'AiProvider',
      },
      {
        name: 'defineAiProviderDriver',
        signature:
          'defineAiProviderDriver<TConfig>(driver: AiWireDriver<TConfig>): AiWireDriver<TConfig>',
        description:
          'Identity helper providing strict generic inference when authoring custom wire protocol drivers.',
        returns: 'AiWireDriver<TConfig>',
      },
      {
        name: 'AiProviderHttpError',
        signature:
          'new AiProviderHttpError(status: number, statusText: string, body: string, message?: string, options?: AiProviderHttpErrorOptions)',
        description:
          'Typed HTTP error thrown when a provider endpoint returns a non-2xx response, exposing normalized response `headers`, parsed `retryAfterMs`, and `isRetryable`.',
        returns: 'AiProviderHttpError',
      },
      {
        name: 'AiProviderTimeoutError',
        signature:
          'new AiProviderTimeoutError(kind: AiProviderTimeoutKind, timeoutMs: number, message?: string)',
        description:
          'Typed timeout error thrown when a provider request or stream exceeds its configured `totalMs`, `firstChunkMs`, or `chunkMs` timeout budget.',
        returns: 'AiProviderTimeoutError',
      },
      {
        name: 'AiProviderUnsupportedModalityError',
        signature:
          'new AiProviderUnsupportedModalityError(driverId: string, modality: AiModalityType, message?: string)',
        description:
          'Typed error thrown before sending HTTP traffic when a wire driver or runtime environment (e.g. SSR) does not support a requested input modality such as `audio` or browser-only DOM media handles.',
        returns: 'AiProviderUnsupportedModalityError',
      },
      {
        name: 'encodeImagePart',
        signature:
          'encodeImagePart(part: AiPromptImagePart, driverId?: string): Promise<AiEncodedMedia>',
        description:
          'Encodes an `AiPromptImagePart` (`Blob`, `BufferSource`, or browser `ImageBitmapSource`) into a `{ mimeType, base64 }` payload with SSR-safe guards.',
        returns: 'Promise<AiEncodedMedia>',
      },
      {
        name: 'encodeAudioPart',
        signature:
          'encodeAudioPart(part: AiPromptAudioPart, driverId?: string): Promise<AiEncodedMedia>',
        description:
          'Encodes an `AiPromptAudioPart` (`Blob`, `AudioBuffer`, or `BufferSource`) into a `{ mimeType, base64 }` payload, using a dependency-free 16-bit PCM WAV encoder for `AudioBuffer`.',
        returns: 'Promise<AiEncodedMedia>',
      },
      {
        name: 'encodeMediaPart',
        signature:
          'encodeMediaPart(part: AiPromptImagePart | AiPromptAudioPart, driverId?: string): Promise<AiEncodedMedia>',
        description:
          'Dispatches multimodal image or audio content parts to `encodeImagePart()` or `encodeAudioPart()`.',
        returns: 'Promise<AiEncodedMedia>',
      },
      {
        name: 'resolveAiSampling',
        signature:
          'resolveAiSampling(samplingMode: AiSamplingMode | undefined): AiResolvedSampling | undefined',
        description:
          'Maps all seven W3C `AiSamplingPreset` values, `default`, `greedy`, and `AiLegacySamplingConfig` into normalized `{ temperature, topP, topK }` parameters aligned with `BuiltInPromptAdapter`.',
        returns: 'AiResolvedSampling | undefined',
      },
      {
        name: 'createAiSessionHistory',
        signature:
          'createAiSessionHistory(systemPrompt?: string, initialPrompts?: readonly AiPromptMessage[]): AiSessionHistory',
        description: 'Creates a per-session multi-turn conversation history helper.',
        returns: 'AiSessionHistory',
      },
      {
        name: 'parseWireStream',
        signature:
          'parseWireStream(response: Response, format: AiStreamFormat, signal?: AbortSignal, options?: ParseWireStreamOptions): AsyncIterable<string | Record<string, unknown>>',
        description:
          'Parses SSE, NDJSON, JSON, or text response streams into normalized frames with optional first-chunk and inter-chunk timeout watchdogs.',
        returns: 'AsyncIterable<string | Record<string, unknown>>',
      },
    ],
    example: `import { createAiProvider, defineAiProviderDriver } from '@angular-helpers/ai/providers';

const myDriver = defineAiProviderDriver<{ baseUrl: string; model: string }>({
  id: 'my-llm',
  streamFormat: 'ndjson',
  buildRequest: ({ config, messages, stream }) => ({
    url: \`\${config.baseUrl}/chat\`,
    body: { model: config.model, messages, stream },
  }),
  parseFrame: (frame) =>
    typeof frame === 'object' && typeof frame['text'] === 'string'
      ? { text: frame['text'] }
      : null,
});

export const myProvider = createAiProvider(myDriver, {
  baseUrl: 'https://api.example.com',
  model: 'default',
});`,
    browserSupport: 'All modern browsers + SSR (Node)',
    requiresSecureContext: false,
    notes: [
      'Zero third-party SDK dependencies; tree-shakable secondary entry point (`@angular-helpers/ai/providers`).',
      'For production browser apps, avoid embedding cloud API keys in client bundles — route requests through a BFF using `baseUrl` + `getAuthHeaders` or `createHttpProxyProvider()`.',
    ],
  },
  {
    id: 'builtin-ai-providers',
    name: 'Built-in HTTP & Local Providers',
    symbolKind: 'utility',
    apiName: 'AI Providers / Drivers',
    description:
      'Ready-to-use provider factories built on `createAiProvider()`: `createOpenAiCompatibleProvider`, `createGeminiProvider`, `createAnthropicProvider`, `createOllamaProvider`, and `createHttpProxyProvider` (plus their exported `*WireDriver` objects, `AiProviderHttpError`, `createAiSessionHistory`, and `parseWireStream`).',
    scope: 'provided',
    importPath: '@angular-helpers/ai/providers',
    releaseChannel: 'next',
    category: 'ai-providers',
    ssrSupport: 'ssr-safe',
    related: ['create-ai-provider', 'with-fallback-provider'],
    methods: [
      {
        name: 'createOpenAiCompatibleProvider',
        signature:
          'createOpenAiCompatibleProvider(config: OpenAiCompatibleProviderConfig): AiProvider',
        description:
          'SSE `/v1/chat/completions` adapter for OpenAI, OpenRouter, Groq, LM Studio, vLLM, Mistral, Azure OpenAI, and Ollama `/v1`.',
        returns: 'AiProvider',
      },
      {
        name: 'createOpenAiResponsesProvider',
        signature:
          'createOpenAiResponsesProvider(config: OpenAiResponsesProviderConfig): AiProvider',
        description:
          'OpenAI Responses API (`/v1/responses`) adapter with `instructions`, `input`, `tools`, `text.format` structured output, `previousResponseId`, `store`, and event-typed SSE streaming.',
        returns: 'AiProvider',
      },
      {
        name: 'createGeminiProvider',
        signature: 'createGeminiProvider(config: GeminiProviderConfig): AiProvider',
        description:
          'Google Gemini native REST adapter (`:streamGenerateContent?alt=sse`) with `systemInstruction`, `responseSchema`, and `usageMetadata.totalTokenCount`.',
        returns: 'AiProvider',
      },
      {
        name: 'createAnthropicProvider',
        signature: 'createAnthropicProvider(config: AnthropicProviderConfig): AiProvider',
        description:
          'Anthropic Messages native SSE adapter (`/v1/messages`) with `anthropic-version`, top-level `system`, and token usage.',
        returns: 'AiProvider',
      },
      {
        name: 'createOllamaProvider',
        signature: 'createOllamaProvider(config: OllamaProviderConfig): AiProvider',
        description:
          'Local Ollama native NDJSON adapter (`/api/chat`) with `numCtx`, token metrics, and optional `/api/tags` availability probing.',
        returns: 'AiProvider',
      },
      {
        name: 'createHttpProxyProvider',
        signature: 'createHttpProxyProvider(config: HttpProxyProviderConfig): AiProvider',
        description:
          'Generic backend-for-frontend (BFF) proxy adapter supporting `sse`, `sse-events`, `ndjson`, `json`, `text`, and `vercel-data` streams plus custom `mapRequest` / `extractText`.',
        returns: 'AiProvider',
      },
      {
        name: 'createVercelAiProvider',
        signature: 'createVercelAiProvider(config: VercelAiProviderConfig): AiProvider',
        description:
          'Vercel AI SDK BFF adapter supporting v5 UI Message Stream (SSE) and v4 Data Stream (line-prefixed) with explicit protocol selection or response-header negotiation.',
        returns: 'AiProvider',
      },
      {
        name: 'createAdkProxyProvider',
        signature: 'createAdkProxyProvider(config: AdkProxyProviderConfig): AdkProxyProviderHandle',
        description:
          'Client-safe BFF proxy adapter for `@angular-helpers/ai/adk` SSR endpoints with automatic `sessionId` management, `resetSession()`, and `stateless` mode.',
        returns: 'AdkProxyProviderHandle',
      },
      {
        name: 'openAiWireDriver',
        signature: 'openAiWireDriver: AiWireDriver<OpenAiCompatibleProviderConfig>',
        description: 'OpenAI-compatible `/v1/chat/completions` SSE wire driver.',
        returns: 'AiWireDriver<OpenAiCompatibleProviderConfig>',
      },
      {
        name: 'openAiResponsesWireDriver',
        signature: 'openAiResponsesWireDriver: AiWireDriver<OpenAiResponsesProviderConfig>',
        description: 'OpenAI Responses API (`/v1/responses`) event-typed SSE wire driver.',
        returns: 'AiWireDriver<OpenAiResponsesProviderConfig>',
      },
      {
        name: 'geminiWireDriver',
        signature: 'geminiWireDriver: AiWireDriver<GeminiProviderConfig>',
        description: 'Google Gemini native `:streamGenerateContent?alt=sse` wire driver.',
        returns: 'AiWireDriver<GeminiProviderConfig>',
      },
      {
        name: 'anthropicWireDriver',
        signature: 'anthropicWireDriver: AiWireDriver<AnthropicProviderConfig>',
        description: 'Anthropic Messages `/v1/messages` SSE wire driver.',
        returns: 'AiWireDriver<AnthropicProviderConfig>',
      },
      {
        name: 'ollamaWireDriver',
        signature: 'ollamaWireDriver: AiWireDriver<OllamaProviderConfig>',
        description: 'Ollama native `/api/chat` NDJSON wire driver with `/api/tags` probing.',
        returns: 'AiWireDriver<OllamaProviderConfig>',
      },
      {
        name: 'httpProxyWireDriver',
        signature: 'httpProxyWireDriver: AiWireDriver<HttpProxyProviderConfig>',
        description: 'Generic HTTP proxy wire driver supporting custom request/response mapping.',
        returns: 'AiWireDriver<HttpProxyProviderConfig>',
      },
      {
        name: 'vercelAiWireDriver',
        signature: 'vercelAiWireDriver: AiWireDriver<VercelAiProviderConfig>',
        description:
          'Vercel AI SDK BFF wire driver supporting v5 UI Message Stream and v4 Data Stream protocols.',
        returns: 'AiWireDriver<VercelAiProviderConfig>',
      },
    ],
    example: `import { provideAi, withBuiltInPrompt, withProvider } from '@angular-helpers/ai';
import {
  createGeminiProvider,
  createHttpProxyProvider,
  createOllamaProvider,
  createOpenAiCompatibleProvider,
  createAnthropicProvider,
} from '@angular-helpers/ai/providers';

export const aiProviders = provideAi(
  withBuiltInPrompt(),
  withProvider('ollama', () =>
    createOllamaProvider({ model: 'llama3.2', numCtx: 8192, probeAvailability: true }),
  ),
  withProvider('openai', () =>
    createOpenAiCompatibleProvider({ baseUrl: '/api/openai/v1', model: 'gpt-4.1-mini' }),
  ),
  withProvider('gemini', () =>
    createGeminiProvider({ baseUrl: '/api/gemini/v1beta', model: 'gemini-2.5-flash' }),
  ),
  withProvider('anthropic', () =>
    createAnthropicProvider({ baseUrl: '/api/anthropic/v1', model: 'claude-sonnet-4-20250514' }),
  ),
  withProvider('proxy', () => createHttpProxyProvider({ url: '/api/ai/chat' })),
);`,
    browserSupport: 'All modern browsers + SSR (Node)',
    requiresSecureContext: false,
    notes: [
      'Local endpoints like Ollama (`http://localhost:11434`) require no API key (configure CORS on the local server).',
      'Never embed secret cloud API keys in public Angular client bundles; proxy cloud providers through your backend.',
    ],
    guides: [
      {
        title: 'Streaming BFF Proxy for Cloud Providers (No Client API Keys)',
        description:
          'Route OpenAI, Gemini, or Anthropic traffic through your backend using `baseUrl` + `getAuthHeaders` or `createHttpProxyProvider()`. The browser sends only a short-lived session token while the server attaches the cloud API key and streams SSE chunks back.',
        files: [
          {
            name: 'auth-token.service.ts',
            language: 'ts',
            content: `import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class AuthTokenService {
  private readonly sessionToken = signal<string | null>(null);

  async getHeaders(): Promise<Record<string, string>> {
    const token = this.sessionToken();
    return token ? { Authorization: \`Bearer \${token}\` } : {};
  }
}`,
          },
          {
            name: 'app.config.ts',
            language: 'ts',
            content: `import { type ApplicationConfig, inject } from '@angular/core';
import {
  provideAi,
  withBuiltInPrompt,
  withProvider,
  withRoutingPolicy,
} from '@angular-helpers/ai';
import {
  createHttpProxyProvider,
  createOpenAiCompatibleProvider,
} from '@angular-helpers/ai/providers';
import { AuthTokenService } from './auth-token.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withProvider('openai', () => {
        const auth = inject(AuthTokenService);
        return createOpenAiCompatibleProvider({
          baseUrl: '/api/openai/v1',
          model: 'gpt-4.1-mini',
          credentials: 'include',
          getAuthHeaders: () => auth.getHeaders(),
        });
      }),
      withProvider('bff', () => {
        const auth = inject(AuthTokenService);
        return createHttpProxyProvider({
          url: '/api/ai/chat',
          streamFormat: 'sse',
          credentials: 'include',
          getAuthHeaders: () => auth.getHeaders(),
        });
      }),
      withRoutingPolicy(['openai', 'bff']),
    ),
  ],
};`,
          },
          {
            name: 'bff-proxy.handler.ts',
            language: 'ts',
            content: `interface BffEnv {
  readonly OPENAI_API_KEY: string;
}

/**
 * Server-side proxy for \`POST /api/openai/v1/chat/completions\`.
 * Verifies the user session and injects the secret cloud API key on the server.
 */
export async function handleOpenAiBffProxy(request: Request, env: BffEnv): Promise<Response> {
  if (!request.headers.get('authorization')) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const upstream = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: \`Bearer \${env.OPENAI_API_KEY}\`,
      'Content-Type': 'application/json',
    },
    body: await request.text(),
    signal: request.signal,
  });

  if (!upstream.ok || !upstream.body) {
    return new Response(JSON.stringify({ error: 'Upstream provider error' }), {
      status: upstream.status || 502,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      'Content-Type': upstream.headers.get('content-type') ?? 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
    },
  });
}`,
          },
          {
            name: 'proxied-chat.component.ts',
            language: 'ts',
            content: `import { Component, signal } from '@angular/core';
import { injectChat } from '@angular-helpers/ai';

@Component({
  selector: 'app-proxied-chat',
  templateUrl: './proxied-chat.component.html',
})
export class ProxiedChatComponent {
  readonly draft = signal('');
  readonly chat = injectChat({
    systemPrompt: 'Answer Angular architecture questions concisely.',
  });

  onDraftInput(event: Event): void {
    this.draft.set((event.target as HTMLInputElement).value);
  }

  async send(): Promise<void> {
    const text = this.draft().trim();
    if (!text) return;
    this.draft.set('');
    await this.chat.sendMessage(text);
  }
}`,
          },
          {
            name: 'proxied-chat.component.html',
            language: 'html',
            content: `<section aria-label="Proxied Cloud AI Chat">
  <p>Active provider: <strong>{{ chat.providerKind() }}</strong></p>

  <div>
    @for (msg of chat.messages(); track msg.id) {
      <p><strong>{{ msg.role }}:</strong> {{ msg.content }}</p>
    }
  </div>

  <label for="chat-draft">Message</label>
  <input
    id="chat-draft"
    type="text"
    [value]="draft()"
    (input)="onDraftInput($event)"
  />

  <button type="button" (click)="send()" [disabled]="chat.status() !== 'ready'">Send</button>
  @if (chat.status() === 'streaming' || chat.status() === 'submitted') {
    <button type="button" (click)="chat.stop()">Stop</button>
  }
</section>`,
          },
        ],
      },
    ],
  },
  {
    id: 'adk-ssr',
    name: 'Google ADK SSR Integration',
    symbolKind: 'utility',
    apiName: '@angular-helpers/ai/adk',
    description:
      'Server-only secondary entry point (`@angular-helpers/ai/adk`) that bridges Google ADK (`@google/adk`) `Runner` instances to Angular SSR via Web Fetch (`createAdkWebHandler`) and Express (`createAdkExpressHandler`) SSE handlers, adapts `AiToolDescriptor` tools (`toAdkFunctionTool`), and adds multi-model `BaseLlm` support for Anthropic, OpenAI / OpenAI-compatible endpoints (LM Studio, vLLM, Groq, Together), and local Ollama via `AdkWireDriverLlm` and `LLMRegistry` helpers.',
    scope: 'helper',
    importPath: '@angular-helpers/ai/adk',
    releaseChannel: 'next',
    category: 'ai-providers',
    ssrSupport: 'ssr-safe',
    related: ['builtin-ai-providers', 'create-ai-provider', 'inject-chat', 'define-ai-tool'],
    methods: [
      {
        name: 'createAdkWebHandler',
        signature: 'createAdkWebHandler(config: AdkHandlerConfig): AdkWebHandler',
        description:
          'Creates a Web Fetch `(req: Request) => Promise<Response>` handler backed by `runner.runAsync` (stateful) or `runner.runEphemeral` (stateless) with SSE streaming and `AbortSignal` cancellation.',
        returns: 'AdkWebHandler',
      },
      {
        name: 'createAdkExpressHandler',
        signature: 'createAdkExpressHandler(config: AdkHandlerConfig): RequestHandler',
        description:
          'Thin Express `RequestHandler` adapter over `createAdkWebHandler()` that flushes SSE headers immediately and aborts the ADK runner on client disconnect.',
        returns: 'RequestHandler',
      },
      {
        name: 'toAdkFunctionTool',
        signature:
          'toAdkFunctionTool<TInput, TOutput>(descriptor: AiToolDescriptor<TInput, TOutput>): FunctionTool<AdkToolParametersSchema>',
        description:
          'Adapts an `@angular-helpers/ai` `AiToolDescriptor` (JSON Schema or Standard Schema v1) into a Google ADK `FunctionTool` with runtime argument validation.',
        returns: 'FunctionTool<AdkToolParametersSchema>',
      },
      {
        name: 'AdkWireDriverLlm',
        signature:
          'new AdkWireDriverLlm<TConfig>(params: AdkWireDriverLlmParams<TConfig>): BaseLlm',
        description:
          'Google ADK `BaseLlm` subclass adapting any `@angular-helpers/ai/providers` `AiWireDriver` to `generateContentAsync(llmRequest, stream, abortSignal)` with tool calling, streaming/non-streaming translation, usage metadata, and `AbortSignal` cancellation.',
        returns: 'AdkWireDriverLlm<TConfig>',
      },
      {
        name: 'createAdkAnthropicModel',
        signature:
          'createAdkAnthropicModel(config: AdkAnthropicModelConfig): AdkWireDriverLlm<AnthropicProviderConfig>',
        description:
          'Creates a Google ADK `BaseLlm` backed by Anthropic Messages API (`/v1/messages`) via `anthropicWireDriver`.',
        returns: 'AdkWireDriverLlm<AnthropicProviderConfig>',
      },
      {
        name: 'createAdkOpenAiModel',
        signature:
          'createAdkOpenAiModel(config: AdkOpenAiModelConfig): AdkWireDriverLlm<OpenAiCompatibleProviderConfig>',
        description:
          'Creates a Google ADK `BaseLlm` backed by OpenAI or any OpenAI-compatible endpoint (LM Studio, vLLM, Groq, Together, OpenRouter) via `openAiWireDriver`.',
        returns: 'AdkWireDriverLlm<OpenAiCompatibleProviderConfig>',
      },
      {
        name: 'createAdkOllamaModel',
        signature:
          'createAdkOllamaModel(config: AdkOllamaModelConfig): AdkWireDriverLlm<OllamaProviderConfig>',
        description:
          'Creates a Google ADK `BaseLlm` backed by a local Ollama instance (`http://localhost:11434/api/chat` NDJSON, no API key required) via `ollamaWireDriver`.',
        returns: 'AdkWireDriverLlm<OllamaProviderConfig>',
      },
      {
        name: 'createAdkWireModel',
        signature:
          'createAdkWireModel<TConfig>(driver: AiWireDriver<TConfig>, config: TConfig & { model: string }): AdkWireDriverLlm<TConfig>',
        description: 'Creates a Google ADK `BaseLlm` backed by any custom `AiWireDriver`.',
        returns: 'AdkWireDriverLlm<TConfig>',
      },
      {
        name: 'registerAdkAnthropicModels',
        signature:
          'registerAdkAnthropicModels(options?: RegisterAdkAnthropicModelsOptions): BaseLlmType',
        description:
          'Registers Anthropic Claude model patterns (`claude-*`, `anthropic/*`) with `@google/adk` `LLMRegistry`.',
        returns: 'BaseLlmType',
      },
      {
        name: 'registerAdkOpenAiModels',
        signature: 'registerAdkOpenAiModels(options?: RegisterAdkOpenAiModelsOptions): BaseLlmType',
        description:
          'Registers OpenAI / OpenAI-compatible model patterns (`openai/*`, `gpt-*`, `o1*`, `o3*`, `o4*`, `chatgpt-*`) with `@google/adk` `LLMRegistry`.',
        returns: 'BaseLlmType',
      },
      {
        name: 'registerAdkOllamaModels',
        signature: 'registerAdkOllamaModels(options?: RegisterAdkOllamaModelsOptions): BaseLlmType',
        description:
          'Registers local Ollama model patterns (`ollama/*`) with `@google/adk` `LLMRegistry`.',
        returns: 'BaseLlmType',
      },
      {
        name: 'registerAdkWireModel',
        signature:
          'registerAdkWireModel<TConfig>(options: RegisterAdkWireModelOptions<TConfig>): BaseLlmType',
        description:
          'Registers any `AiWireDriver` with custom regex patterns and optional prefix stripping in `@google/adk` `LLMRegistry`.',
        returns: 'BaseLlmType',
      },
    ],
    example: `import type { ApplicationConfig } from '@angular/core';
import { InMemoryRunner, LlmAgent } from '@google/adk';
import { defineAiTool, provideAi, withBuiltInPrompt, withProvider } from '@angular-helpers/ai';
import {
  createAdkAnthropicModel,
  createAdkExpressHandler,
  createAdkOllamaModel,
  createAdkOpenAiModel,
  createAdkWebHandler,
  registerAdkAnthropicModels,
  registerAdkOllamaModels,
  registerAdkOpenAiModels,
  toAdkFunctionTool,
} from '@angular-helpers/ai/adk';
import { createAdkProxyProvider } from '@angular-helpers/ai/providers';

declare const ANTHROPIC_API_KEY: string;
declare const OPENAI_API_KEY: string;
declare const GROQ_API_KEY: string;

// 1. Server (server.ts): mount ADK agent with Anthropic, OpenAI/compatible, or local Ollama
const weatherTool = toAdkFunctionTool(
  defineAiTool({
    name: 'get_weather',
    description: 'Returns the current weather for a city',
    inputSchema: {
      type: 'object',
      properties: { city: { type: 'string' } },
      required: ['city'],
    } as const,
    execute: ({ city }) => ({ city, tempC: 22 }),
  }),
);

// Option A: Pass a BaseLlm instance directly (Anthropic, OpenAI/Groq/LM Studio/vLLM/Together, or Ollama)
export const anthropicModel = createAdkAnthropicModel({
  model: 'claude-sonnet-4-5',
  apiKey: ANTHROPIC_API_KEY,
});

export const groqOrLocalOpenAiModel = createAdkOpenAiModel({
  model: 'llama-3.3-70b-versatile',
  baseUrl: 'https://api.groq.com/openai/v1', // or http://localhost:1234/v1 (LM Studio), vLLM, Together
  apiKey: GROQ_API_KEY,
});

export const ollamaModel = createAdkOllamaModel({
  model: 'llama3.2', // defaults to http://localhost:11434 (no API key required)
});

const runner = new InMemoryRunner({
  appName: 'my-angular-app',
  agent: new LlmAgent({
    name: 'assistant',
    model: anthropicModel,
    instruction: 'You are a concise Angular assistant.',
    tools: [weatherTool],
  }),
});

export const adkRouteHandler = createAdkExpressHandler({
  runner,
  resolveUserId: (req) => req.headers.get('x-user-id') ?? 'anonymous',
  maxLlmCalls: 8,
});

// Option B: Register patterns with LLMRegistry so LlmAgent resolves models by string
registerAdkAnthropicModels({ apiKey: ANTHROPIC_API_KEY });
registerAdkOpenAiModels({ apiKey: OPENAI_API_KEY });
registerAdkOllamaModels({ baseUrl: 'http://localhost:11434' });

export const adkWebHandler = createAdkWebHandler({
  runner: new InMemoryRunner({
    appName: 'my-angular-app',
    agent: new LlmAgent({
      name: 'local_assistant',
      model: 'ollama/llama3.2', // or 'claude-sonnet-4-5' or 'openai/gpt-4o-mini'
      instruction: 'You are a helpful local assistant.',
    }),
  }),
});

// 2. Client (app.config.ts): zero @google/adk imports in browser bundle
export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withProvider('adk', () => createAdkProxyProvider({ url: '/api/ai/adk' })),
    ),
  ],
};`,
    browserSupport:
      'Server: Node.js 20+ / Angular SSR; Client: all modern browsers via createAdkProxyProvider()',
    requiresSecureContext: false,
    notes: [
      'Keep `@angular-helpers/ai/adk` imports strictly in server files (`server.ts`, route handlers) so `@google/adk` never enters browser bundles.',
      'Resolve `userId` and provider credentials (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`) strictly on the server; client-supplied `userId` or `apiKey` fields are ignored.',
      'Use `createAdkOpenAiModel({ model, baseUrl })` to target LM Studio, vLLM, Groq, Together, OpenRouter, or any OpenAI-compatible `/v1/chat/completions` server.',
      'Omit `sessionId` (or set `stateless: true` on `createAdkProxyProvider`) to run single-turn requests via `runner.runEphemeral()`.',
    ],
  },
  {
    id: 'parse-partial-json',
    name: 'parsePartialJson & createPartialJsonStreamParser',
    symbolKind: 'utility',
    apiName: 'Streaming JSON Parser',
    description:
      'Linear-time incremental JSON parser utilities used by `injectStructuredObject()` and `@angular-helpers/ai/providers` to yield immutable partial snapshots during token streaming.',
    scope: 'provided',
    importPath: '@angular-helpers/ai',
    releaseChannel: 'next',
    category: 'prompt-api',
    ssrSupport: 'ssr-safe',
    related: ['inject-structured-object', 'create-ai-provider'],
    methods: [
      {
        name: 'parsePartialJson',
        signature: 'parsePartialJson<T = Record<string, unknown>>(raw: string): T | undefined',
        description: 'Parses a potentially incomplete JSON string into a best-effort value.',
        returns: 'T | undefined',
      },
      {
        name: 'createPartialJsonStreamParser',
        signature:
          'createPartialJsonStreamParser<T = Record<string, unknown>>(): PartialJsonStreamParser<T>',
        description: 'Creates a stateful streaming JSON parser yielding immutable snapshots.',
        returns: 'PartialJsonStreamParser<T>',
      },
    ],
    example: `import { createPartialJsonStreamParser, parsePartialJson } from '@angular-helpers/ai';

export function readPartialSummary(raw: string): { title?: string } | undefined {
  return parsePartialJson<{ title?: string }>(raw);
}

export function createSummaryParser() {
  return createPartialJsonStreamParser<{ title?: string }>();
}`,
    browserSupport: 'All modern browsers + SSR (Node)',
    requiresSecureContext: false,
    notes: ['Exported from `@angular-helpers/ai` with zero runtime dependencies.'],
  },
  {
    id: 'provide-ai-testing',
    name: 'provideAiTesting',
    symbolKind: 'function',
    apiName: 'AI Testing Harness',
    description:
      'Configures Angular `TestBed` with a deterministic testing `AiProvider` and an injectable `AiTestingController` — modeled on `provideHttpClientTesting()` — with zero reliance on `window.LanguageModel` or live network calls.',
    scope: 'provided',
    importPath: '@angular-helpers/ai/testing',
    releaseChannel: 'next',
    category: 'ai-testing',
    ssrSupport: 'ssr-safe',
    related: [
      'ai-testing-controller',
      'ai-test-request',
      'mock-ai-helpers',
      'inject-language-model',
      'inject-chat',
    ],
    methods: [
      {
        name: 'provideAiTesting',
        signature: 'provideAiTesting(config?: AiTestingConfig): EnvironmentProviders',
        description:
          'Registers `AiTestingController` and wires either a single provider (`AI_FALLBACK_PROVIDER` or `AI_BUILT_IN_PROVIDER`) or multiple named `AI_PROVIDERS` with optional `routingPolicy` (`AI_ROUTING_POLICY`). Supports `availability`, `contextUsage`, `contextWindow`, `supportsStructuredStreaming`, and `deferSessionCreation`.',
        returns: 'EnvironmentProviders',
      },
      {
        name: 'provideAiTasksTesting',
        signature: 'provideAiTasksTesting(config?: AiTasksTestingConfig): EnvironmentProviders',
        description:
          'Registers mock task adapters (instances or inline options) for `AI_SUMMARIZER_ADAPTER`, `AI_TRANSLATOR_ADAPTER`, `AI_LANGUAGE_DETECTOR_ADAPTER`, `AI_WRITER_ADAPTER`, and `AI_REWRITER_ADAPTER`, and optionally enables `AI_TASK_PROMPT_FALLBACK`.',
        returns: 'EnvironmentProviders',
      },
    ],
    example: `import { TestBed } from '@angular/core/testing';
import { injectLanguageModel } from '@angular-helpers/ai';
import { AiTestingController, provideAiTesting } from '@angular-helpers/ai/testing';

export async function runPromptTest(): Promise<string> {
  TestBed.configureTestingModule({
    providers: [
      provideAiTesting({
        availability: 'available',
        providerKind: 'fallback',
        contextUsage: 148,
        contextWindow: 4096,
      }),
    ],
  });

  const controller = TestBed.inject(AiTestingController);
  const model = TestBed.runInInjectionContext(() => injectLanguageModel());

  const pending = model.prompt('Summarize Angular signals');
  await Promise.resolve();

  controller.expectOne('Summarize Angular signals').flush('Fine-grained reactivity.');
  const result = await pending;
  controller.verify();
  return result;
}`,
    browserSupport: 'Test environment (Vitest / Jest / Jasmine)',
    requiresSecureContext: false,
    notes: [
      'By default registers `AI_FALLBACK_PROVIDER` with `availability: "available"`; pass `{ providerKind: "built-in" }` to simulate `AI_BUILT_IN_PROVIDER`, or pass `providers` + `routingPolicy` to register multiple named `AI_PROVIDERS` for failover testing.',
      'Set `deferSessionCreation: true` to test model download progress UIs with `controller.emitDownloadProgress(percent, providerId?)`, `controller.flushSession(providerId?)`, and `controller.rejectSession(error, providerId?)`.',
      'Set `supportsStructuredStreaming: false` to verify fallback behavior from `promptStructuredStreaming()` to `promptStructured()`.',
      'Combine `provideAiTesting()` with `provideAiTasksTesting({ promptFallback: true })` to test `@angular-helpers/ai/tasks` prompt fallback deterministically.',
    ],
  },
  {
    id: 'ai-testing-controller',
    name: 'AiTestingController',
    symbolKind: 'service',
    apiName: 'AI Testing Controller',
    description:
      'Deterministic `TestBed` controller for `@angular-helpers/ai`, modeled on Angular `HttpTestingController`. Intercepts pending prompt, streaming, structured, context measurement, and append requests and controls availability, download progress, failover rejection, and context overflow events.',
    scope: 'provided',
    importPath: '@angular-helpers/ai/testing',
    releaseChannel: 'next',
    category: 'ai-testing',
    ssrSupport: 'ssr-safe',
    related: [
      'provide-ai-testing',
      'ai-test-request',
      'mock-ai-helpers',
      'inject-language-model',
      'inject-chat',
    ],
    methods: [
      {
        name: 'expectOne',
        signature: 'expectOne(matcher?: AiTestRequestMatcher, description?: string): AiTestRequest',
        description:
          'Asserts that exactly one open unmatched request matches `matcher` (string, `RegExp`, `{ method, input, schema, providerId }`, or predicate) and returns its `AiTestRequest` handle.',
        returns: 'AiTestRequest',
      },
      {
        name: 'expectNone',
        signature: 'expectNone(matcher?: AiTestRequestMatcher, description?: string): void',
        description:
          'Asserts that zero open unmatched requests match `matcher`, throwing a descriptive error if any are found.',
        returns: 'void',
      },
      {
        name: 'match',
        signature: 'match(matcher?: AiTestRequestMatcher): AiTestRequest[]',
        description:
          'Finds and removes all open unmatched requests matching `matcher` and returns them for inspection or settlement.',
        returns: 'AiTestRequest[]',
      },
      {
        name: 'verify',
        signature: 'verify(): void',
        description:
          'Verifies that no unmatched or unfulfilled AI requests remain open. Call at the end of a test or in `afterEach()`.',
        returns: 'void',
      },
      {
        name: 'setAvailability',
        signature: 'setAvailability(availability: AiAvailability, providerId?: string): void',
        description:
          'Updates the `AiAvailability` status returned by subsequent `provider.availability()` probes (for all providers or a specific `providerId`).',
        returns: 'void',
      },
      {
        name: 'emitDownloadProgress',
        signature: 'emitDownloadProgress(percent: number, providerId?: string): void',
        description:
          'Emits a model download progress percentage (`0`–`100`) to active or pending session listeners (optionally scoped to `providerId`); automatically flushes deferred sessions at `>= 100`.',
        returns: 'void',
      },
      {
        name: 'flushSession',
        signature: 'flushSession(providerId?: string): void',
        description:
          'Resolves pending deferred `createSession()` calls immediately (all providers or a specific `providerId`) when `deferSessionCreation: true` is enabled.',
        returns: 'void',
      },
      {
        name: 'rejectSession',
        signature: 'rejectSession(error: unknown, providerId?: string): void',
        description:
          'Rejects pending deferred `createSession()` calls (all providers or a specific `providerId`) to deterministically trigger `createAiSessionWithFailover()`.',
        returns: 'void',
      },
      {
        name: 'setContextUsage',
        signature: 'setContextUsage(usage: number | undefined, window?: number | undefined): void',
        description:
          'Updates `contextUsage` (and optionally `contextWindow`) on all active and future testing sessions.',
        returns: 'void',
      },
      {
        name: 'triggerContextOverflow',
        signature: 'triggerContextOverflow(): void',
        description:
          'Fires all `onContextOverflow` listeners registered on active testing sessions.',
        returns: 'void',
      },
    ],
    example: `import { TestBed } from '@angular/core/testing';
import { injectLanguageModel } from '@angular-helpers/ai';
import { AiTestingController, provideAiTesting } from '@angular-helpers/ai/testing';

export async function verifyDownloadAndStreaming(): Promise<string> {
  TestBed.configureTestingModule({
    providers: [provideAiTesting({ deferSessionCreation: true })],
  });

  const controller = TestBed.inject(AiTestingController);
  const model = TestBed.runInInjectionContext(() => injectLanguageModel());

  const runPromise = model.promptStreaming('Stream a greeting');
  await Promise.resolve();

  controller.emitDownloadProgress(50);
  controller.emitDownloadProgress(100);
  await Promise.resolve();

  const req = controller.expectOne({ method: 'promptStreaming', input: /greeting/ });
  req.emitChunk('Hello ');
  req.emitChunk('world!');
  req.complete();

  await runPromise;
  controller.verify();
  return model.text();
}`,
    browserSupport: 'Test environment (Vitest / Jest / Jasmine)',
    requiresSecureContext: false,
    notes: [
      'Register via `provideAiTesting(config?)` and inject with `TestBed.inject(AiTestingController)`.',
      'Supports matching by exact prompt string, `RegExp`, `{ method, input, schema, providerId }`, or a custom `(request: AiTestRequest) => boolean` predicate.',
    ],
  },
  {
    id: 'ai-test-request',
    name: 'AiTestRequest',
    symbolKind: 'class',
    apiName: 'AI Test Request Handle',
    description:
      'Pending AI request handle returned by `AiTestingController.expectOne()` and `match()`. Controls response flushing, incremental text and structured partial streaming, stream completion, error injection, and `AbortSignal` cancellation checks.',
    scope: 'helper',
    importPath: '@angular-helpers/ai/testing',
    releaseChannel: 'next',
    category: 'ai-testing',
    ssrSupport: 'ssr-safe',
    related: [
      'ai-testing-controller',
      'provide-ai-testing',
      'mock-ai-helpers',
      'inject-structured-object',
    ],
    methods: [
      {
        name: 'flush',
        signature: 'flush(response?: string | number): void',
        description:
          'Resolves a `prompt()`, `measureContextUsage()`, or `append()` request, or emits a final chunk and completes a `promptStreaming()` request.',
        returns: 'void',
      },
      {
        name: 'emitChunk',
        signature: 'emitChunk(chunk: string): void',
        description:
          'Emits an incremental text chunk for a `promptStreaming()` request without closing the stream.',
        returns: 'void',
      },
      {
        name: 'emitPartial',
        signature: 'emitPartial<T>(partial: DeepPartial<T>): void',
        description:
          'Emits a progressive partial object for a `promptStructuredStreaming()` request without closing the stream.',
        returns: 'void',
      },
      {
        name: 'flushStructured',
        signature: 'flushStructured<T>(value: T): void',
        description:
          'Resolves a `promptStructured()` request with `value`, or emits `value` and completes a `promptStructuredStreaming()` request.',
        returns: 'void',
      },
      {
        name: 'complete',
        signature: 'complete(): void',
        description:
          'Completes a `promptStreaming()`, `promptStructuredStreaming()`, or `append()` request cleanly.',
        returns: 'void',
      },
      {
        name: 'error',
        signature: 'error(err: unknown): void',
        description:
          'Fails the request with `err`, rejecting the promise or throwing inside the active async iterator.',
        returns: 'void',
      },
    ],
    example: `import { TestBed } from '@angular/core/testing';
import { injectStructuredObject } from '@angular-helpers/ai';
import { AiTestingController, provideAiTesting } from '@angular-helpers/ai/testing';

const summarySchema = {
  type: 'object',
  properties: { title: { type: 'string' }, score: { type: 'number' } },
  required: ['title', 'score'],
} as const;

export async function testStructuredStreaming() {
  TestBed.configureTestingModule({
    providers: [provideAiTesting()],
  });

  const controller = TestBed.inject(AiTestingController);
  const handle = TestBed.runInInjectionContext(() =>
    injectStructuredObject({ schema: summarySchema }),
  );

  const pending = handle.submit('Rate this release');
  await Promise.resolve();

  const req = controller.expectOne({ method: 'promptStructuredStreaming' });
  req.emitPartial<{ title: string; score: number }>({ title: 'v22' });
  req.flushStructured({ title: 'v22', score: 10 });

  await pending;
  controller.verify();
  return handle.object();
}`,
    browserSupport: 'Test environment (Vitest / Jest / Jasmine)',
    requiresSecureContext: false,
    notes: [
      'Exposes readonly properties `method`, `input`, `promptText`, `schema`, `providerId`, `signal`, `aborted`, and `settled` for assertions.',
      'When the caller invokes `handle.abort()`, `req.aborted` flips to `true` and the request settles automatically.',
    ],
  },
  {
    id: 'mock-ai-helpers',
    name: 'createMockAiProvider & createMockAiSession',
    symbolKind: 'utility',
    apiName: 'Mock AI Helpers',
    description:
      'Test-runner-agnostic factories (`createMockAiProvider`, `createMockAiSession`, and the five `@angular-helpers/ai/tasks` adapter mocks: `createMockSummarizerAdapter`, `createMockTranslatorAdapter`, `createMockLanguageDetectorAdapter`, `createMockWriterAdapter`, and `createMockRewriterAdapter`) with zero Vitest, Jest, or Jasmine coupling.',
    scope: 'helper',
    importPath: '@angular-helpers/ai/testing',
    releaseChannel: 'next',
    category: 'ai-testing',
    ssrSupport: 'ssr-safe',
    related: [
      'provide-ai-testing',
      'ai-testing-controller',
      'with-provider',
      'with-fallback-provider',
    ],
    methods: [
      {
        name: 'createMockAiProvider',
        signature: 'createMockAiProvider(options?: MockAiProviderOptions): MockAiProvider',
        description:
          'Creates a mock `AiProvider` recording `availabilityCalls` and `createSessionCalls`, with `setAvailability()` and optional `downloadProgressSteps`.',
        returns: 'MockAiProvider',
      },
      {
        name: 'createMockAiSession',
        signature: 'createMockAiSession(options?: MockAiSessionOptions): MockAiSession',
        description:
          'Creates a mock `AiSession` recording all invocations in `calls` and tracking `destroyed` / `destroyCount`, with configurable `promptResponse`, `streamChunks`, `structuredResponse`, and `structuredStreamPartials`.',
        returns: 'MockAiSession',
      },
      {
        name: 'createMockSummarizerAdapter',
        signature:
          'createMockSummarizerAdapter(options?: MockSummarizerAdapterOptions): MockSummarizerAdapter',
        description:
          'Creates a runner-agnostic mock `AiSummarizerAdapter` for `AI_SUMMARIZER_ADAPTER` recording `availabilityCalls`, `createSessionCalls`, `calls`, and `destroyCount`.',
        returns: 'MockSummarizerAdapter',
      },
      {
        name: 'createMockTranslatorAdapter',
        signature:
          'createMockTranslatorAdapter(options?: MockTranslatorAdapterOptions): MockTranslatorAdapter',
        description:
          'Creates a runner-agnostic mock `AiTranslatorAdapter` for `AI_TRANSLATOR_ADAPTER` recording `availabilityCalls`, `createSessionCalls`, `calls`, and `destroyCount`.',
        returns: 'MockTranslatorAdapter',
      },
      {
        name: 'createMockLanguageDetectorAdapter',
        signature:
          'createMockLanguageDetectorAdapter(options?: MockLanguageDetectorAdapterOptions): MockLanguageDetectorAdapter',
        description:
          'Creates a runner-agnostic mock `AiLanguageDetectorAdapter` for `AI_LANGUAGE_DETECTOR_ADAPTER` returning configurable `AiLanguageDetectionResult[]` entries.',
        returns: 'MockLanguageDetectorAdapter',
      },
      {
        name: 'createMockWriterAdapter',
        signature: 'createMockWriterAdapter(options?: MockWriterAdapterOptions): MockWriterAdapter',
        description:
          'Creates a runner-agnostic mock `AiWriterAdapter` for `AI_WRITER_ADAPTER` recording `availabilityCalls`, `createSessionCalls`, `calls`, and `destroyCount`.',
        returns: 'MockWriterAdapter',
      },
      {
        name: 'createMockRewriterAdapter',
        signature:
          'createMockRewriterAdapter(options?: MockRewriterAdapterOptions): MockRewriterAdapter',
        description:
          'Creates a runner-agnostic mock `AiRewriterAdapter` for `AI_REWRITER_ADAPTER` recording `availabilityCalls`, `createSessionCalls`, `calls`, and `destroyCount`.',
        returns: 'MockRewriterAdapter',
      },
    ],
    example: `import { provideAi, withProvider } from '@angular-helpers/ai';
import { createMockAiProvider, createMockAiSession } from '@angular-helpers/ai/testing';

export async function runStandaloneMock() {
  const session = createMockAiSession({
    promptResponse: 'Deterministic reply',
    streamChunks: ['Chunk 1 ', 'Chunk 2'],
    structuredResponse: { ok: true },
  });

  const provider = createMockAiProvider({
    kind: 'fallback',
    availability: 'available',
    downloadProgressSteps: [50, 100],
    session,
  });

  const envProviders = provideAi(withProvider('mock', () => provider));
  const activeSession = await provider.createSession({});
  const reply = await activeSession.prompt('Hello');
  activeSession.destroy();

  return { envProviders, reply, calls: session.calls.length, destroyed: session.destroyed };
}`,
    browserSupport: 'Test environment (Vitest / Jest / Jasmine / Node)',
    requiresSecureContext: false,
    notes: [
      'Prefer `provideAiTesting()` + `AiTestingController` for `TestBed` component tests; use `createMockAiProvider()` / `createMockAiSession()` when testing lower-level providers or multi-provider `withProvider()` setups directly.',
      'Zero dependency on Vitest, Jest, or Jasmine spy APIs — inspects calls via plain readonly arrays (`session.calls`, `provider.availabilityCalls`, `provider.createSessionCalls`).',
    ],
  },
  {
    id: 'ai-forms',
    name: 'Angular Forms Primitives',
    apiName: '@angular-helpers/ai/forms',
    symbolKind: 'utility',
    description:
      'Optional secondary entry point (`@angular-helpers/ai/forms`) providing signal-first AI primitives for Angular Reactive Forms and Signal Forms: `injectAiFormAutofill` for streaming dirty-protected autofill with staged preview, selective apply, revert snapshots, and schema error mapping; `injectAiFieldCompletion` for debounced abortable inline suggestions; and `createAiAsyncValidator` for debounced semantic validation.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/forms',
    releaseChannel: 'next',
    category: 'prompt-api',
    ssrSupport: 'ssr-noop',
    related: ['inject-structured-object', 'ai-resource', 'provide-ai', 'with-fallback-provider'],
    methods: [
      {
        name: 'injectAiFormAutofill',
        signature:
          'injectAiFormAutofill<const Schema extends AiSchema, TForm extends AiFormTarget<InferAiSchema<Schema>>>(options: AiFormAutofillOptions<Schema, TForm>): AiFormAutofillHandle<InferAiSchema<Schema>>',
        description:
          'Streams `DeepPartial<T>` previews on top of `injectStructuredObject()` into a Reactive `FormGroup` or Signal Form target with `preserveDirty: true` by default, staged preview, selective `apply()`, one-step `revert()` snapshots, and path-indexed `AiSchemaValidationError` mapping.',
        returns: 'AiFormAutofillHandle<InferAiSchema<Schema>>',
      },
      {
        name: 'injectAiFieldCompletion',
        signature:
          'injectAiFieldCompletion<T = string>(options: AiFieldCompletionOptions<T>): AiFieldCompletionHandle',
        description:
          'Streams debounced, abortable inline field suggestions on top of `aiResource()` for a Reactive `AbstractControl`, Signal Form field, or `WritableSignal`, exposing a dismissible `suggestion()` signal and explicit `accept()` / `dismiss()` actions.',
        returns: 'AiFieldCompletionHandle',
      },
      {
        name: 'createAiAsyncValidator',
        signature:
          'createAiAsyncValidator<T = unknown>(options: AiAsyncValidatorOptions<T>): AsyncValidatorFn',
        description:
          'Creates a debounced, abortable Angular `AsyncValidatorFn` that evaluates semantic criteria and returns standard Angular `ValidationErrors` when invalid.',
        returns: 'AsyncValidatorFn',
      },
      {
        name: 'applyAiSchemaErrorsToForm',
        signature:
          'applyAiSchemaErrorsToForm<T>(target: AiFormTarget<T>, error: AiSchemaValidationError, errorKey?: string): { readonly fieldErrors: Readonly<Record<string, readonly AiSchemaValidationIssue[]>>; readonly clear: () => void }',
        description:
          'Maps `AiSchemaValidationError` issues onto matching Angular Reactive Form controls by field path without clobbering unrelated control errors.',
        returns:
          '{ readonly fieldErrors: Readonly<Record<string, readonly AiSchemaValidationIssue[]>>; readonly clear: () => void }',
      },
      {
        name: 'groupAiSchemaIssuesByPath',
        signature:
          'groupAiSchemaIssuesByPath(error: AiSchemaValidationError): Readonly<Record<string, readonly AiSchemaValidationIssue[]>>',
        description:
          'Groups `AiSchemaValidationError.issues` into a dot-delimited path map (using `""` for root-level issues).',
        returns: 'Readonly<Record<string, readonly AiSchemaValidationIssue[]>>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { FormControl, FormGroup } from '@angular/forms';
import {
  createAiAsyncValidator,
  injectAiFieldCompletion,
  injectAiFormAutofill,
} from '@angular-helpers/ai/forms';

const PROFILE_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    bio: { type: 'string' },
  },
  required: ['name', 'bio'],
} as const;

@Component({
  selector: 'app-ai-profile-form',
  template: '',
})
export class AiProfileFormComponent {
  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true }),
    bio: new FormControl('', {
      nonNullable: true,
      asyncValidators: [
        createAiAsyncValidator({
          criteria: 'Must be a professional bio without personal phone numbers.',
        }),
      ],
    }),
  });

  readonly autofill = injectAiFormAutofill({
    form: this.form,
    schema: PROFILE_SCHEMA,
  });

  readonly bioCompletion = injectAiFieldCompletion({
    control: this.form.controls.bio,
    buildPrompt: (val) => \`Suggest a concise continuation for this bio: \${val}\`,
  });
}`,
    browserSupport: 'Angular 20–22 with @angular/forms (optional peer dependency)',
    requiresSecureContext: false,
    notes: [
      '`@angular/forms` is declared as an optional peer dependency so consumers of `@angular-helpers/ai` without Angular Forms incur zero bundle overhead.',
      'Preserves Chrome user-gesture rules by never auto-downloading models inside constructors or effects.',
      'Dirty-field protection (`preserveDirty: true`) is enabled by default in `injectAiFormAutofill()`.',
    ],
  },
];
