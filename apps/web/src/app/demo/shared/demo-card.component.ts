import {
  Component,
  ElementRef,
  InjectionToken,
  computed,
  inject,
  input,
  signal,
  viewChildren,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { CodeBlockComponent } from '../../docs/shared/code-block/code-block.component';
import { PopupDismissDirective } from '../../shared/directives/popup-dismiss.directive';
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
  imports: [RouterLink, CodeBlockComponent, RovingFocusDirective, PopupDismissDirective],
  template: `
    <article
      [class]="'demo-viewer-card flex flex-col ' + cardClass()"
      [class.z-30]="menuOpen()"
      [id]="resolvedDemoId() || null"
      [attr.aria-labelledby]="headingId"
    >
      <!-- Card Title Row -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2
          [id]="headingId"
          class="text-base sm:text-lg font-bold tracking-tight text-base-content m-0 flex items-center gap-2"
        >
          @if (resolvedIcon()) {
            <span class="text-xl leading-none" aria-hidden="true">{{ resolvedIcon() }}</span>
          }
          <span>{{ resolvedTitle() }}</span>
        </h2>
        <div class="flex items-center gap-2 flex-wrap">
          <ng-content select="[demo-badges]" />
        </div>
      </div>

      @if (resolvedDescription(); as desc) {
        <p class="mt-1.5 mb-0 text-xs sm:text-sm text-base-content/70 leading-relaxed">
          {{ desc }}
        </p>
      }

      <!-- Card Action Bar (Single Non-Wrapping Row: Segmented Tabs + Compact Actions) -->
      <div
        class="mt-2.5 mb-3 flex flex-nowrap items-center justify-between gap-2 border-b border-base-content/10 pb-2.5"
        data-testid="demo-card-action-bar"
      >
        <!-- Left: Segmented Pill Tab Control -->
        <div
          class="inline-flex shrink-0 items-center rounded-xl border border-base-content/10 bg-base-100/70 p-0.5"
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
              [attr.aria-label]="tab.ariaLabel"
              [attr.aria-selected]="activeTab() === tab.id"
              [attr.tabindex]="activeTab() === tab.id ? 0 : -1"
              [attr.aria-controls]="activeTab() === tab.id ? panelId(tab.id) : null"
              class="min-h-9 rounded-lg px-2 sm:px-3 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer border-0 focus-visible:outline-2 focus-visible:outline-primary"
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

        <!-- Right: Compact StackBlitz Action + Overflow Menu -->
        <div class="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            (click)="openInStackBlitz()"
            class="min-h-9 inline-flex items-center gap-1 rounded-xl border border-primary/40 bg-primary/10 px-2 sm:px-2.5 text-xs font-semibold text-primary whitespace-nowrap hover:bg-primary/20 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
            [attr.aria-label]="'Open in StackBlitz: ' + resolvedTitle()"
          >
            <svg
              class="h-3.5 w-3.5 shrink-0"
              fill="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z" />
            </svg>
            <span class="max-[359px]:sr-only">StackBlitz</span>
          </button>

          <div
            class="relative"
            [appPopupDismiss]="menuOpen()"
            [restoreFocusTarget]="menuTrigger"
            (popupDismiss)="closeMenu()"
          >
            <button
              #menuTrigger
              type="button"
              class="min-h-9 min-w-9 inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
              [class.border-primary/40]="menuOpen()"
              [class.bg-primary/10]="menuOpen()"
              [class.text-primary]="menuOpen()"
              [class.border-base-content/15]="!menuOpen()"
              [class.bg-base-100/70]="!menuOpen()"
              [class.text-base-content/75]="!menuOpen()"
              [class.hover:bg-base-content/5]="!menuOpen()"
              [class.hover:text-base-content]="!menuOpen()"
              aria-haspopup="menu"
              [attr.aria-expanded]="menuOpen()"
              [attr.aria-controls]="menuOpen() ? menuId : null"
              [attr.aria-label]="'More options for ' + resolvedTitle()"
              (click)="toggleMenu()"
              (keydown)="onMenuTriggerKeydown($event)"
            >
              <svg
                class="h-4 w-4 shrink-0"
                fill="currentColor"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <circle cx="12" cy="5" r="1.75" />
                <circle cx="12" cy="12" r="1.75" />
                <circle cx="12" cy="19" r="1.75" />
              </svg>
            </button>

            @if (menuOpen()) {
              <div
                [id]="menuId"
                role="menu"
                [attr.aria-label]="'More actions for ' + resolvedTitle()"
                appRovingFocus="vertical"
                [manageTabindex]="true"
                class="absolute right-0 mt-1.5 w-44 rounded-xl border border-border bg-bg-elevated p-1.5 shadow-[var(--ah-shadow-elevated)] z-50 flex flex-col gap-0.5"
              >
                @if (shouldShowDocsLink()) {
                  <a
                    #menuItem
                    [routerLink]="resolvedDocsRoute()"
                    role="menuitem"
                    tabindex="-1"
                    (click)="closeMenu()"
                    class="min-h-10 flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-base-content/80 hover:bg-base-content/5 hover:text-base-content no-underline transition-colors focus-visible:outline-2 focus-visible:outline-primary"
                    [attr.aria-label]="'Docs for ' + resolvedTitle()"
                  >
                    <svg
                      class="h-4 w-4 shrink-0"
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
                  #menuItem
                  [href]="sourceUrl()"
                  target="_blank"
                  rel="noopener noreferrer"
                  role="menuitem"
                  tabindex="-1"
                  (click)="closeMenu()"
                  class="min-h-10 flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-base-content/80 hover:bg-base-content/5 hover:text-base-content no-underline transition-colors focus-visible:outline-2 focus-visible:outline-primary"
                  [attr.aria-label]="'Source for ' + resolvedTitle() + ' on GitHub'"
                >
                  <svg
                    class="h-4 w-4 shrink-0"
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
                  #menuItem
                  [href]="issueUrl()"
                  target="_blank"
                  rel="noopener noreferrer"
                  role="menuitem"
                  tabindex="-1"
                  (click)="closeMenu()"
                  class="min-h-10 flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-base-content/80 hover:bg-base-content/5 hover:text-base-content no-underline transition-colors focus-visible:outline-2 focus-visible:outline-primary"
                  [attr.aria-label]="'Report Issue for ' + resolvedTitle()"
                >
                  <svg
                    class="h-4 w-4 shrink-0"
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
              </div>
            }
          </div>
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
        border-radius: var(--ah-radius-3xl);
        padding: 1rem;
        transition:
          border-color 250ms ease,
          box-shadow 250ms ease;
        overflow-x: clip;
        overflow-y: visible;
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
  protected readonly menuOpen = signal(false);
  protected readonly tabs: ReadonlyArray<{ id: DemoCardTab; label: string; ariaLabel: string }> = [
    { id: 'preview', label: 'Preview', ariaLabel: 'Preview' },
    { id: 'ts', label: 'TS', ariaLabel: 'TypeScript' },
    { id: 'html', label: 'HTML', ariaLabel: 'HTML' },
  ];

  private readonly menuItems = viewChildren<ElementRef<HTMLElement>>('menuItem');

  private readonly instanceId = `demo-card-${++nextCardInstanceId}`;
  protected readonly headingId = `${this.instanceId}-heading`;
  protected readonly menuId = `${this.instanceId}-overflow-menu`;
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

  protected toggleMenu(): void {
    if (this.menuOpen()) {
      this.closeMenu();
      return;
    }
    this.openMenuAndFocus(0);
  }

  protected closeMenu(): void {
    this.menuOpen.set(false);
  }

  protected onMenuTriggerKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.openMenuAndFocus(0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.openMenuAndFocus(-1);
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

  private openMenuAndFocus(targetIndex: number): void {
    this.menuOpen.set(true);
    queueMicrotask(() => {
      const items = this.menuItems();
      if (items.length === 0) {
        return;
      }
      const resolvedIndex = targetIndex < 0 ? items.length - 1 : targetIndex;
      const clampedIndex = Math.max(0, Math.min(resolvedIndex, items.length - 1));
      items.forEach((item, index) => {
        item.nativeElement.setAttribute('tabindex', index === clampedIndex ? '0' : '-1');
      });
      items[clampedIndex].nativeElement.focus();
    });
  }
}
