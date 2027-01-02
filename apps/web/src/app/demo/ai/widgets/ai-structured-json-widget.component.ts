import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { injectStructuredObject } from '@angular-helpers/ai';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
import { AI_SNIPPETS } from '../ai.snippets';

export type StructuredPresetId = 'task' | 'sentiment' | 'entity';

const TASK_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    priority: { enum: ['low', 'medium', 'high'] },
    assignee: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    completed: { type: 'boolean' },
  },
  required: ['title', 'priority', 'assignee', 'tags', 'completed'],
} as const;

const SENTIMENT_SCHEMA = {
  type: 'object',
  properties: {
    sentiment: { enum: ['positive', 'neutral', 'negative'] },
    confidence: { type: 'number' },
    summary: { type: 'string' },
    keyPhrases: { type: 'array', items: { type: 'string' } },
  },
  required: ['sentiment', 'confidence', 'summary', 'keyPhrases'],
} as const;

const ENTITY_SCHEMA = {
  type: 'object',
  properties: {
    topic: { type: 'string' },
    entities: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          type: { type: 'string' },
        },
        required: ['name', 'type'],
      },
    },
    mentionsCount: { type: 'number' },
    requiresFollowUp: { type: 'boolean' },
  },
  required: ['topic', 'entities', 'mentionsCount', 'requiresFollowUp'],
} as const;

interface StructuredPresetConfig {
  readonly id: StructuredPresetId;
  readonly label: string;
  readonly defaultPrompt: string;
  readonly previewSample: Record<string, unknown>;
}

const STRUCTURED_PRESETS: readonly StructuredPresetConfig[] = [
  {
    id: 'task',
    label: 'Task Extraction',
    defaultPrompt: 'Migrate @angular-helpers/ai demo',
    previewSample: {
      title: 'Migrate @angular-helpers/ai demo',
      priority: 'high',
      assignee: 'Frontend Team',
      tags: ['signals', 'w3c-prompt-api', 'streaming'],
      completed: false,
    },
  },
  {
    id: 'sentiment',
    label: 'Sentiment Analysis',
    defaultPrompt: 'Developers love the fast zoneless signal streaming and zero-config fallback.',
    previewSample: {
      sentiment: 'positive',
      confidence: 0.94,
      summary: 'Developer feedback highlights fast zoneless streaming ergonomics.',
      keyPhrases: ['signal-first', 'streaming updates', 'zero-config fallback'],
    },
  },
  {
    id: 'entity',
    label: 'Entity Summary',
    defaultPrompt:
      '@angular-helpers/ai bridges the W3C Prompt API and Angular Signals for on-device inference.',
    previewSample: {
      topic: 'Angular On-Device AI Architecture',
      entities: [
        { name: '@angular-helpers/ai', type: 'package' },
        { name: 'W3C Prompt API', type: 'standard' },
        { name: 'Angular Signals', type: 'framework-feature' },
      ],
      mentionsCount: 3,
      requiresFollowUp: false,
    },
  },
];

