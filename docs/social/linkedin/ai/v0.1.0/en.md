---
package: ai
release: 0.1.0
lang: en
title: 'Browser-native AI prompting and tool registration in Angular 20–22 with @angular-helpers/ai'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/ai?utm_source=linkedin&utm_medium=social&utm_campaign=ai-v0.1.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/ai.png'
tags: ['Angular', 'AI', 'PromptAPI', 'Signals', 'TypeScript']
---

Integrating browser-native LLMs (`window.LanguageModel`) in Angular apps usually means writing repetitive SSR guards, availability checks, and manual session cleanup across components.

`@angular-helpers/ai@0.1.0` brings a composable, signal-first DI setup for Angular 20–22 with `provideAi()`, tree-shakable `with*()` features, and `injectLanguageModel()`:

```typescript
import { Component } from '@angular/core';
import type { ApplicationConfig } from '@angular/core';
import {
  injectLanguageModel,
  provideAi,
  withBuiltInPrompt,
  withToolRegistry,
} from '@angular-helpers/ai';

export const appConfig: ApplicationConfig = {
  providers: [provideAi(withBuiltInPrompt(), withToolRegistry())],
};

@Component({
  selector: 'app-ai-assistant',
  template: `
    <p>Status: {{ llm.availability() }}</p>
    <button (click)="ask()">Summarize</button>
    <p>{{ llm.text() }}</p>
  `,
})
export class AiAssistantComponent {
  readonly llm = injectLanguageModel({
    systemPrompt: 'Summarize technical notes in two concise bullet points.',
  });

  async ask(): Promise<void> {
    await this.llm.prompt('Explain Angular signals and zoneless change detection.');
  }
}
```

Key architecture details:

- One-command onboarding with `ng add @angular-helpers/ai` wires `provideAi(withBuiltInPrompt(), withToolRegistry())` directly into `app.config.ts`.
- SSR-safe by default: reports `'unavailable'` on the server and supports pluggable cloud/local fallbacks via `withFallbackProvider()`.
- `defineAiTool()` and `AiToolRegistry` share typed JSON Schema tool definitions across in-page prompting.

Explore the docs and setup guide:
https://gaspar1992.github.io/angular-helpers/docs/ai?utm_source=linkedin&utm_medium=social&utm_campaign=ai-v0.1.0&utm_content=en

#Angular #AI #PromptAPI #Signals #TypeScript
