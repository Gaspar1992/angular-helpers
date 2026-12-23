import { Component, InjectionToken, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CodeBlockComponent } from '../../docs/shared/code-block/code-block.component';
import { RovingFocusDirective } from '../../shared/directives/roving-focus.directive';
import { StackBlitzService, type DemoProviderConfig } from './stackblitz.service';

export type DemoCardTab = 'preview' | 'ts' | 'html';

export interface DemoCardConfig {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly icon?: string;
  readonly docsRoute?: string;
  readonly sourcePath: string;
  readonly packageName: string;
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
  imports: [RouterLink, CodeBlockComponent, RovingFocusDirective],
  template: `
    <article
      [class]="'demo-viewer-card flex flex-col ' + cardClass()"
      [id]="resolvedDemoId() || null"
      [attr.aria-labelledby]="headingId"
    >
      <!-- Compact Combined Card Header Row -->
      <div
        class="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-3 border-b border-base-content/10"
      >
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <h2
            [id]="headingId"
            class="text-sm sm:text-base font-bold tracking-tight text-base-content m-0 flex items-center gap-2"
          >
            @if (resolvedIcon()) {
              <span class="text-base leading-none shrink-0" aria-hidden="true">{{
                resolvedIcon()
              }}</span>
            }
            <span>{{ resolvedTitle() }}</span>
          </h2>
          <div class="flex items-center gap-1.5 flex-wrap empty:hidden">
            <ng-content select="[demo-badges]" />
          </div>
        </div>

        <!-- Right: Segmented Pill Tab Control + Utility Actions -->
        <div class="flex flex-wrap items-center gap-1.5">
          <div
            class="inline-flex items-center rounded-lg border border-base-content/10 bg-base-100/70 p-0.5"
            role="tablist"
            [attr.aria-label]="resolvedTitle() + ' view modes'"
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
                class="rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer border-0"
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

          <div
            class="flex flex-wrap items-center gap-1 text-[11px] font-medium text-base-content/75"
          >
            @if (shouldShowDocsLink()) {
              <a
                [routerLink]="resolvedDocsRoute()"
                class="inline-flex items-center gap-1 rounded-md border border-base-content/10 bg-base-100/40 px-2 py-0.5 text-base-content/75 hover:text-base-content hover:bg-base-content/10 no-underline transition-colors"
                [attr.aria-label]="'Docs for ' + resolvedTitle()"
              >
                <span>Docs</span>
              </a>
            }
            <a
              [href]="sourceUrl()"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 rounded-md border border-base-content/10 bg-base-100/40 px-2 py-0.5 text-base-content/75 hover:text-base-content hover:bg-base-content/10 no-underline transition-colors"
              [attr.aria-label]="'Source for ' + resolvedTitle() + ' on GitHub'"
            >
              <span>Source</span>
            </a>
            <a
              [href]="issueUrl()"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 rounded-md border border-base-content/10 bg-base-100/40 px-2 py-0.5 text-base-content/75 hover:text-base-content hover:bg-base-content/10 no-underline transition-colors"
              [attr.aria-label]="'Report Issue for ' + resolvedTitle()"
            >
              <span>Issue</span>
            </a>
            <button
              type="button"
              (click)="openInStackBlitz()"
              class="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary/20 transition-colors cursor-pointer"
              [attr.aria-label]="'Open in StackBlitz: ' + resolvedTitle()"
            >
              <svg
                class="h-2.5 w-2.5 shrink-0"
                fill="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z" />
              </svg>
              <span>StackBlitz</span>
            </button>
          </div>
        </div>
      </div>

      @if (resolvedDescription(); as desc) {
        <p class="mt-0 mb-3 text-xs text-base-content/65 leading-snug">
          {{ desc }}
        </p>
      }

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
          @defer (when activeTab() === 'ts') {
            <app-code-block
              [code]="resolvedTsCode()"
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
          @defer (when activeTab() === 'html') {
            <app-code-block
              [code]="resolvedHtmlCode()"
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
        padding: 1rem;
        transition:
          border-color 250ms ease,
          box-shadow 250ms ease;
        overflow: hidden;
        position: relative;
        box-shadow: var(--ah-shadow-card);
        height: 100%;
      }

      @media (min-width: 640px) {
        .demo-viewer-card {
          padding: 1.25rem;
        }
      }

      .demo-viewer-card:hover {
        border-color: var(--ah-border-hover);
        box-shadow: var(--ah-shadow-card-hover);
      }
    `,
  ],
})
export class DemoCardComponent {
  readonly demo = input<DemoCardConfig | undefined>(undefined);
  readonly demoId = input<string>('');
  readonly title = input<string>('');
  readonly icon = input<string>('');
  readonly tsCode = input<string>('');
  readonly htmlCode = input<string>('');
  readonly docsRoute = input<string>('');
  readonly sourcePath = input<string>('');
  readonly packageName = input<string>('');
  readonly extraDependencies = input<Readonly<Record<string, string>>>({});
  readonly providers = input<readonly DemoProviderConfig[]>([]);
  readonly extraFiles = input<Readonly<Record<string, string>>>({});
  readonly cardClass = input<string>('');
  readonly hideDocsLink = input<boolean>(false);

