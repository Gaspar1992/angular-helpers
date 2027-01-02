import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { PackageIconComponent } from '../../shared/components/package-icon/package-icon.component';
import { DialogFocusTrapDirective } from '../../shared/directives/dialog-focus-trap.directive';
import { HorizontalScrollButtonDirective } from '../../shared/directives/horizontal-scroll-button.directive';
import { HorizontalScrollStripDirective } from '../../shared/directives/horizontal-scroll-strip.directive';
import { WidgetErrorFallbackComponent } from '../../shared/components/widget-error-fallback/widget-error-fallback.component';
import { ResetBoundaryOnNavDirective } from '../../shared/directives/reset-boundary-on-nav.directive';
import { RovingFocusDirective } from '../../shared/directives/roving-focus.directive';
import { PackageManagerSwitcherComponent } from '../../shared/components/package-manager-switcher/package-manager-switcher.component';
import { ShareActionsComponent } from '../../shared/components/share-actions/share-actions.component';
import { SiteFooterComponent } from '../../shared/components/site-footer/site-footer.component';
import { getDemoPackageContext, type DemoPackageContext } from '../config/demo.config';
import { DemoStylesComponent } from '../services/demo-styles.component';

interface DemoSubItem {
  path: string;
  label: string;
}

interface DemoGroup {
  path?: string;
  label: string;
  icon: string;
  iconId?: string;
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
  { path: '/demo/ai', label: 'AI', icon: '✦' },
  {
    label: 'Tooling',
    icon: '🛠️',
    iconId: 'schematics',
    items: [
      { path: '/demo/core', label: 'Core' },
      { path: '/demo/testing', label: 'Testing' },
      { path: '/demo/schematics', label: 'Schematics' },
    ],
  },
];

