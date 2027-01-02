# `@angular-helpers/ai`

Unified browser-native AI utilities for Angular 20–22: inbound LLM prompting (`window.LanguageModel` or built-in streaming cloud/BFF providers), multi-provider routing, tool-calling agents, reactive resources, W3C task primitives, deterministic `TestBed` testing, and outbound tool exposure via Angular 22 WebMCP.

## Compatibility

### Published on `latest` (`@angular-helpers/ai@0.1.0`)

- `@angular-helpers/ai`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0`
- `@angular-helpers/ai/webmcp`: Angular `>=22.0.0` (uses Angular 22's experimental WebMCP APIs)

### Release Candidate on `@rc` (`@angular-helpers/ai@rc` / `22.0.0-rc.0`)

- `@angular-helpers/ai/tasks`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (W3C Built-in AI task primitives including `injectProofreader()` with opt-in prompt fallback)
- `@angular-helpers/ai/testing`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (runner-agnostic `TestBed` harness with `provideAiTesting()` and `AiTestingController`)
- `@angular-helpers/ai/providers`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (built-in OpenAI-compatible, Azure OpenAI, AWS Bedrock Converse, Gemini, Anthropic, Ollama, BFF HTTP proxy, and ADK proxy wire drivers)
- `@angular-helpers/ai/adk`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (Node/SSR-only Google ADK `@google/adk` Web/Express BFF handlers and `toAdkFunctionTool`)
- `@angular-helpers/ai/forms`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (optional `@angular/forms` peer — signal-first form autofill, inline field completion, and async semantic validation)
- `@angular-helpers/ai/rag`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (tree-shakeable RAG & embeddings — vector math, deterministic chunking, in-memory/IndexedDB vector store, `withEmbeddingProvider()`, `injectEmbedding()`, `injectRagRetriever()`, and `createRagRetrievalTool()`)
- `@angular-helpers/ai/mcp`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (zero-dependency remote MCP client — Streamable HTTP & HTTP+SSE transport, reactive `injectMcpClient()` signals for tools, resources, and prompts, and optional `AiToolRegistry` binding for `injectAiAgent()`)
- `@angular-helpers/ai/webgpu`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (tree-shakeable local WebGPU inference via optional `@mlc-ai/web-llm` or `@huggingface/transformers` peers — `createWebGpuProvider()` with `availability()`, download progress, abort handling, and streaming `AiSession`)
- `@angular-helpers/ai/utils`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (shared Standard Schema / JSON Schema validation and abort utilities)

## Installation

Install the `@rc` release candidate (`22.0.0-rc.0`, including all eleven entry points — `.`, `./providers`, `./tasks`, `./testing`, `./webmcp`, `./mcp`, `./adk`, `./forms`, `./rag`, `./webgpu`, `./utils` — and schematic options) with Angular CLI schematics:

```bash
ng add @angular-helpers/ai@rc
```

Select the tree-shakable features, built-in provider preset, and routing policy you need (defaults to `withBuiltInPrompt()` and `withToolRegistry()`):

```bash
ng add @angular-helpers/ai@rc \
  --features=built-in-prompt,provider,routing-policy,task-prompt-fallback,tool-registry \
  --provider-preset=http-proxy \
  --routing-policy=ready-first
```

Available `--features` values:

- `built-in-prompt` — `withBuiltInPrompt()` (default)
- `tool-registry` — `withToolRegistry()` (default)
- `provider` — wires `withProvider()` using a built-in streaming factory from `@angular-helpers/ai/providers` (defaults to `createHttpProxyProvider({ url: '/api/ai' })`)
- `fallback-provider` — scaffolds `src/app/ai/fallback-ai.provider.ts` backed by `@angular-helpers/ai/providers` and wires `withFallbackProvider(() => createFallbackAiProvider())`
- `routing-policy` — wires `withRoutingPolicy()` (`built-in-first`, `ready-first`, or `fallback-first`)
- `task-prompt-fallback` — imports `withTaskPromptFallback()` from `@angular-helpers/ai/tasks` so W3C task primitives can degrade to your configured `AiProvider`
- `webmcp` — on Angular 22+, imports `withWebMcpBridge` from `@angular-helpers/ai/webmcp` and places `withWebMcpBridge()` after `withToolRegistry()` (safely skipped with guidance on Angular 20–21)

Available `--provider-preset` values: `none` (default), `http-proxy`, `openai`, `gemini`, `anthropic`, `ollama`. Browser presets default to BFF proxy routes (`/api/ai/...`) or local Ollama (`http://localhost:11434`) so cloud API keys stay on your server.

## Code Generators (`@rc`)

