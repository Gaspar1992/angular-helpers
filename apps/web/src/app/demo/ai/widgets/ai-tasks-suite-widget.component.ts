import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import {
  injectLanguageDetector,
  injectRewriter,
  injectSummarizer,
  injectTranslator,
  injectWriter,
} from '@angular-helpers/ai/tasks';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { AI_SNIPPETS } from '../ai.snippets';

export type AiTaskMode = 'summarize' | 'translate' | 'detect' | 'write' | 'rewrite';
type TargetLanguage = 'es' | 'fr' | 'de';

interface TaskModeOption {
  readonly id: AiTaskMode;
  readonly label: string;
  readonly apiName: string;
  readonly defaultInput: string;
}

const TASK_MODES: readonly TaskModeOption[] = [
  {
    id: 'summarize',
    label: 'Summarize',
    apiName: 'injectSummarizer',
    defaultInput:
      '@angular-helpers/ai wraps Chrome Built-in AI APIs in reactive Angular signals. When native browser models are unavailable, it falls back deterministically so developers can test every workflow offline.',
  },
  {
    id: 'translate',
    label: 'Translate',
    apiName: 'injectTranslator',
    defaultInput: 'Hello developers, welcome to Angular signals for on-device AI.',
  },
  {
    id: 'detect',
    label: 'Detect Language',
    apiName: 'injectLanguageDetector',
    defaultInput: 'Hola equipo, las señales de Angular simplifican el streaming de IA.',
  },
  {
    id: 'write',
    label: 'Write',
    apiName: 'injectWriter',
    defaultInput: 'Release note announcing zoneless signal streaming for @angular-helpers/ai',
  },
  {
    id: 'rewrite',
    label: 'Rewrite',
    apiName: 'injectRewriter',
    defaultInput: "We don't need API keys to test local AI flows in StackBlitz.",
  },
];

const DETECT_SAMPLES: readonly { readonly label: string; readonly text: string }[] = [
  {
    label: 'Spanish',
    text: 'Hola equipo, las señales de Angular simplifican el streaming de IA.',
  },
  {
    label: 'French',
    text: 'Bonjour, les signaux Angular rendent le navigateur plus réactif.',
  },
  {
    label: 'German',
    text: 'Hallo Entwickler, Angular-Signale laufen direkt im Browser.',
  },
  {
    label: 'Japanese',
    text: 'こんにちは、AngularシグナルでオンデバイスAIを動かします。',
  },
  {
    label: 'English',
    text: 'Angular signals power zero-config on-device AI workflows.',
  },
];

const INITIAL_SUMMARY_PREVIEW = [
  '• @angular-helpers/ai wraps Chrome Built-in AI APIs in reactive Angular signals.',
  '• When native browser models are unavailable, it falls back deterministically so developers can test every workflow offline.',
].join('\n');

