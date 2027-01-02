import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import {
  AI_BUILT_IN_PROVIDER,
  type AiAvailability,
  injectLanguageModel,
} from '@angular-helpers/ai';
import { injectWebMcpSupport } from '@angular-helpers/ai/webmcp';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { AI_SNIPPETS } from '../ai.snippets';
import { AiPlaygroundStateService } from '../ai-playground-state.service';

const DEFAULT_CONTEXT_WINDOW = 4096;

@Component({
  selector: 'app-ai-diagnostics-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent],
  host: { class: 'block h-full' },
  template: `
    <app-demo-card class="h-full" [demo]="demo">
      <ng-container demo-badges>
        <span
          class="badge badge-sm font-mono font-bold"
          [class.badge-success]="model.providerKind() === 'built-in'"
          [class.badge-warning]="model.providerKind() === 'fallback'"
          [class.badge-ghost]="model.providerKind() === 'none'"
          data-testid="ai-diagnostics-mode-badge"
        >
          {{ modeBadgeLabel() }}
        </span>
      </ng-container>

      <div class="flex-1 flex flex-col" data-testid="ai-diagnostics-widget">
        <!-- Diagnostics Surface Box -->
        <div
          class="flex-1 flex flex-col justify-between gap-4 rounded-xl bg-base-200/70 border border-base-content/10 p-4"
          data-testid="ai-diagnostics-surface"
        >
          <div class="space-y-3">
            <div class="flex items-center justify-between gap-2 text-xs">
              <span class="text-base-content/70 font-medium">W3C Prompt API</span>
              <span
                class="font-semibold"
                [class.text-success]="builtInAvailability() === 'available'"
                [class.text-warning]="
                  builtInAvailability() === 'downloadable' ||
                  builtInAvailability() === 'downloading'
                "
                [class.text-error]="builtInAvailability() === 'unavailable'"
                data-testid="ai-diagnostics-prompt-api-status"
              >
                {{ promptApiStatusLabel() }}
              </span>
            </div>

            <div class="flex items-center justify-between gap-2 text-xs">
              <span class="text-base-content/70 font-medium">Active Provider</span>
              <span
                class="font-semibold text-base-content"
                data-testid="ai-diagnostics-provider-kind"
              >
                {{ activeProviderLabel() }}
              </span>
            </div>

            <div class="flex items-center justify-between gap-2 text-xs">
              <span class="text-base-content/70 font-medium">Model Availability</span>
              <span
                class="font-mono font-semibold text-base-content"
                data-testid="ai-diagnostics-availability"
              >
                {{ model.availability() }}
              </span>
            </div>
          </div>

          <!-- User-Gesture Prepare Model Action -->
          <div class="space-y-2">
            <button
              type="button"
              class="btn btn-sm w-full font-semibold"
              [class.btn-primary]="!isPrepared()"
              [class.btn-success]="isPrepared()"
              [attr.aria-disabled]="isPrepareDisabled() ? 'true' : null"
              (click)="prepareModel($event)"
              data-testid="ai-prepare-model-btn"
            >
              {{ prepareButtonLabel() }}
            </button>

            @if (downloadProgressPercent() !== null) {
              @let downloadPct = downloadProgressPercent() ?? 0;
              <div class="space-y-1" data-testid="ai-download-progress">
                <div class="flex items-center justify-between text-xs text-base-content/70">
                  <span>Download progress</span>
                  <span class="font-mono font-semibold">{{ downloadPct }}%</span>
                </div>
                <div
                  class="w-full h-2 rounded-full bg-base-100 border border-border-control overflow-hidden"
                  role="progressbar"
                  aria-label="Model download progress"
                  [attr.aria-valuenow]="downloadPct"
                  aria-valuemin="0"
                  aria-valuemax="100"
                >
                  <div
                    class="h-full rounded-full bg-primary transition-all duration-200 forced-colors:bg-[Highlight]"
                    [style.width.%]="downloadPct"
                  ></div>
                </div>
              </div>
            }

            @if (errorMessage(); as errText) {
              <div
                role="alert"
                class="rounded-lg border border-error/30 bg-error/10 px-3 py-2 text-xs font-medium text-error"
                data-testid="ai-diagnostics-error"
              >
                {{ errText }}
              </div>
            }
          </div>

          <div class="space-y-3">
            <!-- Context Window Usage -->
            <div class="pt-3 border-t border-base-content/10 space-y-1.5">
              <div class="flex items-center justify-between text-xs">
                <span class="font-medium text-base-content/70">Context Window</span>
                <span
                  class="font-mono font-semibold text-base-content"
                  data-testid="ai-context-usage"
                >
                  {{ contextUsageLabel() }}
                </span>
              </div>
              <div
                class="w-full h-2 rounded-full bg-base-100 border border-border-control overflow-hidden"
                role="progressbar"
                aria-label="Context window token usage"
                [attr.aria-valuenow]="contextUsageValue()"
                aria-valuemin="0"
                [attr.aria-valuemax]="contextWindowValue()"
              >
                <div
                  class="h-full rounded-full bg-primary transition-all duration-200 forced-colors:bg-[Highlight]"
                  [style.width.%]="contextUsagePercent()"
                ></div>
              </div>
            </div>

            <!-- Read-Only WebMCP Bridge Capability Readout -->
            <div
              class="pt-3 border-t border-base-content/10 flex items-center justify-between gap-2 text-xs"
              data-testid="ai-webmcp-status"
            >
              <span class="font-medium text-base-content/70">WebMCP Bridge</span>
              <span class="font-mono text-base-content/80">
                {{ webMcpStatusLabel() }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </app-demo-card>
  `,
})
export class AiDiagnosticsWidgetComponent {
  protected readonly demo = AI_SNIPPETS.languageModelDiagnostics;

  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  private readonly builtInProvider = inject(AI_BUILT_IN_PROVIDER, { optional: true });
  private readonly playgroundState = inject(AiPlaygroundStateService, { optional: true });
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private lastAnnouncedProgressMilestone = 0;

