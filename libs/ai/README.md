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

On Angular 22+, opt into WebMCP tool bridging from `@angular-helpers/ai/webmcp`:

```typescript
import type { ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withToolRegistry } from '@angular-helpers/ai';
import { withWebMcpBridge } from '@angular-helpers/ai/webmcp';

export const appConfig: ApplicationConfig = {
  providers: [provideAi(withBuiltInPrompt(), withToolRegistry(), withWebMcpBridge())],
};
```

## Interactive Documentation & Demo

- **[AI Package Docs](https://gaspar1992.github.io/angular-helpers/docs/ai)**
- **[AI Live Demo](https://gaspar1992.github.io/angular-helpers/demo/ai)**
- **[Design Proposal](../../docs/design-proposals/ai-package-prompt-api-webmcp.md)**
