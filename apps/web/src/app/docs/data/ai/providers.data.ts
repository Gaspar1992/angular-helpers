import type { ServiceDoc } from '../../models/doc-meta.model';

export const AI_PROVIDERS_SERVICES: ServiceDoc[] = [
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
        name: 'AiProviderStreamError',
        signature: 'new AiProviderStreamError(driverId: string, error: AiWireStreamError)',
        description:
          'Typed error thrown when a provider wire driver emits a mid-stream error frame, exposing `driverId`, optional `code` and `type`, and the `raw` error payload.',
        returns: 'AiProviderStreamError',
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
      'Ready-to-use provider factories built on `createAiProvider()`: `createOpenAiCompatibleProvider`, `createAzureOpenAiProvider` (Azure OpenAI), `createAwsBedrockConverseProvider` (AWS Bedrock Converse), `createGeminiProvider`, `createAnthropicProvider`, `createOllamaProvider`, `createHttpProxyProvider`, and local WebGPU inference via `createWebGpuProvider` (`@angular-helpers/ai/webgpu`) — plus their exported `*WireDriver` objects, `AiProviderHttpError`, `createAiSessionHistory`, and `parseWireStream`.',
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
          'SSE `/v1/chat/completions` adapter for OpenAI, OpenRouter, Groq, LM Studio, vLLM, Mistral, and Ollama `/v1`. For Azure OpenAI deployments, use `createAzureOpenAiProvider()`.',
        returns: 'AiProvider',
      },
      {
        name: 'createAzureOpenAiProvider',
        signature: 'createAzureOpenAiProvider(config: AzureOpenAiProviderConfig): AiProvider',
        description:
          'Native Azure OpenAI Service adapter using `/openai/deployments/{deployment}/chat/completions`, `api-version` query parameter, `api-key` header (or bearer/custom auth), SSE streaming, tool calls, and structured outputs.',
        returns: 'AiProvider',
      },
      {
        name: 'createAwsBedrockConverseProvider',
        signature:
          'createAwsBedrockConverseProvider(config: AwsBedrockConverseProviderConfig): AiProvider',
        description:
          'Native AWS Bedrock Converse & ConverseStream adapter supporting JSON and binary AWS EventStream responses, tool use, and injectable `signRequest` callbacks for SigV4 or BFF proxy authentication.',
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
        name: 'azureOpenAiWireDriver',
        signature: 'azureOpenAiWireDriver: AiWireDriver<AzureOpenAiProviderConfig>',
        description: 'Azure OpenAI deployment-path SSE wire driver.',
        returns: 'AiWireDriver<AzureOpenAiProviderConfig>',
      },
      {
        name: 'awsBedrockConverseWireDriver',
        signature: 'awsBedrockConverseWireDriver: AiWireDriver<AwsBedrockConverseProviderConfig>',
        description:
          'AWS Bedrock Converse & ConverseStream binary EventStream wire driver with injectable request signing.',
        returns: 'AiWireDriver<AwsBedrockConverseProviderConfig>',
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
      {
        name: 'createOpenAiEmbeddingProvider',
        signature:
          'createOpenAiEmbeddingProvider(config: OpenAiEmbeddingProviderConfig): AiEmbeddingProvider',
        description:
          'Creates an `AiEmbeddingProvider` targeting OpenAI-compatible `/v1/embeddings` endpoints with batching, normalization, `AbortSignal`, and token usage metadata.',
        returns: 'AiEmbeddingProvider',
      },
      {
        name: 'createGeminiEmbeddingProvider',
        signature:
          'createGeminiEmbeddingProvider(config: GeminiEmbeddingProviderConfig): AiEmbeddingProvider',
        description:
          'Creates an `AiEmbeddingProvider` targeting Google Gemini `:embedContent` and `:batchEmbedContents` endpoints with optional `taskType` and `dimensions`.',
        returns: 'AiEmbeddingProvider',
      },
      {
        name: 'createOllamaEmbeddingProvider',
        signature:
          'createOllamaEmbeddingProvider(config: OllamaEmbeddingProviderConfig): AiEmbeddingProvider',
        description:
          'Creates an `AiEmbeddingProvider` targeting local Ollama `/api/embed` endpoints with batching, `truncate`, `keepAlive`, and token usage metrics.',
        returns: 'AiEmbeddingProvider',
      },
      {
        name: 'createHttpProxyEmbeddingProvider',
        signature:
          'createHttpProxyEmbeddingProvider(config: HttpProxyEmbeddingProviderConfig): AiEmbeddingProvider',
        description:
          'Creates an `AiEmbeddingProvider` targeting a backend-for-frontend (BFF) HTTP proxy embedding endpoint with optional `mapRequest` and `parseResponse` hooks.',
        returns: 'AiEmbeddingProvider',
      },
      {
        name: 'createWebGpuProvider',
        signature: 'createWebGpuProvider(config: WebGpuProviderConfig): AiProvider',
        description:
          'Tree-shakeable WebGPU browser inference provider exported from `@angular-helpers/ai/webgpu`, dynamically loading `@mlc-ai/web-llm` or `@huggingface/transformers` with `availability()`, download progress monitoring, abort handling, and streaming.',
        returns: 'AiProvider',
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
];
