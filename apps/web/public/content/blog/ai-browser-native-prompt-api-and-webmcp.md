---
title: 'Browser-Native AI, Streaming Chat, Agents, Tasks, and WebMCP in Angular: @angular-helpers/ai'
publishedAt: '2026-12-29'
channel: 'experimental'
tags: ['ai', 'angular', 'signals', 'prompt-api', 'webmcp', 'ssr', 'zoneless']
package: 'ai'
excerpt: 'Adopt on-device Chrome Prompt API with built-in streaming providers, multi-provider routing, signal-first chat, agents, reactive aiResource, W3C tasks, Angular 22 WebMCP, and provideAiTesting with @angular-helpers/ai.'
---

# Browser-Native AI, Streaming Chat, Agents, Tasks, and WebMCP in Angular: `@angular-helpers/ai`

> **Experimental preview:** This article covers browser-experimental APIs (Chrome's built-in `window.LanguageModel` Prompt API, W3C Built-in AI Tasks, and Angular 22 WebMCP). Install `@angular-helpers/ai@0.1.0` (`ng add @angular-helpers/ai`) for the core `.` and `./webmcp` APIs, or `@angular-helpers/ai@next` (`22.0.0-next.2`) to use built-in streaming providers (`@angular-helpers/ai/providers`), multi-provider routing, `injectAiAgent()`, `aiResource()`, W3C tasks (`@angular-helpers/ai/tasks`), `@angular-helpers/ai/forms`, `@angular-helpers/ai/adk`, middleware/telemetry, and `provideAiTesting()` (`@angular-helpers/ai/testing`).

Adding AI workflows to an Angular application usually forces a choice between tightly coupling components to a single cloud SDK or writing fragile browser capability checks for Chrome's built-in Prompt API (`window.LanguageModel`). Meanwhile, SSR prerendering, zoneless change detection, abort handling, and unit testing quickly turn into boilerplate.

`@angular-helpers/ai` solves this with a composable, signal-first architecture for Angular 20–22 (plus an Angular 22+ `@angular-helpers/ai/webmcp` secondary entry point for outbound WebMCP tool exposure):

- **Built-in streaming providers & routing**: Prefer on-device inference via `withBuiltInPrompt()` and fail over transparently to zero-dependency wire drivers (`createHttpProxyProvider()`, `createOpenAiCompatibleProvider()`, `createGeminiProvider()`, `createAnthropicProvider()`, `createOllamaProvider()`) registered with `withProvider()` and prioritized via `withRoutingPolicy()`.
- **Signal-first primitives**: `injectLanguageModel()`, `injectChat()`, `injectStructuredObject()`, `injectAiAgent()`, `aiResource()`, and W3C task helpers (`@angular-helpers/ai/tasks`) manage sessions, abort controllers, context budget metrics, and `DestroyRef` cleanup automatically.
- **Deterministic testing & SSR safety**: Safe to inject during SSR without throwing (`availability()` reports `'unavailable'`), respects Chrome's user-gesture requirement for downloadable models, and ships `provideAiTesting()` + `AiTestingController` for zero-flakiness `TestBed` specs.

---

## 1. Hybrid Setup: Built-In Prompt API + Built-In Providers & Routing

Configure `provideAi()` in `app.config.ts` with `withBuiltInPrompt()`, `withProvider()`, `withRoutingPolicy()`, and `withTaskPromptFallback()`. For production browser apps, default to `createHttpProxyProvider()` so cloud API keys stay on your BFF/server:

```typescript
import type { ApplicationConfig } from '@angular/core';
import {
  provideAi,
  withBuiltInPrompt,
  withProvider,
  withRoutingPolicy,
  withToolRegistry,
} from '@angular-helpers/ai';
import { createHttpProxyProvider, createOllamaProvider } from '@angular-helpers/ai/providers';
import { withTaskPromptFallback } from '@angular-helpers/ai/tasks';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withProvider('bff', () => createHttpProxyProvider({ url: '/api/ai' })),
      withProvider('local-ollama', () =>
        createOllamaProvider({ baseUrl: 'http://localhost:11434', model: 'llama3.2' }),
      ),
      withRoutingPolicy('ready-first'),
      withTaskPromptFallback(),
      withToolRegistry(),
    ),
  ],
};
```

When Chrome's built-in Prompt API is available, requests stay local on-device. On Firefox, Safari, or unsupported hardware, `withRoutingPolicy('ready-first')` automatically routes to the first `'available'` provider—such as your streaming BFF proxy—while individual handles can also pin a specific provider with `{ provider: 'bff' }`.

---

## 2. Streaming Chat with Abort and Context Budget Tracking

`injectChat()` manages multi-turn conversation history, streaming status (`'ready' | 'submitted' | 'streaming' | 'error'`), mid-stream cancellation via `stop()`, and context window metrics (`contextUsage()`, `contextWindow()`):

```typescript
import { Component, computed, signal } from '@angular/core';
import { injectChat } from '@angular-helpers/ai';

@Component({
  selector: 'app-assistant-chat',
  template: `
    <p>Provider: {{ chat.providerKind() }} · Status: {{ chat.status() }}</p>
    @if (contextPercent(); as pct) {
      <p>Context budget: {{ pct }}%</p>
    }
    @for (msg of chat.messages(); track msg.id) {
      <article>
        <strong>{{ msg.role }}:</strong> {{ msg.content }}
      </article>
    }
    <input [value]="draft()" (input)="draft.set($any($event.target).value)" />
    @if (chat.status() === 'streaming' || chat.status() === 'submitted') {
      <button type="button" (click)="chat.stop()">Stop</button>
    } @else {
      <button type="button" (click)="send()">Send</button>
    }
  `,
})
export class AssistantChatComponent {
  readonly draft = signal('');
  readonly chat = injectChat({
    systemPrompt: 'You are a concise Angular architecture assistant.',
  });

  readonly contextPercent = computed(() => {
    const used = this.chat.contextUsage();
    const total = this.chat.contextWindow();
    return used === null || !total ? null : Math.round((used / total) * 100);
  });

  async send(): Promise<void> {
    const text = this.draft().trim();
    if (!text) return;
    this.draft.set('');
    await this.chat.sendMessage(text);
  }
}
```

---

## 3. Typed Structured JSON Extraction into Angular Forms

Pass a `const` JSON Schema (or any Standard Schema v1 validator such as Zod or Valibot) to `injectStructuredObject()` and TypeScript automatically infers the extracted shape via `InferAiSchema<Schema>`. When the extraction resolves, patch your Angular `FormGroup` directly:

```typescript
import { Component } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { injectStructuredObject } from '@angular-helpers/ai';

const EXPENSE_SCHEMA = {
  type: 'object',
  properties: {
    merchant: { type: 'string' },
    amount: { type: 'number' },
    currency: { type: 'string' },
  },
  required: ['merchant', 'amount', 'currency'],
} as const;

@Component({
  selector: 'app-expense-extractor',
  imports: [ReactiveFormsModule],
  template: `
    <button type="button" (click)="parseReceipt('Coffee at Blue Bottle $6.50 USD')">
      Extract into form
    </button>
    <form [formGroup]="form">
      <input formControlName="merchant" />
      <input type="number" formControlName="amount" />
      <input formControlName="currency" />
    </form>
  `,
})
export class ExpenseExtractorComponent {
  readonly extractor = injectStructuredObject({ schema: EXPENSE_SCHEMA });
  readonly form = new FormGroup({
    merchant: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    amount: new FormControl(0, { nonNullable: true }),
    currency: new FormControl('USD', { nonNullable: true }),
  });

  async parseReceipt(notes: string): Promise<void> {
    const extracted = await this.extractor.submit(notes);
    if (extracted) {
      this.form.patchValue(extracted);
    }
  }
}
```

---

## 4. Declarative Reactive Prompts with `aiResource()`

When AI output depends on reactive signals (like a selected record or search filter), `aiResource()` reruns automatically and aborts stale in-flight requests—while keeping each run isolated in a stateless session by default:

```typescript
import { Component, signal } from '@angular/core';
import { aiResource } from '@angular-helpers/ai';

@Component({
  selector: 'app-release-summary',
  template: `
    <input [value]="releaseTag()" (input)="releaseTag.set($any($event.target).value)" />
    @if (summary.isLoading()) {
      <p>Summarizing…</p>
    }
    @if (summary.value(); as text) {
      <p>{{ text }}</p>
    }
  `,
})
export class ReleaseSummaryComponent {
  readonly releaseTag = signal('Angular 22');

  readonly summary = aiResource({
    systemPrompt: 'Summarize the release highlights in 2 sentences.',
    request: () => {
      const tag = this.releaseTag().trim();
      return tag ? `Summarize key features of ${tag}.` : undefined;
    },
  });
}
```

---

## 5. Tool-Calling Agents with `injectAiAgent()`

`injectAiAgent()` orchestrates multi-step tool execution loops with reactive `steps()`, `activeToolCalls()`, and optional human-in-the-loop approvals via `needsApproval` and `respondToToolApproval()`:

```typescript
import { Component } from '@angular/core';
import { defineAiTool, injectAiAgent } from '@angular-helpers/ai';

const lookupInvoiceTool = defineAiTool({
  name: 'lookup_invoice',
  description: 'Fetches invoice status by ID',
  inputSchema: {
    type: 'object',
    properties: { invoiceId: { type: 'string' } },
    required: ['invoiceId'],
  } as const,
  needsApproval: true,
  execute: ({ invoiceId }) => ({ invoiceId, status: 'paid', total: 149 }),
});

@Component({
  selector: 'app-billing-agent',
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
    <button type="button" (click)="ask()">Check invoice</button>
  `,
})
export class BillingAgentComponent {
  readonly agent = injectAiAgent({
    systemPrompt: 'You are a concise billing assistant.',
    tools: [lookupInvoiceTool],
    maxSteps: 4,
  });

