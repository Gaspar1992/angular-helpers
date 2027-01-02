---
title: 'AI Forms, Google ADK SSR, Chat Persistence, Middleware, and Telemetry in @angular-helpers/ai'
publishedAt: '2026-12-31'
channel: 'next'
tags: ['ai', 'angular', 'forms', 'adk', 'telemetry', 'middleware', 'signals']
package: 'ai'
excerpt: 'Ship dirty-protected AI forms with @angular-helpers/ai/forms, server-only Google ADK agents via @angular-helpers/ai/adk, persisted chat threads with editMessage(), OpenTelemetry GenAI middleware, and OpenAI Responses / Vercel AI SDK drivers in @angular-helpers/ai@22.0.0-next.2.'
---

# AI Forms, Google ADK SSR, Chat Persistence, Middleware, and Telemetry in `@angular-helpers/ai`

> **Preview channel (`@next` — `22.0.0-next.2`):** Install `@angular-helpers/ai@next` (`22.0.0-next.2`) to adopt `@angular-helpers/ai/forms`, `@angular-helpers/ai/adk`, chat persistence (`withChatPersistence()`), `editMessage()`, `clearError()`, composable middleware/interceptors (`withMiddleware()`, `withAiInterceptors()`, `wrapAiProvider()`, `createAiTelemetryMiddleware()`), and the latest streaming wire drivers (`createOpenAiResponsesProvider()`, `createVercelAiProvider()`, `createAdkProxyProvider()`).

Our [initial `@angular-helpers/ai` guide](/blog/ai-browser-native-prompt-api-and-webmcp) covered browser-native Prompt API integration, streaming chat, structured outputs, agents, W3C tasks, and Angular 22 WebMCP. Release **`22.0.0-next.2`** expands the package into a complete production toolkit for Angular 20–22 applications:

- **Signal-first AI Forms (`@angular-helpers/ai/forms`)**: Dirty-protected structured autofill (`injectAiFormAutofill()`), debounced inline field completion (`injectAiFieldCompletion()`), and semantic async validation (`createAiAsyncValidator()`).
- **Server-only Google ADK SSR (`@angular-helpers/ai/adk`)**: Run `@google/adk` agents strictly on Node/Angular SSR with `createAdkExpressHandler()`, `createAdkWebHandler()`, `toAdkFunctionTool()`, and multi-model adapters for Anthropic, OpenAI/compatible, and Ollama.
- **Persisted threads & branching (`withChatPersistence()`, `editMessage()`, `clearError()`)**: Persist multi-turn conversations in Web Storage or custom adapters, edit earlier user turns to branch history, and dismiss errors non-destructively.
- **Zero-dependency middleware & telemetry**: Compose `withMiddleware()`, `withAiInterceptors()`, `wrapAiProvider()`, and `createAiTelemetryMiddleware()` with OpenTelemetry GenAI (`gen_ai.*`) semantic attributes.
- **Newer streaming wire drivers**: `createOpenAiResponsesProvider()`, `createVercelAiProvider()`, and `createAdkProxyProvider()`.

---

## 1. Dirty-Protected AI Forms (`@angular-helpers/ai/forms`)

