# Design Proposal: `@angular-helpers/ai` (Prompt API + WebMCP)

Create a dedicated **`@angular-helpers/ai`** package instead of adding Chrome's Prompt API and Angular WebMCP integrations to `@angular-helpers/browser-web-apis`. It unifies both sides of browser-native AI—inbound LLM consumption (`window.LanguageModel` or a pluggable fallback) and outbound tool exposure (Angular 22 WebMCP)—under one DI-aware, signal-first tool contract.

> **Status:** Phase 1 MVP in progress (`libs/ai`, core + `/webmcp`).

---

## 1. Decision Summary

| Criterion                   | `@angular-helpers/browser-web-apis/experimental`              | `@angular-helpers/ai` (Recommended)                                                                        |
| :-------------------------- | :------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------- |
| **Domain cohesion**         | Wraps low-level Browser Web APIs 1:1.                         | AI / Agentic UI domain (same precedent as `security` for WebCrypto and `storage`).                         |
| **Angular compatibility**   | Package promises Angular `^20.0.0 \|\| ^21.0.0 \|\| ^22.0.0`. | Core stays `20–22`; `/webmcp` isolates Angular `22+` experimental WebMCP APIs.                             |
| **Breaking-change cadence** | Mature package (`22.11.0`); consumers expect stability.       | Both APIs are evolving drafts (`navigator.modelContext` → `document.modelContext` → `window.toolManager`). |
| **Cross-browser strategy**  | Browser-only wrappers; no provider abstraction.               | First-class `AI_PROVIDER` fallback pattern for Firefox, Safari, and unsupported GPUs.                      |

Adding a standalone 1:1 wrapper for `window.LanguageModel` _alone_ could fit in `browser-web-apis/experimental`. The moment Prompt API and WebMCP share a unified tool registry and fallback architecture, they belong in their own package.

---

## 2. Browser & Standards Landscape (2026)

| API                                                         | Chrome / Edge                                   | Firefox (Mozilla)                                     | Safari (WebKit)                                 | Angular 22 Support                                                                    |
| :---------------------------------------------------------- | :---------------------------------------------- | :---------------------------------------------------- | :---------------------------------------------- | :------------------------------------------------------------------------------------ |
| **Prompt API** (`window.LanguageModel`)                     | Shipped (Gemini Nano / Phi-4-mini)              | **Negative** (model lock-in & vendor ToU concerns)    | **Negative** (prefers low-level WebGPU / WebNN) | Browser-native only                                                                   |
| **WebMCP** (`document.modelContext` → `window.toolManager`) | Active Origin Trial (extended through mid-2027) | Neutral / active in W3C incubation, no shipping build | **Opposed** (prefers semantic HTML / ARIA)      | `provideExperimentalWebMcpTools` & `declareExperimentalWebMcpTool` in `@angular/core` |

The two APIs are complementary directions of the same tool contract:

- **WebMCP (outbound):** Your Angular app exposes typed, schema-validated tools to external browser agents using the active tab's state and authentication.
- **Prompt API (inbound):** Your Angular app consumes an on-device LLM for local inference, streaming, and structured outputs.

---

## 3. Entry Points & Compatibility Matrix

This layout mirrors `@angular-helpers/security` and its optional `/signal-forms` secondary entry point:

| Entry Point                             | Angular Versions | Responsibility                                                                                                                                                                                                  |
| :-------------------------------------- | :--------------: | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@angular-helpers/ai`                   |    20, 21, 22    | Core providers (`provideAi`, `withBuiltInPrompt`, `withFallbackProvider`, `withToolRegistry`), `AiProvider`/`AiSession` contracts, `AiToolDescriptor`, `AiToolRegistry`, `defineAiTool`, `injectLanguageModel`. |
| `@angular-helpers/ai/webmcp`            |   **22+ only**   | Angular WebMCP bridge (`withWebMcpBridge`, `provideAiTools`, `registerAiTool`, `exposeSignalAsTool`, `injectWebMcpSupport`). Never imported by the main entry point.                                            |
| `@angular-helpers/ai/tasks` _(Phase 2)_ |    20, 21, 22    | Task-specific Built-in AI primitives (`injectSummarizer`, `injectTranslator`, `injectLanguageDetector`, `injectWriter`, `injectRewriter`).                                                                      |

### Architecture Flow

```mermaid
flowchart LR
  Tool["defineAiTool()"] --> Registry["AiToolRegistry (DI-scoped)"]
  Registry -->|"Outbound (Angular 22+)"| WebMcp["@angular-helpers/ai/webmcp"]
  WebMcp --> BrowserAgent["Browser Agent (document.modelContext)"]
  Registry -->|"Inbound (tool calling)"| Prompt["injectLanguageModel()"]
  Prompt --> Provider{"AI_PROVIDER"}
  Provider -->|"Chrome / Edge"| BuiltIn["Built-in Prompt API (window.LanguageModel)"]
  Provider -->|"Firefox / Safari / Fallback"| Fallback["Custom Fallback Provider (Cloud / WebGPU)"]