  async ask(): Promise<void> {
    await this.agent.run('Has invoice INV-2026 been paid?');
  }
}
```

---

## 6. W3C Built-In AI Task Primitives (`@angular-helpers/ai/tasks`)

Use dedicated signal-first handles for summarization, translation, language detection, writing, and rewriting—each backed by native W3C browser APIs with opt-in prompt fallback via `withTaskPromptFallback()`:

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
  selector: 'app-content-workbench',
  template: `
    <button type="button" (click)="process()">Process text</button>
    <p>Summary: {{ summarizer.text() }}</p>
    <p>Language: {{ detector.topLanguage()?.detectedLanguage }}</p>
    <p>Spanish: {{ translator.text() }}</p>
    <p>Draft: {{ writer.text() }}</p>
    <p>Rewritten: {{ rewriter.text() }}</p>
  `,
})
export class ContentWorkbenchComponent {
  readonly summarizer = injectSummarizer({ type: 'tldr', length: 'short' });
  readonly detector = injectLanguageDetector();
  readonly translator = injectTranslator({ sourceLanguage: 'en', targetLanguage: 'es' });
  readonly writer = injectWriter({ tone: 'neutral', length: 'short' });
  readonly rewriter = injectRewriter({ tone: 'more-formal', length: 'shorter' });

  async process(): Promise<void> {
    const input = 'Angular signals simplify reactive state management across zoneless apps.';
    await this.summarizer.summarizeStreaming(input);
    await this.detector.detect(input);
    await this.translator.translateStreaming(input);
    await this.writer.writeStreaming('Write a one-line release note about Angular signals.');
    await this.rewriter.rewriteStreaming(input);
  }
}
```