`@angular-helpers/ai/forms` declares `@angular/forms` as an optional peer dependency so non-form consumers pay zero bundle overhead. Combine `injectAiFormAutofill()`, `injectAiFieldCompletion()`, and `createAiAsyncValidator()` in a Reactive Form:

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
      <label for="name">Full Name</label>
      <input id="name" formControlName="name" />

      <label for="bio">Professional Bio</label>
      <textarea id="bio" rows="3" formControlName="bio"></textarea>

      @if (bioError(); as reason) {
        <p role="alert">{{ reason }}</p>
      }

      @if (bioCompletion.hasSuggestion()) {
        <div role="status" aria-live="polite">
          <p>{{ bioCompletion.suggestion() }}</p>
          <button type="button" (click)="bioCompletion.accept()">Accept</button>
          <button type="button" (click)="bioCompletion.dismiss()">Dismiss</button>
        </div>
      }

      <button type="button" (click)="autofillFromNotes()">Stream Autofill Preview</button>
      @if (autofill.hasPreview()) {
        <button type="button" (click)="autofill.apply()">Apply Non-Dirty Fields</button>
        <button type="button" (click)="autofill.discard()">Discard</button>
      }
      @if (autofill.canRevert()) {
        <button type="button" (click)="autofill.revert()">Revert Snapshot</button>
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
    preserveDirty: true,
  });

  readonly bioCompletion = injectAiFieldCompletion({
    control: this.form.controls.bio,
    applyMode: 'append',
    buildPrompt: (val) => `Suggest a concise continuation for this bio: ${val}`,
  });

  bioError(): string | null {
    const err = this.form.controls.bio.errors?.['aiSemantic'] as { reason?: string } | undefined;
    return err?.reason ?? null;
  }

  async autofillFromNotes(): Promise<void> {
    await this.autofill.autofill('Elena Vance — Staff Angular engineer focused on signals.');
  }
}
```

With `preserveDirty: true` enabled by default, any control the user has manually edited is never overwritten when applying staged previews, and `revert()` restores the pre-apply snapshot in one click.

---

## 2. Persisted Threads, `editMessage()`, and `clearError()`

Wire `withChatPersistence()` in `provideAi()` to persist `injectChat({ threadId })` and `injectAiAgent({ threadId })` conversations automatically across page reloads:

```typescript
import type { ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withChatPersistence } from '@angular-helpers/ai';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(withBuiltInPrompt(), withChatPersistence({ keyPrefix: 'my-app:ai-chat:' })),
  ],
};
```

Inside components, call `chat.editMessage(messageId, revisedPrompt)` to edit an earlier user turn, truncate subsequent turns, and stream a fresh assistant branch. When a transient provider or persistence error occurs, call `chat.clearError()` (or `structured.clearError()` on `injectStructuredObject()`) to dismiss the alert without erasing existing conversation history.

---

## 3. Middleware, Functional Interceptors & OpenTelemetry GenAI Telemetry

Observe every `prompt`, `promptStreaming`, `promptStructured`, and tool-calling turn with zero OpenTelemetry runtime dependencies using `withMiddleware()`, `withAiInterceptors()`, `wrapAiProvider()`, and `createAiTelemetryMiddleware()`:

```typescript
import type { ApplicationConfig } from '@angular/core';
import {
  createAiTelemetryMiddleware,
  provideAi,
  withAiInterceptors,
  withBuiltInPrompt,
  withMiddleware,
  withProvider,
  wrapAiProvider,
} from '@angular-helpers/ai';
import {
  createOpenAiResponsesProvider,
  createVercelAiProvider,
} from '@angular-helpers/ai/providers';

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
      withProvider('openai-responses', () =>
        wrapAiProvider(
          createOpenAiResponsesProvider({ url: '/api/ai/responses', model: 'gpt-4.1-mini' }),
          [telemetry],
          { providerId: 'openai-responses' },
        ),
      ),
      withProvider('vercel-bff', () =>
        createVercelAiProvider({ url: '/api/chat', protocol: 'auto' }),
      ),
      withMiddleware(telemetry),
      withAiInterceptors(async (request, next) => next(request)),
    ),
  ],
};
```

`createAiTelemetryMiddleware()` emits standard `gen_ai.operation.name`, `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, and `gen_ai.response.finish_reasons` attributes ready to forward into any observability backend.

---

## 4. Server-Only Google ADK SSR (`@angular-helpers/ai/adk`)

Keep `@google/adk` and cloud API keys completely out of browser bundles by mounting `createAdkExpressHandler()` or `createAdkWebHandler()` in `server.ts`, adapting tools with `toAdkFunctionTool()`, and connecting browser components via `createAdkProxyProvider()`:

```typescript
// server.ts (Angular SSR)
import { InMemoryRunner, LlmAgent } from '@google/adk';
import {
  createAdkAnthropicModel,
  createAdkExpressHandler,
  createAdkOllamaModel,
  createAdkOpenAiModel,
} from '@angular-helpers/ai/adk';

const runner = new InMemoryRunner({
  appName: 'my-angular-app',
  agent: new LlmAgent({
    name: 'assistant',
    model: createAdkAnthropicModel({
      model: 'claude-sonnet-4-5',
      apiKey: process.env['ANTHROPIC_API_KEY'],
    }),
    instruction: 'Answer Angular questions concisely.',
  }),
});

declare function verifySessionToken(authHeader: string | null): Promise<string>;

export const adkHandler = createAdkExpressHandler({
  runner,
  // Verify a signed session cookie or auth token server-side; never trust raw
  // client headers or fall back to a shared anonymous ID for stateful sessions.
  resolveUserId: (req) => verifySessionToken(req.headers.get('authorization')),
});
```

You can also target OpenAI / Groq / LM Studio / vLLM via `createAdkOpenAiModel()` or local Ollama via `createAdkOllamaModel()`, or register model patterns globally with `registerAdkAnthropicModels()`, `registerAdkOpenAiModels()`, and `registerAdkOllamaModels()`.

---

## Explore More

- Read the API reference for [provideAi](/docs/ai/provide-ai), [injectChat](/docs/ai/inject-chat), [@angular-helpers/ai/forms](/docs/ai/ai-forms), [@angular-helpers/ai/adk](/docs/ai/adk-ssr), and [Built-In AI Providers](/docs/ai/builtin-ai-providers).
- Try interactive AI Forms, Chat Persistence with `editMessage()`, and the live Telemetry & Middleware Inspector in the [AI Playground](/demo/ai).
