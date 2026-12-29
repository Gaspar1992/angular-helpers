# `@angular-helpers/ai`

Unified browser-native AI utilities for Angular 20–22: inbound LLM prompting (`window.LanguageModel` or a pluggable fallback provider) and outbound tool exposure via Angular 22 WebMCP.

## Compatibility

- `@angular-helpers/ai`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0`
- `@angular-helpers/ai/webmcp`: Angular `>=22.0.0` (uses Angular 22's experimental WebMCP APIs)

## Installation

```bash
ng add @angular-helpers/ai
```

Select the tree-shakable features you need (defaults to `withBuiltInPrompt()` and `withToolRegistry()`):

```bash
ng add @angular-helpers/ai --features=built-in-prompt
```

## Quick Start

```typescript
import type { ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withToolRegistry } from '@angular-helpers/ai';

export const appConfig: ApplicationConfig = {
  providers: [provideAi(withBuiltInPrompt(), withToolRegistry())],
};
```

On Angular 22+, opt into WebMCP tool bridging from `@angular-helpers/ai/webmcp`:

```typescript
import type { ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withToolRegistry } from '@angular-helpers/ai';
import { withWebMcpBridge } from '@angular-helpers/ai/webmcp';

export const appConfig: ApplicationConfig = {
  providers: [provideAi(withBuiltInPrompt(), withToolRegistry(), withWebMcpBridge())],
};
```

## Production Recipes

Full multi-file TypeScript and HTML recipes are available in the interactive docs:

- **Hybrid Built-In + Cloud `HttpClient` Fallback**: Prefer Chrome's on-device Prompt API and route unsupported browsers to your Angular `HttpClient` backend — see [`withFallbackProvider` guide](https://gaspar1992.github.io/angular-helpers/docs/ai/with-fallback-provider).
- **Streaming Chat with Abort & Context Budget Tracking**: Multi-turn chat with `injectChat()`, mid-stream `stop()`, and live `contextUtilization()` progress — see [`injectChat` guide](https://gaspar1992.github.io/angular-helpers/docs/ai/inject-chat).
- **Structured JSON Extraction into Angular Forms**: Infer output types from a `const` JSON Schema with `injectStructuredObject()` and patch `ReactiveFormsModule` controls — see [`injectStructuredObject` guide](https://gaspar1992.github.io/angular-helpers/docs/ai/inject-structured-object).
- **Angular 22 WebMCP Tool & Signal Exposure**: Share `AiToolRegistry` tools and signal snapshots with browser agents via `@angular-helpers/ai/webmcp` — see [`withWebMcpBridge` guide](https://gaspar1992.github.io/angular-helpers/docs/ai/with-web-mcp-bridge).
- **Deterministic Unit Testing with a Mock `AiProvider`**: Test components with `TestBed` and `withFallbackProvider()` without browser model downloads or network calls — see [`injectLanguageModel` guide](https://gaspar1992.github.io/angular-helpers/docs/ai/inject-language-model).

## Interactive Documentation & Demo

- **[AI Package Docs](https://gaspar1992.github.io/angular-helpers/docs/ai)**
- **[AI Live Demo](https://gaspar1992.github.io/angular-helpers/demo/ai)**
- **[Quick-Start Blog Guide (EN)](https://gaspar1992.github.io/angular-helpers/blog/ai-browser-native-prompt-api-and-webmcp)** · **[Guía rápida en español (ES)](https://gaspar1992.github.io/angular-helpers/blog/ai-browser-native-prompt-api-and-webmcp-es)**
- **[Design Proposal](../../docs/design-proposals/ai-package-prompt-api-webmcp.md)**
