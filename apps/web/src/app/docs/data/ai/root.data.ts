import type { ServiceDoc } from '../../models/doc-meta.model';

export const AI_ROOT_SERVICES: ServiceDoc[] = [
  {
    id: 'provide-ai',
    name: 'provideAi',
    symbolKind: 'function',
    apiName: 'LanguageModel / Prompt API',
    description: `Configures \`@angular-helpers/ai\` at the application or route environment level using composable \`with*()\` feature providers (\`withBuiltInPrompt\`, \`withFallbackProvider\`, \`withProvider\`, \`withRoutingPolicy\`, \`withToolRegistry\`, \`withMiddleware\`, \`withAiInterceptors\`, \`withChatPersistence\`, \`withWebMcpBridge\`), plus \`wrapAiProvider()\` and \`createAiTelemetryMiddleware()\` for cross-cutting observability.`,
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
        description: `Combines one or more \`AiFeature\` descriptors into Angular \`EnvironmentProviders\` for \`bootstrapApplication()\` or route-level providers.`,
        returns: 'EnvironmentProviders',
      },
      {
        name: 'withMiddleware',
        signature: 'withMiddleware(...middlewares: AiProviderMiddleware[]): AiFeature',
        description: `Registers one or more composable \`AiProviderMiddleware\` hooks (\`transformParams\`, \`wrapGenerate\`, \`wrapStream\`) in the multi-provider \`AI_MIDDLEWARE\` token across built-in, fallback, and named providers.`,
        returns: 'AiFeature',
      },
      {
        name: 'withAiInterceptors',
        signature: 'withAiInterceptors(...interceptors: AiInterceptorFn[]): AiFeature',
        description: `Registers one or more functional \`AiInterceptorFn\` handlers in \`AI_INTERCEPTORS\` that execute in registration order on request entry and reverse order on response exit across all \`@angular-helpers/ai\` primitives.`,
        returns: 'AiFeature',
      },
      {
        name: 'wrapAiProvider',
        signature:
          'wrapAiProvider(provider: AiProvider, middleware: AiProviderMiddleware | readonly AiProviderMiddleware[], options?: WrapAiProviderOptions): AiProvider',
        description: `Wraps an individual \`AiProvider\` with one or more \`AiProviderMiddleware\` hooks in deterministic onion order while preserving middleware on cloned sessions.`,
        returns: 'AiProvider',
      },
      {
        name: 'createAiTelemetryMiddleware',
        signature:
          'createAiTelemetryMiddleware(options: AiTelemetryMiddlewareOptions): AiProviderMiddleware',
        description: `Creates a zero-dependency telemetry observer \`AiProviderMiddleware\` emitting \`onStart\`, \`onFinish\`, and \`onError\` lifecycle events with latency, token usage, finish reason, and OpenTelemetry GenAI semantic attributes (\`gen_ai.*\`).`,
        returns: 'AiProviderMiddleware',
      },
      {
        name: 'createAiTelemetryInterceptor',
        signature:
          'createAiTelemetryInterceptor(options: AiTelemetryInterceptorOptions): AiInterceptorFn',
        description: `Creates a tree-shakable functional \`AiInterceptorFn\` emitting \`onStart\`, \`onFinish\`, and \`onError\` lifecycle events with OpenTelemetry GenAI attributes across unary, streaming, and short-circuited turns.`,
        returns: 'AiInterceptorFn',
      },
      {
        name: 'createAiRetryInterceptor',
        signature: 'createAiRetryInterceptor(options?: AiRetryInterceptorOptions): AiInterceptorFn',
        description: `Creates a tree-shakable functional \`AiInterceptorFn\` that retries transient HTTP 429 and 5xx errors with exponential backoff while respecting \`AbortSignal\` cancellation.`,
        returns: 'AiInterceptorFn',
      },
      {
        name: 'createAiCacheInterceptor',
        signature: 'createAiCacheInterceptor(options?: AiCacheInterceptorOptions): AiInterceptorFn',
        description: `Creates a tree-shakable functional \`AiInterceptorFn\` with in-memory TTL/LRU caching for unary and streaming responses while respecting \`AbortSignal\` during cached stream replays.`,
        returns: 'AiInterceptorFn',
      },
      {
        name: 'createAiRateLimitInterceptor',
        signature:
          'createAiRateLimitInterceptor(options: AiRateLimitInterceptorOptions): AiInterceptorFn',
        description: `Creates a tree-shakable functional \`AiInterceptorFn\` enforcing sliding-window rate limits and/or concurrency limits (throwing \`AiRateLimitError\` when \`strategy: 'reject'\`).`,
        returns: 'AiInterceptorFn',
      },
      {
        name: 'createAiGuardrailInterceptor',
        signature:
          'createAiGuardrailInterceptor(options: AiGuardrailInterceptorOptions): AiInterceptorFn',
        description: `Creates a tree-shakable functional \`AiInterceptorFn\` validating prompt inputs and model outputs and throwing plain-text \`AiGuardrailError\` instances on policy violations.`,
        returns: 'AiInterceptorFn',
      },
      {
        name: 'AiRateLimitError',
        signature: 'class AiRateLimitError extends Error',
        description: `Error thrown by \`createAiRateLimitInterceptor()\` when \`strategy: 'reject'\` is exceeded (carries HTTP \`status = 429\` and \`retryAfterMs\`).`,
        returns: 'AiRateLimitError',
      },
      {
        name: 'AiGuardrailError',
        signature: 'class AiGuardrailError extends Error',
        description: `Error thrown by \`createAiGuardrailInterceptor()\` with \`phase\`, \`code\`, and a plain-text \`reason\` suitable for accessible UI error alerts.`,
        returns: 'AiGuardrailError',
      },
      {
        name: 'withChatPersistence',
        signature:
          'withChatPersistence(config?: WebStorageChatPersistenceOptions | AiChatPersistenceAdapter | (() => AiChatPersistenceAdapter)): AiFeature',
        description: `Configures the default \`AI_CHAT_PERSISTENCE\` adapter used by \`injectChat()\` and \`injectAiAgent()\` handles that specify a \`threadId\` (defaults to SSR-safe \`localStorage\`).`,
        returns: 'AiFeature',
      },
    ],
    example: `import type { ApplicationConfig } from '@angular/core';
import {
  createAiTelemetryMiddleware,
  provideAi,
  withAiInterceptors,
  withBuiltInPrompt,
  withChatPersistence,
  withFallbackProvider,
  withMiddleware,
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
      withChatPersistence(),
      withMiddleware(
        createAiTelemetryMiddleware({
          onFinish: (event) => console.info(event.operation, event.durationMs, event.attributes),
        }),
      ),
      withAiInterceptors((req, next) => next(req)),
      withToolRegistry(),
      withWebMcpBridge(),
    ),
  ],
};`,
    browserSupport: 'Chrome 138+ (Prompt API) with pluggable fallback for Firefox, Safari, and SSR',
    requiresSecureContext: false,
    notes: [
      `Tree-shakable functional provider API following Angular 20–22 \`provide*()\` conventions.`,
      'Safe to register during SSR — browser-only features degrade gracefully without throwing.',
      'Use `withMiddleware()`, `withAiInterceptors()`, `wrapAiProvider()`, and `createAiTelemetryMiddleware()` for zero-dependency OpenTelemetry GenAI observability, guardrails, and prompt redaction.',
    ],
    guides: [
      {
        title: 'Middleware, Functional Interceptors & OpenTelemetry GenAI Observability',
        description:
          'Attach cross-cutting prompt guardrails, latency/token telemetry (`createAiTelemetryMiddleware()`), and per-provider wrapping (`wrapAiProvider()`) via `provideAi()` with zero OpenTelemetry runtime dependencies.',
        files: [
          {
            name: 'app.config.ts',
            language: 'ts',
            content: `import type { ApplicationConfig } from '@angular/core';
import {
  createAiTelemetryMiddleware,
  provideAi,
  withAiInterceptors,
  withBuiltInPrompt,
  withChatPersistence,
  withMiddleware,
  withProvider,
  wrapAiProvider,
} from '@angular-helpers/ai';
import { createHttpProxyProvider } from '@angular-helpers/ai/providers';

const telemetry = createAiTelemetryMiddleware({
  onStart: (event) => console.debug('[ai:start]', event.operation, event.attributes),
  onFinish: (event) =>
    console.info('[ai:finish]', event.operation, \`\${event.durationMs}ms\`, event.totalTokens),
  onError: (event) => console.error('[ai:error]', event.operation, event.error),
});

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withProvider('bff', () =>
        wrapAiProvider(createHttpProxyProvider({ url: '/api/ai' }), [telemetry], {
          providerId: 'bff',
        }),
      ),
      withMiddleware(telemetry),
      withAiInterceptors(async (request, next) => {
        const result = await next(request);
        return result;
      }),
      withChatPersistence({ keyPrefix: 'my-app:ai-chat:' }),
    ),
  ],
};`,
          },
        ],
      },
    ],
  },
  {
    id: 'with-built-in-prompt',
    name: 'withBuiltInPrompt',
    symbolKind: 'function',
    apiName: 'window.LanguageModel',
    description: `Enables the browser-native Prompt API adapter (\`window.LanguageModel\`, with legacy \`globalThis.ai.languageModel\` fallback) inside \`provideAi()\`.`,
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
        description: `Registers \`AI_BUILT_IN_PROVIDER\` backed by \`createBuiltInPromptProvider(inject(PLATFORM_ID))\`.`,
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
      `Automatically reports \`"unavailable"\` during Server-Side Rendering and in browsers without \`window.LanguageModel\`.`,
      `Combine with \`withFallbackProvider()\` to transparently route unsupported browsers to a server or cloud LLM.`,
    ],
  },
  {
    id: 'with-fallback-provider',
    name: 'withFallbackProvider',
    symbolKind: 'function',
    apiName: 'AiProvider',
    description: `Registers a custom fallback \`AiProvider\` factory used automatically whenever the browser built-in Prompt API is unavailable or not configured.`,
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
        description: `Provides \`AI_FALLBACK_PROVIDER\` via a factory function executed in Angular DI context (so \`inject(HttpClient)\` works inside the factory).`,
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
      `The factory runs inside Angular DI, enabling \`inject()\` for \`HttpClient\`, configuration tokens, or auth services.`,
      `When \`withBuiltInPrompt()\` is also configured, \`injectLanguageModel()\` prefers the built-in provider and falls back seamlessly when unavailable.`,
    ],
    guides: [
      {
        title: 'Streaming BFF Proxy Fallback with createHttpProxyProvider',
        description: `Prefer Chrome on-device inference via \`withBuiltInPrompt()\` and fall back seamlessly to a streaming Server-Sent Events (SSE) backend-for-frontend (BFF) proxy using \`createHttpProxyProvider()\`—keeping cloud API keys strictly on the server while remaining SSR-safe and zoneless.`,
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
    description: `Registers a named \`AiProvider\` factory in the multi-provider \`AI_PROVIDERS\` DI token inside \`provideAi()\`. Combine multiple \`withProvider()\` calls to register local and cloud models, then select them via \`withRoutingPolicy()\` or per-handle \`{ provider: id }\` overrides.`,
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
        description: `Registers a named \`{ id, provider }\` entry into the \`AI_PROVIDERS\` multi-provider DI token using a factory executed in Angular DI context.`,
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
      `Populates the \`AI_PROVIDERS\` (\`InjectionToken<readonly AiRegisteredProvider[]>\`) multi-provider token.`,
      `The \`factory\` callback runs inside Angular DI context, so \`inject()\` calls (such as \`inject(HttpClient)\`) work cleanly.`,
      `Override the global routing policy on any \`injectLanguageModel()\`, \`injectChat()\`, \`injectStructuredObject()\`, or \`aiResource()\` call with \`{ provider: "openai" }\`.`,
    ],
    guides: [
      {
        title: 'Multi-Provider Failover & Per-Handle Provider Overrides',
        description: `Register Chrome built-in Prompt API alongside local Ollama and a proxied cloud BFF provider with \`withProvider()\`. Use automatic failover by default and pin specific handles to \`{ provider: "cloud" }\` when complex reasoning is required.`,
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
    description: `Configures the default provider routing policy stored in the \`AI_ROUTING_POLICY\` DI token inside \`provideAi()\`. Controls how built-in browser models, fallback providers, and named \`withProvider()\` entries are prioritized and failed over.`,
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
        description: `Provides \`AI_ROUTING_POLICY\` with \`"built-in-first"\` (default), \`"ready-first"\`, \`"fallback-first"\`, or an explicit ordered \`readonly string[]\` of provider IDs.`,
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
      `Provides the \`AI_ROUTING_POLICY\` (\`InjectionToken<AiRoutingPolicy>\`) token read by AI handles during provider resolution.`,
      `Policy strategies: \`"built-in-first"\` prefers Chrome Prompt API before fallbacks; \`"ready-first"\` prefers any \`"available"\` provider before \`"downloading"\`/\`"downloadable"\`; \`"fallback-first"\` prefers cloud/fallback providers first; an explicit \`readonly string[]\` tries named provider IDs in order.`,
      `Individual handles can override the default policy via \`{ routingPolicy }\` or target a single registered provider via \`{ provider: id }\`.`,
    ],
    guides: [
      {
        title: 'Ready-First Failover with Explicit Policy & Provider Overrides',
        description: `Configure \`withRoutingPolicy("ready-first")\` so users get immediate responses from Chrome Prompt API, local Ollama, or a proxied cloud model without blocking on cold downloads, while individual handles can override the order or pin a single provider.`,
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
    description: `Initializes the DI-scoped \`AiToolRegistry\` inside \`provideAi()\` and optionally pre-registers a list of typed AI tools at environment startup.`,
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
        description: `Provides \`AiToolRegistry\` and registers any \`initialTools\` via \`provideEnvironmentInitializer()\` with the active \`Injector\`.`,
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
      `Tools registered here are automatically available to both \`injectLanguageModel({ tools: "registered" })\` and \`withWebMcpBridge()\`.`,
    ],
  },
  {
    id: 'inject-language-model',
    name: 'injectLanguageModel',
    symbolKind: 'function',
    apiName: 'LanguageModel',
    description: `Signal-first handle for inbound LLM inference backed by either the browser built-in Prompt API (\`window.LanguageModel\`) or a configured fallback provider.`,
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
        description: `Creates a reactive handle exposing \`availability\`, \`providerKind\`, \`downloadProgress\`, \`isGenerating\`, \`text\`, \`error\`, \`contextUsage\`, \`contextWindow\`, and \`contextOverflow\` signals plus \`prepare()\`, \`prompt()\`, \`promptStreaming()\`, \`promptStructured()\`, \`measureContextUsage()\`, \`append()\`, \`abort()\`, \`reset()\`, \`clone()\`, and \`destroy()\`.`,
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
      `Must be called in an Angular injection context; automatically aborts in-flight prompts and destroys the active session via \`DestroyRef\`.`,
      `Sessions are never auto-created in the constructor or an \`effect()\` so Chrome user-gesture requirements for \`"downloadable"\` models are always respected.`,
      `Pass \`tools: "registered"\` to bind all tools currently registered in \`AiToolRegistry\`.`,
    ],
    guides: [
      {
        title: 'Deterministic Unit Testing with provideAiTesting and AiTestingController',
        description: `Test zoneless Angular components that call \`injectLanguageModel()\`, \`injectChat()\`, or \`injectStructuredObject()\` without downloading browser models, making network calls, or writing custom mock providers by registering \`provideAiTesting()\` and inspecting requests with \`AiTestingController\` from \`@angular-helpers/ai/testing\`.`,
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
        description: `Creates a reactive chat handle exposing \`messages\`, \`status\`, \`error\`, \`persistenceError\`, \`availability\`, \`providerKind\`, \`downloadProgress\`, \`contextUsage\`, \`contextWindow\`, and \`contextUtilization\` signals along with \`prepare()\`, \`sendMessage()\`, \`regenerate()\`, \`editMessage()\`, \`setMessages()\`, \`clearError()\`, \`stop()\`, \`clear()\`, and \`destroy()\`.`,
        returns: 'AiChatHandle',
      },
      {
        name: 'injectChatThreads',
        signature: 'injectChatThreads(options?: AiChatThreadsOptions): AiChatThreadsHandle',
        description: `Creates an SSR-safe reactive thread-list handle backed by \`AI_CHAT_PERSISTENCE\` (or an explicit adapter override) exposing \`threads\`, \`isLoading\`, and \`error\` signals along with \`refresh()\`, \`deleteThread()\`, and \`clearError()\`, automatically refreshing when threads are saved, cleared, or deleted.`,
        returns: 'AiChatThreadsHandle',
      },
      {
        name: 'serializeChatMessages',
        signature:
          'serializeChatMessages(messages: readonly AiChatMessage[], options?: AiChatCodecOptions): AiSerializedChatMessages',
        description: `Serializes \`AiChatMessage\` history into a versioned envelope with ISO-8601 timestamps and configurable binary \`parts\` policies (\`"strip" | "placeholder" | "preserve"\`).`,
        returns: 'AiSerializedChatMessages',
      },
      {
        name: 'deserializeChatMessages',
        signature: 'deserializeChatMessages(payload: unknown): readonly AiChatMessage[]',
        description: `Deserializes a versioned \`AiSerializedChatMessages\` envelope or JSON string back into \`AiChatMessage[]\` with valid \`Date\` instances.`,
        returns: 'readonly AiChatMessage[]',
      },
      {
        name: 'createWebStorageChatPersistenceAdapter',
        signature:
          'createWebStorageChatPersistenceAdapter(options?: WebStorageChatPersistenceOptions): AiChatPersistenceAdapter',
        description: `Creates an SSR-safe \`AiChatPersistenceAdapter\` backed by \`localStorage\`, \`sessionStorage\`, or a custom \`Storage\` implementation.`,
        returns: 'AiChatPersistenceAdapter',
      },
      {
        name: 'createIndexedDbChatPersistenceAdapter',
        signature:
          'createIndexedDbChatPersistenceAdapter(options?: IndexedDbChatPersistenceOptions): AiChatPersistenceAdapter',
        description: `Creates a tree-shakeable, SSR-safe \`AiChatPersistenceAdapter\` backed by IndexedDB structured cloning, preserving binary \`Blob\` / \`Uint8Array\` / \`ArrayBuffer\` multimodal parts by default.`,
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
      `Must be called in an Angular injection context; automatically aborts active streams and destroys the session via \`DestroyRef\`.`,
      `Sessions are never auto-created in the constructor or an \`effect()\` — call \`prepare()\` or \`sendMessage()\` from a user interaction.`,
      `Call \`editMessage(messageId, newInput)\` (or \`sendMessage(newInput, { messageId })\`) to edit an earlier user turn, branch conversation history from that point, and stream a fresh assistant reply; call \`clearError()\` to dismiss recoverable \`error()\` / \`persistenceError()\` state without clearing messages.`,
    ],
    guides: [
      {
        title: 'Streaming Chat with Abort & Context Budget Tracking',
        description: `Build a zoneless, SSR-safe multi-turn chat interface using \`injectChat()\` with live token streaming, mid-flight cancellation via \`stop()\`, message regeneration, and a reactive context budget indicator driven by \`contextUsage()\` and \`contextWindow()\`.`,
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
    description: `Signal-first structured JSON output primitive backed by the browser built-in Prompt API or a configured fallback provider, with automatic TypeScript type inference and runtime validation from a \`const\` JSON Schema or Standard Schema v1 validator.`,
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
        description: `Creates a reactive structured-output handle exposing \`object\`, \`isLoading\`, \`status\`, \`error\`, \`availability\`, \`providerKind\`, and \`downloadProgress\` signals plus \`prepare()\`, \`submit()\`, \`clearError()\`, \`stop()\`, \`clear()\`, and \`destroy()\`.`,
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
      `Streams progressive \`DeepPartial<Output>\` updates when the active session supports \`promptStructuredStreaming\`, falling back seamlessly to \`promptStructured\` otherwise.`,
      `Validates final payloads at runtime against either a \`const\` JSON Schema or a Standard Schema v1 validator (Zod, Valibot, ArkType), throwing \`AiSchemaValidationError\` on mismatch.`,
      `Must be called in an Angular injection context; automatically cleans up via \`DestroyRef\`.`,
    ],
    guides: [
      {
        title: 'Structured JSON Extraction into Angular Reactive Forms',
        description: `Extract strongly typed fields from unstructured user notes using a \`const\` JSON Schema with \`injectStructuredObject()\` and patch them directly into an Angular \`FormGroup\` with zero external schema dependencies.`,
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
    description: `Declarative, signal-driven AI resource primitive that automatically reruns and aborts in-flight prompts when signal inputs change, isolates each execution in a stateless session by default (\`sessionMode: "stateless"\`), skips execution when \`request()\` returns \`undefined\`, and supports runtime schema validation via \`const\` JSON Schema or Standard Schema v1.`,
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
        description: `Creates a signal-driven AI resource exposing \`value\`, \`partialValue\`, \`status\`, \`isLoading\`, \`error\`, \`availability\`, \`providerKind\`, and \`downloadProgress\` signals plus \`hasValue()\`, \`prepare()\`, \`reload()\`, \`stop()\`, \`clear()\`, and \`destroy()\`.`,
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
      `Defaults to \`sessionMode: "stateless"\`: keeps the cached base session pristine, clones it per execution (or creates a fresh session when the provider omits \`clone()\`), and destroys each ephemeral session on completion, error, abort, or host \`DestroyRef\` cleanup so reactive reloads keep payload size and context usage constant.`,
      `Set \`sessionMode: "stateful"\` to opt in to reusing one active session across reactive updates and \`reload()\` calls; calling \`clear()\` resets retained session state in both modes.`,
      `Automatically aborts in-flight prompts via \`AbortController\` whenever \`request()\` emits a new value or the host \`DestroyRef\` runs.`,
      `Preserves Chrome user-gesture rules: when \`availability()\` is \`"downloadable"\`, waits for an explicit \`prepare()\` or \`reload()\` call instead of auto-downloading inside a signal reaction.`,
      `Throws and stores \`AiSchemaValidationError\` when structured payloads fail JSON Schema or Standard Schema v1 validation.`,
    ],
    guides: [
      {
        title: 'Standard Schema v1 Validation, Error Recovery & Stateless Isolation',
        description: `Validate \`aiResource()\` outputs with a Standard Schema v1 validator (\`StandardSchemaV1\`, compatible with Zod, Valibot, or ArkType), recover cleanly from \`AiSchemaValidationError\`, and keep reactive reloads isolated with \`sessionMode: "stateless"\`.`,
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
    description: `Signal-first multi-step tool-calling agent primitive backed by the browser built-in Prompt API or a configured fallback provider, executing tools via \`AiToolRegistry\` or explicit descriptors inside Angular DI.`,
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
        description: `Creates a reactive agent handle exposing \`messages\`, \`steps\`, \`status\`, \`activeToolCall\`, \`activeToolCalls\`, \`pendingApprovals\`, \`error\`, \`persistenceError\`, \`availability\`, \`providerKind\`, \`downloadProgress\`, \`contextUsage\`, \`contextWindow\`, and \`contextUtilization\` signals plus \`prepare()\`, \`run()\`, \`regenerate()\`, \`editMessage()\`, \`respondToToolApproval()\`, \`setMessages()\`, \`clearError()\`, \`stop()\`, \`clear()\`, and \`destroy()\`.`,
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
      `Must be called in an Angular injection context; automatically aborts active runs and destroys the session via \`DestroyRef\`.`,
      `Uses \`session.promptToolTurn()\` when implemented by the active provider and falls back automatically to a \`session.promptStructured()\` tool-loop adapter otherwise.`,
      `Captures per-tool execution errors as structured tool results so the model can recover on the next turn, and enforces \`maxSteps\` (default \`5\`) deterministically.`,
      `Set \`toolConcurrency\` (default \`1\`; accepts positive integers or \`Infinity\`) to run independent tool calls in a turn concurrently while keeping \`messages()\`, \`steps()\`, and \`onToolCall\` hooks in deterministic \`toolCalls\` order. Bind to \`activeToolCalls()\` to display all in-flight tools (\`activeToolCall()\` remains derived as \`activeToolCalls()[0] ?? null\`).`,
    ],
    guides: [
      {
        title: 'Human-in-the-Loop Tool Approval & Concurrent Execution',
        description: `Define safe read-only tools alongside sensitive mutations gated with \`needsApproval\`, render \`agent.pendingApprovals()\` so operators can approve or reject each call, and run independent tool calls concurrently with \`toolConcurrency\`.`,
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
    description: `DI-scoped registry of AI tools shared between inbound prompting (\`injectLanguageModel\`) and outbound exposure (\`@angular-helpers/ai/webmcp\`).`,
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
        signature: 'register(tool: AnyAiToolDescriptor, injector?: Injector): () => void',
        description: `Registers or replaces a tool descriptor, optionally capturing its DI injector,
and returns an idempotent disposer that removes the entry only if this
registration still owns \`tool.name\`.`,
        returns: '() => void',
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
        description: `Returns the registered descriptor for \`name\`, if any.`,
        returns: 'AnyAiToolDescriptor | undefined',
      },
      {
        name: 'has',
        signature: 'has(name: string): boolean',
        description: `Checks whether a tool with \`name\` is currently registered.`,
        returns: 'boolean',
      },
      {
        name: 'execute',
        signature: 'execute(name: string, args: unknown, client?: unknown): Promise<unknown>',
        description: `Validates tool arguments (when \`inputSchema\` is declared) and executes a
registered tool by name inside its captured DI injector when available.
Throws if no tool is registered under \`name\` or if validation fails.`,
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
      `Exposes a reactive \`tools\` computed signal (\`Signal<readonly AnyAiToolDescriptor[]>\`) that updates whenever tools are registered or unregistered.`,
      `Captures an optional \`Injector\` per tool so \`execute()\` runs inside \`runInInjectionContext()\`.`,
    ],
  },
  {
    id: 'define-ai-tool',
    name: 'defineAiTool',
    symbolKind: 'function',
    apiName: 'AiToolDescriptor',
    description: `Defines a strongly-typed AI tool descriptor once so it can be reused by both \`AiToolRegistry\` (in-page prompting) and \`@angular-helpers/ai/webmcp\`.`,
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
        description: `Validates non-empty \`name\` and \`description\` and preserves literal \`const\` JSON Schema types so \`execute(args)\` receives inferred argument types.`,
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
      `Uses TypeScript \`const\` type parameters to infer \`execute(args)\` parameter types directly from \`inputSchema\` without external schema libraries.`,
      `Throws immediately if \`name\` or \`description\` is empty or whitespace-only.`,
    ],
  },
  {
    id: 'create-built-in-prompt-provider',
    name: 'createBuiltInPromptProvider',
    symbolKind: 'function',
    apiName: 'window.LanguageModel',
    description: `Creates an \`AiProvider\` adapter over the browser built-in Prompt API (\`window.LanguageModel\`, falling back to legacy \`globalThis.ai.languageModel\`).`,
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
        description: `Returns an SSR-safe \`AiProvider\` that probes native availability, streams model download progress, optionally resolves registered tools via \`toolRegistry\`, and supports \`prompt()\`, \`promptStreaming()\`, and \`promptStructured()\`.`,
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
      `Used internally by \`withBuiltInPrompt()\`; exposed directly for custom provider composition or unit testing.`,
      `Normalizes both modern (\`available\` / \`downloadable\` / \`downloading\` / \`unavailable\`) and legacy (\`readily\` / \`after-download\` / \`no\`) Chrome Prompt API states.`,
    ],
  },
  {
    id: 'normalize-ai-availability',
    name: 'normalizeAiAvailability',
    symbolKind: 'function',
    apiName: 'AiAvailability',
    description: `Normalizes both modern Chrome Prompt API availability literals (\`unavailable | downloadable | downloading | available\`) and legacy literals (\`no | after-download | readily\`) to \`AiAvailability\`.`,
    scope: 'helper',
    importPath: '@angular-helpers/ai',
    category: 'prompt-api',
    ssrSupport: 'ssr-safe',
    related: ['create-built-in-prompt-provider', 'with-built-in-prompt', 'inject-language-model'],
    methods: [
      {
        name: 'normalizeAiAvailability',
        signature: 'normalizeAiAvailability(raw: unknown): AiAvailability',
        description: `Maps raw browser capability strings to the canonical \`AiAvailability\` union, defaulting unknown values to \`"unavailable"\`.`,
        returns: 'AiAvailability',
      },
      {
        name: 'normalizeAiSamplingMode',
        signature: 'normalizeAiSamplingMode(mode: AiSamplingMode): AiSamplingPreset',
        description: `Normalizes a W3C sampling mode string or numeric configuration into a canonical \`AiSamplingPreset\`.`,
        returns: 'AiSamplingPreset',
      },
      {
        name: 'promptInputToText',
        signature: 'promptInputToText(input: AiPromptInput): string',
        description: `Flattens a plain string or multimodal \`AiPromptInput\` message list into its concatenated text representation.`,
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
      `Pure, framework-agnostic helper useful when building custom \`AiProvider\` adapters or normalizing browser capability telemetry.`,
    ],
  },
  {
    id: 'parse-partial-json',
    name: 'parsePartialJson & createPartialJsonStreamParser',
    symbolKind: 'utility',
    apiName: 'Streaming JSON Parser',
    description: `Linear-time incremental JSON parser utilities used by \`injectStructuredObject()\` and \`@angular-helpers/ai/providers\` to yield immutable partial snapshots during token streaming.`,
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
    notes: [`Exported from \`@angular-helpers/ai\` with zero runtime dependencies.`],
  },
];
