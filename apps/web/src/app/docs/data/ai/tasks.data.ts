import type { ServiceDoc } from '../../models/doc-meta.model';

export const AI_TASKS_SERVICES: ServiceDoc[] = [
  {
    id: 'with-task-prompt-fallback',
    name: 'withTaskPromptFallback',
    symbolKind: 'function',
    apiName: 'AiTaskPromptFallback',
    description:
      'Opts all `@angular-helpers/ai/tasks` primitives into prompt-based fallback via the configured `AiProvider` whenever native W3C Built-in AI globals and custom task adapters are unavailable.',
    scope: 'provided',
    importPath: '@angular-helpers/ai/tasks',
    releaseChannel: 'next',
    category: 'ai-tasks',
    ssrSupport: 'ssr-safe',
    related: ['provide-ai', 'inject-summarizer', 'inject-translator', 'inject-writer'],
    methods: [
      {
        name: 'withTaskPromptFallback',
        signature: 'withTaskPromptFallback(): AiFeature',
        description:
          'Provides `AI_TASK_PROMPT_FALLBACK` set to `true` for `provideAi()`. Individual task handles can still opt out via `{ fallback: "none" }` or supply custom adapters via `AI_SUMMARIZER_ADAPTER`, `AI_TRANSLATOR_ADAPTER`, `AI_LANGUAGE_DETECTOR_ADAPTER`, `AI_WRITER_ADAPTER`, `AI_REWRITER_ADAPTER`, or `AI_PROOFREADER_ADAPTER`.',
        returns: 'AiFeature',
      },
    ],
    example: `import type { ApplicationConfig } from '@angular/core';
import {
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
  type AiProvider,
} from '@angular-helpers/ai';
import { withTaskPromptFallback } from '@angular-helpers/ai/tasks';

declare const myCloudAiProvider: AiProvider;

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withFallbackProvider(() => myCloudAiProvider),
      withTaskPromptFallback(),
    ),
  ],
};`,
    browserSupport: 'All modern browsers & SSR (Angular 20–22)',
    requiresSecureContext: false,
    notes: [
      'Prompt fallback is opt-in by default so applications never incur silent cloud token costs.',
      'Custom per-task DI tokens (`AI_SUMMARIZER_ADAPTER`, `AI_TRANSLATOR_ADAPTER`, `AI_LANGUAGE_DETECTOR_ADAPTER`, `AI_WRITER_ADAPTER`, `AI_REWRITER_ADAPTER`, `AI_PROOFREADER_ADAPTER`) take precedence over prompt fallback.',
    ],
    guides: [
      {
        title: 'Opt-In W3C AI Task Pipeline with Explicit Prepare Triggers',
        description:
          'Chain `injectLanguageDetector()`, `injectTranslator()`, and `injectSummarizer()` with `withTaskPromptFallback()` so native W3C browser APIs run when available and degrade cleanly to your configured `AiProvider` otherwise, while honoring Chrome user-gesture `prepare()` rules.',
        files: [
          {
            name: 'app.config.ts',
            language: 'ts',
            content: `import type { ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withFallbackProvider } from '@angular-helpers/ai';
import { createHttpProxyProvider } from '@angular-helpers/ai/providers';
import { withTaskPromptFallback } from '@angular-helpers/ai/tasks';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(
      withBuiltInPrompt(),
      withFallbackProvider(() =>
        createHttpProxyProvider({
          url: '/api/ai/chat',
          streamFormat: 'sse',
          credentials: 'include',
        }),
      ),
      withTaskPromptFallback(),
    ),
  ],
};`,
          },
          {
            name: 'task-pipeline.component.ts',
            language: 'ts',
            content: `import { Component, computed, signal } from '@angular/core';
import {
  injectLanguageDetector,
  injectSummarizer,
  injectTranslator,
} from '@angular-helpers/ai/tasks';

@Component({
  selector: 'app-task-pipeline',
  templateUrl: './task-pipeline.component.html',
})
export class TaskPipelineComponent {
  readonly sourceText = signal(
    'Angular 22 mejora el rendimiento sin Zone.js y ofrece señales reactivas de primera clase para aplicaciones web modernas.',
  );

  readonly detector = injectLanguageDetector({ expectedInputLanguages: ['es', 'en'] });
  readonly translator = injectTranslator({ sourceLanguage: 'es', targetLanguage: 'en' });
  readonly summarizer = injectSummarizer({
    type: 'key-points',
    format: 'markdown',
    length: 'short',
  });

  readonly needsDownload = computed(
    () =>
      this.detector.availability() === 'downloadable' ||
      this.translator.availability() === 'downloadable' ||
      this.summarizer.availability() === 'downloadable',
  );

  readonly isRunning = computed(
    () =>
      this.detector.isGenerating() ||
      this.translator.isGenerating() ||
      this.summarizer.isGenerating(),
  );

  onSourceInput(event: Event): void {
    this.sourceText.set((event.target as HTMLTextAreaElement).value);
  }

  /** Must be triggered from a user click so Chrome permits on-device model downloads. */
  async prepareModels(): Promise<void> {
    if (this.detector.availability() === 'downloadable') {
      await this.detector.prepare();
    }
    if (this.translator.availability() === 'downloadable') {
      await this.translator.prepare();
    }
    if (this.summarizer.availability() === 'downloadable') {
      await this.summarizer.prepare();
    }
  }

  async runPipeline(): Promise<void> {
    const text = this.sourceText().trim();
    if (!text) return;

    await this.detector.detect(text);
    const detected = this.detector.topLanguage()?.detectedLanguage;
    const englishText =
      detected && detected !== 'en' ? await this.translator.translate(text) : text;

    await this.summarizer.summarizeStreaming(englishText);
  }
}`,
          },
          {
            name: 'task-pipeline.component.html',
            language: 'html',
            content: `<section aria-label="Multilingual AI Task Pipeline">
  <label for="pipeline-source">Input text</label>
  <textarea
    id="pipeline-source"
    rows="3"
    [value]="sourceText()"
    (input)="onSourceInput($event)"
  ></textarea>

  <div>
    @if (needsDownload()) {
      <button type="button" (click)="prepareModels()">Prepare on-device task models</button>
    }
    <button type="button" (click)="runPipeline()" [disabled]="isRunning()">
      {{ isRunning() ? 'Processing…' : 'Detect, translate & summarize' }}
    </button>
  </div>

  @if (detector.topLanguage(); as top) {
    <p>
      Detected language: <strong>{{ top.detectedLanguage }}</strong>
      ({{ detector.providerKind() }})
    </p>
  }

  @if (translator.text()) {
    <h3>English translation ({{ translator.providerKind() }})</h3>
    <p>{{ translator.text() }}</p>
  }

  @if (summarizer.text()) {
    <h3>Key points ({{ summarizer.providerKind() }})</h3>
    <pre aria-live="polite">{{ summarizer.text() }}</pre>
  }
</section>`,
          },
        ],
      },
    ],
  },
  {
    id: 'inject-summarizer',
    name: 'injectSummarizer',
    symbolKind: 'function',
    apiName: 'window.Summarizer',
    description:
      'Signal-first, SSR-safe handle for the W3C Summarizer API (`window.Summarizer`) with custom DI adapter (`AI_SUMMARIZER_ADAPTER`) and opt-in `AiProvider` prompt fallback.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/tasks',
    releaseChannel: 'next',
    category: 'ai-tasks',
    ssrSupport: 'ssr-noop',
    related: ['with-task-prompt-fallback', 'provide-ai', 'inject-writer', 'inject-rewriter'],
    methods: [
      {
        name: 'injectSummarizer',
        signature: 'injectSummarizer(options?: AiSummarizerOptions): AiSummarizerHandle',
        description:
          'Returns a reactive handle exposing `availability`, `providerKind`, `downloadProgress`, `isGenerating`, `text`, and `error` signals plus `prepare()`, `summarize()`, `summarizeStreaming()`, `abort()`, `reset()`, and `destroy()`.',
        returns: 'AiSummarizerHandle',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectSummarizer } from '@angular-helpers/ai/tasks';

@Component({
  selector: 'app-article-summary',
  template: \`
    <button (click)="run()" [disabled]="summarizer.isGenerating()">Summarize</button>
    @if (summarizer.text()) {
      <p>{{ summarizer.text() }}</p>
    }
  \`,
})
export class ArticleSummaryComponent {
  readonly summarizer = injectSummarizer({
    type: 'key-points',
    length: 'short',
    fallback: 'prompt',
  });

  async run(): Promise<void> {
    await this.summarizer.summarizeStreaming('Long knowledge base article content...');
  }
}`,
    browserSupport: 'Chrome 138+ (window.Summarizer) or any browser via opt-in fallback',
    requiresSecureContext: true,
    notes: [
      'Sessions are never auto-created in the constructor or an `effect()` so Chrome user-gesture gates are respected.',
      'Automatically aborts in-flight work and destroys the native session on `DestroyRef.onDestroy()`.',
    ],
  },
  {
    id: 'inject-translator',
    name: 'injectTranslator',
    symbolKind: 'function',
    apiName: 'window.Translator',
    description:
      'Signal-first, SSR-safe handle for the W3C Translator API (`window.Translator`) with custom DI adapter (`AI_TRANSLATOR_ADAPTER`) and opt-in `AiProvider` prompt fallback.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/tasks',
    releaseChannel: 'next',
    category: 'ai-tasks',
    ssrSupport: 'ssr-noop',
    related: [
      'with-task-prompt-fallback',
      'provide-ai',
      'inject-language-detector',
      'inject-summarizer',
    ],
    methods: [
      {
        name: 'injectTranslator',
        signature: 'injectTranslator(options: AiTranslatorOptions): AiTranslatorHandle',
        description:
          'Returns a reactive handle exposing `availability`, `providerKind`, `downloadProgress`, `isGenerating`, `text`, and `error` signals plus `prepare()`, `translate()`, `translateStreaming()`, `abort()`, `reset()`, and `destroy()`.',
        returns: 'AiTranslatorHandle',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectTranslator } from '@angular-helpers/ai/tasks';

@Component({
  selector: 'app-message-translator',
  template: \`
    <button (click)="translate()" [disabled]="translator.isGenerating()">Translate</button>
    @if (translator.text()) {
      <p>{{ translator.text() }}</p>
    }
  \`,
})
export class MessageTranslatorComponent {
  readonly translator = injectTranslator({
    sourceLanguage: 'en',
    targetLanguage: 'es',
    fallback: 'prompt',
  });

  async translate(): Promise<void> {
    await this.translator.translate('Hello, how can we help you today?');
  }
}`,
    browserSupport: 'Chrome 138+ (window.Translator) or any browser via opt-in fallback',
    requiresSecureContext: true,
    notes: [
      'Supports both `translate()` and `translateStreaming()` with automatic single-chunk fallback when streaming is unavailable.',
      'Returns `"unavailable"` on SSR without touching `window`.',
    ],
  },
  {
    id: 'inject-language-detector',
    name: 'injectLanguageDetector',
    symbolKind: 'function',
    apiName: 'window.LanguageDetector',
    description:
      'Signal-first, SSR-safe handle for the W3C LanguageDetector API (`window.LanguageDetector`) with custom DI adapter (`AI_LANGUAGE_DETECTOR_ADAPTER`) and opt-in structured-prompt fallback.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/tasks',
    releaseChannel: 'next',
    category: 'ai-tasks',
    ssrSupport: 'ssr-noop',
    related: ['with-task-prompt-fallback', 'provide-ai', 'inject-translator', 'inject-summarizer'],
    methods: [
      {
        name: 'injectLanguageDetector',
        signature:
          'injectLanguageDetector(options?: AiLanguageDetectorOptions): AiLanguageDetectorHandle',
        description:
          'Returns a reactive handle exposing `availability`, `providerKind`, `downloadProgress`, `isGenerating`, `results`, `topLanguage`, and `error` signals plus `prepare()`, `detect()`, `abort()`, `reset()`, and `destroy()`.',
        returns: 'AiLanguageDetectorHandle',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectLanguageDetector } from '@angular-helpers/ai/tasks';

@Component({
  selector: 'app-language-detector',
  template: \`
    <button (click)="check()" [disabled]="detector.isGenerating()">Detect</button>
    @if (detector.topLanguage(); as top) {
      <p>{{ top.detectedLanguage }} ({{ top.confidence }})</p>
    }
  \`,
})
export class LanguageDetectorComponent {
  readonly detector = injectLanguageDetector({ fallback: 'prompt' });

  async check(): Promise<void> {
    await this.detector.detect('Bonjour tout le monde');
  }
}`,
    browserSupport: 'Chrome 138+ (window.LanguageDetector) or any browser via opt-in fallback',
    requiresSecureContext: true,
    notes: [
      'When prompt fallback is enabled, uses `promptStructured()` to return BCP-47 language candidates sorted descending by confidence.',
      'Automatically cleans up on `DestroyRef.onDestroy()`.',
    ],
  },
  {
    id: 'inject-writer',
    name: 'injectWriter',
    symbolKind: 'function',
    apiName: 'window.Writer',
    description:
      'Signal-first, SSR-safe handle for the W3C Writer API (`window.Writer`) with custom DI adapter (`AI_WRITER_ADAPTER`) and opt-in `AiProvider` prompt fallback.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/tasks',
    releaseChannel: 'next',
    category: 'ai-tasks',
    ssrSupport: 'ssr-noop',
    related: ['with-task-prompt-fallback', 'provide-ai', 'inject-rewriter', 'inject-summarizer'],
    methods: [
      {
        name: 'injectWriter',
        signature: 'injectWriter(options?: AiWriterOptions): AiWriterHandle',
        description:
          'Returns a reactive handle exposing `availability`, `providerKind`, `downloadProgress`, `isGenerating`, `text`, and `error` signals plus `prepare()`, `write()`, `writeStreaming()`, `abort()`, `reset()`, and `destroy()`.',
        returns: 'AiWriterHandle',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectWriter } from '@angular-helpers/ai/tasks';

@Component({
  selector: 'app-draft-writer',
  template: \`
    <button (click)="draft()" [disabled]="writer.isGenerating()">Draft</button>
    @if (writer.text()) {
      <pre>{{ writer.text() }}</pre>
    }
  \`,
})
export class DraftWriterComponent {
  readonly writer = injectWriter({
    tone: 'formal',
    length: 'short',
    fallback: 'prompt',
  });

  async draft(): Promise<void> {
    await this.writer.writeStreaming('Write a brief release announcement for Angular 22 support.');
  }
}`,
    browserSupport: 'Chrome 138+ (window.Writer) or any browser via opt-in fallback',
    requiresSecureContext: true,
    notes: [
      'Supports optional `sharedContext` at creation time and per-call `{ context }` overrides.',
      'SSR-safe and respects Chrome user-gesture activation.',
    ],
  },
  {
    id: 'inject-rewriter',
    name: 'injectRewriter',
    symbolKind: 'function',
    apiName: 'window.Rewriter',
    description:
      'Signal-first, SSR-safe handle for the W3C Rewriter API (`window.Rewriter`) with custom DI adapter (`AI_REWRITER_ADAPTER`) and opt-in `AiProvider` prompt fallback.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/tasks',
    releaseChannel: 'next',
    category: 'ai-tasks',
    ssrSupport: 'ssr-noop',
    related: ['with-task-prompt-fallback', 'provide-ai', 'inject-writer', 'inject-summarizer'],
    methods: [
      {
        name: 'injectRewriter',
        signature: 'injectRewriter(options?: AiRewriterOptions): AiRewriterHandle',
        description:
          'Returns a reactive handle exposing `availability`, `providerKind`, `downloadProgress`, `isGenerating`, `text`, and `error` signals plus `prepare()`, `rewrite()`, `rewriteStreaming()`, `abort()`, `reset()`, and `destroy()`.',
        returns: 'AiRewriterHandle',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectRewriter } from '@angular-helpers/ai/tasks';

@Component({
  selector: 'app-tone-rewriter',
  template: \`
    <button (click)="polish()" [disabled]="rewriter.isGenerating()">Rewrite</button>
    @if (rewriter.text()) {
      <p>{{ rewriter.text() }}</p>
    }
  \`,
})
export class ToneRewriterComponent {
  readonly rewriter = injectRewriter({
    tone: 'more-formal',
    length: 'shorter',
    fallback: 'prompt',
  });

  async polish(): Promise<void> {
    await this.rewriter.rewriteStreaming('hey can u check this pr real quick?');
  }
}`,
    browserSupport: 'Chrome 138+ (window.Rewriter) or any browser via opt-in fallback',
    requiresSecureContext: true,
    notes: [
      'Supports `tone`, `format`, `length`, and `sharedContext` options plus per-call `{ context }`.',
      'SSR-safe and cleans up sessions automatically via `DestroyRef`.',
    ],
  },
  {
    id: 'inject-proofreader',
    name: 'injectProofreader',
    symbolKind: 'function',
    apiName: 'window.Proofreader',
    description:
      'Signal-first, SSR-safe handle for the W3C Proofreader API (`window.Proofreader` / `globalThis.ai.proofreader`) with custom DI adapter (`AI_PROOFREADER_ADAPTER`) and opt-in `AiProvider` prompt fallback.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/tasks',
    releaseChannel: 'next',
    category: 'ai-tasks',
    ssrSupport: 'ssr-noop',
    related: ['with-task-prompt-fallback', 'provide-ai', 'inject-rewriter', 'inject-writer'],
    methods: [
      {
        name: 'injectProofreader',
        signature: 'injectProofreader(options?: AiProofreaderOptions): AiProofreaderHandle',
        description:
          'Returns a reactive handle exposing `availability`, `providerKind`, `downloadProgress`, `isGenerating`, `result`, `correctedInput`, `corrections`, and `error` signals plus `prepare()`, `proofread()`, `abort()`, `reset()`, and `destroy()`.',
        returns: 'AiProofreaderHandle',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectProofreader } from '@angular-helpers/ai/tasks';

@Component({
  selector: 'app-draft-proofreader',
  template: \`
    <button (click)="check()" [disabled]="proofreader.isGenerating()">Proofread</button>
    @if (proofreader.correctedInput()) {
      <p>{{ proofreader.correctedInput() }}</p>
    }
  \`,
})
export class DraftProofreaderComponent {
  readonly proofreader = injectProofreader({
    expectedInputLanguages: ['en'],
    fallback: 'prompt',
  });

  async check(): Promise<void> {
    await this.proofreader.proofread('This are a draft with a speling error.');
  }
}`,
    browserSupport: 'Chrome (window.Proofreader) or any browser via opt-in fallback',
    requiresSecureContext: true,
    notes: [
      'Returns structured `correctedInput` and character-range `corrections` signals.',
      'SSR-safe and cleans up sessions automatically via `DestroyRef`.',
    ],
  },
];
