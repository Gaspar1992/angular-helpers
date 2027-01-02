import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import {
  aiResource,
  type AiResourceHandle,
  type AiResourceStatus,
  type AiRoutingPolicy,
} from '@angular-helpers/ai';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { FocusHandoffDirective } from '../../../shared/directives/focus-handoff.directive';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { AI_SNIPPETS } from '../ai.snippets';

type PolicyOptionId = 'built-in-first' | 'ready-first' | 'fallback-first';

interface RoutingPolicyOption {
  readonly id: PolicyOptionId;
  readonly label: string;
  readonly description: string;
}

const ROUTING_POLICIES: readonly RoutingPolicyOption[] = [
  {
    id: 'built-in-first',
    label: 'built-in-first',
    description: 'Prefer native Chrome Built-in Prompt API before failing over to fallback.',
  },
  {
    id: 'ready-first',
    label: 'ready-first',
    description: 'Route immediately to any available provider without waiting for downloads.',
  },
  {
    id: 'fallback-first',
    label: 'fallback-first',
    description: 'Prefer the configured cloud/proxy/simulated fallback provider first.',
  },
];

const TOPIC_PRESETS = [
  'Angular signal inputs',
  'Zoneless vs Zone.js',
  'provideAi fallback routing',
] as const;

const TOPIC_DEBOUNCE_MS = 300;

const PROVIDER_DRIVERS = [
  {
    name: 'createOpenAiCompatibleProvider',
    transport: 'OpenAI / Azure / OpenRouter SSE',
  },
  {
    name: 'createGeminiProvider',
    transport: 'Google Gemini streamGenerateContent',
  },
  {
    name: 'createAnthropicProvider',
    transport: 'Anthropic Messages API SSE',
  },
  {
    name: 'createOllamaProvider',
    transport: 'Local Ollama NDJSON stream',
  },
  {
    name: 'createHttpProxyProvider',
    transport: 'Custom BFF / server proxy endpoint',
  },
] as const;

