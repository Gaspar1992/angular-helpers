import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgOptimizedImage } from '@angular/common';
import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';
import { SeoService } from '../core/services/seo.service';
import { PackageManagerService } from '../core/services/package-manager.service';
import { GENERATED_METADATA } from '../core/config/packages.generated';
import type { PackageInfo } from '../core/config/packages.data';
import { HOME_FEATURES, HOME_STATS, HOME_PACKAGES, HOME_CODE_TABS } from './config/home.config';
import { CodeWindowComponent } from '../shared/components/code-window/code-window.component';
import { StatsBarComponent } from './ui/stats-bar/stats-bar.component';
import { FeatureCardComponent } from './ui/feature-card/feature-card.component';
import { SiteFooterComponent } from '../shared/components/site-footer/site-footer.component';
import { PackageIconComponent } from '../shared/components/package-icon/package-icon.component';
import {
  PackageManagerSwitcherComponent,
  type PackageInstallOption,
} from '../shared/components/package-manager-switcher/package-manager-switcher.component';

@Component({
  selector: 'app-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    NgOptimizedImage,
    CodeWindowComponent,
    FeatureCardComponent,
    StatsBarComponent,
    SiteFooterComponent,
    PackageIconComponent,
    PackageManagerSwitcherComponent,
  ],
  template: `
    <!-- MAIN WRAPPER -->
    <main id="main-content" class="min-h-dvh overflow-x-clip">
      <!-- HERO SECTION -->
      <section class="hero-section @container">
        <!-- Ambient Background & Dot Grid -->
        <div class="hero-grid" aria-hidden="true"></div>
        <div class="ambient-glow glow-primary" aria-hidden="true"></div>
        <div class="ambient-glow glow-secondary" aria-hidden="true"></div>

        <div
          class="max-width-container grid grid-cols-1 lg:grid-cols-[minmax(0,11fr)_minmax(0,13fr)] items-center gap-8 lg:gap-12 min-w-0 relative z-10"
        >
          <header class="w-full min-w-0 flex flex-col items-start text-left gap-4 sm:gap-5 z-10">
            <!-- Badge -->
            <div
              class="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-primary/10 border border-primary/25 text-primary shadow-sm"
            >
              <span class="w-2 h-2 rounded-full bg-primary" aria-hidden="true"></span>
              <span class="text-[11px] font-bold uppercase tracking-widest"
                >Angular 20-22 Ready</span
              >
            </div>

            <!-- Hero Headline -->
            <h1
              class="text-4xl sm:text-5xl lg:text-[3.25rem] font-black leading-[1.08] tracking-tight text-balance text-base-content m-0"
            >
              The Modular Toolkit for
              <span class="hero-accent block text-gradient-display mt-1">Modern Angular.</span>
            </h1>

            <p
              class="text-sm sm:text-base text-base-content/75 font-medium max-w-xl m-0 leading-relaxed"
            >
              Nine focused, signal-first libraries for Browser APIs, Security, Reactive Storage,
              Worker HTTP, OpenLayers Maps, Yjs CRDTs, Core, Testing, and Schematics.
            </p>

            <!-- Actions -->
            <div class="flex flex-wrap items-center gap-3.5 pt-1">
              <a
                routerLink="/docs"
                class="btn btn-primary min-h-11 h-11 shadow-lg shadow-primary/20 hover:shadow-xl hover:shadow-primary/30 transition-all font-bold px-6 rounded-xl border-none focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              >
                Get started
              </a>
              <a
                routerLink="/demo"
                class="btn btn-outline min-h-11 h-11 gap-2 border-border-control hover:border-primary/40 hover:bg-primary/10 text-base-content font-bold px-5 rounded-xl focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              >
                <svg
                  aria-hidden="true"
                  class="w-3.5 h-3.5 fill-current text-primary"
                  viewBox="0 0 16 16"
                >
                  <path
                    d="M4 3.2v9.6a.6.6 0 0 0 .92.51l8.04-4.8a.6.6 0 0 0 0-1.02L4.92 2.69A.6.6 0 0 0 4 3.2z"
                  ></path>
                </svg>
                <span>Explore Demos</span>
              </a>
            </div>
          </header>

          <!-- Interactive Code Showcase Window -->
          <div class="w-full min-w-0 z-10 flex flex-col gap-3">
            <app-code-window
              [tabs]="codeTabs"
              [activeTab]="activeTabIndex()"
              (activeTabChange)="onTabChange($event)"
            />
            <!-- Synchronized Install Command Bar -->
            <app-package-manager-switcher
              [pkg]="activeNpmPackage()"
              [packages]="packageOptions"
              [compact]="true"
              commandTestId="hero-install-command"
              (pkgChange)="onPackageSelect($event)"
            />
          </div>
        </div>
      </section>

      <!-- STATS -->
      <app-stats-bar [stats]="stats" />

      <!-- FEATURES SECTION -->
      @defer (hydrate on viewport) {
        <section
          id="features-section"
          aria-labelledby="features-title"
          class="py-24 sm:py-32 px-6 border-b border-base-300 bg-base-100"
        >
          <div class="max-width-container">
            <h2 id="features-title" class="sr-only">Everything you need. Nothing you don't.</h2>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-10 sm:gap-14">
              @for (f of features; track f.title) {
                <app-feature-card [feature]="f" />
              }
            </div>
          </div>
        </section>
      }

      <!-- PACKAGES BENTO BOX -->
      @defer (hydrate on viewport) {
        <section
          aria-labelledby="packages-title"
          class="py-16 sm:py-24 border-b border-base-300 bg-base-100 @container"
        >
          <div class="max-width-container text-center">
            <div
              class="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-primary/10 border border-primary/25 text-primary text-xs font-bold uppercase tracking-widest mb-4"
            >
              Modular Architecture
            </div>
            <h2
              id="packages-title"
              class="bento-title text-[2.25rem] sm:text-[3.5rem] font-black tracking-tighter leading-none m-0 mb-12 text-center text-balance text-gradient-display pb-1"
            >
              Nine packages. <br class="sm:hidden" />Zero bloat.
            </h2>

            <div class="grid grid-cols-1 @2xl:grid-cols-2 gap-4 sm:gap-5 lg:gap-6 text-left">
              @for (p of packages; track p.npmPackage; let i = $index) {
                <div [class.@2xl:col-span-2]="i === 0" class="h-full min-w-0 @container">
                  @if (i === 0) {
                    <article
                      class="demo-card demo-card-interactive p-4 sm:p-6 lg:p-7 h-full min-w-0 group overflow-hidden"
                      data-testid="featured-package-card"
                    >
                      <div
                        class="grid grid-cols-1 @2xl:grid-cols-2 gap-5 @2xl:gap-6 lg:gap-8 h-full relative z-10 min-w-0"
                      >
                        <!-- Left column: Header, npm badge, tags, description, actions -->
                        <div class="flex flex-col justify-between min-w-0">
                          <div class="min-w-0">
                            <div class="flex items-center gap-3 min-w-0">
                              <div
                                class="p-2 sm:p-2.5 bg-base-100/70 rounded-xl border border-base-content/10 shadow-sm shrink-0"
                              >
                                <app-package-icon [pkg]="p.name" [size]="28" />
                              </div>
                              <h3
                                class="text-xl sm:text-2xl font-black text-base-content m-0 flex flex-wrap items-center gap-2 tracking-tight min-w-0 break-words"
                              >
                                {{ p.name }}
                                @if (p.badge) {
                                  <span class="badge badge-primary font-black">{{ p.badge }}</span>
                                }
                              </h3>
                            </div>

                            <div class="mt-2.5 min-w-0">
                              <button
                                type="button"
                                data-testid="package-copy-install"
                                class="inline-flex items-center gap-2 min-h-11 sm:min-h-8 max-w-full rounded-full border border-primary/25 bg-primary/10 px-3 py-1 font-mono text-[11px] sm:text-xs text-primary hover:border-primary/45 hover:bg-primary/15 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                                [class.text-success]="copiedPkg() === p.npmPackage"
                                [class.border-success/40]="copiedPkg() === p.npmPackage"
                                [class.bg-success/10]="copiedPkg() === p.npmPackage"
                                (click)="copyPackageInstallCommand(p)"
                                [attr.title]="pmService.getInstallCommand(p.npmPackage)"
                              >
                                <code data-testid="package-npm-badge" class="truncate min-w-0">
                                  {{ pmService.getInstallCommand(p.npmPackage) }}
                                </code>
                                <span
                                  class="inline-flex items-center gap-1 shrink-0 text-[10px] font-sans font-bold uppercase tracking-wider"
                                >
                                  @if (copiedPkg() === p.npmPackage) {
                                    <svg
                                      aria-hidden="true"
                                      class="w-3.5 h-3.5"
                                      fill="none"
                                      stroke="currentColor"
                                      stroke-width="2.2"
                                      viewBox="0 0 24 24"
                                    >
                                      <path
                                        stroke-linecap="round"
                                        stroke-linejoin="round"
                                        d="M5 13l4 4L19 7"
                                      />
                                    </svg>
                                    <span>Copied!</span>
                                  } @else {
                                    <svg
                                      aria-hidden="true"
                                      class="w-3.5 h-3.5"
                                      fill="none"
                                      stroke="currentColor"
                                      stroke-width="1.8"
                                      viewBox="0 0 24 24"
                                    >
                                      <rect height="13" rx="2" width="13" x="9" y="9" />
                                      <path
                                        d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"
                                      />
                                    </svg>
                                    <span>Copy</span>
                                  }
                                </span>
                              </button>
                            </div>

                            @if (p.tags?.length) {
                              <div
                                class="mt-2.5 flex flex-wrap items-center gap-1.5"
                                data-testid="package-tags"
                              >
                                @for (tag of p.tags; track tag) {
                                  <span
                                    data-testid="package-tag"
                                    class="inline-flex items-center whitespace-nowrap rounded-full border border-base-content/10 bg-base-content/5 px-2.5 py-0.5 text-xs font-medium text-base-content/80"
                                  >
                                    {{ tag }}
                                  </span>
                                }
                              </div>
                            }

                            <p
                              class="mt-3 max-w-prose text-sm sm:text-[15px] text-base-content/75 leading-relaxed font-medium m-0"
                              [innerHTML]="p.description"
                            ></p>
                          </div>

                          <div
                            class="mt-5 pt-4 border-t border-base-content/10 flex flex-wrap items-center justify-between gap-2"
                          >
                            @if (p.docsLink) {
                              <a
                                [routerLink]="p.docsLink"
                                class="inline-flex items-center gap-1 min-h-11 sm:min-h-9 px-2 -ml-2 rounded-lg text-xs sm:text-sm font-semibold text-base-content/75 hover:text-base-content hover:bg-base-content/5 no-underline whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                              >
                                <span>Explore documentation</span>
                                <span aria-hidden="true">→</span>
                              </a>
                            } @else {
                              <span class="text-sm text-text-muted italic font-medium"
                                >Documentation under construction</span
                              >
                            }
                            @if (p.demoLink) {
                              <a
                                [routerLink]="p.demoLink"
                                class="inline-flex items-center gap-1.5 min-h-11 sm:min-h-9 px-3 py-1.5 rounded-lg text-xs font-bold bg-primary/10 text-primary border border-primary/25 hover:bg-primary/20 no-underline whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                              >
                                <span aria-hidden="true">▶</span>
                                <span>Live Demo</span>
                              </a>
                            }
                          </div>
                        </div>

                        <!-- Right column: Recessed panel with labeled highlights bullet list -->
                        <div
                          class="flex flex-col justify-center rounded-2xl border border-base-content/10 bg-base-100/60 p-4 sm:p-5 lg:p-6 min-w-0"
                          data-testid="featured-highlights-panel"
                        >
                          <h4
                            class="text-xs font-bold uppercase tracking-wider text-base-content/70 m-0 mb-3"
                          >
                            {{ p.highlightsLabel }}
                          </h4>
                          <ul
                            [id]="'highlights-' + p.name"
                            class="list-none m-0 p-0 space-y-2 text-[13px] sm:text-sm leading-snug text-base-content/80 min-w-0"
                            data-testid="package-highlights"
                          >
                            @for (item of visibleHighlights(p, true); track item) {
                              <li class="flex items-start gap-2.5 min-w-0">
                                <span
                                  class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                                  aria-hidden="true"
                                ></span>
                                <span class="min-w-0 break-words">{{ item }}</span>
                              </li>
                            }
                          </ul>
                        </div>
                      </div>
                    </article>
                  } @else {
                    <article
                      class="demo-card demo-card-interactive flex flex-col gap-3 sm:gap-3.5 p-4 sm:p-5 lg:p-7 h-full min-w-0 group overflow-hidden"
                      data-testid="package-card"
                    >
                      @if (p.name === 'worker-http') {
                        <div
                          class="absolute right-0 top-0 bottom-0 w-1/2 opacity-20 group-hover:opacity-40 transition-opacity pointer-events-none hidden md:block overflow-hidden"
                          aria-hidden="true"
                          data-testid="worker-http-diagram"
                        >
                          <div
                            class="absolute inset-0 bg-gradient-to-l from-transparent to-base-200 z-10"
                          ></div>
                          <div
                            class="w-full h-full flex flex-col justify-center items-end pr-10 gap-8"
                          >
                            <div
                              class="w-48 h-12 bg-base-100 rounded-xl border border-base-300 flex items-center px-4 shadow-sm"
                            >
                              <span class="text-xs font-mono text-text-muted">UI Thread</span>
                            </div>
                            <div
                              class="w-48 h-16 bg-primary/10 rounded-xl border border-primary/30 shadow-[0_0_30px_rgba(59,130,246,0.2)] flex items-center px-4 relative"
                            >
                              <div class="absolute -top-6 left-1/2 w-0.5 h-6 bg-primary/40"></div>
                              <span class="text-xs font-mono text-primary font-bold"
                                >Web Worker</span
                              >
                            </div>
                          </div>
                        </div>
                      }

                      <div class="relative z-10 min-w-0">
                        <div class="flex items-center gap-3 min-w-0">
                          <div
                            class="p-2 sm:p-2.5 bg-base-100/70 rounded-xl border border-base-content/10 shadow-sm shrink-0"
                          >
                            <app-package-icon [pkg]="p.name" [size]="28" />
                          </div>
                          <h3
                            class="text-xl sm:text-2xl font-black text-base-content m-0 flex flex-wrap items-center gap-2 tracking-tight min-w-0 break-words"
                          >
                            {{ p.name }}
                            @if (p.badge) {
                              <span class="badge badge-primary font-black">{{ p.badge }}</span>
                            }
                          </h3>
                        </div>

                        <div class="mt-2.5 min-w-0">
                          <button
                            type="button"
                            data-testid="package-copy-install"
                            class="inline-flex items-center gap-2 min-h-11 sm:min-h-8 max-w-full rounded-full border border-primary/25 bg-primary/10 px-3 py-1 font-mono text-[11px] sm:text-xs text-primary hover:border-primary/45 hover:bg-primary/15 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                            [class.text-success]="copiedPkg() === p.npmPackage"
                            [class.border-success/40]="copiedPkg() === p.npmPackage"
                            [class.bg-success/10]="copiedPkg() === p.npmPackage"
                            (click)="copyPackageInstallCommand(p)"
                            [attr.title]="pmService.getInstallCommand(p.npmPackage)"
                          >
                            <code data-testid="package-npm-badge" class="truncate min-w-0">
                              {{ pmService.getInstallCommand(p.npmPackage) }}
                            </code>
                            <span
                              class="inline-flex items-center gap-1 shrink-0 text-[10px] font-sans font-bold uppercase tracking-wider"
                            >
                              @if (copiedPkg() === p.npmPackage) {
                                <svg
                                  aria-hidden="true"
                                  class="w-3.5 h-3.5"
                                  fill="none"
                                  stroke="currentColor"
                                  stroke-width="2.2"
                                  viewBox="0 0 24 24"
                                >
                                  <path
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    d="M5 13l4 4L19 7"
                                  />
                                </svg>
                                <span>Copied!</span>
                              } @else {
                                <svg
                                  aria-hidden="true"
                                  class="w-3.5 h-3.5"
                                  fill="none"
                                  stroke="currentColor"
                                  stroke-width="1.8"
                                  viewBox="0 0 24 24"
                                >
                                  <rect height="13" rx="2" width="13" x="9" y="9" />
                                  <path
                                    d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"
                                  />
                                </svg>
                                <span>Copy</span>
                              }
                            </span>
                          </button>
                        </div>

                        @if (p.tags?.length) {
                          <div
                            class="mt-2.5 flex flex-wrap items-center gap-1.5"
                            data-testid="package-tags"
                          >
                            @for (tag of p.tags; track tag) {
                              <span
                                data-testid="package-tag"
                                class="inline-flex items-center whitespace-nowrap rounded-full border border-base-content/10 bg-base-content/5 px-2.5 py-0.5 text-xs font-medium text-base-content/80"
                              >
                                {{ tag }}
                              </span>
                            }
                          </div>
                        }
                      </div>

                      <p
                        class="max-w-prose text-sm text-base-content/75 leading-relaxed relative z-10 font-medium m-0 min-w-0"
                        [innerHTML]="p.description"
                      ></p>

                      <div class="relative z-10 min-w-0">
                        <ul
                          [id]="'highlights-' + p.name"
                          class="list-none m-0 p-0 space-y-1.5 text-[13px] sm:text-sm leading-snug text-base-content/75 min-w-0"
                          data-testid="package-highlights"
                        >
                          @for (item of visibleHighlights(p, false); track item) {
                            <li class="flex items-start gap-2 min-w-0">
                              <span
                                class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                                aria-hidden="true"
                              ></span>
                              <span class="min-w-0 break-words">{{ item }}</span>
                            </li>
                          }
                        </ul>

                        @if (p.highlights.length > 3) {
                          <button
                            type="button"
                            data-testid="highlights-toggle"
                            class="mt-1.5 inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-2 -ml-2 rounded-lg text-xs font-semibold text-primary hover:text-base-content hover:bg-base-content/5 transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                            [attr.aria-expanded]="isCardExpanded(p.npmPackage)"
                            [attr.aria-controls]="'highlights-' + p.name"
                            (click)="toggleCardHighlights(p.npmPackage)"
                          >
                            @if (isCardExpanded(p.npmPackage)) {
                              <span>Show fewer highlights</span>
                            } @else {
                              <span>+{{ p.highlights.length - 3 }} more highlights</span>
                            }
                          </button>
                        }
                      </div>

                      <div
                        class="mt-auto pt-3 border-t border-base-content/10 flex flex-wrap items-center justify-between gap-2 relative z-10"
                      >
                        @if (p.docsLink) {
                          <a
                            [routerLink]="p.docsLink"
                            class="inline-flex items-center gap-1 min-h-11 sm:min-h-9 px-2 -ml-2 rounded-lg text-xs sm:text-sm font-semibold text-base-content/75 hover:text-base-content hover:bg-base-content/5 no-underline whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                          >
                            <span>Explore documentation</span>
                            <span aria-hidden="true">→</span>
                          </a>
                        } @else {
                          <span class="text-sm text-text-muted italic font-medium"
                            >Documentation under construction</span
                          >
                        }
                        @if (p.demoLink) {
                          <a
                            [routerLink]="p.demoLink"
                            class="inline-flex items-center gap-1.5 min-h-11 sm:min-h-9 px-3 py-1.5 rounded-lg text-xs font-bold bg-primary/10 text-primary border border-primary/25 hover:bg-primary/20 no-underline whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                          >
                            <span aria-hidden="true">▶</span>
                            <span>Live Demo</span>
                          </a>
                        }
                      </div>
                    </article>
                  }
                </div>
              }
            </div>
          </div>
        </section>
      }

      <!-- CTA SECTION -->
      @defer (hydrate on viewport) {
        <section
          aria-labelledby="cta-title"
          class="py-20 sm:py-28 px-4 sm:px-6 border-b border-base-300 bg-base-100"
        >
          <div
            class="demo-card max-w-3xl mx-auto p-10 sm:p-14 text-center flex flex-col items-center gap-6 relative overflow-hidden"
          >
            <div class="cta-glow" aria-hidden="true"></div>
            <div
              class="p-4 bg-primary/10 rounded-3xl border border-primary/20 shadow-inner mb-1 relative z-10"
            >
              <img
                ngSrc="icon.webp"
                alt=""
                width="64"
                height="64"
                aria-hidden="true"
                class="drop-shadow-[0_0_20px_rgba(59,130,246,0.4)]"
              />
            </div>
            <h2
              id="cta-title"
              class="cta-title text-[2.25rem] sm:text-[3.25rem] font-black tracking-tighter leading-none m-0 text-balance text-gradient-display pb-1 relative z-10"
            >
              Ready to scale?
            </h2>
            <p
              class="text-base sm:text-lg text-base-content/70 leading-relaxed font-medium m-0 max-w-xl text-balance relative z-10"
            >
              {{ packages.length }} MIT-licensed libraries, {{ browserApiServiceCount }} Browser API
              services, and {{ signalPrimitiveCount }} signal primitives built for Angular 20-22.
            </p>
            <div class="flex flex-wrap gap-3 sm:gap-4 justify-center mt-2 relative z-10">
              <a
                routerLink="/docs"
                class="btn btn-primary btn-lg px-8 rounded-2xl font-bold shadow-xl shadow-primary/20 border-none focus-visible:outline-2 focus-visible:outline-primary"
              >
                Start building
              </a>
              <a
                routerLink="/demo"
                class="btn btn-outline btn-lg border-border-control hover:border-primary/40 hover:bg-primary/10 text-base-content font-bold px-8 rounded-2xl focus-visible:outline-2 focus-visible:outline-primary"
              >
                Explore Demos
              </a>
              <a
                href="https://github.com/Gaspar1992/angular-helpers"
                target="_blank"
                rel="noopener noreferrer"
                class="btn btn-ghost btn-lg text-base-content/80 hover:text-base-content hover:bg-base-content/5 font-bold px-6 rounded-2xl focus-visible:outline-2 focus-visible:outline-primary"
              >
                GitHub
              </a>
            </div>
          </div>
        </section>
      }
    </main>

    <app-site-footer />
  `,
  styles: `
    @reference "../../styles.css";
    .hero-section {
      @apply relative overflow-hidden pt-8 lg:pt-12 pb-12 lg:pb-16 border-b border-base-300 bg-base-100;
    }
    .hero-grid {
      position: absolute;
      inset: 0;
      background-image: radial-gradient(
        circle,
        color-mix(in oklab, white 18%, transparent) 1px,
        transparent 1px
      );
      background-size: 24px 24px;
      mask-image: radial-gradient(ellipse 75% 65% at 50% 30%, black 35%, transparent 100%);
      -webkit-mask-image: radial-gradient(ellipse 75% 65% at 50% 30%, black 35%, transparent 100%);
      pointer-events: none;
      opacity: 0.45;
    }
    .ambient-glow {
      @apply absolute rounded-full pointer-events-none opacity-60;
    }
    .glow-primary {
      @apply -top-24 -left-20 w-96 h-96;
      background: radial-gradient(
        circle at center,
        color-mix(in oklab, var(--ah-primary) 22%, transparent) 0%,
        transparent 70%
      );
    }
    .glow-secondary {
      @apply top-1/2 -right-20 w-80 h-80;
      background: radial-gradient(
        circle at center,
        color-mix(in oklab, var(--ah-accent) 14%, transparent) 0%,
        transparent 70%
      );
    }
    .cta-glow {
      position: absolute;
      top: -4rem;
      left: 50%;
      transform: translateX(-50%);
      width: min(32rem, 90vw);
      height: 12rem;
      background: radial-gradient(
        ellipse at center,
        color-mix(in oklab, var(--ah-primary) 18%, transparent) 0%,
        color-mix(in oklab, var(--ah-accent) 10%, transparent) 50%,
        transparent 75%
      );
      pointer-events: none;
    }
    @media (forced-colors: active) {
      .hero-grid,
      .ambient-glow,
      .cta-glow {
        display: none;
      }
    }
  `,
})
export class HomeComponent {
  private readonly seo = inject(SeoService);
  private readonly clipboard = injectClipboard();
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly pmService = inject(PackageManagerService);
  private readonly installBar = viewChild(PackageManagerSwitcherComponent);

