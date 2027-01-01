import type { DemoCardConfig } from '../shared/demo-card.component';

const PKG = '@angular-helpers/ai';
const RAG_PKG = '@angular-helpers/ai/rag';
const TASKS_PKG = '@angular-helpers/ai/tasks';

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

const AI_TASKS_DEMO_PROVIDERS = [
  {
    importFrom: PKG,
    imports: ['provideAi', 'withBuiltInPrompt', 'withToolRegistry', 'withFallbackProvider'],
    extraImports: [
      {
        importFrom: TASKS_PKG,
        imports: ['withTaskPromptFallback'],
      },
      {
        importFrom: './app/ai-demo-fallback.provider',
        imports: ['createDemoFallbackProvider'],
      },
    ],
    expression:
      'provideAi(withBuiltInPrompt(), withToolRegistry(), withFallbackProvider(createDemoFallbackProvider), withTaskPromptFallback())',
  },
] as const;

const AI_PERSISTENCE_DEMO_PROVIDERS = [
  {
    importFrom: PKG,
    imports: [
      'provideAi',
      'withBuiltInPrompt',
      'withToolRegistry',
      'withFallbackProvider',
      'withChatPersistence',
    ],
    extraImports: [
      {
        importFrom: './app/ai-demo-fallback.provider',
        imports: ['createDemoFallbackProvider'],
      },
    ],
    expression:
      'provideAi(withBuiltInPrompt(), withToolRegistry(), withFallbackProvider(createDemoFallbackProvider), withChatPersistence())',
  },
] as const;