@Component({
  selector: 'app-ai-tasks-suite-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, DemoCardComponent],
  host: { class: 'block' },
  template: `
    <app-demo-card [demo]="demo">
      <ng-container demo-badges>
        <span class="badge badge-sm badge-secondary font-mono">@ANGULAR-HELPERS/AI/TASKS</span>
      </ng-container>

      <div class="space-y-4" data-testid="ai-tasks-suite-widget">
        <!-- Task Mode Switcher -->
        <div
          class="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="AI task mode switcher"
          data-testid="ai-tasks-mode-switcher"
        >
          @for (mode of modes; track mode.id) {
            <button
              type="button"
              class="btn btn-sm font-semibold"
              [class.btn-primary]="activeMode() === mode.id"
              [class.btn-outline]="activeMode() !== mode.id"
              [attr.aria-pressed]="activeMode() === mode.id"
              [attr.data-testid]="'ai-task-mode-' + mode.id"
              (click)="selectMode(mode.id)"
            >
              {{ mode.label }}
            </button>
          }
        </div>

        <!-- Mode-specific secondary controls -->
        <div
          class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-base-content/10 bg-base-200/50 px-3.5 py-2.5 text-xs"
        >
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-mono font-semibold text-primary"
              >{{ activeModeConfig().apiName }}()</span
            >
            <span class="badge badge-xs badge-outline font-mono">{{ activeProviderKind() }}</span>
          </div>

          @if (activeMode() === 'translate') {
            <div class="flex items-center gap-2">
              <label for="ai-translate-target" class="font-medium text-base-content/75">
                Target language:
              </label>
              <select
                id="ai-translate-target"
                class="select select-bordered select-xs bg-base-100"
                [value]="targetLanguage()"
                (change)="onTargetLanguageChange($event)"
                data-testid="ai-translate-target-select"
              >
                <option value="es">Spanish (es)</option>
                <option value="fr">French (fr)</option>
                <option value="de">German (de)</option>
              </select>
            </div>
          }

          @if (activeMode() === 'detect') {
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-base-content/65 font-medium">Samples:</span>
              @for (sample of detectSamples; track sample.label) {
                <button
                  type="button"
                  class="rounded-full border border-border-control bg-base-100/80 px-2 py-0.5 text-xs text-base-content hover:border-primary hover:text-primary transition-colors cursor-pointer"
                  (click)="applySample(sample.text)"
                >
                  {{ sample.label }}
                </button>
              }
            </div>
          }
        </div>

        <!-- Input & Action Area -->
        <div class="space-y-2.5">
          <label for="ai-tasks-input" class="block text-xs font-semibold text-base-content/75">
            Input text
          </label>
          <textarea
            id="ai-tasks-input"
            rows="3"
            class="textarea textarea-bordered w-full bg-base-100 text-sm"
            [value]="inputText()"
            (input)="onInput($event)"
            data-testid="ai-tasks-input"
          ></textarea>

          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="btn btn-primary btn-sm font-semibold"
              [attr.aria-disabled]="isRunDisabled() ? 'true' : null"
              (click)="runTask($event)"
              data-testid="ai-tasks-run-btn"
            >
              Run {{ activeModeConfig().label }}
            </button>
            <button
              type="button"
              class="btn btn-outline btn-sm font-semibold"
              [attr.aria-disabled]="isStopDisabled() ? 'true' : null"
              (click)="abortTask($event)"
              data-testid="ai-tasks-stop-btn"
            >
              Stop
            </button>
            <button
              type="button"
              class="btn btn-outline btn-error btn-sm font-semibold"
              [attr.aria-disabled]="!canReset() ? 'true' : null"
              (click)="resetTask($event)"
              data-testid="ai-tasks-clear-btn"
            >
              Reset
            </button>
          </div>
        </div>

        @if (errorMessage(); as errText) {
          <div
            role="alert"
            class="rounded-xl border border-error/30 bg-error/10 px-3.5 py-2 text-xs font-medium text-error"
            data-testid="ai-tasks-error"
          >
            {{ errText }}
          </div>
        }

        <!-- Output Surface -->
        <div
          class="rounded-xl border border-base-content/10 bg-base-100/70 p-4 min-h-[120px]"
          data-testid="ai-tasks-output"
        >
          @if (activeMode() === 'detect') {
            @if (detector.results().length === 0) {
              <p class="m-0 text-xs text-base-content/60">
                Click "Run Detect Language" to inspect ranked BCP-47 language candidates.
              </p>
            } @else {
              <div class="space-y-2.5" data-testid="ai-language-detections">
                @for (item of detector.results(); track item.detectedLanguage) {
                  @let pct = confidencePercent(item.confidence);
                  <div class="space-y-1">
                    <div class="flex items-center justify-between text-xs">
                      <span class="font-mono font-semibold text-base-content">
                        {{ item.detectedLanguage }}
                      </span>
                      <span class="font-mono text-base-content/75">
                        {{ item.confidence * 100 | number: '1.0-1' }}%
                      </span>
                    </div>
                    <div
                      class="w-full h-2 rounded-full bg-base-100 border border-border-control overflow-hidden"
                      role="progressbar"
                      [attr.aria-label]="'Confidence for ' + item.detectedLanguage"
                      [attr.aria-valuenow]="pct"
                      aria-valuemin="0"
                      aria-valuemax="100"
                    >
                      <div
                        class="h-full rounded-full bg-primary transition-all duration-200 forced-colors:bg-[Highlight]"
                        [style.width.%]="pct"
                      ></div>
                    </div>
                  </div>
                }
              </div>
            }
          } @else {
            @if (activeTextOutput(); as text) {
              <pre
                class="m-0 whitespace-pre-wrap font-sans text-sm text-base-content leading-relaxed"
                [attr.lang]="activeMode() === 'translate' ? targetLanguage() : null"
                data-testid="ai-tasks-text-output"
                >{{ text }}</pre>
            } @else {
              <p class="m-0 text-xs text-base-content/60">
                Click "Run {{ activeModeConfig().label }}" to execute with native Built-in AI or
                automatic prompt fallback.
              </p>
            }
          }
        </div>
      </div>
    </app-demo-card>
  `,
})
export class AiTasksSuiteWidgetComponent {
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly demo = AI_SNIPPETS.tasksSuite;
  protected readonly modes = TASK_MODES;
  protected readonly detectSamples = DETECT_SAMPLES;

