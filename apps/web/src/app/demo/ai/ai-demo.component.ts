import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { DemoDeepLinkService } from '../shared/demo-deep-link.service';
import { DemoTabStripComponent, type DemoTabItem } from '../shared/demo-tab-strip.component';
import { WidgetErrorFallbackComponent } from '../../shared/components/widget-error-fallback/widget-error-fallback.component';
import { AiStreamingChatWidgetComponent } from './widgets/ai-streaming-chat-widget.component';
import { AiStructuredJsonWidgetComponent } from './widgets/ai-structured-json-widget.component';
import { AiDiagnosticsWidgetComponent } from './widgets/ai-diagnostics-widget.component';
import { AiAgentWidgetComponent } from './widgets/ai-agent-widget.component';
import { AiTasksSuiteWidgetComponent } from './widgets/ai-tasks-suite-widget.component';
import { AiResourcesRoutingWidgetComponent } from './widgets/ai-resources-routing-widget.component';
import { AiFormsWidgetComponent } from './widgets/ai-forms-widget.component';
import { AiPersistenceChatWidgetComponent } from './widgets/ai-persistence-chat-widget.component';
import { AiTelemetryWidgetComponent } from './widgets/ai-telemetry-widget.component';
import { AiRagWidgetComponent } from './widgets/ai-rag-widget.component';
import { AiPlaygroundStateService } from './ai-playground-state.service';

export type AiDemoTab =
  | 'chat'
  | 'agent'
  | 'tasks'
  | 'resources'
  | 'forms'
  | 'persistence'
  | 'telemetry'
  | 'rag';

const AI_DEMO_TABS: readonly DemoTabItem<AiDemoTab>[] = [
  { id: 'chat', icon: '💬', label: 'Chat & Structured' },
  { id: 'agent', icon: '🤖', label: 'Agent & Tools' },
  { id: 'tasks', icon: '🧰', label: 'Tasks Suite' },
  { id: 'resources', icon: '🔀', label: 'Resources & Routing' },
  { id: 'forms', icon: '📝', label: 'Forms & Validation' },
  { id: 'persistence', icon: '💾', label: 'Persistence & Edit' },
  { id: 'telemetry', icon: '📡', label: 'Telemetry & Middleware' },
  { id: 'rag', icon: '🔎', label: 'RAG & SSR' },
];

const VALID_AI_TABS: readonly AiDemoTab[] = [
  'chat',
  'agent',
  'tasks',
  'resources',
  'forms',
  'persistence',
  'telemetry',
  'rag',
];