@Component({
  selector: 'app-ai-resources-routing-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, FocusHandoffDirective],
  host: { class: 'block' },
  template: `
    <div
      class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
      data-testid="ai-resources-workspace"
    >
      <!-- Left Primary Card: Reactive aiResource -->
      <div class="lg:col-span-7 min-w-0 flex flex-col">
        <app-demo-card class="h-full" [demo]="demo">
          <ng-container demo-badges>
            <span class="badge badge-sm badge-accent font-mono">AIRESOURCE</span>
          </ng-container>

          <div class="flex-1 flex flex-col gap-4" data-testid="ai-resources-routing-widget">
            <!-- Status Bar -->
            <div
              class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-base-content/10 bg-base-200/50 px-3.5 py-2 text-xs"
            >
              <div class="flex items-center gap-2">
                <span
                  class="w-2 h-2 rounded-full"
                  [class.bg-success]="activeResource().status() === 'resolved'"
                  [class.bg-warning]="activeResource().isLoading()"
                  [class.bg-base-content/40]="activeResource().status() === 'idle'"
                  [class.bg-error]="activeResource().status() === 'error'"
                  aria-hidden="true"
                ></span>
                <span
                  class="font-mono font-semibold text-base-content"
                  data-testid="ai-resource-status"
                >
                  status: {{ activeResource().status() }}
                </span>
              </div>
              <div class="flex items-center gap-2">
                <span
                  class="badge badge-xs badge-outline font-mono"
                  data-testid="ai-resource-policy-badge"
                >
                  policy: {{ selectedPolicy() }}
                </span>
                <span
                  class="badge badge-xs badge-primary font-mono"
                  data-testid="ai-resource-provider"
                >
                  {{ activeResource().providerKind() }}
                </span>
              </div>
            </div>

            <!-- Reactive Parameter Input -->
            <div class="space-y-2">
              <label
                for="ai-resource-topic-input"
                class="block text-xs font-semibold text-base-content/75"
              >
                Reactive signal parameter (updates cancel &amp; rerun aiResource automatically)
              </label>
              <div class="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <input
                  id="ai-resource-topic-input"
                  type="text"
                  class="input input-bordered input-sm flex-1 min-w-[200px] bg-base-100 text-sm"
                  placeholder="Enter a topic to reactively stream..."
                  [value]="topicInput()"
                  (input)="onTopicInput($event)"
                  data-testid="ai-resource-topic-input"
                />
                <button
                  type="button"
                  class="btn btn-primary btn-sm font-semibold"
                  [attr.aria-disabled]="!canReload() ? 'true' : null"
                  (click)="reload($event)"
                  data-testid="ai-resource-reload-btn"
                >
                  Reload
                </button>
                <button
                  type="button"
                  class="btn btn-outline btn-sm font-semibold"
                  [attr.aria-disabled]="isStopDisabled() ? 'true' : null"
                  (click)="stop($event)"
                  data-testid="ai-resource-stop-btn"
                >
                  Stop
                </button>
                <button
                  type="button"
                  class="btn btn-outline btn-error btn-sm font-semibold"
                  [attr.aria-disabled]="!canClear() ? 'true' : null"
                  (click)="clear($event)"
                  data-testid="ai-resource-clear-btn"
                >
                  Clear
                </button>
              </div>

              <div class="flex flex-wrap items-center gap-1.5 pt-1">
                <span class="text-xs font-semibold text-base-content/65">Presets:</span>
                @for (preset of topicPresets; track preset) {
                  <button
                    type="button"
                    class="rounded-full border border-border-control bg-base-200/70 px-2.5 py-0.5 text-xs text-base-content hover:border-primary hover:text-primary transition-colors cursor-pointer"
                    (click)="selectTopic(preset)"
                  >
                    {{ preset }}
                  </button>
                }
              </div>
            </div>

            @if (errorMessage(); as errText) {
              <div
                role="alert"
                class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-error/30 bg-error/10 px-3.5 py-2.5 text-xs font-medium text-error"
                data-testid="ai-resource-error"
              >
                <span class="min-w-0 break-words">{{ errText }}</span>
                <button
                  type="button"
                  class="btn btn-xs btn-outline btn-error shrink-0"
                  [attr.aria-disabled]="!canReload() ? 'true' : null"
                  [appFocusHandoff]="retryFocusTargets"
                  (click)="reload($event)"
                  data-testid="ai-resource-retry-btn"
                >
                  Retry
                </button>
              </div>
            }

            <!-- Live Resource Output -->
            <div
              class="flex-1 min-h-[160px] rounded-xl border border-base-content/10 bg-base-100/70 p-4"
              data-testid="ai-resource-output"
            >
              @if (displayText(); as text) {
                <pre
                  class="m-0 whitespace-pre-wrap font-sans text-sm text-base-content leading-relaxed"
                  >{{ text }}</pre>
              } @else if (activeResource().isLoading()) {
                <div
                  class="flex items-center gap-2 text-xs text-base-content/70"
                  data-testid="ai-resource-loading"
                >
                  <span
                    class="loading loading-spinner loading-xs text-primary"
                    aria-hidden="true"
                  ></span>
                  <span>Streaming response...</span>
                </div>
              } @else if (errorMessage()) {
                <p class="m-0 text-xs text-base-content/60">
                  No output was produced. Use Retry or Reload to try again.
                </p>
              } @else {
                <p class="m-0 text-xs text-base-content/60">
                  Enter a topic or click Reload to run aiResource() with the selected routing
                  policy.
                </p>
              }
            </div>
          </div>
        </app-demo-card>
      </div>

      <!-- Right Companion Card: Routing Policy & @angular-helpers/ai/providers -->
      <aside class="lg:col-span-5 min-w-0 flex flex-col" aria-label="Provider Routing Policy">
        <div
          class="demo-viewer-card flex-1 flex flex-col justify-between gap-5 rounded-3xl border border-base-content/10 bg-base-200/50 p-5 sm:p-6"
          data-testid="ai-routing-policy-panel"
        >
          <div class="space-y-4">
            <div
              class="flex items-center justify-between gap-2 pb-3 border-b border-base-content/10"
            >
              <h3 class="text-base font-bold text-base-content m-0">Routing Policy</h3>
              <span class="badge badge-xs badge-outline font-mono"
                >@angular-helpers/ai/providers</span
              >
            </div>

            <div class="space-y-2" role="radiogroup" aria-label="Select AI routing policy">
              @for (policy of policies; track policy.id) {
                <label
                  class="flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition-colors"
                  [class.border-primary]="selectedPolicy() === policy.id"
                  [class.bg-primary/10]="selectedPolicy() === policy.id"
                  [class.border-base-content/10]="selectedPolicy() !== policy.id"
                  [class.bg-base-100/70]="selectedPolicy() !== policy.id"
                >
                  <input
                    type="radio"
                    name="ai-routing-policy"
                    class="appearance-none shrink-0 mt-0.5 h-4 w-4 rounded-full border-2 border-border-control bg-base-100 grid place-content-center transition-colors cursor-pointer hover:border-primary checked:border-primary before:content-[''] before:h-2 before:w-2 before:rounded-full before:bg-primary before:scale-0 before:transition-transform checked:before:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary forced-colors:checked:border-[Highlight] forced-colors:before:bg-[Highlight]"
                    [value]="policy.id"
                    [checked]="selectedPolicy() === policy.id"
                    [attr.data-testid]="'ai-routing-policy-' + policy.id"
                    (change)="selectPolicy(policy.id)"
                  />
                  <div class="space-y-0.5">
                    <span class="block font-mono text-xs font-semibold text-base-content">
                      {{ policy.label }}
                    </span>
                    <span class="block text-xs text-base-content/70 leading-relaxed">
                      {{ policy.description }}
                    </span>
                  </div>
                </label>
              }
            </div>
          </div>

          <div class="space-y-2.5 pt-4 border-t border-base-content/10">
            <div class="text-xs font-semibold text-base-content/75">
              Zero-dependency provider drivers (offline-safe in this demo)
            </div>
            <ul class="list-none p-0 m-0 space-y-2" data-testid="ai-provider-drivers-list">
              @for (driver of providerDrivers; track driver.name) {
                <li
                  class="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-1 sm:gap-x-2 sm:gap-y-1 rounded-lg border border-base-content/10 bg-base-100/70 px-3 py-2 text-xs"
                >
                  <code class="font-mono text-primary min-w-0 break-words">{{ driver.name }}</code>
                  <span class="text-base-content/65 min-w-0 break-words">{{
                    driver.transport
                  }}</span>
                </li>
              }
            </ul>
          </div>
        </div>
      </aside>
    </div>
  `,
})
export class AiResourcesRoutingWidgetComponent {
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly demo = AI_SNIPPETS.resourcesRouting;
  protected readonly policies = ROUTING_POLICIES;
  protected readonly topicPresets = TOPIC_PRESETS;
  protected readonly providerDrivers = PROVIDER_DRIVERS;
  protected readonly retryFocusTargets: readonly string[] = [
    '[data-testid="ai-resource-reload-btn"]',
    '#ai-resource-topic-input',
  ];

