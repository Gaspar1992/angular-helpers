import { isPlatformBrowser } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  PLATFORM_ID,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
  Router,
  ActivatedRoute,
  NavigationEnd,
} from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { getNavLibrariesForVersion } from '../config/docs-nav.data';
import { GETTING_STARTED_GUIDE_ITEMS, type GuideNavItem } from '../config/getting-started.data';
import { PACKAGES } from '../../core/config/packages.data';
import { injectClipboard, LiveAnnouncerService, WINDOW } from '@angular-helpers/browser-web-apis';
import { DocsVersionService, AngularVersion } from '../services/docs-version.service';
import type { ServiceDetailResolution } from '../services/service-detail.resolver';
import { VersionDropdownComponent } from '../shared/version-dropdown.component';
import { PackageSwitcherComponent } from '../shared/package-switcher/package-switcher.component';
import { VitalsPanelComponent } from './vitals-panel.component';
import { DocsHistoryService } from '../services/docs-history.service';
import { DocsMarkdownService } from '../services/docs-markdown.service';
import { PackageIconComponent } from '../../shared/components/package-icon/package-icon.component';
import { WidgetErrorFallbackComponent } from '../../shared/components/widget-error-fallback/widget-error-fallback.component';
import { ResetBoundaryOnNavDirective } from '../../shared/directives/reset-boundary-on-nav.directive';
import { DialogFocusTrapDirective } from '../../shared/directives/dialog-focus-trap.directive';

