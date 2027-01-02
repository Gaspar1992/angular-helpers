import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import {
  type AiProviderMiddleware,
  type AiTelemetryAttributeValue,
  createAiTelemetryMiddleware,
  wrapAiProvider,
} from '@angular-helpers/ai';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
import { createSimulatedAiProvider } from '../ai-demo-fallback.provider';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { AI_SNIPPETS } from '../ai.snippets';

interface TelemetryLogEntry {
  readonly id: number;
  readonly phase: 'start' | 'finish' | 'error';
  readonly operation: string;
  readonly providerId: string;
  readonly durationMs?: number;
  readonly totalTokens?: number;
  readonly attributes: Readonly<Record<string, AiTelemetryAttributeValue>>;
  readonly errorMessage?: string;
}

const SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    highlights: { type: 'array', items: { type: 'string' } },
  },
  required: ['title', 'highlights'],
} as const;

@Component({
  selector: 'app-ai-telemetry-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, ScrollableRegionDirective],
  host: { class: 'block' },
  template: `
    <div
      class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
      data-testid="ai-telemetry-workspace"
    >
      <div class="lg:col-span-7 min-w-0 flex flex-col">
        <app-demo-card class="h-full" [demo]="demo">
          <ng-container demo-badges>
            <span class="badge badge-sm badge-accent font-mono">TELEMETRY + MIDDLEWARE</span>
          </ng-container>

          <div class="flex-1 flex flex-col gap-4" data-testid="ai-telemetry-widget">
            <!-- Summary metrics -->
            <div class="grid grid-cols-3 gap-3 text-center" data-testid="ai-telemetry-metrics">
              <div class="rounded-xl border border-base-content/10 bg-base-200/50 p-3">
                <div class="text-[11px] text-base-content/65 font-semibold">Events Captured</div>
                <div
                  class="text-lg font-mono font-bold text-base-content"
                  data-testid="ai-telemetry-count"
                >
                  {{ events().length }}
                </div>
              </div>
              <div class="rounded-xl border border-base-content/10 bg-base-200/50 p-3">
                <div class="text-[11px] text-base-content/65 font-semibold">Avg Duration</div>
                <div class="text-lg font-mono font-bold text-base-content">
                  {{ avgDurationMs() }} ms
                </div>
              </div>
              <div class="rounded-xl border border-base-content/10 bg-base-200/50 p-3">
                <div class="text-[11px] text-base-content/65 font-semibold">Redacted Prompts</div>
                <div
                  class="text-lg font-mono font-bold text-base-content"
                  data-testid="ai-telemetry-redactions"
                >
                  {{ redactionCount() }}
                </div>
              </div>
            </div>

            <!-- Action buttons -->
            <div class="space-y-2">
              <div class="text-xs font-semibold text-base-content/80">
                Trigger Instrumented Provider Calls
              </div>
              <div class="flex flex-wrap gap-2">
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  [attr.aria-disabled]="isRunning() ? 'true' : null"
                  (click)="runStreamPrompt($event)"
                  data-testid="ai-telemetry-stream-btn"
                >
                  Run Streaming Prompt
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-secondary"
                  [attr.aria-disabled]="isRunning() ? 'true' : null"
                  (click)="runStructuredPrompt($event)"
                  data-testid="ai-telemetry-structured-btn"
                >
                  Run Structured Output
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-outline"
                  [attr.aria-disabled]="isRunning() ? 'true' : null"
                  (click)="runRedactedPrompt($event)"
                  data-testid="ai-telemetry-redact-btn"
                >
                  Test PII Redaction Middleware
                </button>
                <button
                  type="button"
                  class="btn btn-sm btn-ghost"
                  (click)="clearLogs()"
                  data-testid="ai-telemetry-clear-btn"
                >
                  Clear Log
                </button>
              </div>
            </div>

            <!-- Last output preview -->
            <div
              class="rounded-xl border border-base-content/10 bg-base-200/35 p-3.5 text-xs space-y-1.5"
            >
              <div class="font-semibold text-base-content/80">Latest Provider Response</div>
              <pre
                class="whitespace-pre-wrap font-mono text-base-content/90 max-h-40 overflow-y-auto"
                [appScrollableRegion]="'Latest provider response'"
                data-testid="ai-telemetry-output"
                >{{
                  lastOutput() || 'Trigger any call above to observe middleware & telemetry events.'
                }}</pre>
            </div>
          </div>
        </app-demo-card>
      </div>

      <!-- Right Card: Live OpenTelemetry GenAI Event Stream -->
      <div class="lg:col-span-5 min-w-0 flex flex-col">
        <div
          class="card h-full bg-base-100 border border-base-content/10 shadow-sm p-5 flex flex-col gap-3"
          data-testid="ai-telemetry-log-panel"
        >
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-sm font-bold text-base-content">OpenTelemetry GenAI Span Log</h2>
            <span class="badge badge-xs badge-outline font-mono">gen_ai.*</span>
          </div>

          <div
            class="flex-1 min-h-56 max-h-96 overflow-y-auto space-y-2.5"
            [appScrollableRegion]="'Captured AI telemetry events'"
            data-testid="ai-telemetry-event-list"
          >
            @if (events().length === 0) {
              <p class="text-xs text-base-content/65">
                No spans recorded yet. Each call wrapped with
                <code>wrapAiProvider()</code> + <code>createAiTelemetryMiddleware()</code> emits
                <code>onStart</code>, <code>onFinish</code>, and <code>onError</code> events with
                standard <code>gen_ai.*</code> attributes.
              </p>
            } @else {
              @for (entry of events(); track entry.id) {
                <article
                  class="rounded-xl border border-base-content/10 bg-base-200/40 p-3 text-xs space-y-1.5"
                  [attr.data-testid]="'ai-telemetry-event-' + entry.phase"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-mono font-semibold text-base-content">
                      {{ entry.operation }}
                    </span>
                    <span
                      class="badge badge-xs font-mono"
                      [class.badge-info]="entry.phase === 'start'"
                      [class.badge-success]="entry.phase === 'finish'"
                      [class.badge-error]="entry.phase === 'error'"
                    >
                      {{ entry.phase }}
                    </span>
                  </div>
                  <div class="font-mono text-[11px] text-base-content/75">
                    provider: {{ entry.providerId }}
                    @if (entry.durationMs !== undefined) {
                      · {{ entry.durationMs }} ms
                    }
                    @if (entry.totalTokens !== undefined) {
                      · {{ entry.totalTokens }} tokens
                    }
                  </div>
                  <div class="font-mono text-[11px] text-base-content/70 break-all">
                    gen_ai.operation.name={{ entry.attributes['gen_ai.operation.name'] }}
                  </div>
                </article>
              }
            }
          </div>
        </div>
      </div>
    </div>
  `,
})
export class AiTelemetryWidgetComponent {
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly demo = AI_SNIPPETS.telemetry;
  protected readonly events = signal<readonly TelemetryLogEntry[]>([]);
  protected readonly lastOutput = signal<string>('');
  protected readonly isRunning = signal<boolean>(false);
  protected readonly redactionCount = signal<number>(0);