  private readonly hideDocsLinkFromContext =
    inject(DEMO_CARD_HIDE_DOCS_LINK, { optional: true }) ?? false;

  protected readonly resolvedDemoId = computed(() => this.demoId() || this.demo()?.id || '');
  protected readonly resolvedTitle = computed(() => this.title() || this.demo()?.title || '');
  protected readonly resolvedDescription = computed(() => this.demo()?.description || '');
  protected readonly resolvedIcon = computed(() => this.icon() || this.demo()?.icon || '');
  protected readonly resolvedTsCode = computed(() => this.tsCode() || this.demo()?.tsCode || '');
  protected readonly resolvedHtmlCode = computed(
    () => this.htmlCode() || this.demo()?.htmlCode || '',
  );
  protected readonly resolvedDocsRoute = computed(
    () => this.docsRoute() || this.demo()?.docsRoute || '',
  );
  protected readonly shouldShowDocsLink = computed(
    () =>
      Boolean(this.resolvedDocsRoute()) && !this.hideDocsLink() && !this.hideDocsLinkFromContext,
  );
  protected readonly resolvedSourcePath = computed(
    () => this.sourcePath() || this.demo()?.sourcePath || '',
  );
  protected readonly resolvedPackageName = computed(
    () => this.packageName() || this.demo()?.packageName || '',
  );
  protected readonly resolvedExtraDependencies = computed(
    () => this.demo()?.extraDependencies ?? this.extraDependencies(),
  );
  protected readonly resolvedProviders = computed(() => this.demo()?.providers ?? this.providers());
  protected readonly resolvedExtraFiles = computed(
    () => this.demo()?.extraFiles ?? this.extraFiles(),
  );

  protected readonly activeTab = signal<DemoCardTab>('preview');
  protected readonly tabs: ReadonlyArray<{ id: DemoCardTab; label: string }> = [
    { id: 'preview', label: 'Preview' },
    { id: 'ts', label: 'TypeScript' },
    { id: 'html', label: 'HTML' },
  ];

  private readonly instanceId = `demo-card-${++nextCardInstanceId}`;
  protected readonly headingId = `${this.instanceId}-heading`;
  private readonly stackBlitz = inject(StackBlitzService);

  protected readonly sourceUrl = computed(() => {
    const path = this.resolvedSourcePath().replace(/^\/+/, '');
    return `${GITHUB_REPO_BASE}/blob/main/${path}`;
  });

  protected readonly issueUrl = computed(() => {
    const issueTitle = `[Demo] ${this.resolvedTitle()} (${this.resolvedPackageName()})`;
    const params = new URLSearchParams({
      title: issueTitle,
      labels: 'bug',
    });
    return `${GITHUB_REPO_BASE}/issues/new?${params.toString()}`;
  });

  protected readonly tsFilename = computed(() => `${this.slug()}.component.ts`);
  protected readonly htmlFilename = computed(() => `${this.slug()}.component.html`);

  private readonly slug = computed(() =>
    (this.resolvedDemoId() || this.resolvedTitle())
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, ''),
  );

  protected tabId(tab: DemoCardTab): string {
    return `${this.instanceId}-tab-${tab}`;
  }

  protected panelId(tab: DemoCardTab): string {
    return `${this.instanceId}-panel-${tab}`;
  }

  protected setTab(tab: DemoCardTab): void {
    this.activeTab.set(tab);
  }

  protected selectTabByIndex(index: number): void {
    const target = this.tabs[index];
    if (target) {
      this.activeTab.set(target.id);
    }
  }

  protected openInStackBlitz(): void {
    const providers = this.resolvedProviders();
    const extraFiles = this.resolvedExtraFiles();
    this.stackBlitz.openDemo({
      title: this.resolvedTitle(),
      packageName: this.resolvedPackageName(),
      tsCode: this.resolvedTsCode(),
      htmlCode: this.resolvedHtmlCode(),
      extraDependencies: this.resolvedExtraDependencies(),
      ...(providers.length > 0 ? { providers } : {}),
      ...(Object.keys(extraFiles).length > 0 ? { extraFiles } : {}),
    });
  }
}