@Component({
  selector: 'app-ai-structured-json-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, ScrollableRegionDirective],
  host: { class: 'block h-full' },
  template: `
    <app-demo-card class="h-full" [demo]="demo">
      <ng-container demo-badges>
        <span class="badge badge-sm badge-secondary font-mono">INJECTSTRUCTUREDOBJECT</span>
      </ng-container>

      <div class="flex-1 flex flex-col gap-4" data-testid="ai-structured-json-widget">
        <form class="flex-1 flex flex-col gap-4" (submit)="onSubmit($event)">
          <!-- Schema Selector & Action Row -->
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2">
              <label
                for="ai-schema-select"
                class="text-xs font-semibold text-base-content/75 whitespace-nowrap"
              >
                Schema:
              </label>
              <select
                id="ai-schema-select"
                class="select select-bordered select-sm bg-base-100 text-xs font-semibold"
                [value]="selectedPresetId()"
                (change)="onSchemaChange($event)"
                data-testid="ai-schema-select"
              >
                @for (preset of presets; track preset.id) {
                  <option [value]="preset.id">{{ preset.label }}</option>
                }
              </select>
            </div>

            <div class="flex items-center gap-2">
              <button
                type="submit"
                class="btn btn-primary btn-sm font-semibold"
                [attr.aria-disabled]="isExtractDisabled() ? 'true' : null"
                (click)="onExtractClick($event)"
                data-testid="ai-structured-extract-btn"
              >
                Extract JSON
              </button>
              <button
                type="button"
                class="btn btn-outline btn-sm font-semibold"
                [attr.aria-disabled]="!isLoading() ? 'true' : null"
                (click)="stop($event)"
                data-testid="ai-structured-stop-btn"
              >
                Stop
              </button>
              <button
                type="button"
                class="btn btn-outline btn-error btn-sm font-semibold"
                [attr.aria-disabled]="isClearDisabled() ? 'true' : null"
                (click)="clear($event)"
                data-testid="ai-structured-clear-btn"
              >
                Clear
              </button>
            </div>
          </div>

          <!-- Source Prompt Input -->
          <div>
            <label
              for="ai-structured-prompt"
              class="block text-xs font-semibold text-base-content/70 mb-1.5"
            >
              Input text to extract
            </label>
            <input
              id="ai-structured-prompt"
              type="text"
              class="input input-bordered input-sm w-full bg-base-100 text-sm"
              [value]="promptInput()"
              (input)="onPromptInput($event)"
              placeholder="Describe a task, review, or paragraph to extract..."
              data-testid="ai-structured-input"
            />
          </div>
        </form>

        @if (errorMessage(); as errText) {
          <div
            role="alert"
            class="rounded-xl border border-error/30 bg-error/10 px-3.5 py-2.5 text-xs font-medium text-error"
            data-testid="ai-structured-error"
          >
            {{ errText }}
          </div>
        }

        <!-- Progressive Monospace JSON Card -->
        <div
          class="flex-1 rounded-xl bg-neutral text-neutral-content p-4 border border-base-content/15 overflow-x-auto"
          data-testid="ai-structured-json-card"
        >
          <div
            class="flex items-center justify-between gap-2 text-xs text-neutral-content/75 mb-2.5 pb-2 border-b border-neutral-content/15"
          >
            <span class="font-mono">{{ streamCaption() }}</span>
            <span
              class="badge badge-xs font-mono font-semibold"
              [class.badge-info]="isLoading()"
              [class.badge-success]="!isLoading() && hasLiveResult()"
              [class.badge-ghost]="!isLoading() && !hasLiveResult()"
              data-testid="ai-structured-status"
            >
              {{ statusBadgeLabel() }}
            </span>
          </div>
          <pre
            class="text-xs leading-relaxed font-mono m-0 text-neutral-content whitespace-pre-wrap break-words"
            [appScrollableRegion]="'Structured JSON output preview'"
            data-testid="ai-structured-json-preview"
            >{{ formattedJson() }}</pre>
        </div>
      </div>
    </app-demo-card>
  `,
})
export class AiStructuredJsonWidgetComponent {
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  protected readonly demo = AI_SNIPPETS.structuredObject;
  protected readonly presets = STRUCTURED_PRESETS;
  private activeExtractionId = 0;

  private readonly taskHandle = injectStructuredObject({ schema: TASK_SCHEMA });
  private readonly sentimentHandle = injectStructuredObject({ schema: SENTIMENT_SCHEMA });
  private readonly entityHandle = injectStructuredObject({ schema: ENTITY_SCHEMA });

  protected readonly selectedPresetId = signal<StructuredPresetId>('task');
  protected readonly promptInput = signal(STRUCTURED_PRESETS[0].defaultPrompt);
  private readonly clearedPreview = signal(false);

  protected readonly activePreset = computed(
    () => STRUCTURED_PRESETS.find((p) => p.id === this.selectedPresetId()) ?? STRUCTURED_PRESETS[0],
  );

  private readonly activeHandle = computed(() => {
    switch (this.selectedPresetId()) {
      case 'sentiment':
        return this.sentimentHandle;
      case 'entity':
        return this.entityHandle;
      default:
        return this.taskHandle;
    }
  });