> **Requires `@angular-helpers/ai@rc` (`22.0.0-rc.0`):** The `ai-tool`, `ai-provider`, and `ai-adk-handler` generators are not included in `0.1.0` (`latest`). Install `@angular-helpers/ai@rc` first (`npm install @angular-helpers/ai@rc`).

Scaffold a typed `defineAiTool(...)` module and unit test:

```bash
ng generate @angular-helpers/ai:ai-tool search-docs
```

Scaffold a streaming wire driver built on `defineAiProviderDriver()` + `createAiProvider()` (or choose a built-in `--preset` such as `http-proxy`, `openai`, `gemini`, `anthropic`, or `ollama`):

```bash
ng generate @angular-helpers/ai:ai-provider custom-gateway
ng generate @angular-helpers/ai:ai-provider claude --preset=anthropic
```

Scaffold a server-only `@angular-helpers/ai/adk` handler (Express or Web Fetch) with an optional browser proxy provider and unit test:

```bash
ng generate @angular-helpers/ai:ai-adk-handler assistant --runtime=express
```

## Quick Start

Register Chrome's on-device Prompt API and tool registry (`@angular-helpers/ai@0.1.0` / `latest`):

```typescript
import type { ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withToolRegistry } from '@angular-helpers/ai';

export const appConfig: ApplicationConfig = {
  providers: [provideAi(withBuiltInPrompt(), withToolRegistry())],
};
```

### Multi-Provider Routing & Task Fallback (`@rc`)

> **Requires `@angular-helpers/ai@rc` (`22.0.0-rc.0`):** Wire Chrome's on-device Prompt API alongside a BFF streaming provider using `createHttpProxyProvider()`, `withProvider()`, `withRoutingPolicy()`, and `withTaskPromptFallback()`:

```typescript
import type { ApplicationConfig } from '@angular/core';
import {
  provideAi,
  withBuiltInPrompt,
  withProvider,
  withRoutingPolicy,
  withToolRegistry,
} from '@angular-helpers/ai';
import { createHttpProxyProvider } from '@angular-helpers/ai/providers';
import { withTaskPromptFallback } from '@angular-helpers/ai/tasks';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withProvider('bff', () => createHttpProxyProvider({ url: '/api/ai' })),
      withRoutingPolicy('ready-first'),
      withTaskPromptFallback(),
      withToolRegistry(),
    ),
  ],
};
```

`withRoutingPolicy()` supports `'built-in-first'` (default), `'ready-first'` (prefer any immediately `'available'` provider before `'downloadable'` ones), `'fallback-first'`, or an explicit ordered list of provider IDs (for example `['built-in', 'bff']`). Individual handles can also pin a named provider with `{ provider: 'bff' }`.

## Core Primitives

### `injectLanguageModel`

Stream responses from the browser built-in Prompt API or a configured fallback provider with reactive signals (`availability`, `providerKind`, `downloadProgress`, `isGenerating`, `text`, `error`, `contextUsage`, `contextWindow`, `contextOverflow`):

```typescript
import { Component } from '@angular/core';
import { injectLanguageModel } from '@angular-helpers/ai';

@Component({
  selector: 'app-ai-summarizer',
  template: `
    <p>Status: {{ model.availability() }} ({{ model.providerKind() }})</p>
    <button type="button" (click)="summarize()" [disabled]="model.isGenerating()">Summarize</button>
    @if (model.text()) {
      <pre>{{ model.text() }}</pre>
    }
  `,
})
export class AiSummarizerComponent {
  readonly model = injectLanguageModel({
    systemPrompt: 'Summarize the provided text in 2 concise bullet points.',
    tools: 'registered',
  });

  async summarize(): Promise<void> {
    await this.model.promptStreaming('Angular signals provide fine-grained reactivity...');
  }
}
```

### `injectChat`, Persistence & Message Editing

Multi-turn streaming chat with message history, status signals, context window metrics (`contextUsage`, `contextWindow`, and `contextUtilization`), thread persistence (`withChatPersistence()` + `threadId`), history branching via `editMessage()`, and non-destructive error dismissal via `clearError()` (`@angular-helpers/ai@rc`):

```typescript
import { Component } from '@angular/core';
import { injectChat } from '@angular-helpers/ai';

@Component({
  selector: 'app-ai-chat',
  template: `
    @if (chat.error()) {
      <p role="alert">
        Request failed.
        <button type="button" (click)="chat.clearError()">Dismiss</button>
      </p>
    }
    @for (msg of chat.messages(); track msg.id) {
      <p>
        <strong>{{ msg.role }}:</strong> {{ msg.content }}
        @if (msg.role === 'user') {
          <button type="button" (click)="revise(msg.id)">Edit &amp; branch</button>
        }
      </p>
    }
    <button type="button" (click)="send()" [disabled]="chat.status() === 'streaming'">Send</button>
  `,
})
export class AiChatComponent {
  readonly chat = injectChat({
    threadId: 'angular-architecture-thread',
    systemPrompt: 'You are a concise Angular assistant.',
  });

  async send(): Promise<void> {
    await this.chat.sendMessage('Explain Angular signals in one sentence.');
  }

  async revise(messageId: string): Promise<void> {
    await this.chat.editMessage(messageId, 'Compare Angular signals and RxJS in two bullets.');
  }
}
```