  protected readonly activeMode = signal<AiTaskMode>('summarize');
  protected readonly targetLanguage = signal<TargetLanguage>('es');
  protected readonly inputText = signal(TASK_MODES[0].defaultInput);
  private readonly initialSummaryPreview = signal('');
  private initialSeedDismissed = false;

  readonly summarizer = injectSummarizer({ type: 'key-points', length: 'short' });
  readonly translatorEs = injectTranslator({ sourceLanguage: 'en', targetLanguage: 'es' });
  readonly translatorFr = injectTranslator({ sourceLanguage: 'en', targetLanguage: 'fr' });
  readonly translatorDe = injectTranslator({ sourceLanguage: 'en', targetLanguage: 'de' });
  readonly detector = injectLanguageDetector({
    expectedInputLanguages: ['en', 'es', 'fr', 'de', 'ja'],
  });
  readonly writer = injectWriter({ tone: 'neutral', length: 'short' });
  readonly rewriter = injectRewriter({ tone: 'more-formal', length: 'as-is' });

  protected readonly activeModeConfig = computed(
    () => TASK_MODES.find((m) => m.id === this.activeMode()) ?? TASK_MODES[0],
  );

  private readonly activeTranslator = computed(() => {
    switch (this.targetLanguage()) {
      case 'fr':
        return this.translatorFr;
      case 'de':
        return this.translatorDe;
      default:
        return this.translatorEs;
    }
  });

  protected readonly activeProviderKind = computed(() => {
    switch (this.activeMode()) {
      case 'summarize':
        return this.summarizer.providerKind();
      case 'translate':
        return this.activeTranslator().providerKind();
      case 'detect':
        return this.detector.providerKind();
      case 'write':
        return this.writer.providerKind();
      case 'rewrite':
        return this.rewriter.providerKind();
    }
  });

  protected readonly isGenerating = computed(() => {
    switch (this.activeMode()) {
      case 'summarize':
        return this.summarizer.isGenerating();
      case 'translate':
        return this.activeTranslator().isGenerating();
      case 'detect':
        return this.detector.isGenerating();
      case 'write':
        return this.writer.isGenerating();
      case 'rewrite':
        return this.rewriter.isGenerating();
    }
  });

  protected readonly activeTextOutput = computed(() => {
    switch (this.activeMode()) {
      case 'summarize':
        return this.summarizer.text() || this.initialSummaryPreview();
      case 'translate':
        return this.activeTranslator().text();
      case 'write':
        return this.writer.text();
      case 'rewrite':
        return this.rewriter.text();
      default:
        return '';
    }
  });

  protected readonly errorMessage = computed(() => {
    let err: unknown = null;
    switch (this.activeMode()) {
      case 'summarize':
        err = this.summarizer.error();
        break;
      case 'translate':
        err = this.activeTranslator().error();
        break;
      case 'detect':
        err = this.detector.error();
        break;
      case 'write':
        err = this.writer.error();
        break;
      case 'rewrite':
        err = this.rewriter.error();
        break;
    }
    if (!err) return null;
    return err instanceof Error ? err.message : String(err);
  });

  protected readonly canReset = computed(() => {
    if (this.isGenerating()) {
      return false;
    }
    if (this.errorMessage() !== null) {
      return true;
    }
    if (this.activeMode() === 'detect') {
      return this.detector.results().length > 0;
    }
    return this.activeTextOutput().length > 0;
  });

