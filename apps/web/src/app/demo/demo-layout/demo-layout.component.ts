import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { PackageIconComponent } from '../../shared/components/package-icon/package-icon.component';
import { DialogFocusTrapDirective } from '../../shared/directives/dialog-focus-trap.directive';
import { ResetBoundaryOnNavDirective } from '../../shared/directives/reset-boundary-on-nav.directive';
import { RovingFocusDirective } from '../../shared/directives/roving-focus.directive';

interface DemoSubItem {
  path: string;
  label: string;
}

interface DemoGroup {
  path?: string;
  label: string;
  icon: string;
  items?: DemoSubItem[];
}

const DEMO_GROUPS: DemoGroup[] = [
  { path: '/demo', label: 'Home', icon: '🏠' },
  {
    path: '/demo/browser-apis',
    label: 'Browser APIs',
    icon: '🌐',
  },
  {
    path: '/demo/security',
    label: 'Security',
    icon: '🛡️',
    items: [
      { path: '/demo/security', label: 'Security Core' },
      { path: '/demo/security-utilities', label: 'Utilities' },
      { path: '/demo/security-signal-forms', label: 'Signal Forms' },
    ],
  },
  {
    path: '/demo/worker-http',
    label: 'Worker HTTP',
    icon: '⚡',
    items: [
      { path: '/demo/worker-http', label: 'Worker HTTP' },
      { path: '/demo/worker-http-benchmark', label: 'Benchmarks' },
    ],
  },
  { path: '/demo/openlayers', label: 'OpenLayers', icon: '🗺️' },
  { path: '/demo/storage', label: 'Storage', icon: '💾' },
  { path: '/demo/yjs', label: 'Yjs', icon: '🔄' },
];