const FOCUSABLE_CONTROL_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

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
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    PackageIconComponent,
    DialogFocusTrapDirective,
    HorizontalScrollButtonDirective,
    HorizontalScrollStripDirective,
    WidgetErrorFallbackComponent,
    ResetBoundaryOnNavDirective,
    RovingFocusDirective,
    PackageManagerSwitcherComponent,
    ShareActionsComponent,
    SiteFooterComponent,
    DemoStylesComponent,
  ],
  host: {
    '(document:keydown.escape)': 'onDocumentEscape()',
    '(document:click)': 'onDocumentClick($event)',
  },
  template: `
    <app-demo-styles />
    <div
      class="min-h-dvh bg-base-100 text-base-content flex flex-col font-sans selection:bg-primary/30"
    >
      <!-- Desktop Slim Subnav (hidden below lg) -->
      <div
        #desktopHeader
        role="region"
        aria-label="Demo controls"
        class="demo-header hidden lg:block sticky top-[56px] z-[90] h-[44px]"
      >
        <div class="max-width-container h-full flex items-center justify-between gap-2 xl:gap-3">
          <div class="min-w-0 flex-1 flex items-center gap-1">
            @if (desktopNavScroll.hasOverflow()) {
              <button
                type="button"
                class="w-7 h-7 shrink-0 rounded-lg flex items-center justify-center border border-border-control bg-base-100/75 text-base-content/80 transition-colors not-aria-disabled:hover:bg-base-content/10 not-aria-disabled:hover:text-base-content focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary aria-disabled:opacity-35 aria-disabled:bg-base-200/40 aria-disabled:cursor-not-allowed cursor-pointer"
                data-testid="demo-nav-scroll-left"
                aria-label="Scroll demo sections left"
                [appHorizontalScrollButton]="desktopNavScroll"
                direction="left"
              >
                <svg
                  aria-hidden="true"
                  xmlns="http://www.w3.org/2000/svg"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.25"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>
            }

            <nav
              #desktopNavScroll="appHorizontalScroll"
              appHorizontalScroll
              class="demo-nav-scroll flex-1 min-w-0 flex items-center gap-0.5 overflow-x-auto no-scrollbar scroll-px-6"
              [class.demo-nav-scroll--fade-right]="
                desktopNavScroll.canScrollRight() && !desktopNavScroll.canScrollLeft()
              "
              [class.demo-nav-scroll--fade-left]="
                desktopNavScroll.canScrollLeft() && !desktopNavScroll.canScrollRight()
              "
              [class.demo-nav-scroll--fade-both]="
                desktopNavScroll.canScrollLeft() && desktopNavScroll.canScrollRight()
              "
              aria-label="Demo sections"
              (scroll)="onDesktopNavScroll()"
              (focusin)="onDesktopNavFocusIn($event, desktopNavScroll)"
            >
              @for (group of groups; track group.label) {
                @if (group.items) {
                  <!-- Dropdown Group -->
                  <div
                    class="relative shrink-0"
                    tabindex="-1"
                    data-demo-dropdown-root
                    (mouseenter)="openDropdown(group.label, menuTrigger)"
                    (mouseleave)="scheduleClose(group.label)"
                    (keydown.escape)="closeMenuAndRestoreFocus(menuTrigger)"
                  >
                    <button
                      #menuTrigger
                      type="button"
                      class="demo-nav-item"
                      [class.demo-nav-item--active]="isActiveGroup(group)"
                      [attr.aria-expanded]="openGroup() === group.label"
                      [attr.aria-controls]="
                        openGroup() === group.label ? 'desktop-dropdown-menu' : null
                      "
                      aria-haspopup="menu"
                      (click)="toggleGroup(group.label, menuTrigger)"
                      (keydown.tab)="onTriggerTab($event, group.label)"
                      (keydown.arrowDown)="
                        $event.preventDefault(); openMenuAndFocusFirst(group.label, menuTrigger)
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
                  </div>
                } @else {
                  <!-- Simple Link -->
                  <a
                    [routerLink]="group.path"
                    routerLinkActive="demo-nav-item--active"
                    ariaCurrentWhenActive="page"
                    [routerLinkActiveOptions]="{ exact: group.path === '/demo' }"
                    class="demo-nav-item shrink-0"
                  >
                    <app-package-icon [pkg]="groupIconId(group)" [size]="15" />
                    <span>{{ group.label }}</span>
                  </a>
                }
              }
            </nav>

            @if (desktopNavScroll.hasOverflow()) {
              <button
                type="button"
                class="w-7 h-7 shrink-0 rounded-lg flex items-center justify-center border border-border-control bg-base-100/75 text-base-content/80 transition-colors not-aria-disabled:hover:bg-base-content/10 not-aria-disabled:hover:text-base-content focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary aria-disabled:opacity-35 aria-disabled:bg-base-200/40 aria-disabled:cursor-not-allowed cursor-pointer"
                data-testid="demo-nav-scroll-right"
                aria-label="Scroll demo sections right"
                [appHorizontalScrollButton]="desktopNavScroll"
                direction="right"
              >
                <svg
                  aria-hidden="true"
                  xmlns="http://www.w3.org/2000/svg"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.25"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>
            }
          </div>

          <!-- Contextual Package Docs, Quick Install & Share Actions -->
          <div
            class="relative flex items-center gap-1.5 xl:gap-2 shrink-0"
            data-install-popover-root
          >
            <app-share-actions
              [title]="shareTitle()"
              [url]="currentUrl()"
              subject="demo"
              [compact]="true"
              [iconOnly]="true"
              utmCampaign="demo-share"
            />

            <a
              [routerLink]="activePackage().docsLink"
              class="demo-action-link"
              data-testid="demo-contextual-docs"
              [attr.aria-label]="
                activePackage().isPackageDemo ? 'Docs for ' + activePackage().packageTitle : 'Docs'
              "
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path
                  d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"
                />
              </svg>
              <span>Docs</span>
            </a>

            @if (activePackage().isPackageDemo) {
              <button
                #desktopInstallTrigger
                type="button"
                class="demo-action-install"
                data-testid="demo-contextual-install"
                aria-haspopup="dialog"
                [attr.aria-controls]="
                  installPopoverSource() === 'desktop' ? 'demo-install-popover' : null
                "
                [attr.aria-expanded]="installPopoverSource() === 'desktop'"
                (click)="toggleInstallPopover('desktop')"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="4 17 10 11 4 5" />
                  <line x1="12" x2="20" y1="19" y2="19" />
                </svg>
                <span>Install</span>
              </button>

              @if (installPopoverSource() === 'desktop') {
                <ng-container
                  [ngTemplateOutlet]="installPopover"
                  [ngTemplateOutletContext]="{ $implicit: 'desktop' }"
                />
              }
            }
          </div>
        </div>

        @if (activeDropdownGroup(); as activeGroup) {
          <div
            class="absolute top-full -translate-x-1/2 pt-2 z-110"
            [style.left.px]="dropdownLeftPx()"
            data-demo-dropdown-root
            (mouseenter)="cancelClose()"
            (mouseleave)="scheduleClose(activeGroup.label)"
          >
            <div
              #desktopDropdownMenu
              id="desktop-dropdown-menu"
              class="demo-dropdown"
              role="menu"
              tabindex="-1"
              [attr.aria-label]="activeGroup.label"
              appRovingFocus="vertical"
              [manageTabindex]="true"
              (keydown.escape)="closeActiveMenuAndRestoreFocus($event)"
              (keydown.tab)="onDropdownMenuTab($event)"
              (keydown.shift.tab)="onDropdownMenuTab($event)"
            >
              <div class="demo-dropdown__label" role="presentation" aria-hidden="true">
                {{ activeGroup.label }}
              </div>
              @for (item of activeGroup.items; track item.path; let i = $index) {
                <a
                  [routerLink]="item.path"
                  routerLinkActive="demo-dropdown__item--active"
                  ariaCurrentWhenActive="page"
                  class="demo-dropdown__item"
                  role="menuitem"
                  [attr.tabindex]="i === 0 ? 0 : -1"
                  (click)="closeDropdown()"
                >
                  <span class="demo-dropdown__dot" aria-hidden="true"></span>
                  {{ item.label }}
                </a>
              }
            </div>
          </div>
        }
      </div>

      <!-- Main Content with Error Boundary -->
      <main
        id="main-content"
        tabindex="-1"
        class="flex-1 w-full pb-12 overflow-x-clip scroll-mt-[calc(var(--ah-nav-height)+var(--ah-demo-header-height)+1rem)] scroll-pt-[calc(var(--ah-nav-height)+var(--ah-demo-header-height)+1rem)]"
      >
        <!-- Mobile Compact Utility Bar (child demo routes only) -->
        @if (!isDemoHome()) {
          <nav
            class="lg:hidden max-width-container px-4 mt-1.5 relative"
            aria-label="Mobile demo navigation"
            [attr.data-testid]="activePackage().isPackageDemo ? 'mobile-contextual-bar' : null"
            data-install-popover-root
          >
            <div
              class="flex items-center justify-between gap-2 px-1.5 py-1 rounded-2xl bg-base-200/80 border border-base-content/10"
            >
              <button
                #mobileSheetTrigger
                type="button"
                class="mobile-switcher__pill flex-1 min-w-0"
                data-testid="mobile-active-demo"
                [attr.aria-expanded]="mobileSheetOpen()"
                [attr.aria-controls]="mobileSheetOpen() ? 'mobile-demos-sheet' : null"
                aria-haspopup="dialog"
                [attr.aria-label]="'Switch demo, current: ' + activeDemo().label"
                (click)="openMobileSheet()"
              >
                <span class="flex items-center gap-1.5 min-w-0">
                  <app-package-icon [pkg]="activeDemo().iconId" [size]="15" class="shrink-0" />
                  <span class="truncate">{{ activeDemo().label }}</span>
                </span>
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.4"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  class="shrink-0 opacity-60 transition-transform"
                  [class.rotate-180]="mobileSheetOpen()"
                  aria-hidden="true"
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>

              @if (activePackage().isPackageDemo) {
                <div class="flex items-center gap-1.5 shrink-0">
                  <button
                    #mobileInstallTrigger
                    type="button"
                    class="mobile-utility__install"
                    data-testid="mobile-contextual-install"
                    aria-haspopup="dialog"
                    [attr.aria-controls]="
                      installPopoverSource() === 'mobile' ? 'mobile-install-popover' : null
                    "
                    [attr.aria-expanded]="installPopoverSource() === 'mobile'"
                    (click)="toggleInstallPopover('mobile')"
                  >
                    <span>Install</span>
                  </button>
                  <div class="relative" data-mobile-overflow-root>
                    <button
                      #mobileOverflowTrigger
                      type="button"
                      class="mobile-utility__overflow"
                      data-testid="mobile-overflow-trigger"
                      aria-label="More actions: Docs, Share, and Copy link"
                      aria-haspopup="menu"
                      [attr.aria-expanded]="mobileOverflowOpen()"
                      [attr.aria-controls]="mobileOverflowOpen() ? 'mobile-overflow-menu' : null"
                      (click)="toggleMobileOverflow()"
                      (keydown.arrowDown)="
                        $event.preventDefault(); openMobileOverflowAndFocusFirst()
                      "
                    >
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                        aria-hidden="true"
                      >
                        <circle cx="5" cy="12" r="1.8" />
                        <circle cx="12" cy="12" r="1.8" />
                        <circle cx="19" cy="12" r="1.8" />
                      </svg>
                    </button>

                    @if (mobileOverflowOpen()) {
                      <div
                        #mobileOverflowMenu
                        id="mobile-overflow-menu"
                        class="mobile-overflow-menu absolute top-full right-0 mt-2 z-120 flex flex-col gap-1"
                        data-testid="mobile-overflow-menu"
                        role="menu"
                        aria-label="More actions"
                        appRovingFocus="vertical"
                        [manageTabindex]="true"
                      >
                        <a
                          [routerLink]="activePackage().docsLink"
                          role="menuitem"
                          tabindex="0"
                          class="flex w-full items-center justify-between gap-2 min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold text-base-content/90 hover:bg-base-content/5 hover:text-primary no-underline transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                          data-testid="mobile-contextual-docs"
                          [attr.aria-label]="'Docs for ' + activePackage().packageTitle"
                          (click)="closeMobileOverflow()"
                        >
                          <span>Docs</span>
                        </a>
                        <app-share-actions
                          [title]="shareTitle()"
                          [url]="currentUrl()"
                          subject="demo"
                          [compact]="true"
                          layout="menu"
                          utmCampaign="demo-share"
                          (actionCompleted)="closeMobileOverflow(true)"
                        />
                      </div>
                    }
                  </div>
                </div>
              }
            </div>

            @if (activePackage().isPackageDemo && installPopoverSource() === 'mobile') {
              <ng-container
                [ngTemplateOutlet]="installPopover"
                [ngTemplateOutletContext]="{ $implicit: 'mobile' }"
              />
            }
          </nav>
        }
        @boundary {
          <router-outlet />
        } @error (let err) {
          <div class="max-width-container py-12 px-4" [appResetBoundaryOnNav]="$reset">
            <app-widget-error-fallback
              [error]="err"
              fallbackTitle="Unable to load demo environment"
              homeLink="/demo"
              homeLabel="Back to Demos"
              (retry)="$reset()"
              (homeClick)="$reset()"
            />
          </div>
        }
      </main>

      <app-site-footer variant="compact" />

      <!-- Mobile All Demos Slide-Up Sheet -->
      @if (mobileSheetOpen()) {
        <div class="fixed inset-0 z-[150] lg:hidden flex items-end">
          <!-- design-token-allow: modal-scrim -->
          <div
            class="fixed inset-0 bg-black/65 backdrop-blur-sm"
            data-testid="mobile-sheet-backdrop"
            aria-hidden="true"
            data-dialog-backdrop
            (click)="closeMobileSheet()"
          ></div>

          <div
            id="mobile-demos-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mobile-demos-sheet-title"
            [appDialogFocusTrap]="mobileSheetOpen()"
            [restoreFocus]="false"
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
      <!-- Shared Install Popover Template -->
      <ng-template #installPopover let-source>
        <div
          [id]="source === 'desktop' ? 'demo-install-popover' : 'mobile-install-popover'"
          role="dialog"
          aria-modal="true"
          [appDialogFocusTrap]="installPopoverSource() === source"
          [restoreFocus]="false"
          [attr.aria-label]="'Install ' + activePackage().npmPackage"
          [class]="
            source === 'desktop'
              ? 'demo-install-popover absolute top-full right-0 mt-2 z-120'
              : 'demo-install-popover mt-2'
          "
          [attr.data-testid]="
            source === 'desktop' ? 'demo-install-popover' : 'mobile-install-popover'
          "
        >
          <div
            [class]="
              source === 'desktop'
                ? 'flex items-center justify-between gap-3 mb-2.5'
                : 'flex items-center justify-between gap-3 mb-2'
            "
          >
            <code class="text-xs font-mono font-semibold text-primary truncate">
              {{ activePackage().npmPackage }}
            </code>
            <button
              #installPopoverClose
              type="button"
              class="demo-install-popover__close"
              aria-label="Close install popover"
              (click)="closeInstallPopover(true)"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="14"
                height="14"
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
          <app-package-manager-switcher
            [pkg]="activePackage().npmPackage"
            [compact]="true"
            [stacked]="true"
            [embedded]="true"
          />
        </div>
      </ng-template>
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
      .demo-nav-scroll--fade-right {
        mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent);
      }

      .demo-nav-scroll--fade-left {
        mask-image: linear-gradient(to right, transparent, #000 28px);
      }

      .demo-nav-scroll--fade-both {
        mask-image: linear-gradient(
          to right,
          transparent,
          #000 28px,
          #000 calc(100% - 28px),
          transparent
        );
      }

      .demo-nav-item {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        padding: 0.28rem 0.45rem;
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
          gap: 0.3rem;
          padding: 0.3rem 0.5rem;
          font-size: 0.75rem;
        }
      }

      /* ─── Contextual Docs & Install Actions ───────────── */
      .demo-action-link {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        padding: 0.3rem 0.65rem;
        border-radius: 99px;
        font-size: 0.75rem;
        font-weight: 600;
        color: var(--ah-text-secondary);
        background: color-mix(in oklab, var(--ah-text-main), transparent 95%);
        border: 1px solid var(--ah-border-control);
        text-decoration: none;
        transition: all 150ms ease;
        white-space: nowrap;
      }

      .demo-action-link:hover {
        color: var(--ah-text-main);
        background: color-mix(in oklab, var(--ah-text-main), transparent 90%);
      }

      .demo-action-install {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        padding: 0.3rem 0.7rem;
        border-radius: 99px;
        font-size: 0.75rem;
        font-weight: 700;
        color: var(--ah-primary);
        background: var(--ah-primary-dim);
        border: 1px solid var(--ah-border-control);
        cursor: pointer;
        transition: all 150ms ease;
        white-space: nowrap;
      }

      .demo-action-install:hover {
        background: color-mix(in oklab, var(--ah-primary), transparent 80%);
        border-color: var(--ah-primary);
      }

      .demo-install-popover {
        padding: 0.85rem;
        background: var(--ah-bg-elevated);
        border: 1px solid var(--ah-border);
        border-radius: var(--ah-radius-2xl);
        box-shadow:
          0 24px 48px -12px rgba(0, 0, 0, 0.55),
          0 0 0 1px color-mix(in oklab, white, transparent 96%);
        animation: dropdown-enter 180ms cubic-bezier(0.16, 1, 0.3, 1);
      }

      @media (min-width: 1024px) {
        .demo-install-popover {
          min-width: 28rem;
          width: max-content;
          max-width: calc(100vw - 2rem);
        }
      }

      .demo-install-popover__close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        border-radius: 99px;
        color: var(--ah-text-muted);
        background: color-mix(in oklab, var(--ah-text-main), transparent 94%);
        border: 1px solid var(--ah-border-control);
        cursor: pointer;
        transition: all 150ms ease;
      }

      .demo-install-popover__close:hover {
        color: var(--ah-text-main);
        background: color-mix(in oklab, var(--ah-text-main), transparent 88%);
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

      /* ─── Mobile Compact Utility Bar ───────────────────── */
      .mobile-switcher__pill,
      .mobile-utility__install,
      .mobile-utility__overflow {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 40px;
        border-radius: 99px;
        font-size: 0.75rem;
        white-space: nowrap;
        cursor: pointer;
        transition: all 150ms ease;
      }

      .mobile-switcher__pill,
      .mobile-utility__overflow {
        background: color-mix(in oklab, var(--ah-text-main), transparent 95%);
        border: 1px solid var(--ah-border-control);
        color: var(--ah-text-secondary);
      }

      .mobile-switcher__pill:hover,
      .mobile-utility__overflow:hover {
        color: var(--ah-text-main);
        background: color-mix(in oklab, var(--ah-text-main), transparent 90%);
      }

      .mobile-switcher__pill {
        justify-content: space-between;
        gap: 0.4rem;
        padding: 0 0.75rem;
        font-size: 0.8125rem;
        font-weight: 700;
        color: var(--ah-text-main);
      }

      .mobile-utility__install {
        padding: 0 0.75rem;
        font-weight: 700;
        color: var(--ah-primary);
        background: var(--ah-primary-dim);
        border: 1px solid var(--ah-border-control);
      }

      .mobile-utility__install:hover {
        background: color-mix(in oklab, var(--ah-primary), transparent 80%);
        border-color: var(--ah-primary);
      }

      .mobile-utility__overflow {
        min-width: 40px;
      }

      .mobile-overflow-menu {
        min-width: 11rem;
        padding: 0.375rem;
        background: var(--ah-bg-elevated);
        border: 1px solid var(--ah-border);
        border-radius: var(--ah-radius-2xl);
        box-shadow: 0 20px 40px -12px rgba(0, 0, 0, 0.45);
        animation: dropdown-enter 160ms cubic-bezier(0.16, 1, 0.3, 1);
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
        border-radius: var(--ah-radius-xl);
        color: var(--ah-text-muted);
        background: color-mix(in oklab, var(--ah-text-main), transparent 95%);
        border: 1px solid var(--ah-border-control);
        transition: all 150ms ease;
      }

      .mobile-sheet__close:hover {
        color: var(--ah-text-main);
        background: color-mix(in oklab, var(--ah-text-main), transparent 90%);
      }

      .mobile-sheet__group {
        padding: 0.5rem 0.25rem;
        border-radius: var(--ah-radius-2xl);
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
        border-radius: var(--ah-radius-xl);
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
        .demo-install-popover,
        .mobile-overflow-menu,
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
  protected readonly dropdownLeftPx = signal(0);
  protected readonly activeDropdownGroup = computed(() => {
    const open = this.dropdownOpen();
    if (!open) return null;
    return this.groups.find((group) => group.items && group.label === open) ?? null;
  });
  protected readonly mobileSheetOpen = signal(false);
  protected readonly mobileOverflowOpen = signal(false);
  protected readonly installPopoverSource = signal<'desktop' | 'mobile' | null>(null);

  private closeTimeout: ReturnType<typeof setTimeout> | null = null;
  private activeDropdownTrigger: HTMLButtonElement | null = null;
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly desktopHeader = viewChild<ElementRef<HTMLElement>>('desktopHeader');
  private readonly desktopNavScroll = viewChild('desktopNavScroll', {
    read: HorizontalScrollStripDirective,
  });
  private readonly desktopNavElement = viewChild('desktopNavScroll', {
    read: ElementRef,
  });
  private readonly activeMenu = viewChild('desktopDropdownMenu', {
    read: RovingFocusDirective,
  });
  private readonly mobileOverflowMenu = viewChild('mobileOverflowMenu', {
    read: RovingFocusDirective,
  });
  private readonly mobileSheetTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('mobileSheetTrigger');
  private readonly mobileSheetClose = viewChild<ElementRef<HTMLButtonElement>>('mobileSheetClose');
  private readonly desktopInstallTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('desktopInstallTrigger');
  private readonly mobileInstallTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('mobileInstallTrigger');
  private readonly mobileOverflowTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('mobileOverflowTrigger');
  private readonly installPopoverClose =
    viewChild<ElementRef<HTMLButtonElement>>('installPopoverClose');

  protected readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  protected readonly isDemoHome = computed(() => matchesRoute(this.currentUrl(), '/demo', true));

  protected readonly activePackage = computed<DemoPackageContext>(() =>
    getDemoPackageContext(this.currentUrl()),
  );

  protected readonly shareTitle = computed(() =>
    this.activePackage().isPackageDemo
      ? `${this.activePackage().packageTitle} Demo`
      : 'Angular Helpers Demos',
  );

  protected readonly activeDemo = computed<{ label: string; iconId: string }>(() => {
    const url = this.currentUrl();
    for (const group of this.groups) {
      if (group.items) {
        const matchedItem = group.items.find((item) => matchesRoute(url, item.path));
        if (matchedItem) {
          const itemIconId = group.path
            ? this.groupIconId(group)
            : matchedItem.path.replace(/^\/demo\//, '');
          return { label: matchedItem.label, iconId: itemIconId };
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
        this.closeDropdown();
        this.installPopoverSource.set(null);
        this.mobileOverflowOpen.set(false);
        if (this.mobileSheetOpen()) {
          this.closeMobileSheet();
        }
      });

    effect((onCleanup) => {
      this.currentUrl();
      const strip = this.desktopNavScroll();
      const navEl = this.desktopNavElement()?.nativeElement as HTMLElement | undefined;
      if (!strip || !navEl) return;

      let cancelled = false;
      const renderRef = afterNextRender(
        () => {
          queueMicrotask(() => {
            if (cancelled) return;
            const activeItem = navEl.querySelector<HTMLElement>('.demo-nav-item--active');
            if (activeItem) {
              strip.scrollElementIntoView(activeItem);
            } else {
              strip.refresh();
            }
          });
        },
        { injector: this.injector },
      );

      onCleanup(() => {
        cancelled = true;
        renderRef.destroy();
      });
    });
  }

  protected groupIconId(group: {
    path?: string;
    iconId?: string;
    items?: readonly { path: string }[];
  }): string {
    if (group.iconId) return group.iconId;
    const raw = group.path ?? group.items?.[0]?.path ?? '/demo';
    if (raw === '/demo') return 'home';
    return raw.replace(/^\/demo\//, '');
  }

  protected toggleGroup(label: string, trigger?: HTMLButtonElement): void {
    this.cancelClose();
    if (this.dropdownOpen() === label) {
      this.closeDropdown();
      return;
    }
    this.openMenuAndFocusFirst(label, trigger);
  }

  protected onTriggerTab(event: Event, label: string): void {
    if (this.dropdownOpen() !== label) return;
    if (event instanceof KeyboardEvent && event.shiftKey) return;
    const menu = this.activeMenu();
    if (!menu) return;
    event.preventDefault();
    menu.focusFirst();
  }

  protected onDropdownMenuTab(event: Event): void {
    if (this.dropdownOpen() === null) return;
    event.preventDefault();
    const isShiftTab = event instanceof KeyboardEvent && event.shiftKey;
    const trigger = this.activeDropdownTrigger;
    this.closeDropdown();

    if (!trigger?.isConnected) {
      return;
    }

    if (isShiftTab) {
      trigger.focus();
      return;
    }

    const nextFocusable = this.findNextFocusableInDesktopHeader(trigger);
    (nextFocusable ?? trigger).focus();
  }

  private findNextFocusableInDesktopHeader(trigger: HTMLButtonElement): HTMLElement | null {
    const headerEl = this.desktopHeader()?.nativeElement;
    if (!headerEl) return null;

    const view = headerEl.ownerDocument.defaultView;
    const focusables = Array.from(
      headerEl.querySelectorAll<HTMLElement>(FOCUSABLE_CONTROL_SELECTOR),
    ).filter((el) => {
      if (el.closest('#desktop-dropdown-menu')) return false;
      if (el.hasAttribute('disabled') || el.hasAttribute('hidden')) return false;
      if (el.getAttribute('tabindex') === '-1') return false;
      if (el.closest('[hidden], [inert]')) return false;
      if (view) {
        const style = view.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
      }
      return true;
    });

    const triggerIndex = focusables.indexOf(trigger);
    if (triggerIndex === -1 || triggerIndex >= focusables.length - 1) {
      return null;
    }
    return focusables[triggerIndex + 1];
  }

  protected openDropdown(label: string, trigger?: HTMLButtonElement): void {
    this.cancelClose();
    if (trigger) {
      this.activeDropdownTrigger = trigger;
      this.updateDropdownPosition(trigger);
    }
    this.dropdownOpen.set(label);
  }

  protected openMenuAndFocusFirst(label: string, trigger?: HTMLButtonElement): void {
    this.openDropdown(label, trigger);
    afterNextRender(
      () => {
        this.activeMenu()?.focusFirst();
      },
      { injector: this.injector },
    );
  }

  protected closeDropdown(): void {
    this.cancelClose();
    this.dropdownOpen.set(null);
    this.activeDropdownTrigger = null;
  }

  protected closeMenuAndRestoreFocus(trigger: HTMLButtonElement): void {
    if (this.dropdownOpen() !== null) {
      this.closeDropdown();
      trigger.focus();
    }
  }

  protected closeActiveMenuAndRestoreFocus(event?: Event): void {
    if (this.dropdownOpen() !== null) {
      event?.stopPropagation();
      const trigger = this.activeDropdownTrigger;
      this.closeDropdown();
      if (trigger?.isConnected) {
        trigger.focus();
      }
    }
  }

  protected onDesktopNavScroll(): void {
    if (this.dropdownOpen() !== null) {
      this.closeDropdown();
    }
  }

  protected onDesktopNavFocusIn(
    event: FocusEvent,
    scrollStrip: HorizontalScrollStripDirective,
  ): void {
    const target = event.target;
    if (target instanceof HTMLElement && target.classList.contains('demo-nav-item')) {
      scrollStrip.scrollElementIntoView(target);
    }
  }

  protected scheduleClose(_label: string): void {
    this.cancelClose();
    this.closeTimeout = setTimeout(() => {
      this.closeDropdown();
    }, 150);
  }

  private updateDropdownPosition(trigger: HTMLButtonElement): void {
    const headerEl = this.desktopHeader()?.nativeElement;
    if (!headerEl) return;

    const headerRect = headerEl.getBoundingClientRect();
    const triggerRect = trigger.getBoundingClientRect();
    const center = triggerRect.left + triggerRect.width / 2 - headerRect.left;
    const halfPanelWidth = 116;

    if (headerRect.width > halfPanelWidth * 2) {
      const clamped = Math.min(Math.max(center, halfPanelWidth), headerRect.width - halfPanelWidth);
      this.dropdownLeftPx.set(Math.round(clamped));
    } else {
      this.dropdownLeftPx.set(Math.round(center));
    }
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
    this.installPopoverSource.set(null);
    this.mobileOverflowOpen.set(false);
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
    afterNextRender(
      () => {
        const trigger = this.mobileSheetTrigger()?.nativeElement;
        if (trigger?.isConnected) {
          trigger.focus();
        }
      },
      { injector: this.injector },
    );
  }

  protected toggleMobileOverflow(): void {
    this.dropdownOpen.set(null);
    this.installPopoverSource.set(null);
    const opening = !this.mobileOverflowOpen();
    this.mobileOverflowOpen.set(opening);
    if (opening) {
      afterNextRender(
        () => {
          this.mobileOverflowMenu()?.focusFirst();
        },
        { injector: this.injector },
      );
    }
  }

  protected openMobileOverflowAndFocusFirst(): void {
    this.dropdownOpen.set(null);
    this.installPopoverSource.set(null);
    this.mobileOverflowOpen.set(true);
    afterNextRender(
      () => {
        this.mobileOverflowMenu()?.focusFirst();
      },
      { injector: this.injector },
    );
  }

  protected closeMobileOverflow(restoreFocus = false): void {
    if (!this.mobileOverflowOpen()) return;
    this.mobileOverflowOpen.set(false);
    if (restoreFocus) {
      afterNextRender(
        () => {
          const trigger = this.mobileOverflowTrigger()?.nativeElement;
          if (trigger?.isConnected) {
            trigger.focus();
          }
        },
        { injector: this.injector },
      );
    }
  }

  protected toggleInstallPopover(source: 'desktop' | 'mobile'): void {
    if (!this.activePackage().isPackageDemo) return;
    this.dropdownOpen.set(null);
    this.mobileOverflowOpen.set(false);
    const opening = this.installPopoverSource() !== source;
    this.installPopoverSource.set(opening ? source : null);
    if (opening) {
      afterNextRender(
        () => {
          this.installPopoverClose()?.nativeElement.focus();
        },
        { injector: this.injector },
      );
    }
  }

  protected closeInstallPopover(restoreFocus = false): void {
    const source = this.installPopoverSource();
    if (!source) return;
    this.installPopoverSource.set(null);
    if (restoreFocus) {
      afterNextRender(
        () => {
          const trigger =
            source === 'desktop'
              ? this.desktopInstallTrigger()?.nativeElement
              : this.mobileInstallTrigger()?.nativeElement;
          if (trigger?.isConnected) {
            trigger.focus();
          }
        },
        { injector: this.injector },
      );
    }
  }

  protected onDocumentClick(event: Event): void {
    const target = event.target;
    if (this.mobileOverflowOpen()) {
      if (!(target instanceof Element && target.closest('[data-mobile-overflow-root]'))) {
        this.mobileOverflowOpen.set(false);
      }
    }
    if (this.installPopoverSource()) {
      if (!(target instanceof Element && target.closest('[data-install-popover-root]'))) {
        this.installPopoverSource.set(null);
      }
    }
    if (this.dropdownOpen() !== null) {
      if (!(target instanceof Element && target.closest('[data-demo-dropdown-root]'))) {
        this.closeDropdown();
      }
    }
  }

  protected onDocumentEscape(): void {
    if (this.mobileOverflowOpen()) {
      this.closeMobileOverflow(true);
      return;
    }
    if (this.installPopoverSource()) {
      this.closeInstallPopover(true);
      return;
    }
    if (this.mobileSheetOpen()) {
      this.closeMobileSheet();
      return;
    }
    if (this.dropdownOpen() !== null) {
      this.closeDropdown();
    }
  }
}
