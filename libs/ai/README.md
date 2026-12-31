# `@angular-helpers/ai`

Unified browser-native AI utilities for Angular 20–22: inbound LLM prompting (`window.LanguageModel` or a pluggable fallback provider) and outbound tool exposure via Angular 22 WebMCP.

## Compatibility

### Published on `latest` (`@angular-helpers/ai@0.1.0`)

- `@angular-helpers/ai`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0`
- `@angular-helpers/ai/webmcp`: Angular `>=22.0.0` (uses Angular 22's experimental WebMCP APIs)

### Preview on `@next` (`@angular-helpers/ai@next` / `22.0.0-next.0`)

- `@angular-helpers/ai/tasks`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (W3C Built-in AI task primitives with opt-in prompt fallback)
- `@angular-helpers/ai/testing`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (runner-agnostic `TestBed` harness)
- `@angular-helpers/ai/providers`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (built-in OpenAI-compatible, Gemini, Anthropic, Ollama, and BFF proxy wire drivers)
- `@angular-helpers/ai/adk`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (Node/SSR-only Google ADK `@google/adk` Web/Express BFF handlers and `toAdkFunctionTool`)
- `@angular-helpers/ai/forms`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (optional `@angular/forms` peer — signal-first form autofill, inline field completion, and async semantic validation)

## Installation

Install the current `latest` release (`0.1.0`, includes `.` and `./webmcp` plus the `ng-add` schematic):

```bash
ng add @angular-helpers/ai
```

Select the tree-shakable features you need (defaults to `withBuiltInPrompt()` and `withToolRegistry()`):

```bash
ng add @angular-helpers/ai --features=built-in-prompt,fallback-provider
```

Available `--features` values:

- `built-in-prompt` — `withBuiltInPrompt()` (default)
- `tool-registry` — `withToolRegistry()` (default)
- `fallback-provider` — scaffolds `src/app/ai/fallback-ai.provider.ts` and wires `withFallbackProvider(() => createFallbackAiProvider())`
- `webmcp` — on Angular 22+, imports `withWebMcpBridge` from `@angular-helpers/ai/webmcp` and places `withWebMcpBridge()` after `withToolRegistry()` (safely skipped with guidance on Angular 20–21)

## Code Generators (`@next`)

> **Requires `@angular-helpers/ai@next` (`22.0.0-next.0`):** The `ai-tool` and `ai-provider` generators are not included in `0.1.0` (`latest`). Install `@angular-helpers/ai@next` first (`npm install @angular-helpers/ai@next`).

Scaffold a typed `defineAiTool(...)` module and unit test:

```bash
ng generate @angular-helpers/ai:ai-tool search-docs
```

Scaffold a custom fallback `AiProvider` adapter and unit test:

```bash
ng generate @angular-helpers/ai:ai-provider openai
```

## Quick Start

```typescript
import type { ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withToolRegistry } from '@angular-helpers/ai';

export const appConfig: ApplicationConfig = {
  providers: [provideAi(withBuiltInPrompt(), withToolRegistry())],
};
```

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

### `injectChat`

Multi-turn streaming chat with message history, status signals, and context window metrics (`contextUsage`, `contextWindow`; `contextUtilization` is available in `@angular-helpers/ai@next`):

```typescript
import { Component } from '@angular/core';
import { injectChat } from '@angular-helpers/ai';

@Component({
  selector: 'app-ai-chat',
  template: `
    @for (msg of chat.messages(); track msg.id) {
      <p>
        <strong>{{ msg.role }}:</strong> {{ msg.content }}
      </p>
    }
    <button type="button" (click)="send()" [disabled]="chat.status() === 'streaming'">Send</button>
  `,
})
export class AiChatComponent {
  readonly chat = injectChat({
    systemPrompt: 'You are a concise Angular assistant.',
  });

  async send(): Promise<void> {
    await this.chat.sendMessage('Explain Angular signals in one sentence.');
  }
}
```

### `injectStructuredObject`

Infer TypeScript output types directly from a `const` JSON Schema without external schema libraries:

```typescript
import { Component } from '@angular/core';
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
  template: `
    <button type="button" (click)="extract()" [disabled]="result.isLoading()">Extract</button>
    @if (result.object(); as data) {
      <h3>{{ data.title }}</h3>
    }
  `,
})
export class AiStructuredComponent {
  readonly result = injectStructuredObject({ schema: SUMMARY_SCHEMA });

  async extract(): Promise<void> {
    await this.result.submit('Summarize Angular signals and zoneless change detection.');
  }
}
```

### `withFallbackProvider`

Route Firefox, Safari, and SSR traffic to a custom `HttpClient` cloud provider while forwarding `responseConstraint` for structured output:

```typescript
import { inject } from '@angular/core';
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
};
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