@Component({
  selector: 'app-ai-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [AiPlaygroundStateService],
  imports: [
    DemoHeroComponent,
    DemoTabStripComponent,
    WidgetErrorFallbackComponent,
    AiStreamingChatWidgetComponent,
    AiStructuredJsonWidgetComponent,
    AiDiagnosticsWidgetComponent,
    AiAgentWidgetComponent,
    AiTasksSuiteWidgetComponent,
    AiResourcesRoutingWidgetComponent,
    AiFormsWidgetComponent,
    AiPersistenceChatWidgetComponent,
    AiTelemetryWidgetComponent,
    AiRagWidgetComponent,
  ],
  template: `
    <div class="demo-page space-y-5">
      <app-demo-hero
        icon="✦"
        eyebrow="@angular-helpers/ai"
        title="On-Device AI & Streaming Signals"
        subtitle="Reactive Angular signals for local WebGPU inference, structured outputs, tool-calling agents, built-in tasks, and provider routing."
        [tags]="[
          { label: 'injectChat', tone: 'primary' },
          { label: 'injectAiAgent', tone: 'secondary' },
          { label: '@angular-helpers/ai/tasks', tone: 'success' },
          { label: 'aiResource & Routing', tone: 'accent' },
        ]"
      />

      <app-demo-tab-strip
        [tabs]="tabs"
        [activeTab]="activeTab()"
        ariaLabel="AI playground capability suites"
        tabIdPrefix="ai-tab-"
        panelIdPrefix="ai-panel-"
        [compact]="true"
        [scrollable]="true"
        (tabChange)="setTab($event)"
        data-testid="ai-demo-tab-strip"
      />

      @if (mountedTabs().has('chat')) {
        <section
          id="ai-panel-chat"
          role="tabpanel"
          aria-labelledby="ai-tab-chat"
          [hidden]="activeTab() !== 'chat'"
          class="space-y-6"
          data-testid="ai-tab-panel-chat"
        >
          <div class="min-w-0">
            @boundary {
              <app-ai-streaming-chat-widget />
            } @error (let err) {
              <app-widget-error-fallback
                [error]="err"
                widgetName="Streaming Chat"
                [compact]="true"
                (retry)="$reset()"
              />
            }
          </div>

          <div
            class="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch"
            data-testid="ai-demo-secondary-grid"
          >
            <div class="min-w-0 h-full">
              @boundary {
                <app-ai-structured-json-widget />
              } @error (let err) {
                <app-widget-error-fallback
                  [error]="err"
                  widgetName="Structured JSON Output"
                  [compact]="true"
                  (retry)="$reset()"
                />
              }
            </div>

            <aside class="min-w-0 h-full" aria-label="Prompt API Diagnostics">
              @boundary {
                <app-ai-diagnostics-widget />
              } @error (let err) {
                <app-widget-error-fallback
                  [error]="err"
                  widgetName="Prompt API Diagnostics"
                  [compact]="true"
                  (retry)="$reset()"
                />
              }
            </aside>
          </div>
        </section>
      }

      @if (mountedTabs().has('agent')) {
        <section
          id="ai-panel-agent"
          role="tabpanel"
          aria-labelledby="ai-tab-agent"
          [hidden]="activeTab() !== 'agent'"
          class="min-w-0"
          data-testid="ai-tab-panel-agent"
        >
          @for (attempt of [tabRetryAttempt('agent')]; track attempt) {
            @defer (when activeTab() === 'agent') {
              @boundary {
                <app-ai-agent-widget />
              } @error (let err) {
                <app-widget-error-fallback
                  [error]="err"
                  widgetName="Agent & Tool Loop"
                  [compact]="true"
                  (retry)="$reset()"
                />
              }
            } @loading {
              <div
                class="flex items-center justify-center py-16 text-sm text-base-content/60 animate-pulse"
                role="status"
                aria-live="polite"
              >
                Loading Agent &amp; Tools playground…
              </div>
            } @placeholder {
              <div
                class="flex items-center justify-center py-16 text-sm text-base-content/60"
                role="status"
                aria-live="polite"
              >
                Loading Agent &amp; Tools playground…
              </div>
            } @error {
              <app-widget-error-fallback
                preset="chunk-load"
                widgetName="Agent & Tools"
                [compact]="true"
                (retry)="retryTab('agent')"
              />
            }
          }
        </section>
      }

      @if (mountedTabs().has('tasks')) {
        <section
          id="ai-panel-tasks"
          role="tabpanel"
          aria-labelledby="ai-tab-tasks"
          [hidden]="activeTab() !== 'tasks'"
          class="min-w-0"
          data-testid="ai-tab-panel-tasks"
        >
          @for (attempt of [tabRetryAttempt('tasks')]; track attempt) {
            @defer (when activeTab() === 'tasks') {
              @boundary {
                <app-ai-tasks-suite-widget />
              } @error (let err) {
                <app-widget-error-fallback
                  [error]="err"
                  widgetName="Built-in AI Tasks Suite"
                  [compact]="true"
                  (retry)="$reset()"
                />
              }
            } @loading {
              <div
                class="flex items-center justify-center py-16 text-sm text-base-content/60 animate-pulse"
                role="status"
                aria-live="polite"
              >
                Loading Tasks Suite playground…
              </div>
            } @placeholder {
              <div
                class="flex items-center justify-center py-16 text-sm text-base-content/60"
                role="status"
                aria-live="polite"
              >
                Loading Tasks Suite playground…
              </div>
            } @error {
              <app-widget-error-fallback
                preset="chunk-load"
                widgetName="Tasks Suite"
                [compact]="true"
                (retry)="retryTab('tasks')"
              />
            }
          }
        </section>
      }

      @if (mountedTabs().has('resources')) {
        <section
          id="ai-panel-resources"
          role="tabpanel"
          aria-labelledby="ai-tab-resources"
          [hidden]="activeTab() !== 'resources'"
          class="min-w-0"
          data-testid="ai-tab-panel-resources"
        >
          @for (attempt of [tabRetryAttempt('resources')]; track attempt) {
            @defer (when activeTab() === 'resources') {
              @boundary {
                <app-ai-resources-routing-widget />
              } @error (let err) {
                <app-widget-error-fallback
                  [error]="err"
                  widgetName="Reactive aiResource & Provider Routing"
                  [compact]="true"
                  (retry)="$reset()"
                />
              }
            } @loading {
              <div
                class="flex items-center justify-center py-16 text-sm text-base-content/60 animate-pulse"
                role="status"
                aria-live="polite"
              >
                Loading Resources &amp; Routing playground…
              </div>
            } @placeholder {
              <div
                class="flex items-center justify-center py-16 text-sm text-base-content/60"
                role="status"
                aria-live="polite"
              >
                Loading Resources &amp; Routing playground…
              </div>
            } @error {
              <app-widget-error-fallback
                preset="chunk-load"
                widgetName="Resources & Routing"
                [compact]="true"
                (retry)="retryTab('resources')"
              />
            }
          }
        </section>
      }

      @if (mountedTabs().has('forms')) {
        <section
          id="ai-panel-forms"
          role="tabpanel"
          aria-labelledby="ai-tab-forms"
          [hidden]="activeTab() !== 'forms'"
          class="min-w-0"
          data-testid="ai-tab-panel-forms"
        >
          @for (attempt of [tabRetryAttempt('forms')]; track attempt) {
            @defer (on immediate) {
              @boundary {
                <app-ai-forms-widget />
              } @error (let err) {
                <app-widget-error-fallback
                  [error]="err"
                  widgetName="AI Forms Primitives"
                  [compact]="true"
                  (retry)="$reset()"
                />
              }
            } @placeholder {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-8 text-center text-xs text-base-content/70"
                role="status"
                aria-live="polite"
              >
                Preparing AI Forms playground…
              </div>
            } @loading (minimum 100ms) {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-8 text-center text-xs text-base-content/70"
                role="status"
                aria-live="polite"
              >
                Loading AI Forms primitives…
              </div>
            } @error {
              <app-widget-error-fallback
                preset="chunk-load"
                widgetName="AI Forms"
                [compact]="true"
                (retry)="retryTab('forms')"
              />
            }
          }
        </section>
      }

      @if (mountedTabs().has('persistence')) {
        <section
          id="ai-panel-persistence"
          role="tabpanel"
          aria-labelledby="ai-tab-persistence"
          [hidden]="activeTab() !== 'persistence'"
          class="min-w-0"
          data-testid="ai-tab-panel-persistence"
        >
          @for (attempt of [tabRetryAttempt('persistence')]; track attempt) {
            @defer (on immediate) {
              @boundary {
                <app-ai-persistence-chat-widget />
              } @error (let err) {
                <app-widget-error-fallback
                  [error]="err"
                  widgetName="Chat Persistence & Message Editing"
                  [compact]="true"
                  (retry)="$reset()"
                />
              }
            } @placeholder {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-8 text-center text-xs text-base-content/70"
                role="status"
                aria-live="polite"
              >
                Preparing Chat Persistence playground…
              </div>
            } @loading (minimum 100ms) {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-8 text-center text-xs text-base-content/70"
                role="status"
                aria-live="polite"
              >
                Loading Chat Persistence widget…
              </div>
            } @error {
              <app-widget-error-fallback
                preset="chunk-load"
                widgetName="Chat Persistence"
                [compact]="true"
                (retry)="retryTab('persistence')"
              />
            }
          }
        </section>
      }

      @if (mountedTabs().has('telemetry')) {
        <section
          id="ai-panel-telemetry"
          role="tabpanel"
          aria-labelledby="ai-tab-telemetry"
          [hidden]="activeTab() !== 'telemetry'"
          class="min-w-0"
          data-testid="ai-tab-panel-telemetry"
        >
          @for (attempt of [tabRetryAttempt('telemetry')]; track attempt) {
            @defer (on immediate) {
              @boundary {
                <app-ai-telemetry-widget />
              } @error (let err) {
                <app-widget-error-fallback
                  [error]="err"
                  widgetName="Telemetry & Middleware Inspector"
                  [compact]="true"
                  (retry)="$reset()"
                />
              }
            } @placeholder {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-8 text-center text-xs text-base-content/70"
                role="status"
                aria-live="polite"
              >
                Preparing Telemetry &amp; Middleware Inspector…
              </div>
            } @loading (minimum 100ms) {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-8 text-center text-xs text-base-content/70"
                role="status"
                aria-live="polite"
              >
                Loading Telemetry Inspector…
              </div>
            } @error {
              <app-widget-error-fallback
                preset="chunk-load"
                widgetName="Telemetry & Middleware"
                [compact]="true"
                (retry)="retryTab('telemetry')"
              />
            }
          }
        </section>
      }

      @if (mountedTabs().has('rag')) {
        <section
          id="ai-panel-rag"
          role="tabpanel"
          aria-labelledby="ai-tab-rag"
          [hidden]="activeTab() !== 'rag'"
          class="min-w-0"
          data-testid="ai-tab-panel-rag"
        >
          @for (attempt of [tabRetryAttempt('rag')]; track attempt) {
            @defer (when activeTab() === 'rag') {
              @boundary {
                <app-ai-rag-widget />
              } @error (let err) {
                <app-widget-error-fallback
                  [error]="err"
                  widgetName="RAG Retrieval & SSR Diagnostics"
                  [compact]="true"
                  (retry)="$reset()"
                />
              }
            } @loading {
              <div
                class="flex items-center justify-center py-16 text-sm text-base-content/60 animate-pulse"
                role="status"
                aria-live="polite"
              >
                Loading RAG &amp; SSR playground…
              </div>
            } @placeholder {
              <div
                class="flex items-center justify-center py-16 text-sm text-base-content/60"
                role="status"
                aria-live="polite"
              >
                Loading RAG &amp; SSR playground…
              </div>
            } @error {
              <app-widget-error-fallback
                preset="chunk-load"
                widgetName="RAG & SSR"
                [compact]="true"
                (retry)="retryTab('rag')"
              />
            }
          }
        </section>
      }
    </div>
  `,
})
export class AiDemoComponent {
  private readonly deepLink = inject(DemoDeepLinkService);