---

## 7. Angular 22 WebMCP Tool Exposure (`@angular-helpers/ai/webmcp`)

On Angular 22+, opt into `@angular-helpers/ai/webmcp` to expose component actions and readonly signals as WebMCP tools for external browser agents while sharing the same `AiToolRegistry` with in-page prompts:

```typescript
import { Component, signal } from '@angular/core';
import {
  exposeSignalAsTool,
  injectWebMcpSupport,
  registerAiTool,
} from '@angular-helpers/ai/webmcp';

@Component({
  selector: 'app-catalog-agent',
  template: `
    <p>WebMCP: {{ webmcp.isSupported() ? 'supported' : 'unavailable' }}</p>
    <p>Active category: {{ category() }}</p>
  `,
})
export class CatalogAgentComponent {
  readonly category = signal('all');
  readonly webmcp = injectWebMcpSupport();

  constructor() {
    exposeSignalAsTool({
      name: 'get_catalog_category',
      description: 'Returns the currently selected catalog category filter',
      source: this.category,
    });

    registerAiTool({
      name: 'set_catalog_category',
      description: 'Updates the active catalog category filter',
      inputSchema: {
        type: 'object',
        properties: { category: { type: 'string' } },
        required: ['category'],
      } as const,
      execute: ({ category }) => {
        this.category.set(category);
        return { category };
      },
    });
  }
}
```

Both `registerAiTool()` and `exposeSignalAsTool()` automatically unregister on `DestroyRef.onDestroy()` and degrade cleanly as SSR no-ops.

---

## 8. Deterministic Unit Testing with `provideAiTesting()` & `AiTestingController`

Instead of hand-writing mock `AiProvider` objects, use `provideAiTesting()` and `AiTestingController` from `@angular-helpers/ai/testing`—modeled on Angular's `HttpTestingController`—to assert prompts, stream chunks incrementally, simulate errors, and verify no requests remain open:

```typescript
import { TestBed } from '@angular/core/testing';
import { injectLanguageModel } from '@angular-helpers/ai';
import { AiTestingController, provideAiTesting } from '@angular-helpers/ai/testing';

TestBed.configureTestingModule({
  providers: [provideAiTesting()],
});

const controller = TestBed.inject(AiTestingController);
const model = TestBed.runInInjectionContext(() => injectLanguageModel());

const pending = model.promptStreaming('Summarize Angular signals');
const req = controller.expectOne('Summarize Angular signals');
req.emitChunk('Deterministic ');
req.emitChunk('summary');
req.complete();

await pending;
// expect(model.text()).toBe('Deterministic summary');
controller.verify();
```

---

## Explore More

- Browse the full API reference and multi-file guides in the [AI package documentation](/docs/ai) (including [withFallbackProvider](/docs/ai/with-fallback-provider), [injectChat](/docs/ai/inject-chat), [injectStructuredObject](/docs/ai/inject-structured-object), [injectLanguageModel](/docs/ai/inject-language-model), and [withWebMcpBridge](/docs/ai/with-web-mcp-bridge)).
- Read the companion guide covering `@angular-helpers/ai/forms`, Google ADK SSR (`@angular-helpers/ai/adk`), chat persistence, `editMessage()`, middleware, and telemetry: [AI Forms, Google ADK, Persistence, Middleware & Telemetry in `@angular-helpers/ai`](/blog/ai-forms-adk-persistence-middleware-and-telemetry).
- Try streaming chat, structured extraction, AI forms, persistence, and telemetry in the [live AI playground](https://gaspar1992.github.io/angular-helpers/demo/ai).