const AI_RAG_DEMO_PROVIDERS = [
  {
    importFrom: PKG,
    imports: ['provideAi', 'withBuiltInPrompt', 'withFallbackProvider', 'withSsrSupport'],
    extraImports: [
      {
        importFrom: RAG_PKG,
        imports: ['withEmbeddingProvider'],
      },
      {
        importFrom: './app/ai-demo-fallback.provider',
        imports: ['createDemoFallbackProvider', 'createDemoEmbeddingProvider'],
      },
    ],
    expression:
      'provideAi(withBuiltInPrompt(), withFallbackProvider(createDemoFallbackProvider), withEmbeddingProvider(createDemoEmbeddingProvider), withSsrSupport({ timeoutMs: 8000 }))',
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
  aiAgent: {
    id: 'ai-agent',
    title: 'Agent & Tool Loop',
    icon: '🤖',
    description:
      'Multi-step tool-calling agent with chronological step trace and human-in-the-loop approval via injectAiAgent.',
    packageName: PKG,
    docsRoute: '/docs/ai/inject-ai-agent',
    sourcePath: 'libs/ai/src/fns/inject-ai-agent.ts',
    providers: AI_DEMO_PROVIDERS,
    tsCode: `import { JsonPipe } from '@angular/common';
import { Component, signal } from '@angular/core';
import { defineAiTool, injectAiAgent } from '@angular-helpers/ai';

const RELEASE_TOOL = defineAiTool({
  name: 'getReleaseStatus',
  description: 'Fetches current release health, target version metadata, and blocking issues.',
  inputSchema: {
    type: 'object',
    properties: {
      release: { type: 'string' },
      includeBlockers: { type: 'boolean' },
    },
    required: ['release'],
  } as const,
  execute: ({ release }) => ({
    release,
    status: 'at_risk',
    blockers: ['WebGPU fallback timeout on Safari', 'Signal memory leak in stream'],
  }),
});

@Component({
  selector: 'app-demo',
  imports: [JsonPipe],
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly requireApproval = signal(false);
  readonly agent = injectAiAgent({
    tools: [RELEASE_TOOL],
    requiresApproval: () => this.requireApproval(),
  });

  async run(): Promise<void> {
    await this.agent.run('Check release status for v2.4.0 and summarize blockers');
  }
}`,
    htmlCode: `<label>
  <input type="checkbox" [checked]="requireApproval()" (change)="requireApproval.set($any($event.target).checked)" />
  Require human approval
</label>
<button type="button" (click)="run()">Run Agent</button>
@for (req of agent.pendingApprovals(); track req.toolCallId) {
  <div>
    <span>Approve {{ req.toolCall.name }}?</span>
    <button type="button" (click)="agent.respondToToolApproval({ toolCallId: req.toolCallId, approved: true })">Approve</button>
    <button type="button" (click)="agent.respondToToolApproval({ toolCallId: req.toolCallId, approved: false, reason: 'Denied by user' })">Deny</button>
  </div>
}
@for (step of agent.steps(); track step.index) {
  <pre>{{ step | json }}</pre>
}`,
  },
  tasksSuite: {
    id: 'ai-tasks-suite',
    title: 'Built-in AI Tasks Suite',
    icon: '🧰',
    description:
      'Summarize, translate, detect BCP-47 languages, draft, and rewrite text using @angular-helpers/ai/tasks with automatic prompt fallback.',
    packageName: PKG,
    docsRoute: '/docs/ai/inject-language-detector',
    sourcePath: 'libs/ai/tasks/src/fns/inject-language-detector.ts',
    providers: AI_TASKS_DEMO_PROVIDERS,
    tsCode: `import { DecimalPipe } from '@angular/common';
import { Component, signal } from '@angular/core';
import {
  injectLanguageDetector,
  injectSummarizer,
  injectTranslator,
} from '@angular-helpers/ai/tasks';

@Component({
  selector: 'app-demo',
  imports: [DecimalPipe],
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly input = signal('Hola equipo, las señales de Angular simplifican el streaming de IA.');
  readonly detector = injectLanguageDetector();
  readonly summarizer = injectSummarizer({ type: 'key-points', length: 'short' });
  readonly translator = injectTranslator({ sourceLanguage: 'en', targetLanguage: 'es' });

  async detect(): Promise<void> {
    await this.detector.detect(this.input());
  }

  async summarize(): Promise<void> {
    await this.summarizer.summarizeStreaming(this.input());
  }

  async translate(): Promise<void> {
    await this.translator.translateStreaming(this.input());
  }
}`,
    htmlCode: `<textarea [value]="input()" (input)="input.set($any($event.target).value)"></textarea>
<div>
  <button type="button" (click)="detect()">Detect Language</button>
  <button type="button" (click)="summarize()">Summarize</button>
  <button type="button" (click)="translate()">Translate (en → es)</button>
</div>
@for (item of detector.results(); track item.detectedLanguage) {
  <p>{{ item.detectedLanguage }} — {{ item.confidence * 100 | number: '1.0-1' }}%</p>
}
@if (summarizer.text()) {
  <pre>{{ summarizer.text() }}</pre>
}
@if (translator.text()) {
  <pre>{{ translator.text() }}</pre>
}`,
  },
  resourcesRouting: {
    id: 'ai-resources-routing',
    title: 'Reactive aiResource & Provider Routing',
    icon: '🔀',
    description:
      'Drive reactive inference from Angular signals with aiResource() and configure failover policies for @angular-helpers/ai/providers.',
    packageName: PKG,
    docsRoute: '/docs/ai/ai-resource',
    sourcePath: 'libs/ai/src/fns/ai-resource.ts',
    providers: AI_DEMO_PROVIDERS,
    tsCode: `import { Component, signal } from '@angular/core';
import { aiResource, type AiRoutingPolicy } from '@angular-helpers/ai';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly topic = signal('Angular signal inputs');
  readonly routingPolicy = signal<AiRoutingPolicy>('built-in-first');

  readonly brief = aiResource({
    request: () => {
      const value = this.topic().trim();
      return value ? \`Explain \${value} in 2 bullets\` : undefined;
    },
    routingPolicy: 'built-in-first',
  });
}`,
    htmlCode: `<input [value]="topic()" (input)="topic.set($any($event.target).value)" />
<p>Status: {{ brief.status() }} · Provider: {{ brief.providerKind() }}</p>
<button type="button" (click)="brief.reload()">Reload</button>
<button type="button" (click)="brief.stop()" [disabled]="!brief.isLoading()">Stop</button>
<pre>{{ brief.value() ?? brief.partialValue() ?? 'Waiting for prompt...' }}</pre>`,
  },
  forms: {
    id: 'ai-forms-autofill',
    title: 'AI Forms: Autofill, Completion & Validation',
    icon: '📝',
    description:
      'Dirty-protected structured autofill, inline field completion, and async semantic validation using @angular-helpers/ai/forms.',
    packageName: PKG,
    docsRoute: '/docs/ai/ai-forms',
    sourcePath: 'libs/ai/forms/src/fns/inject-ai-form-autofill.ts',
    providers: AI_DEMO_PROVIDERS,
    tsCode: `import { Component } from '@angular/core';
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
  selector: 'app-demo',
  imports: [ReactiveFormsModule],
  templateUrl: './app.component.html',
})
export class AppComponent {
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
  });

  readonly bioCompletion = injectAiFieldCompletion({
    control: this.form.controls.bio,
    buildPrompt: (val) => \`Suggest a concise continuation for this bio: \${val}\`,
  });

  async runAutofill(): Promise<void> {
    await this.autofill.autofill('Elena Vance — Staff Angular engineer specializing in signals.');
  }
}`,
    htmlCode: `<form [formGroup]="form">
  <label for="name">Name</label>
  <input id="name" formControlName="name" />
  <label for="bio">Bio</label>
  <textarea id="bio" formControlName="bio"></textarea>
  <button type="button" (click)="runAutofill()">Autofill</button>
  @if (autofill.hasPreview()) {
    <button type="button" (click)="autofill.apply()">Apply</button>
  }
  @if (bioCompletion.hasSuggestion()) {
    <p>{{ bioCompletion.suggestion() }}</p>
    <button type="button" (click)="bioCompletion.accept()">Accept</button>
  }
</form>`,
  },
  persistenceChat: {
    id: 'ai-persistence-chat',
    title: 'Persisted Threads & Message Editing',
    icon: '💾',
    description:
      'Persist multi-turn threads in Web Storage with withChatPersistence() and branch conversation history via editMessage().',
    packageName: PKG,
    docsRoute: '/docs/ai',
    sourcePath: 'libs/ai/src/fns/inject-chat.ts',
    providers: AI_PERSISTENCE_DEMO_PROVIDERS,
    tsCode: `import { Component, signal } from '@angular/core';
import { injectChat } from '@angular-helpers/ai';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly prompt = signal('Explain Angular signal inputs in 2 bullets');
  readonly chat = injectChat({
    threadId: 'demo-signals-thread',
    systemPrompt: 'You are a concise Angular assistant.',
  });

  async send(): Promise<void> {
    const text = this.prompt().trim();
    if (!text) return;
    this.prompt.set('');
    await this.chat.sendMessage(text);
  }

  async edit(id: string): Promise<void> {
    await this.chat.editMessage(id, 'Compare zoneless Angular vs Zone.js in 2 bullets');
  }
}`,
    htmlCode: `@for (msg of chat.messages(); track msg.id) {
  <p>
    <strong>{{ msg.role }}:</strong> {{ msg.content }}
    @if (msg.role === 'user') {
      <button type="button" (click)="edit(msg.id)">Edit &amp; Branch</button>
    }
  </p>
}
<input [value]="prompt()" (input)="prompt.set($any($event.target).value)" />
<button type="button" (click)="send()">Send</button>`,
  },
  telemetry: {
    id: 'ai-telemetry-middleware',
    title: 'Middleware & Telemetry Inspector',
    icon: '📡',
    description:
      'Inspect OpenTelemetry GenAI attributes (gen_ai.*), latency, and prompt redaction with wrapAiProvider() and createAiTelemetryMiddleware().',
    packageName: PKG,
    docsRoute: '/docs/ai',
    sourcePath: 'libs/ai/src/utils/ai-telemetry-middleware.ts',
    providers: AI_DEMO_PROVIDERS,
    tsCode: `import { Component, signal } from '@angular/core';
import {
  createAiTelemetryMiddleware,
  injectLanguageModel,
  provideAi,
  withBuiltInPrompt,
  withMiddleware,
} from '@angular-helpers/ai';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly events = signal<string[]>([]);
  readonly model = injectLanguageModel();

  readonly telemetry = createAiTelemetryMiddleware({
    onFinish: (e) => this.events.update((list) => [\`\${e.operation} (\${e.durationMs}ms)\`, ...list]),
  });

  readonly exampleProviders = provideAi(withBuiltInPrompt(), withMiddleware(this.telemetry));

  async run(): Promise<void> {
    await this.model.promptStreaming('Explain Angular signals');
  }
}`,
    htmlCode: `<button type="button" (click)="run()">Run Instrumented Prompt</button>
<pre>{{ model.text() }}</pre>`,
  },
  rag: {
    id: 'ai-rag-retrieval',
    title: 'RAG Retrieval & SSR Diagnostics',
    icon: '🔎',
    description:
      'Chunk text deterministically with chunkText(), index vectors in createInMemoryVectorStore(), query via injectRagRetriever(), and inspect withSsrSupport() tokens.',
    packageName: PKG,
    docsRoute: '/docs/ai',
    sourcePath: 'libs/ai/rag/src/fns/inject-rag-retriever.ts',
    providers: AI_RAG_DEMO_PROVIDERS,
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { AI_SSR_SUPPORT } from '@angular-helpers/ai';
import { chunkText, createInMemoryVectorStore, injectRagRetriever } from '@angular-helpers/ai/rag';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly ssrEnabled = inject(AI_SSR_SUPPORT);
  readonly query = signal('SSR hydration with TransferState');
  readonly store = createInMemoryVectorStore<{ topic: string }>();
  readonly retriever = injectRagRetriever({ store: this.store, topK: 3 });

  async indexAndSearch(): Promise<void> {
    const chunks = chunkText(
      'withSsrSupport() enables Angular SSR PendingTasks and TransferState hydration for aiResource() and injectRagRetriever().',
      { chunkSize: 120, overlap: 20 },
    );
    await this.retriever.indexText('ssr-guide', chunks.map((c) => c.content).join(' '), {
      metadata: { topic: 'SSR' },
    });
    await this.retriever.retrieve(this.query());
  }
}`,
    htmlCode: `<p>SSR Support: {{ ssrEnabled }}</p>
<button type="button" (click)="indexAndSearch()">Index &amp; Retrieve</button>
@for (match of retriever.results(); track match.document.id) {
  <p>[{{ match.score.toFixed(2) }}] {{ match.document.content }}</p>
}`,
  },
} satisfies Record<string, DemoCardConfig>;
