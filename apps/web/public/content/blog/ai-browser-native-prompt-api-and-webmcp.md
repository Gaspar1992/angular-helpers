---
title: 'Browser-Native AI, Streaming Chat, Structured Forms, and WebMCP in Angular: @angular-helpers/ai'
publishedAt: '2026-12-29'
channel: 'experimental'
tags: ['ai', 'angular', 'signals', 'prompt-api', 'webmcp', 'ssr', 'zoneless']
package: 'ai'
excerpt: 'Adopt on-device Chrome Prompt API with seamless Angular HttpClient cloud fallback, signal-first streaming chat, typed JSON extraction into Reactive Forms, Angular 22 WebMCP tool exposure, and deterministic mock testing with @angular-helpers/ai.'
---

# Browser-Native AI, Streaming Chat, Structured Forms, and WebMCP in Angular: `@angular-helpers/ai`

> **Experimental preview:** This article covers browser-experimental APIs (Chrome's built-in `window.LanguageModel` Prompt API and Angular 22 WebMCP). Install `@angular-helpers/ai@0.1.0` (`ng add @angular-helpers/ai`) for the core `.` and `./webmcp` APIs shown below, or `@angular-helpers/ai@next` (`22.0.0-next.0`) to preview upcoming subpaths (`/tasks`, `/providers`, `/testing`) and helpers such as `contextUtilization()`.

Adding AI workflows to an Angular application usually forces a choice between tightly coupling components to a single cloud SDK or writing fragile browser capability checks for Chrome's built-in Prompt API (`window.LanguageModel`). Meanwhile, SSR prerendering, zoneless change detection, abort handling, and unit testing quickly turn into boilerplate.

`@angular-helpers/ai` solves this with a composable, signal-first architecture for Angular 20–22 (plus an Angular 22+ `@angular-helpers/ai/webmcp` secondary entry point for outbound WebMCP tool exposure):

- **Hybrid provider routing**: Prefer on-device inference via `withBuiltInPrompt()` and fall back transparently to your existing Angular `HttpClient` backend via `withFallbackProvider()`.
- **Signal-first primitives**: `injectLanguageModel()`, `injectChat()`, and `injectStructuredObject()` manage sessions, abort controllers, context budget metrics, and `DestroyRef` cleanup automatically.
- **SSR-safe & zoneless by design**: Safe to inject during SSR without throwing (`availability()` reports `'unavailable'`), and sessions are never auto-created in constructors or `effect()` so Chrome's user-gesture requirement for downloadable models is respected.

---

## 1. Hybrid Setup: Built-In Prompt API + Angular `HttpClient` Fallback

Configure `provideAi()` in `app.config.ts`. Because `withFallbackProvider()` runs its factory inside Angular's DI context, you can call `inject(HttpClient)` directly to bridge your existing backend endpoint:

```typescript
import { HttpClient, provideHttpClient, withFetch } from '@angular/common/http';
import { type ApplicationConfig, inject } from '@angular/core';
import {
  type AiProvider,
  promptInputToText,
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  withToolRegistry,
} from '@angular-helpers/ai';
import { firstValueFrom } from 'rxjs';

function createCloudAiProvider(): AiProvider {
  const http = inject(HttpClient);

  return {
    kind: 'fallback',
    availability: async () => 'available',
    createSession: async (sessionOptions) => ({
      prompt: async (input) => {
        const res = await firstValueFrom(
          http.post<{ text: string }>('/api/ai/prompt', {
            systemPrompt: sessionOptions.systemPrompt,
            prompt: promptInputToText(input),
          }),
        );
        return res.text;
      },
      async *promptStreaming(input) {
        const res = await firstValueFrom(
          http.post<{ text: string }>('/api/ai/prompt', {
            systemPrompt: sessionOptions.systemPrompt,
            prompt: promptInputToText(input),
          }),
        );
        yield res.text;
      },
      promptStructured: async <T>(input: Parameters<typeof promptInputToText>[0], schema: object) =>
        firstValueFrom(
          http.post<T>('/api/ai/structured', {
            systemPrompt: sessionOptions.systemPrompt,
            prompt: promptInputToText(input),
            schema,
          }),
        ),
      destroy: () => undefined,
    }),
  };
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(withFetch()),
    provideAi(withBuiltInPrompt(), withFallbackProvider(createCloudAiProvider), withToolRegistry()),
  ],
};
```

When Chrome's built-in Prompt API is available, requests stay local on-device. On Firefox, Safari, or unsupported hardware, `injectLanguageModel()`, `injectChat()`, and `injectStructuredObject()` transparently route through your `HttpClient` fallback.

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

Pass a `const` JSON Schema to `injectStructuredObject()` and TypeScript automatically infers the extracted shape via `InferJsonSchema<Schema>`—no external schema library required. When the extraction resolves, patch your Angular `FormGroup` directly:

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

## 4. Angular 22 WebMCP Tool Exposure (`@angular-helpers/ai/webmcp`)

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

## 5. Deterministic Unit Testing with a Mock `AiProvider`

Because components depend only on `provideAi()`, unit tests can register a deterministic mock `AiProvider` with `withFallbackProvider()`—no browser model downloads, no network flakiness:

```typescript
import { TestBed } from '@angular/core/testing';
import { type AiProvider, provideAi, withFallbackProvider } from '@angular-helpers/ai';

const mockProvider: AiProvider = {
  kind: 'fallback',
  availability: async () => 'available',
  createSession: async () => ({
    prompt: async () => 'Deterministic summary',
    async *promptStreaming() {
      yield 'Deterministic ';
      yield 'summary';
    },
    promptStructured: async <T>() => ({ title: 'Summary' }) as T,
    destroy: () => undefined,
  }),
};

TestBed.configureTestingModule({
  providers: [provideAi(withFallbackProvider(() => mockProvider))],
});
```

---

## Explore More

- Browse the full API reference and multi-file guides in the [AI package documentation](/docs/ai) (including [withFallbackProvider](/docs/ai/with-fallback-provider), [injectChat](/docs/ai/inject-chat), [injectStructuredObject](/docs/ai/inject-structured-object), [injectLanguageModel](/docs/ai/inject-language-model), and [withWebMcpBridge](/docs/ai/with-web-mcp-bridge)).
- Try streaming chat, structured extraction, and WebMCP tool inspection in the [live AI playground](https://gaspar1992.github.io/angular-helpers/demo/ai).