  protected readonly copiedPkg = signal<string | null>(null);
  private copyResetTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    this.seo.updateMetadata({
      title: 'The Modular Toolkit for Modern Angular',
      description:
        'Nine focused, signal-first libraries for Browser APIs, Security, Reactive Storage, Worker HTTP, OpenLayers Maps, Yjs CRDTs, Core, Testing, and Schematics.',
      keywords:
        'Angular, Signals, Web Workers, WebCrypto, Geolocation, OpenLayers, Yjs, CRDT, Storage, Security',
      url: '/',
      locale: 'en_US',
      alternates: [
        { hreflang: 'en', url: '/' },
        { hreflang: 'es', url: '/es' },
        { hreflang: 'x-default', url: '/' },
      ],
    });

    this.destroyRef.onDestroy(() => {
      if (this.copyResetTimer) {
        clearTimeout(this.copyResetTimer);
      }
    });
  }

  protected readonly features = HOME_FEATURES;
  protected readonly stats = HOME_STATS;
  protected readonly packages = HOME_PACKAGES;
  protected readonly browserApiServiceCount = GENERATED_METADATA.browserWebApis.serviceCount;
  protected readonly signalPrimitiveCount = GENERATED_METADATA.browserWebApis.injectFnCount;
  protected readonly codeTabs = HOME_CODE_TABS;
  protected readonly packageOptions: readonly PackageInstallOption[] = HOME_PACKAGES.map((p) => ({
    label: p.title ?? p.name,
    npmPackage: p.npmPackage,
  }));

  protected readonly activeTabIndex = signal(0);
  protected readonly expandedCards = signal<ReadonlySet<string>>(new Set());
  protected readonly activeTab = computed(
    () => this.codeTabs[this.activeTabIndex()] ?? this.codeTabs[0],
  );
  protected readonly activeNpmPackage = linkedSignal(
    () => this.activeTab().npmPackage ?? '@angular-helpers/browser-web-apis',
  );

  protected isCardExpanded(npmPackage: string): boolean {
    return this.expandedCards().has(npmPackage);
  }

  protected visibleHighlights(pkg: PackageInfo, isFeatured: boolean): readonly string[] {
    if (isFeatured || this.isCardExpanded(pkg.npmPackage)) {
      return pkg.highlights;
    }
    return pkg.highlights.slice(0, 3);
  }

  protected toggleCardHighlights(npmPackage: string): void {
    this.expandedCards.update((current) => {
      const next = new Set(current);
      if (next.has(npmPackage)) {
        next.delete(npmPackage);
      } else {
        next.add(npmPackage);
      }
      return next;
    });
  }

  protected onTabChange(index: number): void {
    this.activeTabIndex.set(index);
  }

  protected onPackageSelect(npmPackage: string): void {
    const tabIdx = this.codeTabs.findIndex((t) => t.npmPackage === npmPackage);
    if (tabIdx !== -1) {
      this.activeTabIndex.set(tabIdx);
    } else {
      this.activeNpmPackage.set(npmPackage);
    }
  }

  async copyInstallCommand(): Promise<void> {
    await this.installBar()?.copy();
  }

  protected async copyPackageInstallCommand(pkg: PackageInfo): Promise<void> {
    const command = this.pmService.getInstallCommand(pkg.npmPackage);
    const success = await this.clipboard.writeText(command);
    if (success) {
      this.copiedPkg.set(pkg.npmPackage);
      this.liveAnnouncer.announce(
        `Install command for ${pkg.title ?? pkg.name} copied to clipboard`,
      );
      if (this.copyResetTimer) {
        clearTimeout(this.copyResetTimer);
      }
      this.copyResetTimer = setTimeout(() => {
        this.copiedPkg.set(null);
      }, 2000);
    }
  }
}
