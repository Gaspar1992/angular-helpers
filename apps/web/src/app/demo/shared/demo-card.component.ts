import {
  ChangeDetectionStrategy,
  Component,
  InjectionToken,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { resolveReleaseChannel, type ReleaseChannel } from '../../core/config/release-channel';
import { CodeBlockComponent } from '../../docs/shared/code-block/code-block.component';
import { WidgetErrorFallbackComponent } from '../../shared/components/widget-error-fallback/widget-error-fallback.component';
import { RovingFocusDirective } from '../../shared/directives/roving-focus.directive';
import { DemoDeepLinkService } from './demo-deep-link.service';
import { StackBlitzService, type DemoProviderConfig } from './stackblitz.service';

export type { ReleaseChannel };

export type DemoCardTab = 'preview' | 'ts' | 'html';

export interface DemoCardConfig {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly icon?: string;
  readonly docsRoute?: string;
  readonly sourcePath: string;
  readonly packageName: string;
  readonly releaseChannel?: ReleaseChannel;
  readonly extraDependencies?: Readonly<Record<string, string>>;
  readonly providers?: readonly DemoProviderConfig[];
  readonly extraFiles?: Readonly<Record<string, string>>;
  readonly tsCode: string;
  readonly htmlCode: string;
}

export const DEMO_CARD_HIDE_DOCS_LINK = new InjectionToken<boolean>('DEMO_CARD_HIDE_DOCS_LINK');

const GITHUB_REPO_BASE = 'https://github.com/Gaspar1992/angular-helpers';

let nextCardInstanceId = 0;

@Component({
  selector: 'app-demo-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CodeBlockComponent, WidgetErrorFallbackComponent, RovingFocusDirective],
  template: `
    <article
      [class]="'demo-viewer-card flex flex-col ' + cardClass()"
      [class.demo-viewer-card--focused]="isFocused()"
      [attr.data-demo-focused]="isFocused() ? 'true' : null"
      [id]="demo().id || null"
      [attr.aria-labelledby]="headingId"
    >
      <!-- Card Title Row -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2.5 min-w-0">
          <h2
            [id]="headingId"
            class="text-base sm:text-lg font-bold tracking-tight text-base-content m-0 flex items-center gap-2.5"
          >
            @if (demo().icon; as icon) {
              <span class="text-xl leading-none" aria-hidden="true">{{ icon }}</span>
            }
            <span>{{ demo().title }}</span>
          </h2>
          @if (isFocused()) {
            <span
              class="inline-flex items-center gap-1.5 rounded-full bg-primary/15 border border-primary/40 pl-2.5 pr-1 py-0.5 font-mono text-xs font-medium text-primary"
              data-testid="demo-focused-badge"
            >
              <span>Focused from docs</span>
              <button
                type="button"
                class="inline-flex items-center justify-center rounded-full min-h-6 min-w-6 text-primary hover:bg-primary/20 focus-visible:outline-2 focus-visible:outline-primary transition-colors cursor-pointer border-0 bg-transparent"
                aria-label="Dismiss focus highlight"
                data-testid="demo-focused-dismiss"
                (click)="dismissFocus()"
              >
                <svg
                  class="h-3 w-3"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.5"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path d="M18 6L6 18M6 6l12 12" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </button>
            </span>
          }
        </div>
        <div class="flex items-center gap-2 flex-wrap">
          @if (isFocused() && backToDocsRoute(); as returnDocsRoute) {
            <a
              [routerLink]="returnDocsRoute"
              class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-primary hover:text-base-content hover:bg-primary/10 no-underline transition-colors shrink-0"
              data-testid="demo-back-to-docs"
            >
              <svg
                class="h-3.5 w-3.5 shrink-0"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  d="M19 12H5m0 0l6 6m-6-6l6-6"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <span>Back to Docs</span>
            </a>
          }
          <ng-content select="[demo-badges]" />
        </div>
      </div>

      @if (demo().description; as desc) {
        <p class="mt-2 mb-0 text-xs sm:text-sm text-base-content/70 leading-relaxed">
          {{ desc }}
        </p>
      }

      <!-- Card Action Bar (Segmented Tabs + Utility Actions) -->
      <div
        class="mt-3 mb-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-base-content/10 pb-2.5"
      >
        <!-- Left: Segmented Pill Tab Control -->
        <div
          class="inline-flex shrink-0 items-center rounded-lg border border-base-content/10 bg-base-100/70 p-0.5"
          role="tablist"
          [attr.aria-label]="demo().title + ' view modes'"
          appRovingFocus="horizontal"
          (activeIndexChange)="selectTabByIndex($event)"
        >
          @for (tab of tabs; track tab.id) {
            <button
              type="button"
              role="tab"
              [id]="tabId(tab.id)"
              [attr.aria-selected]="activeTab() === tab.id"
              [attr.tabindex]="activeTab() === tab.id ? 0 : -1"
              [attr.aria-controls]="activeTab() === tab.id ? panelId(tab.id) : null"
              class="rounded-md px-2 py-1 text-xs font-semibold transition-colors cursor-pointer border-0 whitespace-nowrap"
              [class.bg-primary]="activeTab() === tab.id"
              [class.text-primary-content]="activeTab() === tab.id"
              [class.shadow-sm]="activeTab() === tab.id"
              [class.bg-transparent]="activeTab() !== tab.id"
              [class.text-base-content/75]="activeTab() !== tab.id"
              [class.hover:text-base-content]="activeTab() !== tab.id"
              (click)="setTab(tab.id)"
            >
              {{ tab.label }}
            </button>
          }
        </div>

        <!-- Right: Compact Contextual Actions + StackBlitz -->
        <div class="flex flex-wrap items-center gap-1 text-xs font-medium text-base-content/75">
          @if (shouldShowDocsLink()) {
            <a
              [routerLink]="demo().docsRoute"
              class="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-base-content/75 hover:text-base-content hover:bg-base-content/5 no-underline transition-colors whitespace-nowrap"
              [attr.aria-label]="'Docs for ' + demo().title"
            >
              <svg
                class="h-3.5 w-3.5 shrink-0"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <span>Docs</span>
            </a>
          }
          <a
            [href]="sourceUrl()"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-base-content/75 hover:text-base-content hover:bg-base-content/5 no-underline transition-colors whitespace-nowrap"
            [attr.aria-label]="'Source for ' + demo().title + ' on GitHub'"
          >
            <svg
              class="h-3.5 w-3.5 shrink-0"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span>Source</span>
          </a>
          <a
            [href]="issueUrl()"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-base-content/75 hover:text-base-content hover:bg-base-content/5 no-underline transition-colors whitespace-nowrap"
            [attr.aria-label]="'Report Issue for ' + demo().title"
          >
            <svg
              class="h-3.5 w-3.5 shrink-0"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span>Report Issue</span>
          </a>
          @if (isUnpublished()) {
            <span
              class="badge badge-sm badge-warning font-mono whitespace-nowrap"
              data-testid="stackblitz-unpublished-badge"
            >
              Coming in next release
            </span>
          } @else {
            <button
              type="button"
              (click)="openInStackBlitz()"
              class="inline-flex items-center gap-1 rounded-md border border-border-control-primary bg-primary/10 px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors cursor-pointer whitespace-nowrap"
              [attr.aria-label]="'Open in StackBlitz: ' + demo().title"
            >
              <svg
                class="h-3 w-3 shrink-0"
                fill="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z" />
              </svg>
              <span>Open in StackBlitz</span>
            </button>
          }
        </div>
      </div>

      <!-- Preview Panel (kept mounted to preserve live demo state) -->
      <div
        role="tabpanel"
        [id]="panelId('preview')"
        [attr.aria-labelledby]="tabId('preview')"
        [hidden]="activeTab() !== 'preview'"
        class="flex-1 flex flex-col"
      >
        <ng-content />
      </div>

      <!-- TypeScript Source Panel (lazily rendered on tab selection) -->
      @if (activeTab() === 'ts') {
        <div
          role="tabpanel"
          [id]="panelId('ts')"
          [attr.aria-labelledby]="tabId('ts')"
          class="flex-1"
        >
          @for (attempt of [tsRetryAttempt()]; track attempt) {
            @defer (when activeTab() === 'ts') {
              <app-code-block
                [code]="demo().tsCode"
                language="typescript"
                [filename]="tsFilename()"
              />
            } @loading {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-6 text-xs text-base-content/60 animate-pulse"
                role="status"
                aria-live="polite"
              >
                Loading TypeScript source…
              </div>
            } @placeholder {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-6 text-xs text-base-content/60"
              >
                Loading TypeScript source…
              </div>
            } @error {
              <app-widget-error-fallback
                preset="chunk-load"
                widgetName="TypeScript Source"
                [compact]="true"
                (retry)="retryCodeTab('ts')"
              />
            }
          }
        </div>
      }

      <!-- HTML Template Panel (lazily rendered on tab selection) -->
      @if (activeTab() === 'html') {
        <div
          role="tabpanel"
          [id]="panelId('html')"
          [attr.aria-labelledby]="tabId('html')"
          class="flex-1"
        >
          @for (attempt of [htmlRetryAttempt()]; track attempt) {
            @defer (when activeTab() === 'html') {
              <app-code-block
                [code]="demo().htmlCode"
                language="html"
                [filename]="htmlFilename()"
              />
            } @loading {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-6 text-xs text-base-content/60 animate-pulse"
                role="status"
                aria-live="polite"
              >
                Loading HTML template…
              </div>
            } @placeholder {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-6 text-xs text-base-content/60"
              >
                Loading HTML template…
              </div>
            } @error {
              <app-widget-error-fallback
                preset="chunk-load"
                widgetName="HTML Template"
                [compact]="true"
                (retry)="retryCodeTab('html')"
              />
            }
          }
        </div>
      }
    </article>
  `,
  styles: [
    `
      :host {
        display: block;
      }

      .demo-viewer-card {
        background: var(--ah-surface-glass);
        backdrop-filter: blur(16px);
        -webkit-backdrop-filter: blur(16px);
        border: 1px solid var(--ah-border-subtle);
        border-radius: var(--ah-radius-2xl);
        padding: 1.125rem;
        transition:
          border-color 250ms ease,
          box-shadow 250ms ease;
        overflow: hidden;
        position: relative;
        box-shadow: var(--ah-shadow-card);
        height: 100%;
        scroll-margin-top: calc(
          var(--app-header-offset, var(--ah-nav-height, 56px)) +
            var(--ah-demo-header-height, 56px) + 1.5rem
        );
      }

      @media (min-width: 640px) {
        .demo-viewer-card {
          padding: 1.375rem;
        }
      }

      .demo-viewer-card:hover {
        border-color: var(--ah-border-hover);
        box-shadow: var(--ah-shadow-card-hover);
      }

      .demo-viewer-card--focused,
      .demo-viewer-card--focused:hover {
        border-color: color-mix(in oklab, var(--ah-primary), transparent 25%);
        box-shadow:
          0 0 0 1px color-mix(in oklab, var(--ah-primary), transparent 35%),
          0 0 28px color-mix(in oklab, var(--ah-primary), transparent 82%),
          var(--ah-shadow-card);
      }
    `,
  ],
})
export class DemoCardComponent {
  readonly demo = input.required<DemoCardConfig>();
  readonly cardClass = input<string>('');

  private readonly hideDocsLinkFromContext =
    inject(DEMO_CARD_HIDE_DOCS_LINK, { optional: true }) ?? false;

  protected readonly shouldShowDocsLink = computed(
    () => Boolean(this.demo().docsRoute) && !this.hideDocsLinkFromContext,
  );

  protected readonly activeTab = signal<DemoCardTab>('preview');
  protected readonly tsRetryAttempt = signal(0);
  protected readonly htmlRetryAttempt = signal(0);
  protected readonly tabs: ReadonlyArray<{ id: DemoCardTab; label: string }> = [
    { id: 'preview', label: 'Preview' },
    { id: 'ts', label: 'TypeScript' },
    { id: 'html', label: 'HTML' },
  ];

  private readonly instanceId = `demo-card-${++nextCardInstanceId}`;
  protected readonly headingId = `${this.instanceId}-heading`;
  private readonly stackBlitz = inject(StackBlitzService);
  private readonly deepLink = inject(DemoDeepLinkService);

  protected readonly isFocused = computed(() => {
    if (this.hideDocsLinkFromContext) {
      return false;
    }
    const id = this.demo().id;
    const target = this.deepLink.focusedTarget();
    return Boolean(id && target && target.anchorId === id);
  });

  protected readonly backToDocsRoute = computed(() => {
    const target = this.deepLink.focusedTarget();
    return target?.docsRoute || this.demo().docsRoute || null;
  });

  protected readonly sourceUrl = computed(() => {
    const path = this.demo().sourcePath.replace(/^\/+/, '');
    return `${GITHUB_REPO_BASE}/blob/main/${path}`;
  });

  protected readonly issueUrl = computed(() => {
    const demo = this.demo();
    const issueTitle = `[Demo] ${demo.title} (${demo.packageName})`;
    const params = new URLSearchParams({
      title: issueTitle,
      labels: 'bug',
    });
    return `${GITHUB_REPO_BASE}/issues/new?${params.toString()}`;
  });

  protected readonly tsFilename = computed(() => `${this.slug()}.component.ts`);
  protected readonly htmlFilename = computed(() => `${this.slug()}.component.html`);

  private readonly slug = computed(() => {
    const demo = this.demo();
    return (demo.id || demo.title)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  });

  protected tabId(tab: DemoCardTab): string {
    return `${this.instanceId}-tab-${tab}`;
  }

  protected panelId(tab: DemoCardTab): string {
    return `${this.instanceId}-panel-${tab}`;
  }

  protected setTab(tab: DemoCardTab): void {
    this.activeTab.set(tab);
  }

  protected retryCodeTab(tab: 'ts' | 'html'): void {
    if (tab === 'ts') {
      this.tsRetryAttempt.update((n) => n + 1);
    } else {
      this.htmlRetryAttempt.update((n) => n + 1);
    }
  }

  protected selectTabByIndex(index: number): void {
    const target = this.tabs[index];
    if (target) {
      this.activeTab.set(target.id);
    }
  }

  protected dismissFocus(): void {
    this.deepLink.dismiss();
  }

  protected readonly resolvedReleaseChannel = computed<ReleaseChannel>(() =>
    resolveReleaseChannel(this.demo().releaseChannel, this.demo().packageName),
  );
  protected readonly isUnpublished = computed(
    () => this.resolvedReleaseChannel() === 'unpublished',
  );

  protected openInStackBlitz(): void {
    const releaseChannel = this.resolvedReleaseChannel();
    if (releaseChannel === 'unpublished') {
      return;
    }
    const demo = this.demo();
    const providers = demo.providers ?? [];
    const extraFiles = demo.extraFiles ?? {};
    this.stackBlitz.openDemo({
      title: demo.title,
      packageName: demo.packageName,
      ...(releaseChannel !== 'latest' ? { releaseChannel } : {}),
      tsCode: demo.tsCode,
      htmlCode: demo.htmlCode,
      extraDependencies: demo.extraDependencies ?? {},
      ...(providers.length > 0 ? { providers } : {}),
      ...(Object.keys(extraFiles).length > 0 ? { extraFiles } : {}),
    });
  }
}