  protected readonly isLoading = computed(() => this.activeHandle().isLoading());
  protected readonly hasLiveResult = computed(() => this.activeHandle().object() !== undefined);
  protected readonly hasOutput = computed(() => this.hasLiveResult() || !this.clearedPreview());
  protected readonly isExtractDisabled = computed(
    () => this.isLoading() || !this.promptInput().trim(),
  );
  protected readonly isClearDisabled = computed(() => !this.hasOutput() && !this.isLoading());

  protected readonly errorMessage = computed(() => {
    const err = this.activeHandle().error();
    if (!err) return null;
    return err instanceof Error ? err.message : String(err);
  });

  protected readonly streamCaption = computed(() => {
    const status = this.activeHandle().status();
    if (status === 'streaming' || status === 'submitted') {
      return 'object() — streaming';
    }
    if (this.hasLiveResult()) {
      return 'object() — complete';
    }
    return 'object() — schema preview';
  });

  protected readonly statusBadgeLabel = computed(() => {
    const status = this.activeHandle().status();
    if (status === 'streaming' || status === 'submitted') {
      return 'streaming';
    }
    if (this.hasLiveResult()) {
      return 'validated';
    }
    return 'preview';
  });

  protected readonly formattedJson = computed(() => {
    const liveObject = this.activeHandle().object();
    if (liveObject !== undefined) {
      return JSON.stringify(liveObject, null, 2);
    }
    if (this.clearedPreview()) {
      return '// Cleared. Click "Extract JSON" to stream a partial object.';
    }
    return JSON.stringify(this.activePreset().previewSample, null, 2);
  });

  protected onSchemaChange(event: Event): void {
    const target = event.target as HTMLSelectElement | null;
    const nextId = target?.value as StructuredPresetId | undefined;
    if (
      !nextId ||
      nextId === this.selectedPresetId() ||
      !STRUCTURED_PRESETS.some((p) => p.id === nextId)
    ) {
      return;
    }
    this.activeExtractionId += 1;
    this.stopAll();
    this.selectedPresetId.set(nextId);
    const preset = STRUCTURED_PRESETS.find((p) => p.id === nextId);
    if (preset) {
      this.promptInput.set(preset.defaultPrompt);
      this.liveAnnouncer.announce(`Schema changed to ${preset.label}.`);
    }
    this.clearedPreview.set(false);
  }

  protected onPromptInput(event: Event): void {
    const target = event.target as HTMLInputElement | null;
    if (target) {
      this.promptInput.set(target.value);
    }
  }

  protected onExtractClick(event: Event): void {
    if (this.isExtractDisabled()) {
      event.preventDefault();
    }
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    await this.runExtraction();
  }

  protected async runExtraction(): Promise<void> {
    const input = this.promptInput().trim();
    if (!input || this.isLoading()) {
      return;
    }
    const extractionId = ++this.activeExtractionId;
    this.clearedPreview.set(false);
    this.liveAnnouncer.announce('JSON extraction started.');
    try {
      const result = await this.activeHandle().submit(input);
      if (
        this.activeExtractionId === extractionId &&
        result !== undefined &&
        !this.activeHandle().error()
      ) {
        this.liveAnnouncer.announce('JSON extraction complete.');
      }
    } catch {
      // Error state is already captured reactively in activeHandle().error() and announced via role="alert".
    }
  }

  protected stop(event?: Event): void {
    if (!this.isLoading()) {
      event?.preventDefault();
      return;
    }
    this.activeExtractionId += 1;
    this.activeHandle().stop();
    this.liveAnnouncer.announce('JSON extraction stopped.');
  }

  protected clear(event?: Event): void {
    if (this.isClearDisabled()) {
      event?.preventDefault();
      return;
    }
    this.activeExtractionId += 1;
    this.activeHandle().clear();
    this.clearedPreview.set(true);
    this.liveAnnouncer.announce('JSON output cleared.');
  }

  private stopAll(): void {
    this.taskHandle.stop();
    this.sentimentHandle.stop();
    this.entityHandle.stop();
  }
}
