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

### Cross-Browser Streaming Fallbacks (`@angular-helpers/ai/providers`)

Connect a backend proxy endpoint (recommended for production browser apps) or a local OpenAI-compatible server (Ollama `/v1`, LM Studio):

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
