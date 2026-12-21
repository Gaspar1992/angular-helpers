import {
  Component,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { PackageIconComponent } from '../../shared/components/package-icon/package-icon.component';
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

@Component({
  selector: 'app-demo-layout',
  imports: [
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    PackageIconComponent,
    ResetBoundaryOnNavDirective,
    RovingFocusDirective,
  ],
  template: `
    <div
      class="min-h-dvh bg-base-100 text-base-content flex flex-col font-sans selection:bg-primary/30"
    >
      <!-- Header -->
      <div
        role="region"
        aria-label="Demo controls"
        class="demo-header sticky top-[52px] sm:top-[56px] z-[90]"
      >
        <div class="max-width-container h-15 flex items-center justify-between gap-3 xl:gap-4">
          <!-- Logo -->
          <a routerLink="/" class="demo-logo-link group shrink-0">
            <div class="demo-logo-icon">
              <span class="text-xl">⚡</span>
            </div>
            <span
              class="hidden xl:inline font-black text-base tracking-tighter text-base-content group-hover:text-primary transition-colors whitespace-nowrap"
            >
              Angular Helpers
            </span>
          </a>

          <!-- Desktop Nav -->
          <nav class="hidden lg:flex gap-1 flex-1 justify-center" aria-label="Demo sections">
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
                    <app-package-icon [pkg]="groupIconId(group)" [size]="16" />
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
                      class="ml-0.5 opacity-30 transition-transform"
                      [class.rotate-180]="dropdownOpen() === group.label"
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                  @if (dropdownOpen() === group.label) {
                    <div
                      class="absolute top-full left-1/2 -translate-x-1/2 pt-3 z-110"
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
                  [routerLinkActiveOptions]="{ exact: group.path === '/demo' }"
                  class="demo-nav-item"
                >
                  <app-package-icon [pkg]="groupIconId(group)" [size]="16" />
                  <span>{{ group.label }}</span>
                </a>
              }
            }
          </nav>

          <!-- Contextual Docs Link -->
          <a
            [routerLink]="contextualDocsLink().route"
            class="hidden sm:flex items-center gap-1.5 text-xs font-black uppercase tracking-widest text-primary hover:text-primary-active no-underline transition-colors whitespace-nowrap"
          >
            <span>{{ contextualDocsLink().label }}</span>
            <span aria-hidden="true">→</span>
          </a>
        </div>
      </div>

      <!-- Main Content with Error Boundary -->
      <main
        id="main-content"
        tabindex="-1"
        class="flex-1 w-full pb-24 lg:pb-12 overflow-x-clip scroll-mt-[calc(var(--ah-nav-height)+var(--ah-demo-header-height)+1rem)] scroll-pt-[calc(var(--ah-nav-height)+var(--ah-demo-header-height)+1rem)] scroll-pb-[calc(var(--ah-demo-bottom-nav-height)+1rem)]"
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

      <!-- Mobile Bottom Nav (outside demo-header so backdrop-filter does not trap position: fixed) -->
      <nav
        class="fixed bottom-0 left-0 right-0 bg-base-200/95 backdrop-blur-lg border-t border-base-content/10 lg:hidden z-100 px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] shadow-2xl"
        aria-label="Mobile demo navigation"
      >
        <div
          class="flex justify-start sm:justify-around gap-1 px-1 py-1 overflow-x-auto no-scrollbar"
        >
          @for (group of groups; track group.label) {
            @if (group.path || group.items?.[0]?.path; as targetPath) {
              <a
                [routerLink]="targetPath"
                routerLinkActive="text-primary bg-primary/10 rounded-xl"
                [routerLinkActiveOptions]="{ exact: targetPath === '/demo' }"
                class="flex flex-col items-center gap-1 px-4 py-2 text-[10px] font-black uppercase tracking-tighter text-text-muted hover:text-base-content no-underline whitespace-nowrap transition-all"
              >
                <app-package-icon [pkg]="groupIconId(group)" [size]="20" />
                <span>{{ group.label }}</span>
              </a>
            }
          }
        </div>
      </nav>
    </div>
  `,
  styles: [
    `
      .demo-header {
        background: color-mix(in oklab, var(--c-bg-main), transparent 15%);
        backdrop-filter: blur(20px) saturate(1.4);
        border-block-end: 1px solid var(--c-border-subtle);
        box-shadow:
          0 1px 0 color-mix(in oklab, white, transparent 97%),
          0 4px 20px rgba(0, 0, 0, 0.3);
      }

      .demo-logo-link {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        text-decoration: none;
        transition: transform 150ms ease;
      }
      .demo-logo-link:active {
        transform: scale(0.95);
      }

      .demo-logo-icon {
        padding: 0.25rem;
        background: var(--c-primary-dim);
        border-radius: var(--r-lg);
        border: 1px solid color-mix(in oklab, var(--c-primary), transparent 70%);
        box-shadow: 0 0 12px color-mix(in oklab, var(--c-primary), transparent 80%);
        transition:
          border-color 150ms ease,
          box-shadow 150ms ease;
      }
      .demo-logo-link:hover .demo-logo-icon {
        border-color: color-mix(in oklab, var(--c-primary), transparent 40%);
        box-shadow: 0 0 20px color-mix(in oklab, var(--c-primary), transparent 60%);
      }

      /* ─── Nav Items ───────────────────── */
      .demo-nav-item {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        padding: 0.4rem 0.65rem;
        border-radius: 99px;
        font-size: 0.8125rem;
        font-weight: 700;
        color: var(--c-text-muted);
        text-decoration: none;
        border: 1px solid transparent;
        background: transparent;
        cursor: pointer;
        transition: all 200ms cubic-bezier(0.4, 0, 0.2, 1);
        white-space: nowrap;
      }

      @media (min-width: 1280px) {
        .demo-nav-item {
          gap: 0.5rem;
          padding: 0.45rem 0.85rem;
          font-size: 0.875rem;
        }
      }

      .demo-nav-item:hover {
        color: var(--c-text-main);
        background: color-mix(in oklab, var(--c-text-main), transparent 94%);
        border-color: var(--c-border-subtle);
      }

      .demo-nav-item--active {
        color: var(--c-primary) !important;
        background: var(--c-primary-dim) !important;
        border-color: color-mix(in oklab, var(--c-primary), transparent 70%) !important;
        box-shadow:
          0 0 16px color-mix(in oklab, var(--c-primary), transparent 80%),
          inset 0 1px 0 color-mix(in oklab, white, transparent 92%);
      }

      /* ─── Dropdown ───────────────────── */
      .demo-dropdown {
        min-width: 220px;
        padding: 0.5rem;
        background: color-mix(in oklab, var(--c-bg-surface), black 3%);
        backdrop-filter: blur(24px) saturate(1.5);
        border: 1px solid var(--c-border);
        border-radius: var(--r-2xl);
        box-shadow:
          0 24px 48px -12px rgba(0, 0, 0, 0.5),
          0 0 0 1px color-mix(in oklab, white, transparent 96%),
          0 0 40px color-mix(in oklab, var(--c-primary), transparent 92%);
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
        color: var(--c-text-muted);
        pointer-events: none;
      }

      .demo-dropdown__item {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        padding: 0.65rem 1rem;
        font-size: 0.875rem;
        font-weight: 600;
        color: var(--c-text-secondary);
        text-decoration: none;
        border-radius: var(--r-xl);
        transition: all 150ms ease;
      }

      .demo-dropdown__item:hover {
        color: var(--c-text-main);
        background: color-mix(in oklab, var(--c-text-main), transparent 93%);
      }

      .demo-dropdown__dot {
        width: 5px;
        height: 5px;
        border-radius: 99px;
        background: var(--c-border);
        transition: all 150ms ease;
        flex-shrink: 0;
      }

      .demo-dropdown__item:hover .demo-dropdown__dot {
        background: var(--c-primary);
        box-shadow: 0 0 8px color-mix(in oklab, var(--c-primary), transparent 50%);
      }

      .demo-dropdown__item--active {
        color: var(--c-primary) !important;
        background: var(--c-primary-dim) !important;
      }

      .demo-dropdown__item--active .demo-dropdown__dot {
        background: var(--c-primary);
        box-shadow: 0 0 8px color-mix(in oklab, var(--c-primary), transparent 50%);
      }
    `,
  ],
})
export class DemoLayoutComponent {
  protected readonly groups = DEMO_GROUPS;
  protected dropdownOpen = signal<string | null>(null);
  protected readonly openGroup = this.dropdownOpen;
  private closeTimeout: ReturnType<typeof setTimeout> | null = null;
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly activeMenu = viewChild(RovingFocusDirective);

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  protected readonly contextualDocsLink = computed<{ route: string; label: string }>(() => {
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
    return { route: '/docs', label: 'Docs' };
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
    const url = this.router.url;
    return group.items.some((item) => url.startsWith(item.path));
  }

  protected reload(): void {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  }
}
