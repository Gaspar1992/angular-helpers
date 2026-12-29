# `@angular-helpers/ai`

Unified browser-native AI utilities for Angular 20–22: inbound LLM prompting (`window.LanguageModel` or a pluggable fallback provider) and outbound tool exposure via Angular 22 WebMCP.

## Compatibility

- `@angular-helpers/ai`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0`
- `@angular-helpers/ai/providers`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (zero-dependency HTTP proxy and OpenAI-compatible streaming adapters)
- `@angular-helpers/ai/webmcp`: Angular `>=22.0.0` (uses Angular 22's experimental WebMCP APIs)

## Installation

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

## Code Generators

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

Multi-turn streaming chat with message history, status signals, and context window utilization tracking (`contextUsage`, `contextWindow`, `contextUtilization`):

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

### Cross-Browser Streaming Fallbacks (`@angular-helpers/ai/providers`)

Route Firefox, Safari, and SSR traffic to a backend proxy endpoint (recommended for production browser apps) or a local OpenAI-compatible server (Ollama `/v1`, LM Studio) with `withFallbackProvider`:

```typescript
import { PLATFORM_ID, inject, type ApplicationConfig } from '@angular/core';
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
        }),
      ),
    ),
  ],
};
```

> **Security Warning:** Never embed secret cloud LLM API keys in client-side Angular bundles. Use `createHttpProxyProvider()` with a backend proxy in production, and reserve direct `createOpenAiCompatibleProvider()` browser calls for local models (e.g. Ollama / LM Studio) or short-lived, user-scoped tokens.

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

## Interactive Documentation & Demo

- **[AI Package Docs](https://gaspar1992.github.io/angular-helpers/docs/ai)**
- **[AI Live Demo](https://gaspar1992.github.io/angular-helpers/demo/ai)**
- **[Design Proposal](https://github.com/Gaspar1992/angular-helpers/blob/main/docs/design-proposals/ai-package-prompt-api-webmcp.md)**

## License

MIT