Enable automatic Web Storage persistence across reloads with `withChatPersistence()` inside `provideAi()`, or supply a custom `AiChatPersistenceAdapter` (e.g. IndexedDB or a backend API). `injectStructuredObject()` also exposes `clearError()` to reset recoverable error state without wiping `object()`.

### Middleware, Interceptors & Telemetry (`@rc`)

Compose cross-cutting guardrails, prompt transformations, and OpenTelemetry GenAI observability (`gen_ai.*` attributes) with zero external runtime dependencies using `withMiddleware()`, `withAiInterceptors()`, `wrapAiProvider()`, and `createAiTelemetryMiddleware()`:

```typescript
import type { ApplicationConfig } from '@angular/core';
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
    console.info('[ai:finish]', event.operation, `${event.durationMs}ms`, event.totalTokens),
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
      withAiInterceptors(async (request, next) => next(request)),
      withChatPersistence({ keyPrefix: 'app:ai-chat:' }),
    ),
  ],
};
```

### `injectStructuredObject` & Standard Schema Validation

Infer TypeScript output types from either a zero-dependency `const` JSON Schema (`latest`) **or** any [Standard Schema v1](https://standardschema.dev/) validator (such as Zod, Valibot, or ArkType) with automatic runtime validation (`StandardSchemaV1` requires `@angular-helpers/ai@rc`):

```typescript
import { Component } from '@angular/core';
import { injectStructuredObject, type StandardSchemaV1 } from '@angular-helpers/ai';

// 1. Zero-dependency const JSON Schema
const SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    highlights: { type: 'array', items: { type: 'string' } },
  },
  required: ['title', 'highlights'],
} as const;

// 2. Or pass any Standard Schema v1 validator (e.g. z.object(...) / v.object(...))
interface ReleaseNote {
  readonly title: string;
  readonly highlights: string[];
}

const releaseNoteSchema: StandardSchemaV1<unknown, ReleaseNote> = {
  '~standard': {
    version: 1,
    vendor: 'custom',
    validate(value) {
      const data = value as Partial<ReleaseNote>;
      if (typeof data?.title === 'string' && Array.isArray(data.highlights)) {
        return { value: { title: data.title, highlights: data.highlights } };
      }
      return { issues: [{ message: 'Expected { title: string, highlights: string[] }' }] };
    },
  },
};

@Component({
  selector: 'app-ai-structured',
  template: `
    <button type="button" (click)="extract()" [disabled]="result.isLoading()">Extract</button>
    @if (result.object(); as data) {
      <h3>{{ data.title }}</h3>
    }
  `,
})
export class AiStructuredComponent {
  readonly result = injectStructuredObject({ schema: SUMMARY_SCHEMA });
  readonly validated = injectStructuredObject({ schema: releaseNoteSchema });

  async extract(): Promise<void> {
    await this.result.submit('Summarize Angular signals and zoneless change detection.');
  }
}
```

### `aiResource` (`@rc`)

Declarative, signal-driven AI resource that automatically reruns and aborts prior in-flight prompts whenever signals read inside `request()` change. Runs in isolated stateless sessions by default (`sessionMode: 'stateless'`) and supports both text and structured schema modes:

```typescript
import { Component, signal } from '@angular/core';
import { aiResource } from '@angular-helpers/ai';

const TOPIC_BRIEF_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    takeaways: { type: 'array', items: { type: 'string' } },
  },
  required: ['headline', 'takeaways'],
} as const;

@Component({
  selector: 'app-topic-brief',
  template: `
    <input [value]="topic()" (input)="topic.set($any($event.target).value)" />
    @if (brief.isLoading()) {
      <p>Generating brief…</p>
    }
    @if (brief.value(); as data) {
      <h3>{{ data.headline }}</h3>
    }
  `,
})
export class TopicBriefComponent {
  readonly topic = signal('Angular Signals');

  readonly brief = aiResource({
    systemPrompt: 'Write a concise engineering brief.',
    request: () => {
      const q = this.topic().trim();
      return q ? `Explain ${q} for senior Angular developers.` : undefined;
    },
    schema: TOPIC_BRIEF_SCHEMA,
  });
}
```

### `injectAiAgent` (`@rc`)

Multi-step tool-calling agent loop with reactive `steps()`, `activeToolCalls()`, human-in-the-loop `pendingApprovals()` / `respondToToolApproval()`, configurable `maxSteps`, and lifecycle hooks (`prepareStep`, `onStepStart`, `onToolCall`, `onStepFinish`, `stopWhen`):

```typescript
import { Component } from '@angular/core';
import { defineAiTool, injectAiAgent } from '@angular-helpers/ai';

const lookupOrderTool = defineAiTool({
  name: 'lookup_order',
  description: 'Looks up an order status by ID',
  inputSchema: {
    type: 'object',
    properties: { orderId: { type: 'string' } },
    required: ['orderId'],
  } as const,
  needsApproval: true,
  execute: ({ orderId }) => ({ orderId, status: 'shipped' }),
});

@Component({
  selector: 'app-support-agent',
  template: `
    <p>Status: {{ agent.status() }} · Steps: {{ agent.steps().length }}</p>
    @for (approval of agent.pendingApprovals(); track approval.toolCallId) {
      <button
        type="button"
        (click)="agent.respondToToolApproval({ toolCallId: approval.toolCallId, approved: true })"
      >
        Approve {{ approval.toolCall.name }}
      </button>
    }
    <button type="button" (click)="ask()">Check order</button>
  `,
})
export class SupportAgentComponent {
  readonly agent = injectAiAgent({
    systemPrompt: 'You are a helpful order support agent.',
    tools: [lookupOrderTool],
    maxSteps: 4,
  });

  async ask(): Promise<void> {
    await this.agent.run('Where is order ORD-42?');
  }
}
```

### Reasoning & Citations Channels (`@rc`)

Both `injectChat()` and `injectAiAgent()` surface provider-native reasoning traces and grounding citations separately from visible assistant text across all built-in wire drivers (Gemini `thought` parts & `groundingMetadata`/`citationMetadata`, Anthropic `thinking_delta` & `citations_delta`, OpenAI Responses reasoning summaries & `url_citation` annotations, OpenAI-compatible `reasoning_content` & `citations`, Ollama `message.thinking`, Vercel AI SDK v4/v5 reasoning/source events, and HTTP/ADK proxy `{ thought, reasoning, citations }` SSE frames):

- **Live streaming signals**: `streamingReasoning()` (`Signal<string>`) and `streamingCitations()` (`Signal<readonly AiCitation[]>`) update incrementally during an active turn and reset when the turn finishes, aborts, or clears.
- **Finalized message metadata**: Completed assistant `AiChatMessage` entries include optional `reasoning?: string` and `citations?: readonly AiCitation[]`, both preserved by `serializeChatMessages()` and `deserializeChatMessages()`.
- **Low-level session hooks**: `AiSession.promptStreaming()` continues to yield `AsyncIterable<string>` for full backward compatibility. Pass `onReasoningDelta` and `onCitation` in `AiPromptOptions`, or read `session.lastTurnReasoning` and `session.lastTurnCitations` after a turn completes.

#### Accessible UI Guidance (WCAG 2.2)

When rendering reasoning panels and citation lists in Angular templates:

1. **Keyboard-accessible disclosure controls**: Use native `<details>` / `<summary>` or a `<button type="button" [attr.aria-expanded]="...">` so keyboard and screen-reader users can expand or collapse reasoning traces without custom focus hacks.
2. **Safe text interpolation (no raw unescaped HTML)**: Render `msg.reasoning`, `citation.title`, and `citation.snippet` via Angular text interpolation (`{{ ... }}`) rather than `[innerHTML]` so untrusted model output cannot inject scripts or markup.
3. **Descriptive citation link labels**: Provide meaningful link text (such as `citation.title || citation.url`) instead of bare numeric markers like `[1]`, and use `rel="noopener noreferrer"` when opening external sources in a new tab.

```html
@if (chat.streamingReasoning()) {
<details open>
  <summary>Reasoning (in progress)</summary>
  <pre>{{ chat.streamingReasoning() }}</pre>
</details>
} @for (msg of chat.messages(); track msg.id) {
<article>
  @if (msg.reasoning) {
  <details>
    <summary>Show reasoning</summary>
    <pre>{{ msg.reasoning }}</pre>
  </details>
  }
  <p>{{ msg.content }}</p>
  @if (msg.citations?.length) {
  <section aria-label="Sources">
    <ul>
      @for (citation of msg.citations; track citation.id ?? citation.url ?? $index) {
      <li>
        @if (citation.url) {
        <a [href]="citation.url" target="_blank" rel="noopener noreferrer">
          {{ citation.title || citation.url }}
        </a>
        } @else {
        <span>{{ citation.title || citation.snippet }}</span>
        }
      </li>
      }
    </ul>
  </section>
  }
</article>
}
```

## W3C Built-In AI Tasks (`@angular-helpers/ai/tasks` — `@rc`)

Signal-first wrappers for the W3C Built-in AI task APIs (`injectSummarizer`, `injectTranslator`, `injectLanguageDetector`, `injectWriter`, `injectRewriter`) with opt-in prompt fallback via `withTaskPromptFallback()` or per-handle `{ fallback: 'prompt' }`:

```typescript
import { Component } from '@angular/core';
import {
  injectLanguageDetector,
  injectRewriter,
  injectSummarizer,
  injectTranslator,
  injectWriter,
} from '@angular-helpers/ai/tasks';

@Component({
  selector: 'app-ai-tasks',
  template: `
    <button type="button" (click)="runAll()">Run tasks</button>
    <p>Summary: {{ summarizer.text() }}</p>
    <p>Detected: {{ detector.topLanguage()?.detectedLanguage }}</p>
    <p>Spanish: {{ translator.text() }}</p>
    <p>Draft: {{ writer.text() }}</p>
    <p>Polished: {{ rewriter.text() }}</p>
  `,
})
export class AiTasksComponent {
  readonly summarizer = injectSummarizer({ type: 'key-points', length: 'short' });
  readonly detector = injectLanguageDetector();
  readonly translator = injectTranslator({ sourceLanguage: 'en', targetLanguage: 'es' });
  readonly writer = injectWriter({ tone: 'neutral', length: 'short' });
  readonly rewriter = injectRewriter({ tone: 'more-formal', length: 'shorter' });

  async runAll(): Promise<void> {
    const sample = 'Angular 22 introduces zoneless defaults and signal-first ergonomics.';
    await this.summarizer.summarizeStreaming(sample);
    await this.detector.detect(sample);
    await this.translator.translateStreaming(sample);
    await this.writer.writeStreaming('Draft a 1-sentence changelog entry for Angular 22.');
    await this.rewriter.rewriteStreaming(sample);
  }
}
```

## Deterministic Unit Testing (`@angular-helpers/ai/testing` — `@rc`)

Test components and services with `provideAiTesting()` and `AiTestingController` (modeled on Angular's `HttpTestingController`)—zero browser model downloads, zero network flakiness:

```typescript
import { TestBed } from '@angular/core/testing';
import { injectLanguageModel } from '@angular-helpers/ai';
import { AiTestingController, provideAiTesting } from '@angular-helpers/ai/testing';

TestBed.configureTestingModule({
  providers: [provideAiTesting()],
});

const controller = TestBed.inject(AiTestingController);
const model = TestBed.runInInjectionContext(() => injectLanguageModel());

const pending = model.promptStreaming('Explain Angular signals');
const req = controller.expectOne('Explain Angular signals');
req.emitChunk('Signals track ');
req.emitChunk('fine-grained state.');
req.complete();

await pending;
// model.text() === 'Signals track fine-grained state.'
controller.verify();
```

### Angular 22 WebMCP (`@angular-helpers/ai/webmcp`)

On Angular 22+, opt into WebMCP tool bridging and expose reactive component signals as outbound browser agent tools:

```typescript
import type { ApplicationConfig } from '@angular/core';
import { Component, signal } from '@angular/core';
import { provideAi, withBuiltInPrompt, withToolRegistry } from '@angular-helpers/ai';
import { exposeSignalAsTool, withWebMcpBridge } from '@angular-helpers/ai/webmcp';

export const appConfig: ApplicationConfig = {
  providers: [provideAi(withBuiltInPrompt(), withToolRegistry(), withWebMcpBridge())],
};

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
}
```

## Production Recipes

Full multi-file TypeScript and HTML recipes are available in the interactive docs:

- **Hybrid Built-In + BFF Proxy Routing**: Prefer Chrome's on-device Prompt API and route unsupported browsers through `createHttpProxyProvider()`, `withProvider()`, and `withRoutingPolicy()` — see [`withFallbackProvider` guide](https://gaspar1992.github.io/angular-helpers/docs/ai/with-fallback-provider).
- **Streaming Chat with Abort & Context Budget Tracking**: Multi-turn chat with `injectChat()`, mid-stream `stop()`, and live `contextUsage()` / `contextWindow()` metrics — see [`injectChat` guide](https://gaspar1992.github.io/angular-helpers/docs/ai/inject-chat).
- **Structured JSON Extraction into Angular Forms**: Infer output types from a `const` JSON Schema or Standard Schema validator with `injectStructuredObject()` and patch `ReactiveFormsModule` controls — see [`injectStructuredObject` guide](https://gaspar1992.github.io/angular-helpers/docs/ai/inject-structured-object).
- **Angular 22 WebMCP Tool & Signal Exposure**: Share `AiToolRegistry` tools and signal snapshots with browser agents via `@angular-helpers/ai/webmcp` — see [`withWebMcpBridge` guide](https://gaspar1992.github.io/angular-helpers/docs/ai/with-web-mcp-bridge).
- **Deterministic Unit Testing with `provideAiTesting()` & `AiTestingController`**: Assert prompts, stream incremental chunks, simulate errors, and call `controller.verify()` in `TestBed` without browser model downloads or network calls — see [`injectLanguageModel` guide](https://gaspar1992.github.io/angular-helpers/docs/ai/inject-language-model).

## Providers (`@angular-helpers/ai/providers` — `@rc`)

> **Requires `@angular-helpers/ai@rc` (`22.0.0-rc.0`):** Install with `npm install @angular-helpers/ai@rc` to use `@angular-helpers/ai/providers`.

Zero-dependency, tree-shakable secondary entry point built on an Abstract Factory + Protocol Driver architecture:

- `createAiProvider(driver, config)` & `defineAiProviderDriver(driver)` — build custom wire protocol providers while inheriting multi-turn history, streaming (`sse`, `ndjson`, `json`, `text`), abort rollback, partial JSON parsing, token usage tracking, HTTP errors, and SSR safety.
- `createOpenAiCompatibleProvider` (`openAiWireDriver`) — OpenAI, OpenRouter, Groq, LM Studio, vLLM, Mistral, Azure OpenAI, and Ollama `/v1`.
- `createOpenAiResponsesProvider` (`openAiResponsesWireDriver`) — OpenAI Responses API (`/v1/responses`) with `instructions`, `previousResponseId`, `store`, and event-typed SSE streaming.
- `createGeminiProvider` (`geminiWireDriver`) — Google Gemini native REST (`:streamGenerateContent?alt=sse`).
- `createAnthropicProvider` (`anthropicWireDriver`) — Anthropic Messages API (`/v1/messages`).
- `createOllamaProvider` (`ollamaWireDriver`) — local Ollama native `/api/chat` NDJSON with optional `/api/tags` availability probe.
- `createHttpProxyProvider` (`httpProxyWireDriver`) — generic BFF proxy adapter (recommended for production browser apps).
- `createVercelAiProvider` (`vercelAiWireDriver`) — Vercel AI SDK BFF adapter supporting v5 UI Message Stream and v4 Data Stream protocols.
- `createAdkProxyProvider` — client-safe BFF proxy adapter with ergonomic `sessionId` management for `@angular-helpers/ai/adk` SSR endpoints.

## Google ADK SSR Integration (`@angular-helpers/ai/adk` — `@rc`)

Run `@google/adk` agents strictly on your Angular SSR server (zero `@google/adk` or Node-only code in browser bundles) and stream responses over SSE to `injectChat`, `injectLanguageModel`, `injectStructuredObject`, or `aiResource`:

```typescript
// server.ts (Angular SSR / Express)
import express from 'express';
import { InMemoryRunner, LlmAgent } from '@google/adk';
import { createAdkExpressHandler, toAdkFunctionTool } from '@angular-helpers/ai/adk';
import { defineAiTool } from '@angular-helpers/ai';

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

const runner = new InMemoryRunner({
  appName: 'my-angular-app',
  agent: new LlmAgent({
    name: 'assistant',
    model: 'gemini-2.5-flash',
    instruction: 'You are a helpful Angular assistant.',
    tools: [weatherTool],
  }),
});

const app = express();
app.post(
  '/api/ai/adk',
  express.json(),
  createAdkExpressHandler({
    runner,
    // Verify a signed session cookie or auth token server-side; never trust raw
    // client headers (such as `x-user-id`) or fall back to `'anonymous'` for stateful sessions.
    resolveUserId: async (req) => verifySessionToken(req.headers.get('authorization')),
    maxLlmCalls: 8,
  }),
);
```

> **Security note:** Stateful ADK sessions (`sessionId`) fail closed with HTTP `401` unless `resolveUserId` is configured. Never trust unverified headers like `x-user-id` or fall back to a shared `'anonymous'` user ID for stateful sessions — extract the caller identity from a verified server-side session cookie or signed token, or omit `resolveUserId` (with `resolveSessionId: () => undefined`) for stateless `runEphemeral()` endpoints.

```typescript
// app.config.ts (Angular browser app — zero @google/adk imports)
import type { ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withProvider } from '@angular-helpers/ai';
import { createAdkProxyProvider } from '@angular-helpers/ai/providers';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withProvider('adk', () => createAdkProxyProvider({ url: '/api/ai/adk' })),
    ),
  ],
};
```

### Multi-Model Support (Anthropic, OpenAI / OpenAI-Compatible, Ollama)

Adapt any `@angular-helpers/ai/providers` wire driver to `@google/adk`'s `BaseLlm` — either by passing a model instance directly to `LlmAgent` or by registering model string patterns with `LLMRegistry`:

```typescript
// server.ts (Angular SSR)
import { InMemoryRunner, LlmAgent } from '@google/adk';
import {
  createAdkAnthropicModel,
  createAdkOllamaModel,
  createAdkOpenAiModel,
  createAdkWebHandler,
  registerAdkAnthropicModels,
  registerAdkOllamaModels,
  registerAdkOpenAiModels,
} from '@angular-helpers/ai/adk';

// 1. Direct BaseLlm instances (Anthropic, OpenAI / LM Studio / vLLM / Groq / Together, or local Ollama)
const claudeAgent = new LlmAgent({
  name: 'claude_assistant',
  model: createAdkAnthropicModel({
    model: 'claude-sonnet-4-5',
    apiKey: process.env['ANTHROPIC_API_KEY'],
  }),
  instruction: 'You are a concise Angular assistant.',
});

const groqAgent = new LlmAgent({
  name: 'groq_assistant',
  model: createAdkOpenAiModel({
    model: 'llama-3.3-70b-versatile',
    baseUrl: 'https://api.groq.com/openai/v1', // or LM Studio http://localhost:1234/v1, vLLM, Together
    apiKey: process.env['GROQ_API_KEY'],
  }),
  instruction: 'You are a fast code reviewer.',
});

const localOllamaAgent = new LlmAgent({
  name: 'ollama_assistant',
  model: createAdkOllamaModel({
    model: 'llama3.2', // defaults to http://localhost:11434, no API key required
  }),
  instruction: 'Answer locally without leaving the machine.',
});

// 2. Or register patterns with ADK's LLMRegistry so LlmAgent resolves models by string
registerAdkAnthropicModels({ apiKey: process.env['ANTHROPIC_API_KEY'] });
registerAdkOpenAiModels({ apiKey: process.env['OPENAI_API_KEY'] });
registerAdkOllamaModels({ baseUrl: 'http://localhost:11434' });

const registryRunner = new InMemoryRunner({
  appName: 'my-angular-app',
  agent: new LlmAgent({
    name: 'multi_model_assistant',
    model: 'openai/gpt-4o-mini', // or 'claude-sonnet-4-5' or 'ollama/llama3.2'
    instruction: 'You are a helpful Angular assistant.',
  }),
});

export const adkWebHandler = createAdkWebHandler({
  runner: registryRunner,
  // Resolve from a verified server-side session or signed token for stateful sessions.
  resolveUserId: async (req) => verifySessionToken(req.headers.get('authorization')),
});
```

## Angular Forms Primitives (`@angular-helpers/ai/forms` — `@rc`)

> **Requires `@angular-helpers/ai@rc` (`22.0.0-rc.0`):** Install with `npm install @angular-helpers/ai@rc` to use `@angular-helpers/ai/forms`.

Optional secondary entry point for Angular Reactive Forms and Signal Forms (`@angular/forms` is declared as an optional peer dependency so non-form consumers incur zero overhead):

- `injectAiFormAutofill` — streams `DeepPartial<T>` previews on top of `injectStructuredObject`, preserves dirty controls by default (`preserveDirty: true`), supports selective `apply()` and one-step `revert()` snapshots, and maps `AiSchemaValidationError` issues onto matching form control paths.
- `injectAiFieldCompletion` — streams debounced, abortable inline suggestions on top of `aiResource` with explicit `accept()` and `dismiss()` actions.
- `createAiAsyncValidator` — creates a debounced, abortable Angular `AsyncValidatorFn` returning standard `ValidationErrors` when a control value violates semantic criteria.

```typescript
import { Component } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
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
  selector: 'app-profile-form',
  imports: [ReactiveFormsModule],
  template: `
    <form [formGroup]="form" aria-label="AI-assisted profile form">
      <label for="profile-name">Full Name</label>
      <input id="profile-name" type="text" formControlName="name" />

      <label for="profile-bio">Bio</label>
      <textarea id="profile-bio" rows="3" formControlName="bio"></textarea>

      @if (bioSemanticError(); as reason) {
        <p role="alert">{{ reason }}</p>
      }
      @if (bioCompletion.hasSuggestion()) {
        <p>{{ bioCompletion.suggestion() }}</p>
        <button type="button" (click)="bioCompletion.accept()">Accept</button>
        <button type="button" (click)="bioCompletion.dismiss()">Dismiss</button>
      }

      <button type="button" (click)="autofillProfile()">Autofill</button>
      @if (autofill.hasPreview()) {
        <button type="button" (click)="autofill.apply()">Apply</button>
        <button type="button" (click)="autofill.discard()">Discard</button>
      }
      @if (autofill.canRevert()) {
        <button type="button" (click)="autofill.revert()">Revert</button>
      }
    </form>
  `,
})
export class ProfileFormComponent {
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
    buildPrompt: (val) => `Suggest a concise continuation for this bio: ${val}`,
  });

  bioSemanticError(): string | null {
    const err = this.form.controls.bio.errors?.['aiSemantic'] as { reason?: string } | undefined;
    return err?.reason ?? null;
  }

  async autofillProfile(): Promise<void> {
    await this.autofill.autofill('Elena Vance — Staff Angular engineer specializing in signals.');
  }
}
```

## RAG & Embeddings (`@angular-helpers/ai/rag` — `@rc`)

> **Requires `@angular-helpers/ai@rc` (`22.0.0-rc.0`):** Install with `npm install @angular-helpers/ai@rc` to use `@angular-helpers/ai/rag`, `withSsrSupport()`, `injectChatThreads()`, `createIndexedDbChatPersistenceAdapter()`, the embedding drivers in `@angular-helpers/ai/providers`, and the mock embedding helpers in `@angular-helpers/ai/testing`.

The `@angular-helpers/ai/rag` secondary entry point provides tree-shakeable embedding contracts, pure vector utilities (`cosineSimilarity()`, `dotProduct()`, `normalizeVector()`, `chunkText()`), a pluggable in-memory vector store with optional SSR-safe IndexedDB persistence (`createInMemoryVectorStore()`), signal primitives (`injectEmbedding()`, `injectRagRetriever()`), and an agent tool helper (`createRagRetrievalTool()`).

### SSR Support, Reasoning/Citations & IndexedDB Threads (`22.0.0-rc.0`)

- **`withSsrSupport({ timeoutMs })`**: Opts remote providers into Angular SSR execution for `aiResource()` and `injectRagRetriever()` using `PendingTasks` and `TransferState` hydration without duplicate client requests.
- **`createIndexedDbChatPersistenceAdapter()` & `injectChatThreads()`**: Persist multi-turn conversations and binary multimodal attachments natively in IndexedDB with SSR-safe degradation, while reactively listing, refreshing, and deleting persisted thread IDs.
- **Reasoning deltas & grounded citations**: Stream reasoning traces (`onReasoningDelta` / `chat.streamingReasoning()`) and source citations (`onCitation` / `chat.streamingCitations()`) alongside assistant responses.

Pair it with built-in embedding drivers from `@angular-helpers/ai/providers` (`createOpenAiEmbeddingProvider()`, `createGeminiEmbeddingProvider()`, `createOllamaEmbeddingProvider()`, `createHttpProxyEmbeddingProvider()`) and deterministic mocks from `@angular-helpers/ai/testing` (`createMockEmbeddingProvider()`):

```typescript
import { Component, signal } from '@angular/core';
import { provideAi } from '@angular-helpers/ai';
import { createHttpProxyEmbeddingProvider } from '@angular-helpers/ai/providers';
import {
  createInMemoryVectorStore,
  injectRagRetriever,
  withEmbeddingProvider,
} from '@angular-helpers/ai/rag';

export const ragProviders = [
  provideAi(
    withEmbeddingProvider(() =>
      createHttpProxyEmbeddingProvider({ url: '/api/ai/embed', model: 'text-embedding-3-small' }),
    ),
  ),
];

@Component({
  selector: 'app-docs-search',
  template: '',
})
export class DocsSearchComponent {
  readonly query = signal('');
  readonly store = createInMemoryVectorStore<{ section: string }>();
  readonly retriever = injectRagRetriever({
    store: this.store,
    query: this.query,
    topK: 5,
  });
}
```

## Interactive Documentation & Demo

- **[AI Package Docs](https://gaspar1992.github.io/angular-helpers/docs/ai)**
- **[AI Live Demo](https://gaspar1992.github.io/angular-helpers/demo/ai)**
- **[Quick-Start Blog Guide (EN)](https://gaspar1992.github.io/angular-helpers/blog/ai-browser-native-prompt-api-and-webmcp)** · **[Guía rápida en español (ES)](https://gaspar1992.github.io/angular-helpers/blog/ai-browser-native-prompt-api-and-webmcp-es)**
- **[Design Proposal](https://github.com/Gaspar1992/angular-helpers/blob/main/docs/design-proposals/ai-package-prompt-api-webmcp.md)**
- **[Blog & Guides (EN)](https://gaspar1992.github.io/angular-helpers/blog)** · **[Documentación y guías en español (ES)](https://gaspar1992.github.io/angular-helpers/es)**
- **Feeds**: [RSS (EN)](https://gaspar1992.github.io/angular-helpers/rss.xml) · [RSS (ES)](https://gaspar1992.github.io/angular-helpers/rss-es.xml) · [JSON Feed](https://gaspar1992.github.io/angular-helpers/feed.json)

## License

MIT