  protected selectMode(mode: AiTaskMode): void {
    if (mode === this.activeMode()) {
      return;
    }
    if (this.isGenerating()) {
      this.abortTask();
    } else {
      this.runGeneration += 1;
    }
    this.activeMode.set(mode);
    const config = TASK_MODES.find((m) => m.id === mode);
    if (config) {
      this.inputText.set(config.defaultInput);
    }
  }

  protected confidencePercent(confidence: number): number {
    return Math.max(0, Math.min(100, Math.round(confidence * 1000) / 10));
  }

  protected applySample(text: string): void {
    this.inputText.set(text);
  }

  protected onInput(event: Event): void {
    const target = event.target as HTMLTextAreaElement | null;
    if (target) {
      this.inputText.set(target.value);
    }
  }

  protected onTargetLanguageChange(event: Event): void {
    const target = event.target as HTMLSelectElement | null;
    if (
      target &&
      (target.value === 'es' || target.value === 'fr' || target.value === 'de') &&
      target.value !== this.targetLanguage()
    ) {
      if (this.isGenerating()) {
        this.abortTask();
      } else {
        this.runGeneration += 1;
      }
      this.targetLanguage.set(target.value);
    }
  }

  protected readonly isRunDisabled = computed(
    () => this.isGenerating() || !this.inputText().trim(),
  );
  protected readonly isStopDisabled = computed(() => !this.isGenerating());

  private runGeneration = 0;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.initialSeedDismissed = true;
    });
    void this.seedInitialSummaryPreview();
  }

  private async seedInitialSummaryPreview(): Promise<void> {
    await Promise.resolve();
    if (
      this.initialSeedDismissed ||
      this.activeMode() !== 'summarize' ||
      this.summarizer.isGenerating() ||
      this.summarizer.text().length > 0
    ) {
      return;
    }
    this.initialSummaryPreview.set(INITIAL_SUMMARY_PREVIEW);
  }

  protected async runTask(event?: Event): Promise<void> {
    if (this.isRunDisabled()) {
      event?.preventDefault();
      return;
    }
    const text = this.inputText().trim();
    if (!text) return;
    const generation = ++this.runGeneration;
    const invokedMode = this.activeMode();
    const invokedLabel = this.activeModeConfig().label;
    if (invokedMode === 'summarize') {
      this.initialSeedDismissed = true;
      this.initialSummaryPreview.set('');
    }
    this.liveAnnouncer.announce(`Running ${invokedLabel} task.`);
    try {
      switch (invokedMode) {
        case 'summarize':
          await this.summarizer.summarizeStreaming(text);
          break;
        case 'translate':
          await this.activeTranslator().translateStreaming(text);
          break;
        case 'detect':
          await this.detector.detect(text);
          break;
        case 'write':
          await this.writer.writeStreaming(text);
          break;
        case 'rewrite':
          await this.rewriter.rewriteStreaming(text);
          break;
      }
      if (generation === this.runGeneration) {
        this.liveAnnouncer.announce(`${invokedLabel} task complete.`);
      }
    } catch {
      // Captured reactively in task handle error()
    }
  }

  protected abortTask(event?: Event): void {
    if (this.isStopDisabled()) {
      event?.preventDefault();
      return;
    }
    this.runGeneration += 1;
    switch (this.activeMode()) {
      case 'summarize':
        this.summarizer.abort();
        break;
      case 'translate':
        this.activeTranslator().abort();
        break;
      case 'detect':
        this.detector.abort();
        break;
      case 'write':
        this.writer.abort();
        break;
      case 'rewrite':
        this.rewriter.abort();
        break;
    }
    this.liveAnnouncer.announce(`${this.activeModeConfig().label} task stopped.`);
  }

  protected resetTask(event?: Event): void {
    if (!this.canReset()) {
      event?.preventDefault();
      return;
    }
    this.runGeneration += 1;
    switch (this.activeMode()) {
      case 'summarize':
        this.initialSeedDismissed = true;
        this.initialSummaryPreview.set('');
        this.summarizer.reset();
        break;
      case 'translate':
        this.activeTranslator().reset();
        break;
      case 'detect':
        this.detector.reset();
        break;
      case 'write':
        this.writer.reset();
        break;
      case 'rewrite':
        this.rewriter.reset();
        break;
    }
    this.liveAnnouncer.announce(`${this.activeModeConfig().label} task reset.`);
  }
}