```

---

## 4. Proposed API Surface & Contracts

All public APIs are strict TypeScript (no `any`), standalone/functional, zoneless-compatible, and SSR-safe.

### 4.1 Core Types (`@angular-helpers/ai`)

```typescript
export type AiAvailability = 'unavailable' | 'downloadable' | 'downloading' | 'available';

export type AiProviderKind = 'built-in' | 'fallback' | 'none';

export interface AiToolDescriptor<
  InputSchema extends object = object,
  OutputSchema extends object = object,
> {
  readonly name: string;
  readonly description: string;
  readonly inputSchema?: InputSchema;
  readonly outputSchema?: OutputSchema;
  readonly execute: (args: unknown, client?: unknown) => unknown | Promise<unknown>;
}

export interface AiSessionOptions {
  readonly systemPrompt?: string;
  readonly tools?: 'registered' | readonly AiToolDescriptor[];
  readonly signal?: AbortSignal;
}

export interface AiSession {
  prompt(input: string, options?: { signal?: AbortSignal }): Promise<string>;
  promptStreaming(input: string, options?: { signal?: AbortSignal }): AsyncIterable<string>;
  promptStructured<T>(
    input: string,
    responseConstraint: object,
    options?: { signal?: AbortSignal },
  ): Promise<T>;
  destroy(): void;
}

export interface AiProvider {
  readonly kind: Exclude<AiProviderKind, 'none'>;
  availability(): Promise<AiAvailability>;
  createSession(
    options: AiSessionOptions,
    onDownloadProgress?: (percent: number) => void,
  ): Promise<AiSession>;
}
```

### 4.2 Define Once, Run Everywhere (`defineAiTool`)

`AiToolDescriptor` stays structurally compatible with Angular 22's `WebMcpToolDescriptor` (`ToolDescriptor` in `@angular/core`), so a single definition serves both WebMCP and in-page prompting:

```typescript
import { inject } from '@angular/core';
import { defineAiTool } from '@angular-helpers/ai';
import { CatalogService } from './catalog.service';

export const searchProductsTool = defineAiTool({
  name: 'search_products',
  description: 'Search catalog products by text query.',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string' },
    },
    required: ['query'],
  } as const,
  execute: async ({ query }) => {
    const catalog = inject(CatalogService);
    return catalog.search(query);
  },
});
```

### 4.3 Application Configuration (`provideAi` + `with*`)

```typescript
import { ApplicationConfig, inject } from '@angular/core';
import {
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withToolRegistry,
} from '@angular-helpers/ai';
import { provideAiTools, withWebMcpBridge } from '@angular-helpers/ai/webmcp';
import { MyCloudAiProvider } from './my-cloud-ai.provider';
import { searchProductsTool } from './search-products.tool';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withFallbackProvider(() => inject(MyCloudAiProvider)),
      withToolRegistry(),
      withWebMcpBridge(),
    ),
    provideAiTools([searchProductsTool]),
  ],
};
```

### 4.4 Inbound Consumption (`injectLanguageModel`)

```typescript
const lm = injectLanguageModel({
  systemPrompt: 'You are a concise shopping assistant.',
  tools: 'registered',
});

// Readonly signals
lm.availability(); // Signal<AiAvailability>
lm.providerKind(); // Signal<AiProviderKind>
lm.downloadProgress(); // Signal<number | null> (0..100)
lm.isGenerating(); // Signal<boolean>
lm.text(); // Signal<string> (accumulated stream)
lm.error(); // Signal<unknown>