function normalizePath(url: string): string {
  const clean = url.split(/[?#]/)[0] ?? '/';
  return clean.length > 1 ? clean.replace(/\/+$/, '') : clean;
}

function matchesRoute(url: string, path: string, exact = false): boolean {
  const normalizedUrl = normalizePath(url);
  const normalizedPath = normalizePath(path);
  if (exact) {
    return normalizedUrl === normalizedPath;
  }
  return normalizedUrl === normalizedPath || normalizedUrl.startsWith(`${normalizedPath}/`);
}

@Component({
  selector: 'app-demo-layout',
  imports: [
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    PackageIconComponent,
    DialogFocusTrapDirective,
    ResetBoundaryOnNavDirective,
    RovingFocusDirective,
  ],
  host: {
    '(document:keydown.escape)': 'onDocumentEscape()',
  },
  template: `
    <div
      class="min-h-dvh bg-base-100 text-base-content flex flex-col font-sans selection:bg-primary/30"
    >
      <!-- Desktop Slim Subnav (hidden below lg) -->
      <div
        role="region"
        aria-label="Demo controls"
        class="demo-header hidden lg:block sticky top-[56px] z-[90] h-[44px]"
      >
        <div class="max-width-container h-full flex items-center justify-center gap-4">
          <nav class="flex items-center justify-center gap-1 xl:gap-1.5" aria-label="Demo sections">
            @for (group of groups; track group.label) {
              @if (group.items) {
                <!-- Dropdown Group -->
                <div
                  class="relative"
                  tabindex="-1"
                  (mouseenter)="openDropdown(group.label)"
                  (mouseleave)="scheduleClose(group.label)"
                  (keydown.escape)="closeMenuAndRestoreFocus(menuTrigger)"
                >
                  <button
                    #menuTrigger
                    type="button"
                    class="demo-nav-item"
                    [class.demo-nav-item--active]="isActiveGroup(group)"
                    [attr.aria-expanded]="openGroup() === group.label"
                    aria-haspopup="menu"
                    (click)="toggleGroup(group.label)"
                    (keydown.arrowDown)="
                      $event.preventDefault(); openMenuAndFocusFirst(group.label)
                    "
                  >
                    <app-package-icon [pkg]="groupIconId(group)" [size]="15" />
                    <span>{{ group.label }}</span>
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="10"
                      height="10"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="3"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      class="ml-0.5 opacity-40 transition-transform"
                      [class.rotate-180]="dropdownOpen() === group.label"
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                  @if (dropdownOpen() === group.label) {
                    <div
                      class="absolute top-full left-1/2 -translate-x-1/2 pt-2 z-110"
                      (mouseenter)="cancelClose()"
                      (mouseleave)="scheduleClose(group.label)"
                    >
                      <div
                        class="demo-dropdown"
                        role="menu"
                        [attr.aria-label]="group.label"
                        appRovingFocus="vertical"
                        [manageTabindex]="true"
                      >
                        <div class="demo-dropdown__label" role="presentation" aria-hidden="true">
                          {{ group.label }}
                        </div>
                        @for (item of group.items; track item.path; let i = $index) {
                          <a
                            [routerLink]="item.path"
                            routerLinkActive="demo-dropdown__item--active"
                            ariaCurrentWhenActive="page"
                            class="demo-dropdown__item"
                            role="menuitem"
                            [attr.tabindex]="i === 0 ? 0 : -1"
                            (click)="dropdownOpen.set(null)"
                          >
                            <span class="demo-dropdown__dot" aria-hidden="true"></span>
                            {{ item.label }}
                          </a>
                        }
                      </div>
                    </div>
                  }
                </div>
              } @else {
                <!-- Simple Link -->
                <a
                  [routerLink]="group.path"
                  routerLinkActive="demo-nav-item--active"
                  ariaCurrentWhenActive="page"
                  [routerLinkActiveOptions]="{ exact: group.path === '/demo' }"
                  class="demo-nav-item"
                >
                  <app-package-icon [pkg]="groupIconId(group)" [size]="15" />
                  <span>{{ group.label }}</span>
                </a>
              }
            }
          </nav>

          @if (contextualDocsLink(); as docsLink) {
            <!-- Contextual Docs Link -->
            <a
              [routerLink]="docsLink.route"
              class="hidden sm:flex items-center gap-1.5 text-xs font-black uppercase tracking-widest text-primary hover:text-primary-active no-underline transition-colors whitespace-nowrap"
            >
              <span>{{ docsLink.label }}</span>
              <span aria-hidden="true">→</span>
            </a>
          }
        </div>
      </div>

      <!-- Main Content with Error Boundary -->
      <main
        id="main-content"
        tabindex="-1"
        class="flex-1 w-full pb-20 lg:pb-12 overflow-x-clip scroll-mt-[calc(var(--ah-nav-height)+var(--ah-demo-header-height)+1rem)] scroll-pt-[calc(var(--ah-nav-height)+var(--ah-demo-header-height)+1rem)] scroll-pb-[calc(var(--ah-demo-bottom-nav-height)+1rem)]"
      >
        @boundary {
          <router-outlet />
        } @error (let err) {
          <div class="max-width-container py-12 px-4" [appResetBoundaryOnNav]="$reset">
            <div class="p-6 bg-error/10 border border-error/20 rounded-2xl flex flex-col gap-3">
              <div class="flex items-center gap-3 text-error">
                <span class="text-2xl">⚠️</span>
                <h3 class="text-lg font-bold">Failed to load demo environment</h3>
              </div>
              <p class="text-sm text-base-content/80">
                A runtime exception occurred while executing this browser demo:
                <code class="px-2 py-0.5 bg-base-300 rounded font-mono text-xs">{{
                  err.message || err
                }}</code>
              </p>
              <div class="mt-2 flex gap-3">
                <a routerLink="/demo" (click)="$reset()" class="btn btn-sm btn-outline"
                  >Back to Demos</a
                >
                <button type="button" (click)="reload()" class="btn btn-sm btn-primary">
                  Retry
                </button>
              </div>
            </div>
          </div>
        }
      </main>

      <!-- Mobile Compact Bottom Switcher Bar (outside demo-header so backdrop-filter does not trap position: fixed) -->
      <nav
        class="fixed bottom-0 left-0 right-0 bg-base-200/95 backdrop-blur-lg border-t border-base-content/10 lg:hidden z-100 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-2xl"
        aria-label="Mobile demo navigation"
      >
        <div class="flex items-center justify-between gap-2 min-h-[40px]">
          <a
            routerLink="/demo"
            routerLinkActive="mobile-switcher__home--active"
            ariaCurrentWhenActive="page"
            [routerLinkActiveOptions]="{ exact: true }"
            class="mobile-switcher__btn shrink-0"
          >
            <app-package-icon pkg="home" [size]="16" />
            <span>Home</span>
          </a>

          <div
            class="flex items-center justify-center gap-1.5 min-w-0 flex-1 px-2 text-xs font-bold text-base-content"
            data-testid="mobile-active-demo"
          >
            <app-package-icon [pkg]="activeDemo().iconId" [size]="16" />
            <span class="truncate">{{ activeDemo().label }}</span>
          </div>

          <button
            #mobileSheetTrigger
            type="button"
            class="mobile-switcher__trigger shrink-0"
            [attr.aria-expanded]="mobileSheetOpen()"
            aria-controls="mobile-demos-sheet"
            aria-haspopup="dialog"
            (click)="openMobileSheet()"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <rect width="7" height="7" x="3" y="3" rx="1" />
              <rect width="7" height="7" x="14" y="3" rx="1" />
              <rect width="7" height="7" x="14" y="14" rx="1" />
              <rect width="7" height="7" x="3" y="14" rx="1" />
            </svg>
            <span>All Demos</span>
          </button>
        </div>
      </nav>

      <!-- Mobile All Demos Slide-Up Sheet -->
      @if (mobileSheetOpen()) {
        <div class="fixed inset-0 z-[150] lg:hidden flex items-end">
          <div
            class="fixed inset-0 bg-black/65 backdrop-blur-sm"
            data-testid="mobile-sheet-backdrop"
            aria-hidden="true"
            (click)="closeMobileSheet()"
          ></div>

          <div
            id="mobile-demos-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mobile-demos-sheet-title"
            [appDialogFocusTrap]="mobileSheetOpen()"
            [inertSelector]="''"
            (keydown.escape)="closeMobileSheet()"
            class="mobile-sheet relative w-full bg-base-200 border-t border-base-content/15 rounded-t-3xl shadow-2xl flex flex-col max-h-[82dvh] pb-[max(1rem,env(safe-area-inset-bottom))]"
          >
            <div class="flex justify-center pt-2.5 pb-1" aria-hidden="true">
              <span class="w-10 h-1 rounded-full bg-base-content/20"></span>
            </div>

            <div
              class="flex items-center justify-between px-5 py-3 border-b border-base-content/10"
            >
              <h2
                id="mobile-demos-sheet-title"
                class="text-base font-extrabold tracking-tight text-base-content m-0"
              >
                All Demos
              </h2>
              <button
                #mobileSheetClose
                type="button"
                class="mobile-sheet__close"
                aria-label="Close all demos"
                (click)="closeMobileSheet()"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.4"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            </div>

            <nav
              aria-label="All demo sections"
              class="overflow-y-auto px-4 py-3 flex flex-col gap-1.5"
            >
              @for (group of groups; track group.label) {
                @if (group.items) {
                  <div class="mobile-sheet__group">
                    <div
                      class="mobile-sheet__group-header"
                      [class.mobile-sheet__group-header--active]="isActiveGroup(group)"
                    >
                      <app-package-icon [pkg]="groupIconId(group)" [size]="18" />
                      <span>{{ group.label }}</span>
                    </div>
                    <div class="flex flex-col gap-1 pl-3 mt-1">
                      @for (item of group.items; track item.path) {
                        <a
                          [routerLink]="item.path"
                          routerLinkActive="mobile-sheet__item--active"
                          ariaCurrentWhenActive="page"
                          class="mobile-sheet__subitem"
                          (click)="closeMobileSheet()"
                        >
                          <span class="demo-dropdown__dot" aria-hidden="true"></span>
                          <span>{{ item.label }}</span>
                        </a>
                      }
                    </div>
                  </div>
                } @else {
                  <a
                    [routerLink]="group.path"
                    routerLinkActive="mobile-sheet__item--active"
                    ariaCurrentWhenActive="page"
                    [routerLinkActiveOptions]="{ exact: group.path === '/demo' }"
                    class="mobile-sheet__item"
                    (click)="closeMobileSheet()"
                  >
                    <app-package-icon [pkg]="groupIconId(group)" [size]="18" />
                    <span>{{ group.label }}</span>
                  </a>
                }
              }
            </nav>
          </div>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .demo-header {
        background: color-mix(in oklab, var(--ah-bg-main), transparent 12%);
        backdrop-filter: blur(20px) saturate(1.4);
        border-block-end: 1px solid var(--ah-border-subtle);
        box-shadow:
          0 1px 0 color-mix(in oklab, white, transparent 97%),
          0 4px 16px rgba(0, 0, 0, 0.25);
      }

      /* ─── Desktop Slim Subnav Items ───────────────────── */
      .demo-nav-item {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.3rem 0.65rem;
        border-radius: 99px;
        font-size: 0.75rem;
        font-weight: 600;
        color: var(--ah-text-muted);
        text-decoration: none;
        border: 1px solid transparent;
        background: transparent;
        cursor: pointer;
        transition: all 200ms cubic-bezier(0.4, 0, 0.2, 1);
        white-space: nowrap;
      }

      @media (min-width: 1280px) {
        .demo-nav-item {
          gap: 0.45rem;
          padding: 0.32rem 0.8rem;
          font-size: 0.8125rem;
        }
      }

      .demo-nav-item:hover {
        color: var(--ah-text-main);
        background: color-mix(in oklab, var(--ah-text-main), transparent 94%);
        border-color: var(--ah-border-subtle);
      }

      .demo-nav-item--active {
        color: var(--ah-primary) !important;
        background: var(--ah-primary-dim) !important;
        border-color: color-mix(in oklab, var(--ah-primary), transparent 70%) !important;
        box-shadow:
          0 0 14px color-mix(in oklab, var(--ah-primary), transparent 82%),
          inset 0 1px 0 color-mix(in oklab, white, transparent 92%);
      }

      /* ─── Desktop Dropdown ───────────────────── */
      .demo-dropdown {
        min-width: 220px;
        padding: 0.5rem;
        background: var(--ah-bg-elevated);
        border: 1px solid var(--ah-border);
        border-radius: var(--ah-radius-2xl);
        box-shadow:
          0 24px 48px -12px rgba(0, 0, 0, 0.5),
          0 0 0 1px color-mix(in oklab, white, transparent 96%),
          0 0 40px color-mix(in oklab, var(--ah-primary), transparent 92%);
        animation: dropdown-enter 200ms cubic-bezier(0.16, 1, 0.3, 1);
      }

      @keyframes dropdown-enter {
        from {
          opacity: 0;
          transform: translateY(-4px) scale(0.98);
        }
        to {
          opacity: 1;
          transform: translateY(0) scale(1);
        }
      }

      .demo-dropdown__label {
        padding: 0.5rem 1rem 0.4rem;
        font-size: 0.6rem;
        font-weight: 900;
        text-transform: uppercase;
        letter-spacing: 0.15em;
        color: var(--ah-text-muted);
        pointer-events: none;
      }

      .demo-dropdown__item {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        padding: 0.65rem 1rem;
        font-size: 0.875rem;
        font-weight: 600;
        color: var(--ah-text-secondary);
        text-decoration: none;
        border-radius: var(--ah-radius-xl);
        transition: all 150ms ease;
      }

      .demo-dropdown__item:hover {
        color: var(--ah-text-main);
        background: color-mix(in oklab, var(--ah-text-main), transparent 93%);
      }

      .demo-dropdown__dot {
        width: 5px;
        height: 5px;
        border-radius: 99px;
        background: var(--ah-border);
        transition: all 150ms ease;
        flex-shrink: 0;
      }

      .demo-dropdown__item:hover .demo-dropdown__dot,
      .mobile-sheet__subitem:hover .demo-dropdown__dot {
        background: var(--ah-primary);
        box-shadow: 0 0 8px color-mix(in oklab, var(--ah-primary), transparent 50%);
      }

      .demo-dropdown__item--active {
        color: var(--ah-primary) !important;
        background: var(--ah-primary-dim) !important;
      }

      .demo-dropdown__item--active .demo-dropdown__dot,
      .mobile-sheet__item--active .demo-dropdown__dot {
        background: var(--ah-primary);
        box-shadow: 0 0 8px color-mix(in oklab, var(--ah-primary), transparent 50%);
      }

      /* ─── Mobile Bottom Switcher ───────────────────── */
      .mobile-switcher__btn {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        min-height: 40px;
        padding: 0.45rem 0.75rem;
        border-radius: var(--r-xl);
        font-size: 0.75rem;
        font-weight: 700;
        color: var(--ah-text-muted);
        text-decoration: none;
        border: 1px solid transparent;
        transition: all 150ms ease;
      }

      .mobile-switcher__btn:hover {
        color: var(--ah-text-main);
        background: color-mix(in oklab, var(--ah-text-main), transparent 94%);
      }

      .mobile-switcher__home--active {
        color: var(--ah-primary) !important;
        background: var(--ah-primary-dim) !important;
        border-color: color-mix(in oklab, var(--ah-primary), transparent 72%) !important;
      }

      .mobile-switcher__trigger {
        display: inline-flex;
        align-items: center;
        gap: 0.45rem;
        min-height: 40px;
        padding: 0.45rem 0.85rem;
        border-radius: var(--r-xl);
        font-size: 0.75rem;
        font-weight: 700;
        color: var(--ah-primary);
        background: var(--ah-primary-dim);
        border: 1px solid color-mix(in oklab, var(--ah-primary), transparent 70%);
        transition: all 150ms ease;
      }

      .mobile-switcher__trigger:hover {
        background: color-mix(in oklab, var(--ah-primary), transparent 82%);
        border-color: color-mix(in oklab, var(--ah-primary), transparent 50%);
      }

      /* ─── Mobile Slide-Up Sheet ───────────────────── */
      .mobile-sheet {
        animation: sheet-enter 220ms cubic-bezier(0.16, 1, 0.3, 1);
      }

      @keyframes sheet-enter {
        from {
          opacity: 0;
          transform: translateY(20px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }

      .mobile-sheet__close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        border-radius: var(--r-xl);
        color: var(--ah-text-muted);
        background: color-mix(in oklab, var(--ah-text-main), transparent 95%);
        border: 1px solid var(--ah-border-subtle);
        transition: all 150ms ease;
      }

      .mobile-sheet__close:hover {
        color: var(--ah-text-main);
        background: color-mix(in oklab, var(--ah-text-main), transparent 90%);
      }

      .mobile-sheet__group {
        padding: 0.5rem 0.25rem;
        border-radius: var(--r-2xl);
        background: color-mix(in oklab, var(--ah-text-main), transparent 97%);
        border: 1px solid var(--ah-border-subtle);
      }

      .mobile-sheet__group-header {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        padding: 0.35rem 0.75rem;
        font-size: 0.75rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--ah-text-muted);
      }

      .mobile-sheet__group-header--active {
        color: var(--ah-primary);
      }

      .mobile-sheet__item,
      .mobile-sheet__subitem {
        display: flex;
        align-items: center;
        gap: 0.65rem;
        min-height: 44px;
        padding: 0.6rem 0.85rem;
        border-radius: var(--r-xl);
        font-size: 0.875rem;
        font-weight: 600;
        color: var(--ah-text-secondary);
        text-decoration: none;
        border: 1px solid transparent;
        transition: all 150ms ease;
      }

      .mobile-sheet__subitem {
        min-height: 40px;
        padding: 0.5rem 0.85rem;
      }

      .mobile-sheet__item:hover,
      .mobile-sheet__subitem:hover {
        color: var(--ah-text-main);
        background: color-mix(in oklab, var(--ah-text-main), transparent 94%);
      }

      .mobile-sheet__item--active {
        color: var(--ah-primary) !important;
        background: var(--ah-primary-dim) !important;
        border-color: color-mix(in oklab, var(--ah-primary), transparent 72%) !important;
      }

      @media (prefers-reduced-motion: reduce) {
        .demo-dropdown,
        .mobile-sheet {
          animation: none;
        }
      }
    `,
  ],
})
export class DemoLayoutComponent {
  protected readonly groups = DEMO_GROUPS;
  protected dropdownOpen = signal<string | null>(null);
  protected readonly openGroup = this.dropdownOpen;
  protected readonly mobileSheetOpen = signal(false);

  private closeTimeout: ReturnType<typeof setTimeout> | null = null;
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly activeMenu = viewChild(RovingFocusDirective);
  private readonly mobileSheetTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('mobileSheetTrigger');
  private readonly mobileSheetClose = viewChild<ElementRef<HTMLButtonElement>>('mobileSheetClose');

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  protected readonly activeDemo = computed<{ label: string; iconId: string }>(() => {
    const url = this.currentUrl();
    for (const group of this.groups) {
      if (group.items) {
        const matchedItem = group.items.find((item) => matchesRoute(url, item.path));
        if (matchedItem) {
          return { label: matchedItem.label, iconId: this.groupIconId(group) };
        }
      } else if (group.path && matchesRoute(url, group.path, group.path === '/demo')) {
        return { label: group.label, iconId: this.groupIconId(group) };
      }
    }
    return { label: 'Home', iconId: 'home' };
  });

  constructor() {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.dropdownOpen.set(null);
        if (this.mobileSheetOpen()) {
          this.closeMobileSheet();
        }
      });
  }

  protected readonly contextualDocsLink = computed<{ route: string; label: string } | null>(() => {
    const path = this.currentUrl().split(/[?#]/)[0];
    if (path.startsWith('/demo/browser-apis')) {
      return { route: '/docs/browser-web-apis', label: 'Browser APIs Docs' };
    }
    if (path.startsWith('/demo/security')) {
      return { route: '/docs/security', label: 'Security Docs' };
    }
    if (path.startsWith('/demo/worker-http')) {
      return { route: '/docs/worker-http', label: 'Worker HTTP Docs' };
    }
    if (path.startsWith('/demo/openlayers')) {
      return { route: '/docs/openlayers', label: 'OpenLayers Docs' };
    }
    if (path.startsWith('/demo/storage')) {
      return { route: '/docs/storage', label: 'Storage Docs' };
    }
    if (path.startsWith('/demo/yjs')) {
      return { route: '/docs/yjs', label: 'Yjs Docs' };
    }
    return null;
  });

  protected groupIconId(group: { path?: string; items?: readonly { path: string }[] }): string {
    const raw = group.path ?? group.items?.[0]?.path ?? '/demo';
    if (raw === '/demo') return 'home';
    return raw.replace(/^\/demo\//, '');
  }

  protected toggleGroup(label: string): void {
    this.cancelClose();
    this.dropdownOpen.update((current) => (current === label ? null : label));
  }

  protected openDropdown(label: string): void {
    this.cancelClose();
    this.dropdownOpen.set(label);
  }

  protected openMenuAndFocusFirst(label: string): void {
    this.cancelClose();
    this.dropdownOpen.set(label);
    afterNextRender(
      () => {
        this.activeMenu()?.focusFirst();
      },
      { injector: this.injector },
    );
  }

  protected closeMenuAndRestoreFocus(trigger: HTMLButtonElement): void {
    if (this.dropdownOpen() !== null) {
      this.cancelClose();
      this.dropdownOpen.set(null);
      trigger.focus();
    }
  }

  protected scheduleClose(_label: string): void {
    this.cancelClose();
    this.closeTimeout = setTimeout(() => {
      this.dropdownOpen.set(null);
    }, 150);
  }

  protected cancelClose(): void {
    if (this.closeTimeout) {
      clearTimeout(this.closeTimeout);
      this.closeTimeout = null;
    }
  }

  protected isActiveGroup(group: DemoGroup): boolean {
    if (!group.items) return false;
    const url = this.currentUrl();
    return group.items.some((item) => matchesRoute(url, item.path));
  }

  protected openMobileSheet(): void {
    this.mobileSheetOpen.set(true);
    afterNextRender(
      () => {
        this.mobileSheetClose()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  protected closeMobileSheet(): void {
    if (!this.mobileSheetOpen()) return;
    this.mobileSheetOpen.set(false);
    this.mobileSheetTrigger()?.nativeElement.focus();
  }

  protected onDocumentEscape(): void {
    if (this.mobileSheetOpen()) {
      this.closeMobileSheet();
    }
  }

  protected reload(): void {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  }
}
