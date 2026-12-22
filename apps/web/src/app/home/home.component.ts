import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgOptimizedImage } from '@angular/common';
import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';
import { SeoService } from '../core/services/seo.service';
import {
  PackageManagerService,
  type PackageManager,
} from '../core/services/package-manager.service';
import { HOME_FEATURES, HOME_STATS, HOME_PACKAGES, HOME_CODE_TABS } from './config/home.config';
import { CodeWindowComponent } from '../shared/components/code-window/code-window.component';
import { StatsBarComponent } from './ui/stats-bar/stats-bar.component';
import { FeatureCardComponent } from './ui/feature-card/feature-card.component';
import { SiteFooterComponent } from '../shared/components/site-footer/site-footer.component';
import { PackageIconComponent } from '../shared/components/package-icon/package-icon.component';
import { ScrollableRegionDirective } from '../shared/directives/scrollable-region.directive';

@Component({
  selector: 'app-home',
  imports: [
    RouterLink,
    NgOptimizedImage,
    CodeWindowComponent,
    FeatureCardComponent,
    StatsBarComponent,
    SiteFooterComponent,
    PackageIconComponent,
    ScrollableRegionDirective,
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
          class="max-width-container grid grid-cols-1 place-items-center gap-5 sm:gap-6 min-w-0 relative z-10"
        >
          <header
            class="text-center w-full max-w-3xl min-w-0 flex flex-col items-center gap-3.5 sm:gap-4 z-10"
          >
            <!-- Badge -->
            <div
              class="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-primary/10 border border-primary/25 text-primary shadow-sm"
            >
              <span class="w-2 h-2 rounded-full bg-primary" aria-hidden="true"></span>
              <span class="text-[11px] font-bold uppercase tracking-widest">Angular v22 Ready</span>
            </div>

            <!-- Hero Headline -->
            <h1
              class="text-4xl sm:text-5xl @3xl:text-[3.375rem] font-black leading-[1.08] tracking-tight text-balance text-base-content m-0"
            >
              The Modular Toolkit for <br />
              <span
                class="hero-accent text-transparent bg-clip-text bg-gradient-to-r from-white via-primary to-accent"
                >Modern Angular.</span
              >
            </h1>

            <p
              class="text-sm sm:text-base text-base-content/75 font-medium text-balance max-w-xl m-0 leading-relaxed"
            >
              Signal-first, zoneless Angular libraries for Browser APIs, Security, Storage, Maps,
              and Real-Time CRDTs.
            </p>

            <!-- Actions -->
            <div class="flex flex-wrap items-center justify-center gap-3.5 mt-0.5">
              <a
                routerLink="/docs"
                class="btn btn-primary min-h-11 h-11 shadow-lg shadow-primary/20 hover:shadow-xl hover:shadow-primary/30 transition-all font-bold px-7 rounded-xl border-none focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              >
                Get started
              </a>
              <a
                routerLink="/demo"
                class="btn btn-outline min-h-11 h-11 border-base-content/15 hover:border-primary/40 hover:bg-primary/10 text-base-content font-bold px-7 rounded-xl focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              >
                Explore Demos
              </a>
            </div>
          </header>

          <!-- Code Window + Synchronized Install & Action Bar -->
          <div class="demo-card w-full max-w-4xl min-w-0 z-10 overflow-hidden rounded-2xl">
            <app-code-window
              [tabs]="codeTabs"
              [activeTab]="activeTabIndex()"
              (activeTabChange)="onTabChange($event)"
              [attachedFooter]="true"
            />

            <div
              class="px-4 py-3 border-t border-base-content/10 bg-base-200/90 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <!-- Left: Segmented Package Manager Toggle -->
              <div
                role="group"
                aria-label="Package manager"
                class="inline-flex items-center p-0.5 rounded-lg bg-base-100/90 border border-base-content/10"
              >
                @for (pm of packageManagers; track pm) {
                  <button
                    type="button"
                    class="min-h-11 min-w-11 sm:min-h-7 sm:min-w-0 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-1"
                    [class.bg-primary]="pmService.current() === pm"
                    [class.text-primary-content]="pmService.current() === pm"
                    [class.text-base-content/70]="pmService.current() !== pm"
                    [class.hover:text-base-content]="pmService.current() !== pm"
                    [attr.aria-pressed]="pmService.current() === pm"
                    (click)="selectPackageManager(pm)"
                  >
                    {{ pm }}
                  </button>
                }
              </div>

              <!-- Center: Synchronized Monospace Install Command + Copy Button -->
              <div
                class="flex items-center gap-2 max-w-full min-w-0 px-3 py-1 rounded-lg bg-base-100/90 border border-base-content/10 font-mono text-xs text-base-content/90"
              >
                <code
                  class="overflow-x-auto whitespace-nowrap no-scrollbar select-all focus-visible:outline-2 focus-visible:outline-primary"
                  [appScrollableRegion]="'Install command'"
                  data-testid="hero-install-command"
                  >{{ installCommand() }}</code
                >
                <button
                  type="button"
                  class="inline-flex items-center justify-center min-h-11 min-w-11 sm:min-h-7 sm:min-w-7 rounded-md text-base-content/70 hover:text-primary hover:bg-base-content/5 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-1 transition-colors shrink-0"
                  [class.text-success]="copied()"
                  [attr.aria-label]="
                    copied() ? 'Install command copied to clipboard' : 'Copy install command'
                  "
                  [title]="copied() ? 'Copied!' : 'Copy install command'"
                  (click)="copyInstallCommand()"
                >
                  @if (copied()) {
                    <svg
                      aria-hidden="true"
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.5"
                      class="text-success"
                    >
                      <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                  } @else {
                    <svg
                      aria-hidden="true"
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                    >
                      <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                    </svg>
                  }
                </button>
              </div>

              <!-- Right: Contextual Docs & Demo Links -->
              <div class="flex items-center gap-4 text-xs font-semibold">
                @if (activeTab().docsLink; as docsLink) {
                  <a
                    [routerLink]="docsLink"
                    class="inline-flex items-center min-h-11 sm:min-h-0 text-base-content/75 hover:text-primary transition-colors no-underline rounded-sm focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                  >
                    Read Docs
                  </a>
                }
                @if (activeTab().demoLink; as demoLink) {
                  <a
                    [routerLink]="demoLink"
                    class="inline-flex items-center min-h-11 sm:min-h-0 text-base-content/75 hover:text-primary transition-colors no-underline rounded-sm focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                  >
                    Live Demo
                  </a>
                }
              </div>
            </div>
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
          class="py-24 sm:py-32 px-6 border-b border-base-300 bg-base-100 @container"
        >
          <div class="max-width-container text-center">
            <div
              class="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-primary/10 border border-primary/25 text-primary text-xs font-bold uppercase tracking-widest mb-4"
            >
              Modular Architecture
            </div>
            <h2
              id="packages-title"
              class="bento-title text-[2.25rem] sm:text-[3.5rem] font-black tracking-tighter leading-none m-0 mb-14 text-center text-balance bg-gradient-to-r from-white via-primary to-accent bg-clip-text text-transparent pb-1"
            >
              Nine packages. <br class="sm:hidden" />Zero bloat.
            </h2>

            <div class="grid grid-cols-1 @4xl:grid-cols-2 gap-6 text-left">
              @for (p of packages; track p.npmPackage; let i = $index) {
                <div [class.@4xl:col-span-2]="i === 0" class="h-full">
                  <div
                    class="demo-card demo-card-interactive flex flex-col gap-6 p-6 sm:p-8 h-full group overflow-hidden"
                  >
                    @if (i === 0) {
                      <div
                        class="absolute right-0 top-0 bottom-0 w-1/2 opacity-20 group-hover:opacity-40 transition-opacity pointer-events-none hidden md:block overflow-hidden"
                        aria-hidden="true"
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
                            <span class="text-xs font-mono text-primary font-bold">Web Worker</span>
                          </div>
                        </div>
                      </div>
                    }

                    <div class="flex items-start gap-5 relative z-10">
                      <div
                        class="p-3 bg-base-100/70 rounded-2xl border border-base-content/10 shadow-sm"
                      >
                        <app-package-icon [pkg]="p.name" [size]="36" />
                      </div>
                      <div>
                        <h3
                          class="text-2xl font-black text-base-content m-0 mb-2 flex items-center gap-3 tracking-tight"
                        >
                          {{ p.name }}
                          @if (p.badge) {
                            <span class="badge badge-primary font-black">{{ p.badge }}</span>
                          }
                        </h3>
                        <code
                          class="text-xs font-mono text-primary/90 bg-primary/10 border border-primary/20 px-2.5 py-1 rounded-lg"
                        >
                          {{ p.npmPackage }}
                        </code>
                      </div>
                    </div>

                    <p
                      class="text-base text-base-content/70 leading-relaxed max-w-[450px] relative z-10 font-medium m-0"
                      [innerHTML]="p.description"
                    ></p>

                    <div class="flex flex-wrap gap-2 mt-1 relative z-10">
                      @for (item of p.highlights; track item) {
                        <span
                          class="px-3 py-1 rounded-full text-xs font-semibold bg-base-content/5 border border-base-content/10 text-base-content/80"
                        >
                          {{ item }}
                        </span>
                      }
                    </div>

                    <div
                      class="mt-auto pt-8 flex flex-wrap items-center justify-between gap-3 relative z-10"
                    >
                      @if (p.docsLink) {
                        <a
                          [routerLink]="p.docsLink"
                          class="btn btn-ghost btn-sm text-base-content/75 hover:text-base-content hover:bg-base-content/5 rounded-xl font-bold px-4 focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          Explore documentation <span class="ml-1">→</span>
                        </a>
                      } @else {
                        <span class="text-sm text-text-muted italic font-medium ml-4"
                          >Documentation under construction</span
                        >
                      }
                      @if (p.demoLink) {
                        <a
                          [routerLink]="p.demoLink"
                          class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-primary/10 text-primary border border-primary/25 hover:bg-primary/20 no-underline transition-colors focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          <span aria-hidden="true">▶</span>
                          <span>Live Demo</span>
                        </a>
                      }
                    </div>
                  </div>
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
              class="cta-title text-[2.25rem] sm:text-[3.25rem] font-black tracking-tighter leading-none m-0 text-balance bg-gradient-to-r from-white via-primary to-accent bg-clip-text text-transparent pb-1 relative z-10"
            >
              Ready to scale?
            </h2>
            <p
              class="text-base sm:text-lg text-base-content/70 leading-relaxed font-medium m-0 max-w-xl text-balance relative z-10"
            >
              Join hundreds of developers building robust, high-performance Angular applications
              with our specialized helper suite.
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
                class="btn btn-outline btn-lg border-base-content/15 hover:border-primary/40 hover:bg-primary/10 text-base-content font-bold px-8 rounded-2xl focus-visible:outline-2 focus-visible:outline-primary"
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
      @apply relative overflow-hidden pt-6 sm:pt-7 pb-12 sm:pb-16 border-b border-base-300 bg-base-100;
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
      @apply absolute rounded-full blur-[120px] pointer-events-none opacity-50;
    }
    .glow-primary {
      @apply -top-24 -left-20 w-96 h-96 bg-primary/20;
    }
    .glow-secondary {
      @apply top-1/2 -right-20 w-80 h-80 bg-secondary/10;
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
      filter: blur(36px);
      pointer-events: none;
    }
    @media (forced-colors: active) {
      .hero-grid,
      .ambient-glow,
      .cta-glow {
        display: none;
      }
      .hero-accent,
      .bento-title,
      .cta-title {
        background: none;
        color: CanvasText;
        -webkit-text-fill-color: CanvasText;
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

  private copyResetTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.seo.updateMetadata({
      title: 'The Modular Toolkit for Modern Angular',
      description:
        'Nine focused, signal-first libraries for Browser APIs, Security, Reactive Storage, Worker HTTP, OpenLayers Maps, Yjs CRDTs, Core, Testing, and Schematics.',
      keywords:
        'Angular, Signals, Web Workers, WebCrypto, Geolocation, OpenLayers, Yjs, CRDT, Storage, Security',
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
  protected readonly codeTabs = HOME_CODE_TABS;
  protected readonly packageManagers: readonly PackageManager[] = ['pnpm', 'npm', 'yarn', 'bun'];

  protected readonly activeTabIndex = signal(0);
  protected readonly activeTab = computed(
    () => this.codeTabs[this.activeTabIndex()] ?? this.codeTabs[0],
  );
  protected readonly installCommand = computed(() =>
    this.pmService.getInstallCommand(
      this.activeTab().npmPackage ?? '@angular-helpers/browser-web-apis',
    ),
  );
  protected readonly copied = signal(false);

  protected onTabChange(index: number): void {
    this.activeTabIndex.set(index);
    this.resetCopiedState();
  }

  protected selectPackageManager(pm: PackageManager): void {
    this.pmService.setPackageManager(pm);
    this.resetCopiedState();
  }

  async copyInstallCommand(): Promise<void> {
    const command = this.installCommand();
    const ok = await this.clipboard.writeText(command);
    if (ok) {
      this.copied.set(true);
      this.liveAnnouncer.announce(`${command} copied to clipboard`);
      if (this.copyResetTimer) {
        clearTimeout(this.copyResetTimer);
      }
      this.copyResetTimer = setTimeout(() => {
        this.copied.set(false);
        this.copyResetTimer = null;
      }, 2000);
    }
  }

  private resetCopiedState(): void {
    if (this.copyResetTimer) {
      clearTimeout(this.copyResetTimer);
      this.copyResetTimer = null;
    }
    this.copied.set(false);
  }
}