  protected readonly topicInput = signal<string>(TOPIC_PRESETS[0]);
  protected readonly topic = signal<string>(TOPIC_PRESETS[0]);
  protected readonly selectedPolicy = signal<PolicyOptionId>('built-in-first');

  private topicDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly builtInFirstResource = aiResource({
    request: () => this.buildRequestForPolicy('built-in-first'),
    routingPolicy: 'built-in-first',
  });

  private readonly readyFirstResource = aiResource({
    request: () => this.buildRequestForPolicy('ready-first'),
    routingPolicy: 'ready-first',
  });

  private readonly fallbackFirstResource = aiResource({
    request: () => this.buildRequestForPolicy('fallback-first'),
    routingPolicy: 'fallback-first',
  });

  protected readonly activeResource = computed(() => {
    switch (this.selectedPolicy()) {
      case 'ready-first':
        return this.readyFirstResource;
      case 'fallback-first':
        return this.fallbackFirstResource;
      default:
        return this.builtInFirstResource;
    }
  });

  protected readonly displayText = computed(() => {
    const res = this.activeResource();
    return res.value() ?? res.partialValue() ?? '';
  });

  protected readonly errorMessage = computed(() => {
    const err = this.activeResource().error();
    if (err === null || err === undefined) {
      return null;
    }
    const message = err instanceof Error ? err.message : String(err);
    return message || 'Unknown error';
  });

  protected readonly canReload = computed(
    () => !this.activeResource().isLoading() && this.topicInput().trim().length > 0,
  );

  protected readonly canClear = computed(() => {
    const res = this.activeResource();
    if (res.isLoading()) {
      return false;
    }
    return (
      this.topicInput().length > 0 ||
      this.topic().length > 0 ||
      this.displayText().length > 0 ||
      this.errorMessage() !== null ||
      res.status() !== 'idle'
    );
  });