- **Hybrid Built-In + Cloud `HttpClient` Fallback**: Prefer Chrome's on-device Prompt API and route unsupported browsers to your Angular `HttpClient` backend — see [`withFallbackProvider` guide](https://gaspar1992.github.io/angular-helpers/docs/ai/with-fallback-provider).
- **Streaming Chat with Abort & Context Budget Tracking**: Multi-turn chat with `injectChat()`, mid-stream `stop()`, and live `contextUsage()` / `contextWindow()` metrics — see [`injectChat` guide](https://gaspar1992.github.io/angular-helpers/docs/ai/inject-chat).
- **Structured JSON Extraction into Angular Forms**: Infer output types from a `const` JSON Schema with `injectStructuredObject()` and patch `ReactiveFormsModule` controls — see [`injectStructuredObject` guide](https://gaspar1992.github.io/angular-helpers/docs/ai/inject-structured-object).
- **Angular 22 WebMCP Tool & Signal Exposure**: Share `AiToolRegistry` tools and signal snapshots with browser agents via `@angular-helpers/ai/webmcp` — see [`withWebMcpBridge` guide](https://gaspar1992.github.io/angular-helpers/docs/ai/with-web-mcp-bridge).
- **Deterministic Unit Testing with a Mock `AiProvider`**: Test components with `TestBed` and `withFallbackProvider()` without browser model downloads or network calls — see [`injectLanguageModel` guide](https://gaspar1992.github.io/angular-helpers/docs/ai/inject-language-model).

## Providers (`@angular-helpers/ai/providers` — `@next`)

> **Requires `@angular-helpers/ai@next` (`22.0.0-next.0`):** Install with `npm install @angular-helpers/ai@next` to use `@angular-helpers/ai/providers`.

Zero-dependency, tree-shakable secondary entry point built on an Abstract Factory + Protocol Driver architecture:

- `createAiProvider(driver, config)` & `defineAiProviderDriver(driver)` — build custom wire protocol providers while inheriting multi-turn history, streaming (`sse`, `ndjson`, `json`, `text`), abort rollback, partial JSON parsing, token usage tracking, HTTP errors, and SSR safety.
- `createOpenAiCompatibleProvider` (`openAiWireDriver`) — OpenAI, OpenRouter, Groq, LM Studio, vLLM, Mistral, Azure OpenAI, and Ollama `/v1`.
- `createGeminiProvider` (`geminiWireDriver`) — Google Gemini native REST (`:streamGenerateContent?alt=sse`).
- `createAnthropicProvider` (`anthropicWireDriver`) — Anthropic Messages API (`/v1/messages`).
- `createOllamaProvider` (`ollamaWireDriver`) — local Ollama native `/api/chat` NDJSON with optional `/api/tags` availability probe.
- `createHttpProxyProvider` (`httpProxyWireDriver`) — generic BFF proxy adapter (recommended for production browser apps).
- `createAdkProxyProvider` — client-safe BFF proxy adapter with ergonomic `sessionId` management for `@angular-helpers/ai/adk` SSR endpoints.

## Google ADK SSR Integration (`@angular-helpers/ai/adk` — `@next`)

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
    resolveUserId: (req) => req.headers.get('x-user-id') ?? 'anonymous',
    maxLlmCalls: 8,
  }),
);
```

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
  resolveUserId: (req) => req.headers.get('x-user-id') ?? 'anonymous',
});
```

## Angular Forms Primitives (`@angular-helpers/ai/forms` — `@next`)

> **Requires `@angular-helpers/ai@next` (`22.0.0-next.0`):** Install with `npm install @angular-helpers/ai@next` to use `@angular-helpers/ai/forms`.

Optional secondary entry point for Angular Reactive Forms and Signal Forms (`@angular/forms` is declared as an optional peer dependency so non-form consumers incur zero overhead):

- `injectAiFormAutofill` — streams `DeepPartial<T>` previews on top of `injectStructuredObject`, preserves dirty controls by default (`preserveDirty: true`), supports selective `apply()` and one-step `revert()` snapshots, and maps `AiSchemaValidationError` issues onto matching form control paths.
- `injectAiFieldCompletion` — streams debounced, abortable inline suggestions on top of `aiResource` with explicit `accept()` and `dismiss()` actions.
- `createAiAsyncValidator` — creates a debounced, abortable Angular `AsyncValidatorFn` returning standard `ValidationErrors` when a control value violates semantic criteria.

```typescript
import { Component } from '@angular/core';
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
  selector: 'app-profile-form',
  template: '',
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