  readonly model = injectLanguageModel({
    systemPrompt: 'Diagnostics handle for @angular-helpers/ai playground.',
  });
  readonly webMcp = injectWebMcpSupport();

  protected readonly builtInAvailability = signal<AiAvailability>('unavailable');
  protected readonly isPreparing = signal(false);
  protected readonly isPrepared = signal(false);
  protected readonly isPrepareDisabled = computed(
    () => this.isPreparing() || this.isPrepared() || this.model.providerKind() === 'none',
  );

  protected readonly modeBadgeLabel = computed(() => {
    switch (this.model.providerKind()) {
      case 'built-in':
        return 'BUILT-IN AI';
      case 'fallback':
        return 'SIMULATED MODE';
      default:
        return 'SSR SAFE';
    }
  });

  protected readonly promptApiStatusLabel = computed(() => {
    if (!isPlatformBrowser(this.platformId)) {
      return 'Unavailable (SSR)';
    }
    switch (this.builtInAvailability()) {
      case 'available':
        return 'Available on-device';
      case 'downloadable':
        return 'Downloadable (user gesture)';
      case 'downloading':
        return 'Downloading model…';
      default:
        return 'Unavailable in this browser';
    }
  });

  protected readonly activeProviderLabel = computed(() => {
    switch (this.model.providerKind()) {
      case 'built-in':
        return 'Built-in — Prompt API';
      case 'fallback':
        return 'Fallback — Simulated';
      default:
        return 'None (SSR)';
    }
  });

  protected readonly downloadProgressPercent = computed(() => {
    const progress = this.model.downloadProgress();
    if (progress === null) {
      return null;
    }
    return Math.max(0, Math.min(100, Math.round(progress)));
  });

  protected readonly prepareButtonLabel = computed(() => {
    if (this.isPreparing()) {
      return 'Preparing Model…';
    }
    if (this.isPrepared()) {
      return this.model.providerKind() === 'built-in'
        ? 'Model Ready (Built-in)'
        : 'Model Ready (Simulated)';
    }
    if (this.builtInAvailability() === 'downloadable') {
      return 'Download & Prepare Model';
    }
    return 'Prepare Model';
  });

  protected readonly contextUsageValue = computed(
    () => this.playgroundState?.contextUsage() ?? this.model.contextUsage() ?? 0,
  );
  protected readonly contextWindowValue = computed(
    () =>
      this.playgroundState?.contextWindow() ?? this.model.contextWindow() ?? DEFAULT_CONTEXT_WINDOW,
  );
  protected readonly contextUsagePercent = computed(() => {
    const max = this.contextWindowValue();
    if (max <= 0) {
      return 0;
    }
    return Math.max(0, Math.min(100, (this.contextUsageValue() / max) * 100));
  });
  protected readonly contextUsageLabel = computed(
    () => `${this.contextUsageValue()} / ${this.contextWindowValue()} tokens`,
  );

  protected readonly webMcpStatusLabel = computed(() => {
    const toolCount = this.webMcp.registeredTools().length;
    if (this.webMcp.isSupported()) {
      return `Supported (${toolCount} tools)`;
    }
    return toolCount > 0 ? `Standby (${toolCount} tools)` : 'Not detected';
  });

  protected readonly errorMessage = computed(() => {
    const err = this.model.error();
    if (!err) return null;
    return err instanceof Error ? err.message : String(err);
  });

  constructor() {
    effect(() => {
      const progress = this.downloadProgressPercent();
      if (!this.isPreparing() || progress === null) {
        return;
      }
      const milestone = Math.min(100, Math.floor(progress / 25) * 25);
      if (milestone > this.lastAnnouncedProgressMilestone) {
        this.lastAnnouncedProgressMilestone = milestone;
        this.liveAnnouncer.announce(`Model download ${milestone}%.`);
      }
    });

    // Passive capability probe only — NEVER creates a Prompt API session automatically.
    if (isPlatformBrowser(this.platformId) && this.builtInProvider) {
      let alive = true;
      this.destroyRef.onDestroy(() => {
        alive = false;
      });
      void this.builtInProvider
        .availability()
        .then((status) => {
          if (alive) {
            this.builtInAvailability.set(status);
          }
        })
        .catch(() => {
          if (alive) {
            this.builtInAvailability.set('unavailable');
          }
        });
    }
  }

  /**
   * Explicitly triggered by user click so Chrome's user-gesture requirement
   * for `'downloadable'` models is always satisfied.
   */
  async prepareModel(event?: Event): Promise<void> {
    if (this.isPrepareDisabled()) {
      event?.preventDefault();
      return;
    }
    this.lastAnnouncedProgressMilestone = 0;
    this.isPreparing.set(true);
    this.liveAnnouncer.announce('Preparing AI model.');
    try {
      await this.model.prepare();
      this.isPrepared.set(true);
      if (this.model.providerKind() === 'built-in') {
        this.builtInAvailability.set('available');
      }
      this.liveAnnouncer.announce(
        this.model.providerKind() === 'built-in'
          ? 'AI model ready (Built-in).'
          : 'AI model ready (Simulated).',
      );
    } catch {
      // Error state is already captured reactively in model.error() and announced via role="alert".
    } finally {
      this.isPreparing.set(false);
    }
  }
}