  protected readonly tabs = AI_DEMO_TABS;
  protected readonly activeTab = signal<AiDemoTab>('chat');
  protected readonly mountedTabs = signal<ReadonlySet<AiDemoTab>>(new Set<AiDemoTab>(['chat']));
  private readonly tabRetryAttempts = signal<Partial<Record<AiDemoTab, number>>>({});

  constructor() {
    this.deepLink.connect({
      section: 'ai',
      validTabs: VALID_AI_TABS,
      onTabSelect: (tab) => {
        if (VALID_AI_TABS.includes(tab as AiDemoTab)) {
          this.activateTab(tab as AiDemoTab);
        }
      },
    });
  }

  protected setTab(tab: AiDemoTab): void {
    this.activateTab(tab);
  }

  protected tabRetryAttempt(tab: AiDemoTab): number {
    return this.tabRetryAttempts()[tab] ?? 0;
  }

  protected retryTab(tab: AiDemoTab): void {
    this.tabRetryAttempts.update((attempts) => ({
      ...attempts,
      [tab]: (attempts[tab] ?? 0) + 1,
    }));
  }

  private activateTab(tab: AiDemoTab): void {
    this.activeTab.set(tab);
    if (!this.mountedTabs().has(tab)) {
      this.mountedTabs.update((tabs) => {
        const next = new Set(tabs);
        next.add(tab);
        return next;
      });
    }
  }
}