// Imperative actions
await lm.prepare(); // Call from a user gesture when availability() === 'downloadable'
const answer = await lm.prompt('Summarize my cart');
const data = await lm.promptStructured('Extract budget', budgetSchema);
lm.abort(); // Aborts in-flight generation; DestroyRef also destroys session
```

### 4.5 Outbound Exposure (`@angular-helpers/ai/webmcp`)

```typescript
// Component-scoped (auto-unregistered on DestroyRef cleanup)
registerAiTool(addToCartTool);

// Ergonomic signal helper (read-only snapshot tool)
exposeSignalAsTool({
  name: 'get_cart_summary',
  description: 'Returns the current shopping cart summary.',
  source: this.cartSummary, // Signal<T>
});

// Runtime capability check (SSR-safe)
const webMcp = injectWebMcpSupport();
webMcp.isSupported(); // Signal<boolean>
webMcp.registeredTools(); // Signal<readonly string[]>
```

---

## 5. Technical Constraints & Guardrails

| Constraint                     | Mitigation                                                                                                                                                                                                                                                           |
| :----------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **User Gesture Gate**          | Chrome requires user activation to call `LanguageModel.create()` when the model is `'downloadable'`. `injectLanguageModel()` never auto-initializes a session in the constructor or an `effect()`; consumers call `prepare()` or `prompt()` from a user interaction. |
| **VRAM & Session Leaks**       | On-device sessions hold GPU/RAM resources. `DestroyRef.onDestroy()` always calls `abort()` and `session.destroy()`.                                                                                                                                                  |
| **Availability Literal Drift** | Chrome evolved availability strings from `'no' \| 'after-download' \| 'readily'` to `'unavailable' \| 'downloadable' \| 'downloading' \| 'available'`. The built-in adapter normalizes both to `AiAvailability`.                                                     |
| **SSR Safety**                 | On the server (`isPlatformServer`), availability resolves to `'unavailable'` and WebMCP registration is a no-op without touching `window`, `self`, or `document.modelContext`.                                                                                       |
| **Non-Chromium Browsers**      | Components never check browser brand. `AI_PROVIDER` selects `withBuiltInPrompt()` when available and transparently delegates to `withFallbackProvider()` otherwise.                                                                                                  |
| **Draft API Isolation**        | All calls to Angular's `provideExperimentalWebMcpTools` / `declareExperimentalWebMcpTool` and browser `modelContext` / `toolManager` probes live exclusively inside `@angular-helpers/ai/webmcp`.                                                                    |

---

## 6. Roadmap

### Phase 1 — MVP

- Scaffold `@angular-helpers/ai` with `ng-packagr`, `ng-add` schematic, and `sideEffects: false`.
- Implement core entry point: `provideAi()`, `withBuiltInPrompt()`, `withFallbackProvider()`, `withToolRegistry()`, `defineAiTool()`, `AiToolRegistry`, and `injectLanguageModel()`.
- Implement secondary entry point `@angular-helpers/ai/webmcp`: `withWebMcpBridge()`, `provideAiTools()`, `registerAiTool()`, `exposeSignalAsTool()`, and `injectWebMcpSupport()`.
- Add unit tests covering availability normalization, user-gesture lifecycle, `DestroyRef` cleanup, SSR guards, fallback routing, and mocked `LanguageModel` / `document.modelContext`.

### Phase 2 — Expansion

- Add `@angular-helpers/ai/tasks` with `injectSummarizer()`, `injectTranslator()`, `injectLanguageDetector()`, `injectWriter()`, and `injectRewriter()`.
- Add multi-step tool-calling loop (`injectAiAgent()`) over `AiToolRegistry`.
- Build an interactive demo and documentation page in `apps/web`.

---

## 7. Pre-Scaffold Checklist

- [x] Confirm package name (`@angular-helpers/ai`) and secondary entry points (`/webmcp` in Phase 1, `/tasks` in Phase 2).
- [x] Confirm `execute` input typing infers directly from `const` JSON Schema definitions (matching Angular 22's `ModelContextToolFromSchema`).
- [x] Confirm minimum Angular peer dependency strategy: `^20.0.0 || ^21.0.0 || ^22.0.0` on core, `>=22.0.0` documented for `/webmcp`.
- [x] Confirm Phase 1 uses interface-only fallback provider (user supplies `AiProvider` via `withFallbackProvider`).

## Next Step

Once the checklist above is confirmed, scaffold Phase 1 via `pnpm run generate:package` (or the Nx `create-package` generator) and implement `@angular-helpers/ai` core and `/webmcp` with unit tests first.