  private seq = 0;
  private userInteractionSeq = 0;
  private destroyed = false;

  protected readonly avgDurationMs = computed(() => {
    const finished = this.events().filter(
      (e): e is TelemetryLogEntry & { durationMs: number } =>
        e.phase === 'finish' && typeof e.durationMs === 'number',
    );
    if (finished.length === 0) return 0;
    const sum = finished.reduce((acc, item) => acc + item.durationMs, 0);
    return Math.round(sum / finished.length);
  });

  private readonly redactionMiddleware: AiProviderMiddleware = {
    name: 'pii-redactor',
    transformParams: ({ params }) => {
      if (typeof params.input === 'string' && /\b[\w.-]+@[\w.-]+\.\w+\b/.test(params.input)) {
        this.redactionCount.update((n) => n + 1);
        return {
          ...params,
          input: params.input.replace(/\b[\w.-]+@[\w.-]+\.\w+\b/g, '[REDACTED_EMAIL]'),
        };
      }
      return params;
    },
  };

  private readonly telemetryMiddleware = createAiTelemetryMiddleware({
    onStart: (event) => {
      this.appendEvent({
        id: ++this.seq,
        phase: 'start',
        operation: event.operation,
        providerId: event.providerId ?? event.providerKind,
        attributes: event.attributes,
      });
    },
    onFinish: (event) => {
      this.appendEvent({
        id: ++this.seq,
        phase: 'finish',
        operation: event.operation,
        providerId: event.providerId ?? event.providerKind,
        durationMs: event.durationMs,
        totalTokens: event.totalTokens,
        attributes: event.attributes,
      });
    },
    onError: (event) => {
      this.appendEvent({
        id: ++this.seq,
        phase: 'error',
        operation: event.operation,
        providerId: event.providerId ?? event.providerKind,
        durationMs: event.durationMs,
        attributes: event.attributes,
        errorMessage: event.error instanceof Error ? event.error.message : String(event.error),
      });
    },
  });

