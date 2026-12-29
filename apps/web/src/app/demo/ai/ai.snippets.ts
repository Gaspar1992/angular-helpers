import type { DemoCardConfig } from '../shared/demo-card.component';

const PKG = '@angular-helpers/ai';

const AI_DEMO_PROVIDERS = [
  {
    importFrom: PKG,
    imports: ['provideAi', 'withBuiltInPrompt', 'withToolRegistry', 'withFallbackProvider'],
    extraImports: [
      {
        importFrom: './app/ai-demo-fallback.provider',
        imports: ['createDemoFallbackProvider'],
      },
    ],
    expression:
      'provideAi(withBuiltInPrompt(), withToolRegistry(), withFallbackProvider(createDemoFallbackProvider))',
  },
] as const;

export const AI_SNIPPETS = {
  streamingChat: {
    id: 'ai-streaming-chat',
    title: 'Streaming Chat',
    icon: '💬',
    description: 'Multi-turn streaming chat with abort control and automatic fallback provider.',
    packageName: PKG,
    docsRoute: '/docs/ai/inject-chat',
    sourcePath: 'libs/ai/src/fns/inject-chat.ts',
    providers: AI_DEMO_PROVIDERS,
    tsCode: `import { Component, signal } from '@angular/core';
import { injectChat } from '@angular-helpers/ai';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly prompt = signal('');
  readonly chat = injectChat({
    systemPrompt: 'You are a concise Angular assistant.',
  });

  async send(): Promise<void> {
    const text = this.prompt().trim();
    if (!text) return;
    this.prompt.set('');
    await this.chat.sendMessage(text);
  }
}`,
    htmlCode: `@for (msg of chat.messages(); track msg.id) {
  <p><strong>{{ msg.role }}:</strong> {{ msg.content }}</p>
}
<input [value]="prompt()" (input)="prompt.set($any($event.target).value)" />
<button type="button" (click)="send()" [disabled]="chat.status() === 'streaming'">Send</button>
<button type="button" (click)="chat.stop()">Stop</button>
<button type="button" (click)="chat.clear()">Clear</button>`,
  },
  structuredObject: {
    id: 'ai-structured-object',
    title: 'Structured JSON Output',
    icon: '🧩',
    description:
      'Stream progressive partial JSON objects with compile-time type inference from a const JSON Schema.',
    packageName: PKG,
    docsRoute: '/docs/ai/inject-structured-object',
    sourcePath: 'libs/ai/src/fns/inject-structured-object.ts',
    providers: AI_DEMO_PROVIDERS,
    tsCode: `import { JsonPipe } from '@angular/common';
import { Component } from '@angular/core';
import { injectStructuredObject } from '@angular-helpers/ai';

const TASK_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    priority: { enum: ['low', 'medium', 'high'] },
    assignee: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    completed: { type: 'boolean' },
  },
  required: ['title', 'priority', 'tags', 'completed'],
} as const;

@Component({
  selector: 'app-demo',
  imports: [JsonPipe],
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly structured = injectStructuredObject({ schema: TASK_SCHEMA });

  async extract(): Promise<void> {
    await this.structured.submit('Migrate @angular-helpers/ai demo with streaming signals.');
  }
}`,
    htmlCode: `<button type="button" (click)="extract()" [disabled]="structured.isLoading()">Extract</button>
<button type="button" (click)="structured.stop()" [disabled]="!structured.isLoading()">Stop</button>
<button type="button" (click)="structured.clear()">Clear</button>
@if (structured.object(); as partial) {
  <pre>{{ partial | json }}</pre>
}`,
  },
  languageModelDiagnostics: {
    id: 'ai-language-model',
    title: 'Prompt API Diagnostics',
    icon: '🩺',
    description:
      'Detect browser-native W3C Prompt API availability and monitor token budget with injectLanguageModel.',
    packageName: PKG,
    docsRoute: '/docs/ai/inject-language-model',
    sourcePath: 'libs/ai/src/fns/inject-language-model.ts',
    providers: AI_DEMO_PROVIDERS,
    tsCode: `import { Component } from '@angular/core';
import { injectLanguageModel } from '@angular-helpers/ai';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly model = injectLanguageModel();

  async prepareModel(): Promise<void> {
    await this.model.prepare();
  }
}`,
    htmlCode: `<p>Availability: {{ model.availability() }}</p>
<p>Active Provider: {{ model.providerKind() }}</p>
<p>Context: {{ model.contextUsage() ?? 0 }} / {{ model.contextWindow() ?? 4096 }} tokens</p>
<button type="button" (click)="prepareModel()">Prepare Model</button>`,
  },
} satisfies Record<string, DemoCardConfig>;