@Component({
  selector: 'app-docs-layout',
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
    WidgetErrorFallbackComponent,
    ResetBoundaryOnNavDirective,
    DialogFocusTrapDirective,
  ],
  template: `
    <div
      class="flex min-h-[calc(100dvh-var(--app-header-offset,var(--ah-nav-height,56px)))] lg:h-[calc(100dvh-var(--app-header-offset,var(--ah-nav-height,56px)))] lg:overflow-hidden bg-base-100 text-base-content font-sans selection:bg-primary/30"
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
        class="fixed top-[var(--app-header-offset,56px)] bottom-0 lg:sticky lg:top-0 lg:bottom-auto lg:h-full w-64 max-w-[85vw] lg:max-w-none z-50 bg-base-100 border-r border-border-subtle flex flex-col overflow-y-auto no-scrollbar transition-all duration-300 -left-72 lg:left-0 shadow-2xl lg:shadow-none shrink-0"
        [class.-left-72]="!sidebarOpen()"
        [class.left-0]="sidebarOpen()"
        [attr.inert]="isDrawerInert() ? '' : null"
      >
        <!-- Sticky Package Switcher Header -->
        <div
          class="flex-none sticky top-0 z-20 flex items-center gap-2 px-3 h-[57px] border-b border-border-subtle bg-base-100/95 backdrop-blur-md"
        >
          <app-package-switcher
            class="flex-1 min-w-0"
            [libraries]="libraries()"
            [activeLibrary]="activeLibrary()"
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

        <!-- Sidebar Navigation -->
        @if (activeLibrary(); as lib) {
          <nav class="flex-1 py-4 px-3" aria-label="Documentation sections">
            <!-- Overview Link -->
            <a
              [routerLink]="lib.overviewRoute"
              queryParamsHandling="merge"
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
            @for (section of lib.sections; track section.title) {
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
                        queryParamsHandling="merge"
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
                        queryParamsHandling="merge"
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
          <!-- Guide Navigation above Packages on /docs and /docs/getting-started -->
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
          <nav class="flex-1 py-4 px-3 flex flex-col gap-1" aria-label="Packages">
            <div
              class="px-3 py-1 text-[11px] font-black uppercase tracking-[0.2em] text-base-content/70 mb-1"
            >
              Packages
            </div>
            @for (lib of libraries(); track lib.id) {
              <a
                [routerLink]="lib.overviewRoute"
                queryParamsHandling="merge"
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
                        queryParamsHandling="merge"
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
              class="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-full border border-border-subtle bg-base-200/70 text-xs font-semibold text-base-content/85 hover:text-base-content hover:bg-base-content/10 hover:border-border transition-colors cursor-pointer lg:hidden shrink-0 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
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
                queryParamsHandling="merge"
                [attr.aria-current]="!activeLibrary() && !isGettingStarted() ? 'page' : null"
                class="text-base-content/65 hover:text-base-content transition-colors no-underline shrink-0"
                >docs</a
              >
              @if (isGettingStarted()) {
                <span class="text-text-muted shrink-0">/</span>
                <span aria-current="page" class="text-base-content truncate drop-shadow-sm"
                  >Getting Started</span
                >
              } @else if (activeLibrary(); as lib) {
                <span class="text-text-muted shrink-0">/</span>
                <a
                  [routerLink]="lib.overviewRoute"
                  queryParamsHandling="merge"
                  [attr.aria-current]="!activeItem() ? 'page' : null"
                  class="text-base-content/60 hover:text-base-content transition-colors truncate shrink-0 max-w-[150px] sm:max-w-[180px] no-underline"
                  >{{ lib.label }}</a
                >
                @if (activeItem(); as item) {
                  <span class="text-text-muted shrink-0">/</span>
                  <span
                    aria-current="page"
                    class="text-base-content truncate min-w-[60px] flex-1 lg:flex-initial lg:max-w-[160px] drop-shadow-sm"
                    >{{ item.label }}</span
                  >
                }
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
                  class="inline-flex items-center justify-center gap-1.5 min-h-9 md:min-w-9 lg:min-h-0 lg:min-w-0 px-3 sm:px-3.5 md:px-2.5 lg:px-3.5 py-1.5 rounded-full text-xs font-semibold bg-base-200/70 text-base-content/85 hover:text-base-content hover:bg-base-content/10 border border-border-subtle hover:border-border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                  [class.text-success]="copiedMd()"
                  [class.border-success/40]="copiedMd()"
                  [class.bg-success/10]="copiedMd()"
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
                    } @else {
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="1.8"
                        d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                      ></path>
                    }
                  </svg>
                  <span class="md:sr-only lg:not-sr-only">{{
                    copiedMd() ? 'Copied' : 'Copy MD'
                  }}</span>
                </button>
              }
              @if (!isMobileViewport()) {
                <app-vitals-panel variant="popover" />
              }
              <a
                href="llms.txt"
                target="_blank"
                rel="noopener noreferrer"
                class="hidden xl:inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold text-base-content/60 hover:text-primary hover:bg-base-content/5 no-underline transition-colors whitespace-nowrap"
                title="LLM-friendly full documentation index"
              >
                llms.txt
              </a>
              <app-version-dropdown />
            </div>
          </div>
        </div>

        <!-- Page Content -->
        <main
          #mainContent
          id="main-content"
          class="flex-1 lg:overflow-y-auto no-scrollbar p-6 sm:p-10 lg:p-12 pb-24 sm:pb-24 lg:pb-24 lg:scroll-pt-[calc(var(--ah-docs-topbar-height)+1rem)] scroll-pb-6"
          tabindex="-1"
        >
          <div class="w-full">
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
            @if (activeLibrary(); as lib) {
              <footer
                class="max-w-[900px] mx-auto mt-12 pt-8 pb-20 border-t border-border-subtle flex flex-col gap-6"
              >
                @if (prevNextItems(); as nav) {
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    @if (nav.prev; as prev) {
                      <a
                        [routerLink]="prev.route"
                        queryParamsHandling="merge"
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
                        queryParamsHandling="merge"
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

                <div
                  class="flex flex-wrap items-center justify-between gap-4 text-xs text-base-content/60"
                >
                  <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
                    @if (hasValidDocResolution()) {
                      <a
                        [href]="editOnGithubUrl()"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="hover:text-primary no-underline font-medium transition-colors"
                      >
                        Edit this page on GitHub ↗
                      </a>
                    }
                    @if (librarySourceUrl(); as sourceUrl) {
                      <a
                        [href]="sourceUrl"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="hover:text-primary no-underline font-medium transition-colors"
                      >
                        Library Source ↗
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
                      class="hover:text-primary no-underline font-medium transition-colors"
                    >
                      Report Issue ↗
                    </a>
                  </div>
                  <a
                    href="llms.txt"
                    target="_blank"
                    rel="noopener noreferrer"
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
            } @else if (isMobileViewport()) {
              <footer class="max-w-[900px] mx-auto mt-10 pt-6 pb-12 border-t border-border-subtle">
                <app-vitals-panel variant="inline" />
              </footer>
            }
          </div>
        </main>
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
  private readonly clipboard = injectClipboard();
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly docsMarkdown = inject(DocsMarkdownService);
  private copyResetTimer?: ReturnType<typeof setTimeout>;

  private readonly versionService = inject(DocsVersionService);
  private readonly historyService = inject(DocsHistoryService);

  private readonly firstSidebar = viewChild<ElementRef<HTMLElement>>('firstSidebar');
  private readonly sidebarToggleBtn = viewChild<ElementRef<HTMLButtonElement>>('sidebarToggleBtn');
  private readonly mainContent = viewChild<ElementRef<HTMLElement>>('mainContent');
  private lastUrlPath: string | null = null;

  readonly bookmarkedItems = this.historyService.bookmarkedItems;
  readonly guideItems = GETTING_STARTED_GUIDE_ITEMS;
  readonly libraries = computed(() => getNavLibrariesForVersion(this.versionService.version()));

  // Reactive signal that updates on every navigation
  private currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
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

  readonly activeLibrary = computed(() => {
    const url = this.currentUrl().split(/[?#]/)[0];
    return this.libraries().find((lib) => url.startsWith(lib.overviewRoute)) ?? null;
  });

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
  protected readonly isDrawerInert = computed(() => this.isMobileViewport() && !this.sidebarOpen());
  protected readonly isMobileDrawerOpen = computed(
    () => this.isMobileViewport() && this.sidebarOpen(),
  );
  protected copiedMd = signal(false);

  readonly activeDemoLink = computed(() => {
    if (!this.hasValidDocResolution()) return null;
    const lib = this.activeLibrary();
    if (!lib) return null;
    const pkg = PACKAGES.find((p) => p.docsLink === lib.overviewRoute);
    return pkg?.demoLink ?? null;
  });

  readonly activeDemoQueryParams = computed<Record<string, string> | null>(
    (): Record<string, string> | null => {
      const lib = this.activeLibrary();
      const item = this.activeItem();
      if (!lib || !item) return null;
      const slug = item.route.split('/').pop() ?? '';
      if (!slug) return null;

      if (lib.id !== 'browser-web-apis') {
        return this.activeDemoLink() ? { service: slug } : null;
      }

      if (
        [
          'page-visibility',
          'network-information',
          'resize-observer',
          'intersection-observer',
        ].includes(slug)
      ) {
        return { tab: 'observers', service: slug };
      }
      if (['camera', 'media-devices', 'media-recorder', 'speech-synthesis'].includes(slug)) {
        return { tab: 'media', service: slug };
      }
      if (
        [
          'screen-wake-lock',
          'screen-orientation',
          'fullscreen',
          'vibration',
          'eye-dropper',
          'idle-detector',
        ].includes(slug)
      ) {
        return { tab: 'system', service: slug };
      }
      if (['clipboard', 'file-system-access'].includes(slug)) {
        return { tab: 'storage', service: slug };
      }
      if (['broadcast-channel', 'server-sent-events', 'web-transport'].includes(slug)) {
        return { tab: 'realtime', service: slug };
      }
      if (['geolocation', 'notification'].includes(slug)) {
        return { tab: 'location', service: slug };
      }
      return null;
    },
  );

  readonly activeDemoFragment = computed<string | undefined>(() => {
    const item = this.activeItem();
    if (!item || !this.activeDemoLink()) return undefined;
    const slug = item.route.split('/').pop();
    return slug || undefined;
  });

  readonly librarySourceUrl = computed(() => {
    const lib = this.activeLibrary();
    if (!lib) return null;
    return `https://github.com/Gaspar1992/angular-helpers/tree/main/libs/${lib.id}`;
  });

  readonly reportIssueUrl = computed(() => {
    const lib = this.activeLibrary();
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

    const success = await this.clipboard.writeText(md);
    if (success) {
      this.copiedMd.set(true);
      this.liveAnnouncer.announce('Page documentation copied as Markdown');
      if (this.copyResetTimer) {
        clearTimeout(this.copyResetTimer);
      }
      this.copyResetTimer = setTimeout(() => this.copiedMd.set(false), 1800);
    }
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
      if (this.copyResetTimer) {
        clearTimeout(this.copyResetTimer);
      }
    });

    effect(() => {
      const url = this.currentUrl();
      const hashIdx = url.indexOf('#');
      const pathWithQuery = hashIdx === -1 ? url : url.slice(0, hashIdx);
      const path = pathWithQuery.split('?')[0];
      const rawFragment = hashIdx === -1 ? null : url.slice(hashIdx + 1);
      const fragment = rawFragment ? this.decodeFragment(rawFragment) : null;
      const pathChanged = this.lastUrlPath !== null && this.lastUrlPath !== path;
      this.lastUrlPath = path;

      // Wait for DOM update after navigation
      queueMicrotask(() => {
        this.scrollToActiveItem();
        this.syncMainContentScroll(fragment, pathChanged);
      });
    });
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
    target.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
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
        if (itemRect.top < sidebarRect.top || itemRect.bottom > sidebarRect.bottom) {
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