  private readonly wrappedProvider = wrapAiProvider(
    createSimulatedAiProvider({ tokenDelayMs: 8, structuredDelayMs: 25 }),
    [this.redactionMiddleware, this.telemetryMiddleware],
    { providerId: 'demo-instrumented-provider' },
  );

  private readonly seedProvider = wrapAiProvider(
    createSimulatedAiProvider({ tokenDelayMs: 0, structuredDelayMs: 0 }),
    [this.redactionMiddleware, this.telemetryMiddleware],
    { providerId: 'demo-instrumented-provider' },
  );

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
    });
    void this.seedInitialStructuredCall();
  }

  private async seedInitialStructuredCall(): Promise<void> {
    const startSeq = this.userInteractionSeq;
    let session: Awaited<ReturnType<typeof this.seedProvider.createSession>> | null = null;
    try {
      session = await this.seedProvider.createSession({});
      if (this.destroyed || this.userInteractionSeq !== startSeq) {
        return;
      }
      const result = await session.promptStructured(
        'Summarize Angular Signals and zoneless change detection',
        SUMMARY_SCHEMA,
      );
      if (!this.destroyed && this.userInteractionSeq === startSeq) {
        this.lastOutput.set(JSON.stringify(result, null, 2));
      }
    } catch {
      // Ignore seed failures if destroyed early.
    } finally {
      session?.destroy();
    }
  }

  private appendEvent(entry: TelemetryLogEntry): void {
    this.events.update((list) => [entry, ...list].slice(0, 20));
  }

  protected async runStreamPrompt(event?: Event): Promise<void> {
    if (this.isRunning()) {
      event?.preventDefault();
      return;
    }
    this.userInteractionSeq += 1;
    this.isRunning.set(true);
    this.lastOutput.set('');
    try {
      const session = await this.wrappedProvider.createSession({
        systemPrompt: 'You are an Angular performance advisor.',
      });
      let acc = '';
      for await (const chunk of session.promptStreaming('Compare zoneless Angular vs Zone.js')) {
        acc += chunk;
        this.lastOutput.set(acc);
      }
      session.destroy();
      this.liveAnnouncer.announce(
        `Streaming prompt completed. ${this.events().length} telemetry events recorded.`,
      );
    } finally {
      this.isRunning.set(false);
    }
  }

  protected async runStructuredPrompt(event?: Event): Promise<void> {
    if (this.isRunning()) {
      event?.preventDefault();
      return;
    }
    this.userInteractionSeq += 1;
    this.isRunning.set(true);
    try {
      const session = await this.wrappedProvider.createSession({});
      const result = await session.promptStructured(
        'Summarize Angular Signals and zoneless change detection',
        SUMMARY_SCHEMA,
      );
      this.lastOutput.set(JSON.stringify(result, null, 2));
      session.destroy();
      this.liveAnnouncer.announce(
        `Structured output completed. ${this.events().length} telemetry events recorded.`,
      );
    } finally {
      this.isRunning.set(false);
    }
  }

  protected async runRedactedPrompt(event?: Event): Promise<void> {
    if (this.isRunning()) {
      event?.preventDefault();
      return;
    }
    this.userInteractionSeq += 1;
    this.isRunning.set(true);
    try {
      const session = await this.wrappedProvider.createSession({});
      const reply = await session.prompt(
        'Draft a welcome note for dev.user@example.com joining our Angular team.',
      );
      this.lastOutput.set(reply);
      session.destroy();
      this.liveAnnouncer.announce(
        `PII redaction check completed. ${this.redactionCount()} prompts redacted.`,
      );
    } finally {
      this.isRunning.set(false);
    }
  }

  protected clearLogs(): void {
    this.userInteractionSeq += 1;
    this.events.set([]);
    this.lastOutput.set('');
    this.redactionCount.set(0);
    this.liveAnnouncer.announce('Telemetry log cleared.');
  }
}