  private statusEffectInitialized = false;
  private lastTrackedResource: AiResourceHandle<string> | null = null;
  private lastAnnouncedStatus: AiResourceStatus | null = null;
  private lastAnnouncedError: unknown = null;
  private suppressNextStatus: AiResourceStatus | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.clearDebounceTimer();
    });

    effect(() => {
      const resource = this.activeResource();
      const status = resource.status();
      const err = resource.error();

      if (!this.statusEffectInitialized) {
        this.statusEffectInitialized = true;
        this.lastTrackedResource = resource;
        this.lastAnnouncedStatus = status;
        this.lastAnnouncedError = err;
        return;
      }

      if (resource !== this.lastTrackedResource) {
        this.lastTrackedResource = resource;
        this.lastAnnouncedStatus = status;
        this.lastAnnouncedError = err;
        this.suppressNextStatus = null;
        return;
      }

      if (err === null) {
        this.lastAnnouncedError = null;
      }

      if (status === 'error' || err !== null) {
        if (err !== this.lastAnnouncedError || this.lastAnnouncedStatus !== 'error') {
          this.lastAnnouncedError = err;
          this.lastAnnouncedStatus = 'error';
          this.suppressNextStatus = null;
          const message = err instanceof Error ? err.message : String(err ?? 'Unknown error');
          this.liveAnnouncer.announce(`AI resource error: ${message}`, 'assertive');
        }
        return;
      }

      if (status === 'streaming' || status === this.lastAnnouncedStatus) {
        return;
      }

      this.lastAnnouncedStatus = status;

      if (this.suppressNextStatus === status) {
        this.suppressNextStatus = null;
        return;
      }
      this.suppressNextStatus = null;

      if (status === 'loading') {
        this.liveAnnouncer.announce('AI resource loading.');
      } else if (status === 'resolved') {
        this.liveAnnouncer.announce('AI resource resolved.');
      } else if (status === 'idle') {
        this.liveAnnouncer.announce('AI resource is idle.');
      }
    });
  }

  private buildRequestForPolicy(policy: AiRoutingPolicy): string | undefined {
    if (this.selectedPolicy() !== policy) {
      return undefined;
    }
    const value = this.topic().trim();
    return value ? `Explain ${value} in 2 bullets` : undefined;
  }

  private clearDebounceTimer(): void {
    if (this.topicDebounceTimer !== null) {
      clearTimeout(this.topicDebounceTimer);
      this.topicDebounceTimer = null;
    }
  }

  protected onTopicInput(event: Event): void {
    const target = event.target as HTMLInputElement | null;
    if (!target) {
      return;
    }
    const nextValue = target.value;
    this.topicInput.set(nextValue);
    this.clearDebounceTimer();
    this.topicDebounceTimer = setTimeout(() => {
      this.topicDebounceTimer = null;
      this.topic.set(nextValue);
    }, TOPIC_DEBOUNCE_MS);
  }

  protected selectTopic(value: string): void {
    this.clearDebounceTimer();
    const changed = this.topic() !== value;
    this.topicInput.set(value);
    this.topic.set(value);
    if (changed && value.trim().length > 0) {
      this.suppressNextStatus = 'loading';
    }
    this.liveAnnouncer.announce(`Topic set to ${value}.`);
  }

  protected selectPolicy(policy: PolicyOptionId): void {
    this.selectedPolicy.set(policy);
    this.liveAnnouncer.announce(`Routing policy switched to ${policy}.`);
  }

  protected readonly isStopDisabled = computed(() => !this.activeResource().isLoading());

  protected async reload(event?: Event): Promise<void> {
    if (!this.canReload()) {
      event?.preventDefault();
      return;
    }
    this.clearDebounceTimer();
    const nextTopic = this.topicInput();
    if (this.topic() !== nextTopic) {
      this.topic.set(nextTopic);
    }
    if (nextTopic.trim().length > 0) {
      this.suppressNextStatus = 'loading';
    }
    this.liveAnnouncer.announce('Reloading AI resource.');
    try {
      await this.activeResource().reload();
    } catch {
      // Captured reactively in activeResource().error()
    }
  }

  protected stop(event?: Event): void {
    if (this.isStopDisabled()) {
      event?.preventDefault();
      return;
    }
    const res = this.activeResource();
    const prevStatus = res.status();
    res.stop();
    const nextStatus = res.status();
    if (nextStatus !== prevStatus) {
      this.suppressNextStatus = nextStatus;
    }
    this.liveAnnouncer.announce('AI resource stopped.');
  }

  protected clear(event?: Event): void {
    if (!this.canClear()) {
      event?.preventDefault();
      return;
    }
    this.clearDebounceTimer();
    const res = this.activeResource();
    const prevStatus = res.status();
    this.topicInput.set('');
    this.topic.set('');
    res.clear();
    if (prevStatus !== 'idle') {
      this.suppressNextStatus = 'idle';
    }
    this.liveAnnouncer.announce('AI resource cleared.');
  }
}
