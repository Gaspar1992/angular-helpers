import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  PLATFORM_ID,
  afterNextRender,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
  Router,
  ActivatedRoute,
  NavigationEnd,
  Scroll,
} from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import {
  DOCS_NAV_LIBRARIES,
  getNavLibrariesForVersion,
  type NavSection,
} from '../config/docs-nav.data';
import { GETTING_STARTED_GUIDE_ITEMS, type GuideNavItem } from '../config/getting-started.data';
import { PACKAGES } from '../../core/config/packages.data';
import { LiveAnnouncerService, WINDOW } from '@angular-helpers/browser-web-apis';
import { DocsVersionService, AngularVersion } from '../services/docs-version.service';
import type { ServiceDetailResolution } from '../services/service-detail.resolver';
import { VersionDropdownComponent } from '../shared/version-dropdown.component';
import { PackageSwitcherComponent } from '../shared/package-switcher/package-switcher.component';
import { VitalsPanelComponent } from './vitals-panel.component';
import { DocsHistoryService } from '../services/docs-history.service';
import { DocsMarkdownService } from '../services/docs-markdown.service';
import { GettingStartedSectionService } from '../services/getting-started-section.service';
import { DOCS_DEMO_RESOLVER, type DocsDemoSection } from '../services/docs-demo-registry';
import { resolveDocsSourceUrl } from '../data/docs-source-map.generated';
import { ExternalLinkIconComponent } from '../../shared/components/external-link-icon/external-link-icon.component';
import { PackageIconComponent } from '../../shared/components/package-icon/package-icon.component';
import { WidgetErrorFallbackComponent } from '../../shared/components/widget-error-fallback/widget-error-fallback.component';
import { SiteFooterComponent } from '../../shared/components/site-footer/site-footer.component';
import { injectClipboardCopy } from '../../shared/utils/clipboard-copy';
import { ResetBoundaryOnNavDirective } from '../../shared/directives/reset-boundary-on-nav.directive';
import { DialogFocusTrapDirective } from '../../shared/directives/dialog-focus-trap.directive';
import { FocusHandoffDirective } from '../../shared/directives/focus-handoff.directive';

const BASE_SIDEBAR_STICKY_HEIGHT = 109;
const LIBRARY_SIDEBAR_STICKY_HEIGHT = 195;

@Component({
  selector: 'app-docs-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onEscapeKey($event)',
  },
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    VersionDropdownComponent,
    PackageSwitcherComponent,
    VitalsPanelComponent,
    PackageIconComponent,
    ExternalLinkIconComponent,
    WidgetErrorFallbackComponent,
    SiteFooterComponent,
    ResetBoundaryOnNavDirective,
    DialogFocusTrapDirective,
    FocusHandoffDirective,
  ],
  template: `
    <div
      class="relative flex min-h-[calc(100dvh-var(--app-header-offset,var(--ah-nav-height,56px)))] lg:h-[calc(100dvh-var(--app-header-offset,var(--ah-nav-height,56px)))] lg:overflow-hidden bg-base-100 text-base-content font-sans selection:bg-primary/30"
    >
      <!-- Unified Documentation Sidebar -->
      <aside
        #firstSidebar
        [attr.role]="isMobileDrawerOpen() ? 'dialog' : null"
        [attr.aria-modal]="isMobileDrawerOpen() ? 'true' : null"
        [appDialogFocusTrap]="isMobileDrawerOpen()"
        [restoreFocus]="false"
        [attr.aria-label]="
          activeLibrary() ? activeLibrary()!.label + ' documentation' : 'Documentation navigation'
        "
        class="fixed top-[var(--ah-nav-height,56px)] bottom-0 lg:sticky lg:top-0 lg:bottom-auto lg:h-full w-64 max-w-[85vw] lg:max-w-none z-50 bg-base-100 border-r border-border-subtle flex flex-col overflow-y-auto lg:overscroll-contain no-scrollbar scroll-pt-[calc(var(--ah-docs-sidebar-sticky-height,109px)+0.75rem)] scroll-pb-4 transition-all duration-300 -left-72 lg:left-0 shadow-2xl lg:shadow-none shrink-0"
        [style.--ah-docs-sidebar-sticky-height.px]="sidebarStickyHeight()"
        [class.-left-72]="!sidebarOpen()"
        [class.left-0]="sidebarOpen()"
        [attr.inert]="isDrawerInert() ? '' : null"
      >
        <!-- Sticky Package Switcher Header -->
        <div
          #sidebarPackageHeader
          class="flex-none sticky top-0 z-20 flex items-center gap-2 px-3 h-[57px] border-b border-border-subtle bg-base-100/95 backdrop-blur-md"
        >
          <app-package-switcher
            class="flex-1 min-w-0"
            [libraries]="libraries()"
            [activeLibrary]="routeLibrary()"
            [isUnavailableInVersion]="isRouteLibraryUnavailableInVersion()"
            [isGettingStarted]="isGettingStarted()"
            [isApiExplorer]="isApiExplorer()"
            (navigate)="closeSidebar()"
          />
          <button
            type="button"
            class="bg-transparent border-none text-text-muted cursor-pointer text-base p-1.5 rounded-md hover:text-base-content hover:bg-base-content/5 transition-all lg:hidden shrink-0"
            (click)="closeSidebar(true)"
            aria-label="Close sidebar"
          >
            ✕
          </button>
        </div>

        <!-- Persistent Sticky Guide & API Explorer Links -->
        <div
          #sidebarApiHeader
          class="flex-none sticky top-[57px] z-[15] flex flex-col justify-center gap-0.5 px-3 py-2 border-b border-border-subtle bg-base-100/95 backdrop-blur-md"
          [class]="activeLibrary() ? 'h-[84px]' : 'h-[52px]'"
        >
          @if (activeLibrary()) {
            <a
              routerLink="/docs/getting-started"
              [queryParams]="versionQueryParams()"
              routerLinkActive="bg-primary/10 text-primary border-l-2 border-primary font-bold"
              ariaCurrentWhenActive="page"
              [routerLinkActiveOptions]="{
                paths: 'exact',
                queryParams: 'ignored',
                fragment: 'ignored',
                matrixParams: 'ignored',
              }"
              data-testid="sidebar-getting-started-link"
              class="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-base-content/80 hover:text-base-content hover:bg-base-content/5 transition-all duration-200 no-underline focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              (click)="closeSidebar()"
            >
              <svg
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                class="w-3.5 h-3.5 shrink-0"
              >
                <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
              </svg>
              <span>Getting Started</span>
            </a>
          }
          <a
            routerLink="/docs/api"
            [queryParams]="versionQueryParams()"
            routerLinkActive="bg-primary/10 text-primary border-l-2 border-primary font-bold"
            ariaCurrentWhenActive="page"
            [routerLinkActiveOptions]="{ exact: true }"
            data-testid="sidebar-api-explorer-link"
            class="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-base-content/80 hover:text-base-content hover:bg-base-content/5 transition-all duration-200 no-underline focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
            (click)="closeSidebar()"
          >
            <svg
              aria-hidden="true"
              xmlns="http://www.w3.org/2000/svg"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              class="w-3.5 h-3.5 shrink-0"
            >
              <circle cx="12" cy="12" r="10" />
              <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
            </svg>
            <span>API Explorer</span>
          </a>
        </div>

        <!-- Sidebar Navigation -->
        @if (activeLibrary(); as lib) {
          <!-- Sticky Sidebar Quick-Filter -->
          <div
            #sidebarFilterHeader
            class="flex-none sticky top-[141px] z-10 px-3 py-2.5 border-b border-border-subtle bg-base-100/95 backdrop-blur-md space-y-2"
          >
            <div class="relative">
              <svg
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                class="w-3.5 h-3.5 text-text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                type="text"
                data-testid="sidebar-quick-filter"
                [value]="sidebarQuery()"
                (input)="onSidebarFilterInput($event)"
                (keydown.escape)="onSidebarFilterEscape($event)"
                placeholder="Filter APIs..."
                [attr.aria-label]="'Filter ' + lib.label + ' APIs'"
                class="w-full min-h-8 pl-8 pr-7 py-1 rounded-lg bg-base-200/80 border border-border-control text-xs text-base-content placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-0 focus-visible:border-primary transition-colors"
              />
              @if (sidebarQuery().length > 0) {
                <button
                  type="button"
                  aria-label="Clear sidebar filter"
                  appFocusHandoff='[data-testid="sidebar-quick-filter"]'
                  (click)="clearSidebarQuery()"
                  class="absolute right-1 top-1/2 -translate-y-1/2 min-h-6 min-w-6 inline-flex items-center justify-center rounded text-text-muted hover:text-base-content hover:bg-base-content/10 bg-transparent border-none cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-1"
                >
                  ✕
                </button>
              }
            </div>

            <div class="flex items-center justify-between gap-1.5">
              <div
                class="flex items-center gap-1.5"
                role="group"
                aria-label="Filter sidebar by capability"
              >
                <button
                  type="button"
                  data-testid="sidebar-toggle-fn"
                  [attr.aria-pressed]="sidebarFnOnly() ? 'true' : 'false'"
                  (click)="toggleSidebarFn()"
                  title="Show only functional inject() helpers"
                  class="min-h-6 min-w-9 px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold tracking-wider transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                  [class.bg-info/15]="sidebarFnOnly()"
                  [class.text-info]="sidebarFnOnly()"
                  [class.border-info]="sidebarFnOnly()"
                  [class.bg-base-200/70]="!sidebarFnOnly()"
                  [class.text-base-content/70]="!sidebarFnOnly()"
                  [class.border-border-control]="!sidebarFnOnly()"
                  [class.hover:text-base-content]="!sidebarFnOnly()"
                >
                  FN
                </button>
                @if (activeLibraryHasExperimental()) {
                  <button
                    type="button"
                    data-testid="sidebar-toggle-exp"
                    [attr.aria-pressed]="sidebarExpOnly() ? 'true' : 'false'"
                    (click)="toggleSidebarExp()"
                    title="Show only experimental APIs"
                    class="min-h-6 min-w-9 px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold tracking-wider transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                    [class.bg-warning/15]="sidebarExpOnly()"
                    [class.text-warning]="sidebarExpOnly()"
                    [class.border-warning]="sidebarExpOnly()"
                    [class.bg-base-200/70]="!sidebarExpOnly()"
                    [class.text-base-content/70]="!sidebarExpOnly()"
                    [class.border-border-control]="!sidebarExpOnly()"
                    [class.hover:text-base-content]="!sidebarExpOnly()"
                  >
                    EXP
                  </button>
                }
              </div>

              @if (hasActiveSidebarFilters()) {
                <span
                  data-testid="sidebar-filter-count"
                  class="text-[11px] font-mono text-text-muted shrink-0"
                >
                  {{ filteredSidebarItemCount() }}/{{ totalSidebarItemCount() }}
                </span>
              }
            </div>
          </div>

          <nav class="flex-1 py-4 px-3" aria-label="Documentation sections">
            <!-- Overview Link -->
            <a
              [routerLink]="lib.overviewRoute"
              [queryParams]="versionQueryParams()"
              routerLinkActive="bg-primary/10 text-primary border-primary/20"
              ariaCurrentWhenActive="page"
              [routerLinkActiveOptions]="{ exact: true }"
              class="flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm text-text-muted hover:text-base-content hover:bg-base-content/5 border border-transparent transition-all duration-200 no-underline mb-4 font-bold"
              (click)="closeSidebar()"
            >
              <span class="text-base opacity-70" aria-hidden="true">📋</span>
              <span>Overview</span>
            </a>

            <!-- Sections -->
            @if (filteredSidebarSections().length > 0) {
              @for (section of filteredSidebarSections(); track section.title) {
                <div class="mt-5 mb-2">
                  <div
                    class="px-3 py-1 text-[11px] font-black uppercase tracking-[0.2em] text-base-content/70 mb-2"
                  >
                    {{ section.title }}
                  </div>

                  <ul class="list-none p-0 m-0 flex flex-col gap-0.5">
                    @for (item of section.items; track item.route) {
                      <li>
                        <a
                          [routerLink]="item.route"
                          [queryParams]="versionQueryParams()"
                          routerLinkActive="active bg-base-300 text-base-content font-bold"
                          ariaCurrentWhenActive="page"
                          [routerLinkActiveOptions]="{ exact: true }"
                          class="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-base-content/60 hover:text-base-content hover:bg-base-content/5 transition-all duration-200 no-underline group"
                          (click)="closeSidebar()"
                        >
                          <span
                            class="truncate transition-transform duration-200 group-hover:translate-x-0.5"
                            >{{ item.label }}</span
                          >
                          @if (item.experimental || item.hasFn) {
                            <span class="flex items-center gap-1 ml-auto shrink-0">
                              @if (item.experimental) {
                                <span
                                  class="px-1.5 py-0.5 text-[9px] font-mono font-bold rounded-md bg-warning/10 text-warning border border-warning/25 select-none"
                                  >EXP</span
                                >
                              }
                              @if (item.hasFn) {
                                <span
                                  class="px-1.5 py-0.5 text-[9px] font-mono font-bold rounded-md bg-info/10 text-info border border-info/25 select-none"
                                  >FN</span
                                >
                              }
                            </span>
                          }
                        </a>
                      </li>
                    }
                  </ul>
                </div>
              }
            } @else if (hasActiveSidebarFilters()) {
              <div
                data-testid="sidebar-empty-state"
                class="mt-4 px-3 py-5 rounded-xl bg-base-200/50 border border-border-subtle text-center space-y-2.5"
              >
                <p class="text-xs font-semibold text-base-content m-0">No matching APIs</p>
                <p class="text-[11px] text-text-muted m-0">
                  No items in {{ lib.label }} match your current filter.
                </p>
                <button
                  type="button"
                  data-testid="sidebar-clear-filters"
                  appFocusHandoff='[data-testid="sidebar-quick-filter"]'
                  (click)="clearSidebarFilters()"
                  class="min-h-7 px-3 py-1 rounded-lg text-xs font-bold bg-primary/15 text-primary border border-border-control-primary hover:bg-primary/25 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                >
                  Clear filters
                </button>
              </div>
            }

            <!-- Bookmarks Section -->
            @if (bookmarkedItems().length > 0) {
              <div class="mt-6 mb-2" id="sidebar-bookmarks">
                <div
                  class="px-3 py-1 text-[11px] font-black uppercase tracking-[0.2em] text-base-content/70 mb-2"
                >
                  ⭐ Bookmarks
                </div>
                <ul class="list-none p-0 m-0 flex flex-col gap-0.5">
                  @for (item of bookmarkedItems(); track item.route) {
                    <li>
                      <a
                        [routerLink]="item.route"
                        [queryParams]="versionQueryParams()"
                        routerLinkActive="active bg-base-300 text-base-content font-bold"
                        ariaCurrentWhenActive="page"
                        [routerLinkActiveOptions]="{ exact: true }"
                        class="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-base-content/60 hover:text-base-content hover:bg-base-content/5 transition-all duration-200 no-underline group"
                        (click)="closeSidebar()"
                      >
                        <span
                          class="truncate transition-transform duration-200 group-hover:translate-x-0.5"
                          >{{ item.label }}</span
                        >
                      </a>
                    </li>
                  }
                </ul>
              </div>
            }
          </nav>
        } @else {
          <!-- Guide Navigation above Packages on /docs, /docs/getting-started, and /docs/api -->
          <nav
            class="flex-none pt-4 pb-1 px-3 flex flex-col gap-0.5 border-b border-border-subtle/60"
            aria-label="Guide"
          >
            <div
              class="px-3 py-1 text-[11px] font-black uppercase tracking-[0.2em] text-base-content/70 mb-1"
            >
              Guide
            </div>
            <ul class="list-none p-0 m-0 flex flex-col gap-0.5 pb-3">
              @for (item of guideItems; track item.id) {
                <li>
                  <a
                    [routerLink]="item.route"
                    [fragment]="item.fragment"
                    queryParamsHandling="merge"
                    [attr.aria-current]="isGuideItemActive(item) ? 'page' : null"
                    [class.bg-primary/10]="isGuideItemActive(item)"
                    [class.text-primary]="isGuideItemActive(item)"
                    [class.font-bold]="isGuideItemActive(item)"
                    [class.text-text-muted]="!isGuideItemActive(item)"
                    [class.hover:text-base-content]="!isGuideItemActive(item)"
                    [class.hover:bg-base-content/5]="!isGuideItemActive(item)"
                    class="flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-sm transition-all duration-200 no-underline focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-1"
                    (click)="closeSidebar()"
                  >
                    <span
                      class="w-1.5 h-1.5 rounded-full shrink-0 transition-colors"
                      [class.bg-primary]="isGuideItemActive(item)"
                      [class.bg-transparent]="!isGuideItemActive(item)"
                      aria-hidden="true"
                    ></span>
                    <span class="truncate">{{ item.label }}</span>
                  </a>
                </li>
              }
            </ul>
          </nav>

          <!-- Catalog Navigation on /docs -->
          <nav class="flex-1 py-3 px-3 flex flex-col gap-1" aria-label="Packages">
            <div
              class="px-3 py-1 text-[11px] font-black uppercase tracking-[0.2em] text-base-content/70 mb-1"
            >
              Packages
            </div>
            @for (lib of libraries(); track lib.id) {
              <a
                [routerLink]="lib.overviewRoute"
                [queryParams]="versionQueryParams()"
                routerLinkActive="bg-base-200 text-base-content shadow-sm ring-1 ring-base-content/5"
                ariaCurrentWhenActive="page"
                [routerLinkActiveOptions]="{ exact: false }"
                class="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-text-muted hover:text-base-content hover:bg-base-content/5 transition-all duration-200 no-underline group"
                [title]="lib.label"
                (click)="closeSidebar()"
              >
                <app-package-icon
                  [pkg]="lib.id"
                  [size]="18"
                  class="opacity-80 group-hover:opacity-100 transition-opacity"
                />
                <span class="truncate font-bold">{{ lib.label }}</span>
              </a>
            }

            <!-- Bookmarks Section -->
            @if (bookmarkedItems().length > 0) {
              <div class="mt-6 mb-2" id="sidebar-bookmarks">
                <div
                  class="px-3 py-1 text-[11px] font-black uppercase tracking-[0.2em] text-base-content/70 mb-2"
                >
                  ⭐ Bookmarks
                </div>
                <ul class="list-none p-0 m-0 flex flex-col gap-0.5">
                  @for (item of bookmarkedItems(); track item.route) {
                    <li>
                      <a
                        [routerLink]="item.route"
                        [queryParams]="versionQueryParams()"
                        routerLinkActive="active bg-base-300 text-base-content font-bold"
                        ariaCurrentWhenActive="page"
                        [routerLinkActiveOptions]="{ exact: true }"
                        class="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-base-content/60 hover:text-base-content hover:bg-base-content/5 transition-all duration-200 no-underline group"
                        (click)="closeSidebar()"
                      >
                        <span
                          class="truncate transition-transform duration-200 group-hover:translate-x-0.5"
                          >{{ item.label }}</span
                        >
                      </a>
                    </li>
                  }
                </ul>
              </div>
            }
          </nav>
        }
      </aside>

      <!-- Backdrop -->
      @if (sidebarOpen()) {
        <div
          class="fixed inset-0 bg-base-content/20 backdrop-blur-sm z-30 lg:hidden transition-opacity"
          (click)="closeSidebar()"
          aria-hidden="true"
          data-dialog-backdrop
        ></div>
      }

      <!-- Main Content -->
      <div class="flex-1 flex flex-col min-w-0 lg:h-full lg:overflow-hidden bg-base-100">
        <!-- Topbar -->
        <div
          role="region"
          aria-label="Documentation controls"
          class="flex-none flex flex-col md:flex-row md:items-center gap-2.5 md:gap-2 lg:gap-3 px-4 py-3 md:py-2 lg:px-5 lg:py-0 lg:h-[57px] bg-base-100/80 backdrop-blur-xl border-b border-border-subtle lg:sticky lg:top-0 z-20"
        >
          <div class="flex items-center gap-2.5 sm:gap-3 min-w-0 md:flex-1">
            <button
              #sidebarToggleBtn
              type="button"
              class="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-full border border-border-control bg-base-200/70 text-xs font-semibold text-base-content/85 hover:text-base-content hover:bg-base-content/10 hover:border-primary transition-colors cursor-pointer lg:hidden shrink-0 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              (click)="toggleSidebar()"
              [attr.aria-expanded]="sidebarOpen()"
            >
              <svg
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                class="w-3.5 h-3.5 text-text-muted shrink-0"
              >
                <rect x="3" y="4" width="18" height="16" rx="2"></rect>
                <path d="M9 4v16"></path>
              </svg>
              <span>Pages</span>
            </button>
            <nav
              class="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm font-bold flex-1 min-w-0 overflow-hidden"
              aria-label="Breadcrumb"
            >
              <a
                routerLink="/docs"
                [queryParams]="versionQueryParams()"
                [attr.aria-current]="
                  !routeLibrary() && !isGettingStarted() && !isApiExplorer() ? 'page' : null
                "
                class="text-base-content/65 hover:text-base-content transition-colors no-underline shrink-0"
                >docs</a
              >
              @if (isGettingStarted()) {
                <span class="text-text-muted shrink-0">/</span>
                <span aria-current="page" class="text-base-content truncate drop-shadow-sm"
                  >Getting Started</span
                >
              } @else if (routeLibrary(); as lib) {
                <span class="text-text-muted shrink-0">/</span>
                <a
                  [routerLink]="lib.overviewRoute"
                  [queryParams]="versionQueryParams()"
                  [attr.aria-current]="!activeItem() ? 'page' : null"
                  [title]="lib.label"
                  class="text-base-content/60 hover:text-base-content transition-colors truncate min-w-0 shrink max-w-[150px] sm:max-w-[180px] no-underline"
                  [class.text-base-content]="!activeItem()"
                  >{{ lib.label }}</a
                >
                @if (isRouteLibraryUnavailableInVersion()) {
                  <span
                    data-testid="breadcrumb-version-badge"
                    class="inline-flex items-center rounded-md border border-warning/30 bg-warning/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-warning shrink-0 whitespace-nowrap"
                  >
                    v22 only
                  </span>
                }
                @if (activeItem(); as item) {
                  <span class="text-text-muted shrink-0">/</span>
                  <span
                    aria-current="page"
                    [title]="item.label"
                    class="text-base-content truncate min-w-0 flex-1 drop-shadow-sm"
                    >{{ item.label }}</span
                  >
                }
              } @else if (isApiExplorer()) {
                <span class="text-text-muted shrink-0">/</span>
                <span aria-current="page" class="text-base-content truncate drop-shadow-sm"
                  >API Explorer</span
                >
              }
            </nav>
          </div>
          <div
            class="flex flex-wrap md:flex-nowrap items-center justify-between md:justify-end gap-1.5 lg:gap-2 shrink-0"
          >
            @if (activeDemoLink(); as demoUrl) {
              <a
                [routerLink]="demoUrl"
                [queryParams]="activeDemoQueryParams()"
                [fragment]="activeDemoFragment()"
                data-testid="topbar-live-demo-link"
                class="inline-flex items-center gap-1.5 min-h-9 lg:min-h-0 px-3 md:px-2.5 lg:px-3 py-1.5 rounded-full lg:rounded-lg text-xs font-bold bg-primary/15 lg:bg-primary/10 border border-primary/40 lg:border-transparent text-primary hover:bg-primary/25 lg:hover:bg-primary/20 no-underline transition-colors whitespace-nowrap shrink-0"
              >
                <svg aria-hidden="true" class="w-3 h-3 fill-current shrink-0" viewBox="0 0 16 16">
                  <path
                    d="M4 3.2v9.6a.6.6 0 0 0 .92.5l7.4-4.8a.6.6 0 0 0 0-1L4.92 2.7A.6.6 0 0 0 4 3.2z"
                  ></path>
                </svg>
                <span>Live Demo</span>
              </a>
            }
            <div class="flex items-center gap-1.5 sm:gap-2 ml-auto md:ml-0 shrink-0">
              @if (hasValidDocResolution()) {
                <button
                  type="button"
                  class="inline-flex items-center justify-center gap-1.5 min-h-9 md:min-w-9 lg:min-h-0 lg:min-w-0 px-3 sm:px-3.5 md:px-2.5 xl:px-3.5 py-1.5 rounded-full text-xs font-semibold bg-base-200/70 text-base-content/85 hover:text-base-content hover:bg-base-content/10 border border-border-control hover:border-primary transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                  [class.text-success]="copiedMd()"
                  [class.border-border-control-success]="copiedMd()"
                  [class.bg-success/10]="copiedMd()"
                  [class.text-error]="copyMdFailed()"
                  [class.border-border-control-error]="copyMdFailed()"
                  [class.bg-error/10]="copyMdFailed()"
                  (click)="copyPageMarkdown()"
                  title="Copy page as Markdown"
                >
                  <svg
                    aria-hidden="true"
                    class="w-3.5 h-3.5 shrink-0 opacity-75"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    @if (copiedMd()) {
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M5 13l4 4L19 7"
                      ></path>
                    } @else if (copyMdFailed()) {
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M6 18L18 6M6 6l12 12"
                      ></path>
                    } @else {
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="1.8"
                        d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                      ></path>
                    }
                  </svg>
                  <span class="md:sr-only xl:not-sr-only">{{
                    copiedMd() ? 'Copied' : copyMdFailed() ? 'Copy failed' : 'Copy MD'
                  }}</span>
                </button>
              }
              @if (!isMobileViewport()) {
                <app-vitals-panel variant="popover" [compactBelowXl]="true" />
              }
              <a
                href="llms.txt"
                target="_blank"
                rel="noopener noreferrer"
                data-testid="topbar-llms-link"
                class="hidden xl:inline-flex items-center px-3 py-1.5 rounded-lg border border-border-subtle bg-base-200/70 hover:bg-base-200 hover:border-border text-xs font-mono font-semibold text-base-content/85 hover:text-base-content no-underline transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                title="LLM-friendly full documentation index"
              >
                llms.txt
              </a>
              <app-version-dropdown />
            </div>
          </div>
        </div>

        <!-- Page Content -->
        <div
          #mainContent
          data-testid="docs-scroll-container"
          class="relative flex-1 flex flex-col lg:overflow-y-auto lg:overscroll-contain no-scrollbar lg:scroll-pt-[calc(var(--ah-docs-topbar-height)+1rem)] scroll-pb-6"
        >
          <main
            id="main-content"
            class="w-full flex-1 p-6 sm:p-10 lg:p-12 pb-12 sm:pb-14 lg:pb-16"
            tabindex="-1"
          >
            @boundary {
              <router-outlet />
            } @error (let err) {
              <div class="py-12 px-4 max-w-2xl mx-auto" [appResetBoundaryOnNav]="$reset">
                <app-widget-error-fallback
                  [error]="err"
                  fallbackTitle="Unable to load documentation page"
                  homeLink="/docs"
                  homeLabel="Back to Docs Overview"
                  (retry)="$reset()"
                  (homeClick)="$reset()"
                />
              </div>
            }
            <footer
              data-testid="docs-utility-footer"
              class="max-w-[900px] xl:max-w-[1160px] mx-auto mt-12 pt-8 pb-6 border-t border-border-subtle flex flex-col gap-6"
            >
              @if (activeLibrary()) {
                @if (prevNextItems(); as nav) {
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    @if (nav.prev; as prev) {
                      <a
                        [routerLink]="prev.route"
                        [queryParams]="versionQueryParams()"
                        class="flex flex-col gap-1 p-4 rounded-2xl bg-base-200/60 border border-border-subtle hover:border-primary/40 no-underline transition-colors"
                      >
                        <span
                          class="text-[10px] font-black uppercase tracking-widest text-text-muted"
                        >
                          ← Previous
                        </span>
                        <span class="text-sm font-bold text-base-content">{{ prev.label }}</span>
                      </a>
                    } @else {
                      <div></div>
                    }
                    @if (nav.next; as next) {
                      <a
                        [routerLink]="next.route"
                        [queryParams]="versionQueryParams()"
                        class="flex flex-col items-end gap-1 p-4 rounded-2xl bg-base-200/60 border border-border-subtle hover:border-primary/40 no-underline transition-colors text-right"
                      >
                        <span
                          class="text-[10px] font-black uppercase tracking-widest text-text-muted"
                        >
                          Next →
                        </span>
                        <span class="text-sm font-bold text-base-content">{{ next.label }}</span>
                      </a>
                    }
                  </div>
                }
              }

              <div
                class="flex flex-wrap items-center justify-between gap-4 text-xs text-base-content/60"
              >
                <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
                  @if (activeLibrary() && hasValidDocResolution()) {
                    <a
                      [href]="editOnGithubUrl()"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="inline-flex items-center gap-1 hover:text-primary no-underline font-medium transition-colors"
                    >
                      <span>Edit this page on GitHub</span>
                      <app-external-link-icon class="opacity-75" />
                    </a>
                  }
                  @if (librarySourceUrl(); as sourceUrl) {
                    <a
                      [href]="sourceUrl"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="inline-flex items-center gap-1 hover:text-primary no-underline font-medium transition-colors"
                    >
                      <span>Library Source</span>
                      <app-external-link-icon class="opacity-75" />
                    </a>
                  }
                  @if (activeDemoLink(); as demoLink) {
                    <a
                      [routerLink]="demoLink"
                      [queryParams]="activeDemoQueryParams()"
                      [fragment]="activeDemoFragment()"
                      class="hover:text-primary no-underline font-medium transition-colors text-primary/90"
                    >
                      Try Live Demo →
                    </a>
                  }
                  <a
                    [href]="reportIssueUrl()"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="inline-flex items-center gap-1 hover:text-primary no-underline font-medium transition-colors"
                  >
                    <span>Report Issue</span>
                    <app-external-link-icon class="opacity-75" />
                  </a>
                </div>
                <a
                  href="llms.txt"
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="footer-llms-link"
                  class="hover:text-primary no-underline font-mono transition-colors"
                >
                  View llms.txt
                </a>
              </div>

              @if (isMobileViewport()) {
                <div class="pt-4 border-t border-border-subtle/60">
                  <app-vitals-panel variant="inline" />
                </div>
              }
            </footer>
          </main>
          <app-site-footer variant="compact" class="mt-auto block" />
        </div>
      </div>
    </div>
  `,
})
export class DocsLayoutComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly window = inject(WINDOW);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly clipboardCopy = injectClipboardCopy({ legacy: true, resetMs: 1800 });
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly docsMarkdown = inject(DocsMarkdownService);
  private readonly gettingStartedSection = inject(GettingStartedSectionService);

  private readonly versionService = inject(DocsVersionService);
  private readonly historyService = inject(DocsHistoryService);
  private readonly resolveDemo = inject(DOCS_DEMO_RESOLVER);

  private readonly firstSidebar = viewChild<ElementRef<HTMLElement>>('firstSidebar');
  private readonly sidebarPackageHeader =
    viewChild<ElementRef<HTMLElement>>('sidebarPackageHeader');
  private readonly sidebarApiHeader = viewChild<ElementRef<HTMLElement>>('sidebarApiHeader');
  private readonly sidebarFilterHeader = viewChild<ElementRef<HTMLElement>>('sidebarFilterHeader');
  private readonly sidebarToggleBtn = viewChild<ElementRef<HTMLButtonElement>>('sidebarToggleBtn');
  private readonly mainContent = viewChild<ElementRef<HTMLElement>>('mainContent');
  private sidebarStickyObserver?: ResizeObserver;
  private lastUrlPath: string | null = null;

  readonly bookmarkedItems = this.historyService.bookmarkedItems;
  readonly guideItems = GETTING_STARTED_GUIDE_ITEMS;
  readonly libraries = computed(() => getNavLibrariesForVersion(this.versionService.version()));
  readonly versionQueryParams = this.versionService.versionQueryParams;

  // Reactive signal that updates on every navigation (including same-fragment re-clicks)
  private currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url, equal: () => false },
  );

  readonly isGettingStarted = computed(() => {
    const url = this.currentUrl().split(/[?#]/)[0];
    return url === '/docs/getting-started';
  });

  private readonly currentFragment = computed(() => {
    const url = this.currentUrl();
    const hashIdx = url.indexOf('#');
    return hashIdx === -1 ? null : this.decodeFragment(url.slice(hashIdx + 1));
  });

  protected isGuideItemActive(item: GuideNavItem): boolean {
    if (!this.isGettingStarted()) {
      return false;
    }
    const activeScrollSection = this.gettingStartedSection.activeSection();
    if (activeScrollSection) {
      return activeScrollSection === item.id;
    }
    const fragment = this.currentFragment();
    if (!item.fragment) {
      return !fragment || fragment === 'installation' || fragment === 'getting-started';
    }
    return fragment === item.fragment;
  }

  private readonly childDocStatus = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map(() => this.readChildDocStatus()),
    ),
    { initialValue: this.readChildDocStatus() },
  );

  readonly hasValidDocResolution = computed(() => this.childDocStatus() === 'valid');

  readonly routeLibrary = computed(() => {
    const url = this.currentUrl().split(/[?#]/)[0];
    return DOCS_NAV_LIBRARIES.find((lib) => url.startsWith(lib.overviewRoute)) ?? null;
  });

  readonly activeLibrary = computed(() => {
    const url = this.currentUrl().split(/[?#]/)[0];
    return this.libraries().find((lib) => url.startsWith(lib.overviewRoute)) ?? null;
  });

  readonly isRouteLibraryUnavailableInVersion = computed(
    () => this.routeLibrary() !== null && this.activeLibrary() === null,
  );

  readonly isApiExplorer = computed(() => this.currentUrl().split(/[?#]/)[0] === '/docs/api');

  /** Sidebar quick-filter state — resets automatically when switching packages */
  readonly sidebarQuery = linkedSignal({
    source: () => this.activeLibrary()?.id ?? null,
    computation: () => '',
  });
  readonly sidebarFnOnly = linkedSignal({
    source: () => this.activeLibrary()?.id ?? null,
    computation: () => false,
  });
  readonly activeLibraryHasExperimental = computed(() => {
    const lib = this.activeLibrary();
    if (!lib) return false;
    return lib.sections.some((section) => section.items.some((item) => Boolean(item.experimental)));
  });

  readonly sidebarExpOnly = linkedSignal({
    source: () =>
      `${this.activeLibrary()?.id ?? ''}:${this.activeLibraryHasExperimental() ? '1' : '0'}`,
    computation: () => false,
  });
  private readonly sidebarFilterInteracted = signal(false);

  readonly hasActiveSidebarFilters = computed(
    () => this.sidebarQuery().trim().length > 0 || this.sidebarFnOnly() || this.sidebarExpOnly(),
  );

  readonly totalSidebarItemCount = computed(() => {
    const lib = this.activeLibrary();
    if (!lib) return 0;
    return lib.sections.reduce((sum, section) => sum + section.items.length, 0);
  });

  readonly filteredSidebarSections = computed<readonly NavSection[]>(() => {
    const lib = this.activeLibrary();
    if (!lib) return [];

    const rawQuery = this.sidebarQuery().trim().toLowerCase();
    const fnOnly = this.sidebarFnOnly();
    const expOnly = this.sidebarExpOnly();

    if (!rawQuery && !fnOnly && !expOnly) {
      return lib.sections;
    }

    return lib.sections
      .map((section) => {
        const sectionMatches = rawQuery ? section.title.toLowerCase().includes(rawQuery) : false;
        const items = section.items.filter((item) => {
          if (fnOnly && !item.hasFn) {
            return false;
          }
          if (expOnly && !item.experimental) {
            return false;
          }
          if (rawQuery) {
            const labelMatch = item.label.toLowerCase().includes(rawQuery);
            const routeMatch = item.route.toLowerCase().includes(rawQuery);
            if (!labelMatch && !routeMatch && !sectionMatches) {
              return false;
            }
          }
          return true;
        });
        return { ...section, items };
      })
      .filter((section) => section.items.length > 0);
  });

  readonly filteredSidebarItemCount = computed(() =>
    this.filteredSidebarSections().reduce((sum, section) => sum + section.items.length, 0),
  );

  /** Find the active item within the current library based on URL */
  readonly activeItem = computed(() => {
    const url = this.currentUrl().split(/[?#]/)[0];
    const lib = this.activeLibrary();
    if (!lib) return null;

    for (const section of lib.sections) {
      const item = section.items.find((i) => url === i.route);
      if (item) return item;
    }
    return null;
  });

  protected sidebarOpen = signal(false);
  protected isMobileViewport = signal(false);
  private readonly measuredSidebarStickyHeight = signal(0);
  readonly sidebarStickyHeight = computed(() => {
    const measured = this.measuredSidebarStickyHeight();
    if (measured > 0) {
      return measured;
    }
    return this.activeLibrary() ? LIBRARY_SIDEBAR_STICKY_HEIGHT : BASE_SIDEBAR_STICKY_HEIGHT;
  });
  protected readonly isDrawerInert = computed(() => this.isMobileViewport() && !this.sidebarOpen());
  protected readonly isMobileDrawerOpen = computed(
    () => this.isMobileViewport() && this.sidebarOpen(),
  );
  protected readonly copiedMd = this.clipboardCopy.copied;
  protected readonly copyMdFailed = this.clipboardCopy.copyFailed;

  private readonly activeDemoEntry = computed(() => {
    if (!this.hasValidDocResolution()) return null;
    const lib = this.activeLibrary();
    const item = this.activeItem();
    if (!lib || !item) return null;
    const slug = item.route.split('/').pop();
    if (!slug) return null;
    return this.resolveDemo(lib.id as DocsDemoSection, slug);
  });

  readonly activeDemoLink = computed(() => {
    if (!this.hasValidDocResolution()) return null;
    const lib = this.activeLibrary();
    if (!lib) return null;
    if (this.activeItem()) {
      return this.activeDemoEntry()?.demoRoute ?? null;
    }
    const pkg = PACKAGES.find((p) => p.docsLink === lib.overviewRoute);
    return pkg?.demoLink ?? null;
  });

  readonly activeDemoQueryParams = computed<Record<string, string> | null>(() => {
    const entry = this.activeDemoEntry();
    if (!entry) return null;
    const params: Record<string, string> = {};
    if (entry.demoTab) {
      params['tab'] = entry.demoTab;
    }
    params['service'] = entry.id;
    return params;
  });

  readonly activeDemoFragment = computed<string | undefined>(() => {
    return this.activeDemoEntry()?.anchorId;
  });

  readonly librarySourceUrl = computed(() => {
    const lib = this.routeLibrary();
    if (!lib) return null;
    const item = this.activeItem();
    if (item && this.hasValidDocResolution()) {
      const exactSourceUrl = resolveDocsSourceUrl(item.route);
      if (exactSourceUrl) {
        return exactSourceUrl;
      }
    }
    return `https://github.com/Gaspar1992/angular-helpers/tree/main/libs/${lib.id}`;
  });

  readonly reportIssueUrl = computed(() => {
    const lib = this.routeLibrary();
    const item = this.activeItem();
    const subject = item
      ? `${lib?.label ?? 'Docs'}: ${item.label}`
      : (lib?.label ?? 'Documentation');
    const params = new URLSearchParams({
      title: `docs(${lib?.id ?? 'web'}): issue on ${subject}`,
    });
    return `https://github.com/Gaspar1992/angular-helpers/issues/new?${params.toString()}`;
  });

  readonly prevNextItems = computed(() => {
    const lib = this.activeLibrary();
    if (!lib) return null;
    const url = this.currentUrl().split(/[?#]/)[0];
    const items = [
      { label: `${lib.label} Overview`, route: lib.overviewRoute },
      ...lib.sections.flatMap((s) => s.items.map((i) => ({ label: i.label, route: i.route }))),
    ];
    const idx = items.findIndex((item) => item.route === url);
    if (idx === -1) return null;
    return {
      prev: idx > 0 ? items[idx - 1] : null,
      next: idx < items.length - 1 ? items[idx + 1] : null,
    };
  });

  readonly editOnGithubUrl = computed(() => {
    const lib = this.activeLibrary();
    const base = 'https://github.com/Gaspar1992/angular-helpers/edit/main';
    if (!lib) return `${base}/apps/web/src/app/docs`;
    const dataPath =
      this.versionService.version() === AngularVersion.v21
        ? `apps/web/src/app/docs/data/v21/${lib.id}.data.ts`
        : `apps/web/src/app/docs/data/${lib.id}.data.ts`;
    return `${base}/${dataPath}`;
  });

  protected async copyPageMarkdown(): Promise<void> {
    const url = this.window?.location?.href ?? this.currentUrl();
    const registered = this.docsMarkdown.toMarkdown(url);
    let md: string;

    if (registered) {
      md = registered;
    } else {
      const lib = this.activeLibrary();
      const item = this.activeItem();
      const title = item ? `${lib?.label ?? ''} — ${item.label}` : (lib?.label ?? 'Documentation');
      const lines = [`# ${title}`, '', `- URL: ${url}`];
      if (lib) {
        const pkgName = `@angular-helpers/${lib.id}`;
        lines.splice(2, 0, `- Package: \`${pkgName}\``);
        lines.push('', '```bash', `pnpm add ${pkgName}`, '```');
      }
      md = `${lines.join('\n')}\n`;
    }

    await this.clipboardCopy.copy({
      text: md,
      successAnnouncement: 'Page documentation copied as Markdown',
      failureAnnouncement: 'Failed to copy page documentation as Markdown',
    });
  }

  constructor() {
    if (isPlatformBrowser(this.platformId) && typeof this.window?.matchMedia === 'function') {
      const mql = this.window.matchMedia('(min-width: 1024px)');
      this.isMobileViewport.set(!mql.matches);
      const onMediaChange = (event: MediaQueryListEvent) => {
        this.isMobileViewport.set(!event.matches);
        if (event.matches && this.sidebarOpen()) {
          this.sidebarOpen.set(false);
        }
      };
      mql.addEventListener('change', onMediaChange);
      this.destroyRef.onDestroy(() => mql.removeEventListener('change', onMediaChange));
    }

    this.destroyRef.onDestroy(() => {
      this.sidebarStickyObserver?.disconnect();
      this.sidebarStickyObserver = undefined;
    });

    effect((onCleanup) => {
      const headers = [
        this.sidebarPackageHeader()?.nativeElement,
        this.sidebarApiHeader()?.nativeElement,
        this.sidebarFilterHeader()?.nativeElement,
      ].filter((el): el is HTMLElement => Boolean(el));

      if (!isPlatformBrowser(this.platformId)) {
        return;
      }

      const updateStickyHeight = (): void => {
        const totalHeight = Math.ceil(
          headers.reduce((sum, el) => sum + el.getBoundingClientRect().height, 0),
        );
        this.measuredSidebarStickyHeight.set(totalHeight);
      };

      updateStickyHeight();

      if (typeof ResizeObserver === 'undefined' || headers.length === 0) {
        return;
      }

      const observer = new ResizeObserver(() => {
        updateStickyHeight();
      });
      for (const el of headers) {
        observer.observe(el);
      }
      this.sidebarStickyObserver?.disconnect();
      this.sidebarStickyObserver = observer;

      onCleanup(() => {
        observer.disconnect();
        if (this.sidebarStickyObserver === observer) {
          this.sidebarStickyObserver = undefined;
        }
      });
    });

    effect(() => {
      const lib = this.activeLibrary();
      const count = this.filteredSidebarItemCount();
      const total = this.totalSidebarItemCount();
      const active = this.hasActiveSidebarFilters();
      const interacted = untracked(() => this.sidebarFilterInteracted());

      if (!lib || !interacted || !isPlatformBrowser(this.platformId)) {
        return;
      }

      if (active) {
        const noun = count === 1 ? 'API' : 'APIs';
        this.liveAnnouncer.announce(`Showing ${count} of ${total} ${lib.label} ${noun}`);
      } else {
        this.liveAnnouncer.announce(`Cleared filters, showing all ${total} ${lib.label} APIs`);
      }
    });

    effect(() => {
      const url = this.currentUrl();
      const hashIdx = url.indexOf('#');
      const pathWithQuery = hashIdx === -1 ? url : url.slice(0, hashIdx);
      const path = pathWithQuery.split('?')[0];
      const rawFragment = hashIdx === -1 ? null : url.slice(hashIdx + 1);
      const fragment = rawFragment ? this.decodeFragment(rawFragment) : null;
      const isInitialLoad = this.lastUrlPath === null;
      const pathChanged = !isInitialLoad && this.lastUrlPath !== path;
      this.lastUrlPath = path;

      if (!isInitialLoad && !pathChanged && !fragment) {
        return;
      }

      // Wait for DOM update after navigation
      queueMicrotask(() => {
        this.scrollToActiveItem();
        this.syncMainContentScroll(fragment, pathChanged);
      });
    });

    this.router.events
      .pipe(
        filter((event): event is Scroll => event instanceof Scroll && Boolean(event.anchor)),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        if (!isPlatformBrowser(this.platformId)) return;
        const anchor = event.anchor ? this.decodeFragment(event.anchor) : null;
        if (!anchor) return;
        setTimeout(() => {
          const container = this.mainContent()?.nativeElement;
          if (!container || container.scrollHeight <= container.clientHeight) return;
          if (
            this.window &&
            typeof this.window.scrollTo === 'function' &&
            this.window.scrollY > 0
          ) {
            this.window.scrollTo({ top: 0, behavior: 'auto' });
            this.scrollToFragmentInContainer(container, anchor);
          }
        }, 0);
      });
  }

  protected onSidebarFilterInput(event: Event): void {
    const value = (event.target as HTMLInputElement | null)?.value ?? '';
    this.sidebarFilterInteracted.set(true);
    this.sidebarQuery.set(value);
  }

  protected onSidebarFilterEscape(event: Event): void {
    if (this.sidebarQuery().length > 0) {
      event.stopPropagation();
      this.clearSidebarQuery();
    }
  }

  protected clearSidebarQuery(): void {
    this.sidebarFilterInteracted.set(true);
    this.sidebarQuery.set('');
  }

  protected toggleSidebarFn(): void {
    this.sidebarFilterInteracted.set(true);
    this.sidebarFnOnly.update((val) => !val);
  }

  protected toggleSidebarExp(): void {
    this.sidebarFilterInteracted.set(true);
    this.sidebarExpOnly.update((val) => !val);
  }

  protected clearSidebarFilters(): void {
    this.sidebarFilterInteracted.set(true);
    this.sidebarQuery.set('');
    this.sidebarFnOnly.set(false);
    this.sidebarExpOnly.set(false);
  }

  private readChildDocStatus(): 'valid' | 'not-found' | 'version-unavailable' {
    const childSnapshot = this.route.firstChild?.snapshot;
    if (!childSnapshot) {
      return 'valid';
    }
    if (childSnapshot.data?.['scoped'] === true) {
      return 'not-found';
    }
    const resolved = childSnapshot.data?.['config'] as
      | ServiceDetailResolution
      | { status?: string }
      | undefined;
    if (resolved && typeof resolved === 'object' && 'status' in resolved) {
      if (resolved.status === 'not-found') {
        return 'not-found';
      }
      if (resolved.status === 'version-unavailable') {
        return 'version-unavailable';
      }
    }
    return 'valid';
  }

  private decodeFragment(rawFragment: string): string {
    try {
      return decodeURIComponent(rawFragment);
    } catch {
      return rawFragment;
    }
  }

  private syncMainContentScroll(fragment: string | null, pathChanged: boolean): void {
    if (!isPlatformBrowser(this.platformId)) return;
    const container = this.mainContent()?.nativeElement;
    if (!container) return;

    if (fragment) {
      if (!this.scrollToFragmentInContainer(container, fragment)) {
        if (typeof this.window?.requestAnimationFrame === 'function') {
          this.window.requestAnimationFrame(() => {
            this.scrollToFragmentInContainer(container, fragment);
          });
        }
      }
      return;
    }

    if (pathChanged) {
      container.scrollTop = 0;
    }
  }

  private scrollToFragmentInContainer(container: HTMLElement, fragment: string): boolean {
    const byId =
      typeof this.window?.document?.getElementById === 'function'
        ? this.window.document.getElementById(fragment)
        : null;
    const target =
      byId && container.contains(byId)
        ? byId
        : (Array.from(container.querySelectorAll<HTMLElement>('[id]')).find(
            (el) => el.id === fragment,
          ) ?? null);
    if (!target) return false;

    const prefersReducedMotion =
      typeof this.window?.matchMedia === 'function' &&
      this.window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior: ScrollBehavior = prefersReducedMotion ? 'auto' : 'smooth';

    if (
      container.scrollHeight > container.clientHeight &&
      typeof container.scrollTo === 'function'
    ) {
      const scrollContainerToTarget = () => {
        if (this.window && typeof this.window.scrollTo === 'function' && this.window.scrollY > 0) {
          this.window.scrollTo({ top: 0, behavior: 'auto' });
        }
        const containerRect = container.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        const topOffset = 24;
        const nextTop = Math.max(
          0,
          container.scrollTop + (targetRect.top - containerRect.top) - topOffset,
        );
        container.scrollTo({ top: nextTop, behavior });
      };

      scrollContainerToTarget();
      if (typeof this.window?.requestAnimationFrame === 'function') {
        this.window.requestAnimationFrame(() => {
          if (this.window.scrollY > 0) {
            scrollContainerToTarget();
          }
        });
      }
      return true;
    }

    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({
        behavior,
        block: 'start',
      });
    }
    return true;
  }

  private scrollToActiveItem(): void {
    if (!this.window.document) return;
    const sidebars = this.window.document.querySelectorAll('aside');
    for (const sidebar of sidebars) {
      const activeItem = sidebar.querySelector('a.active');
      if (sidebar && activeItem) {
        const sidebarRect = sidebar.getBoundingClientRect();
        const itemRect = activeItem.getBoundingClientRect();
        const visibleTop = sidebarRect.top + this.sidebarStickyHeight();
        if (
          (itemRect.top < visibleTop || itemRect.bottom > sidebarRect.bottom) &&
          typeof sidebar.scrollBy === 'function'
        ) {
          const scrollTop =
            itemRect.top - sidebarRect.top - sidebarRect.height / 2 + itemRect.height / 2;
          sidebar.scrollBy({ top: scrollTop, behavior: 'smooth' });
        }
      }
    }
  }

  protected onEscapeKey(event: Event): void {
    if (this.sidebarOpen() && this.isMobileViewport()) {
      event.preventDefault();
      this.closeSidebar(true);
    }
  }

  protected toggleSidebar(): void {
    const opening = !this.sidebarOpen();
    this.sidebarOpen.set(opening);
    if (opening && this.isMobileViewport()) {
      afterNextRender(
        () => {
          const sidebar = this.firstSidebar()?.nativeElement;
          if (!sidebar || !this.window?.getComputedStyle) return;
          const focusables = sidebar.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
          );
          const firstVisible = Array.from(focusables).find((el) => {
            const style = this.window.getComputedStyle(el);
            return style.display !== 'none' && style.visibility !== 'hidden';
          });
          firstVisible?.focus();
        },
        { injector: this.injector },
      );
    } else if (!opening && this.isMobileViewport()) {
      afterNextRender(
        () => {
          this.sidebarToggleBtn()?.nativeElement.focus();
        },
        { injector: this.injector },
      );
    }
  }

  protected closeSidebar(restoreFocus = false): void {
    const wasOpen = this.sidebarOpen();
    this.sidebarOpen.set(false);
    if (restoreFocus && wasOpen && this.isMobileViewport()) {
      afterNextRender(
        () => {
          this.sidebarToggleBtn()?.nativeElement.focus();
        },
        { injector: this.injector },
      );
    }
  }
}
