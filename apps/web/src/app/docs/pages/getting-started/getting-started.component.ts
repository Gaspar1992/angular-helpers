import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  PLATFORM_ID,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { SeoService } from '../../../core/services/seo.service';
import { PackageManagerService } from '../../../core/services/package-manager.service';
import { ExternalLinkIconComponent } from '../../../shared/components/external-link-icon/external-link-icon.component';
import {
  PackageManagerSwitcherComponent,
  type PackageInstallOption,
} from '../../../shared/components/package-manager-switcher/package-manager-switcher.component';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
import { CodeBlockComponent } from '../../../shared/components/code-block/code-block.component';
import { DocsVersionService, AngularVersion } from '../../services/docs-version.service';
import {
  DocsMarkdownService,
  type GettingStartedMarkdownData,
} from '../../services/docs-markdown.service';
import {
  GettingStartedSectionService,
  type GuideSectionId,
} from '../../services/getting-started-section.service';
import {
  ANGULAR_VERSION_MATRIX,
  APP_CONFIG_SNIPPET,
  GETTING_STARTED_GUIDE_ITEMS,
  MIGRATION_UPGRADE_SNIPPET,
  PACKAGE_COMPATIBILITY_MATRIX,
  SSR_ZONELESS_SNIPPET,
  V21_DOCUMENTED_PACKAGE_COUNT,
  getNpmPackageUrl,
  getV22NewApisByLibrary,
} from '../../config/getting-started.data';

@Component({
  selector: 'app-getting-started',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    ExternalLinkIconComponent,
    PackageManagerSwitcherComponent,
    CodeBlockComponent,
    ScrollableRegionDirective,
  ],
  template: `
    <div class="max-w-[900px] mx-auto py-2 sm:py-4 space-y-6 animate-in fade-in duration-500">
      <!-- Page Header -->
      <header class="space-y-2.5" id="getting-started">
        <div class="flex flex-wrap items-center gap-3">
          <h1
            class="text-3xl sm:text-4xl font-black text-base-content tracking-tight leading-tight m-0"
          >
            Getting Started
          </h1>
          <span
            class="inline-flex items-center px-2.5 py-1 rounded-full bg-primary/10 border border-primary/25 text-primary text-xs font-mono font-bold"
            data-testid="getting-started-version-badge"
          >
            Angular {{ versionLabel() }}
          </span>
        </div>

        <p class="text-base sm:text-lg text-base-content/75 max-w-2xl leading-relaxed m-0">
          Install modular Angular Helpers packages, verify Angular v20–v22 peer dependencies, and
          configure SSR or zoneless apps.
        </p>

        <!-- Version-aware contextual note -->
        @if (isV22()) {
          <p class="text-xs text-text-muted m-0" data-testid="version-context-summary">
            {{ compatibilityMatrix.length }} packages · {{ totalV22Apis }} new v22 APIs enabled
          </p>
        } @else {
          <div
            class="rounded-xl border px-4 py-3 text-sm leading-relaxed bg-warning/10 border-warning/30 text-base-content/90"
            data-testid="version-context-note"
          >
            <strong class="font-bold text-warning">Viewing Angular v21 LTS docs:</strong>
            @if (v21PackageCount === compatibilityMatrix.length) {
              All {{ compatibilityMatrix.length }} packages include Angular v21 API docs.
            } @else {
              {{ v21PackageCount }} of {{ compatibilityMatrix.length }} packages include Angular v21
              API docs.
            }
            Upgrade to Angular v22 to unlock {{ totalV22Apis }} additional signal, WebMCP, and
            platform APIs — see the
            <a
              [routerLink]="[]"
              fragment="migration"
              queryParamsHandling="preserve"
              class="text-primary underline font-semibold"
              >v21 → v22 Migration</a
            >
            section below.
          </div>
        }

        <!-- On-this-page Pill Navigation Bar (mobile/tablet only; desktop uses sidebar GUIDE nav) -->
        <nav
          aria-label="On this page"
          class="flex lg:hidden flex-nowrap overflow-x-auto items-center gap-2 py-1"
          data-testid="getting-started-anchor-nav"
        >
          @for (item of guideItems; track item.id) {
            <a
              [routerLink]="[]"
              [fragment]="item.id"
              queryParamsHandling="preserve"
              [attr.aria-current]="activeSection() === item.id ? 'location' : null"
              (click)="selectSection(item.id)"
              class="inline-flex shrink-0 whitespace-nowrap items-center min-h-8 px-3.5 py-1.5 rounded-full text-xs font-mono font-semibold border no-underline transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              [class.bg-primary/15]="activeSection() === item.id"
              [class.border-primary/35]="activeSection() === item.id"
              [class.text-primary]="activeSection() === item.id"
              [class.bg-base-200/80]="activeSection() !== item.id"
              [class.border-border-subtle]="activeSection() !== item.id"
              [class.text-base-content/75]="activeSection() !== item.id"
              [class.hover:text-base-content]="activeSection() !== item.id"
              [class.hover:border-border]="activeSection() !== item.id"
            >
              {{ item.pillLabel }}
            </a>
          }
        </nav>
      </header>

      <!-- Installation Card -->
      <section
        id="installation"
        aria-labelledby="installation-heading"
        class="scroll-mt-20 bg-base-200/70 border border-border-subtle rounded-2xl p-5 sm:p-6 space-y-5"
      >
        <div class="space-y-1.5">
          <div class="flex items-center justify-between gap-3">
            <h2
              id="installation-heading"
              class="text-xl sm:text-2xl font-bold text-base-content tracking-tight m-0"
            >
              Installation
            </h2>
            <span
              class="shrink-0 px-2.5 py-1 rounded-full bg-primary/10 border border-primary/25 text-primary text-xs font-mono font-bold"
            >
              Recommended
            </span>
          </div>
          <p class="text-sm text-base-content/70 m-0">
            Use Angular CLI schematics for automatic setup or install packages manually with
            <code class="docs-inline-code">pnpm</code>, <code class="docs-inline-code">npm</code>,
            or <code class="docs-inline-code">yarn</code>.
          </p>
        </div>

        <app-package-manager-switcher
          [pkg]="selectedPackage()"
          [packages]="packageOptions"
          commandTestId="getting-started-install-command"
          (pkgChange)="selectedPackage.set($event)"
        />

        <div
          class="rounded-xl bg-base-100/70 border border-border-subtle px-4 py-3 text-xs sm:text-sm text-base-content/75 leading-relaxed"
        >
          <strong class="font-bold text-base-content">CLI Schematics:</strong> Run
          <code class="docs-inline-code">ng add &#64;angular-helpers/schematics</code> to wire
          providers into <code class="docs-inline-code">app.config.ts</code> and unlock
          <code class="docs-inline-code">api-service</code> and
          <code class="docs-inline-code">signal-store</code> generators, or run
          <code class="docs-inline-code">ng add</code> on any individual package above.
        </div>

        <app-code-block language="ts" filename="app.config.ts" [code]="appConfigSnippet" />
      </section>

      <!-- Compatibility & Peer Dependencies Section -->
      <section
        id="compatibility"
        aria-labelledby="compatibility-heading"
        class="scroll-mt-20 space-y-5"
      >
        <div>
          <h2
            id="compatibility-heading"
            class="text-xl sm:text-2xl font-bold text-base-content tracking-tight m-0"
          >
            Compatibility &amp; Peer Dependencies
          </h2>
          <p class="text-sm text-base-content/70 mt-1 mb-0">
            All {{ compatibilityMatrix.length }} packages target Angular v20–v22 with strict
            tree-shaking, SSR safety, and zoneless compatibility. Optional peers are only needed
            when you enable their corresponding features.
          </p>
        </div>

        <!-- Angular Version Matrix (Desktop/Tablet) -->
        <div
          class="hidden md:block bg-base-200/70 border border-border-subtle rounded-2xl overflow-hidden"
        >
          <div
            class="overflow-x-auto rounded-2xl focus-visible:outline-2 focus-visible:outline-primary focus-visible:-outline-offset-2"
            [appScrollableRegion]="'Angular version support matrix'"
          >
            <table class="w-full text-left border-collapse text-sm">
              <thead>
                <tr class="border-b border-border-subtle bg-base-200/90">
                  <th
                    scope="col"
                    class="py-3 px-4 sm:px-5 text-xs font-mono font-bold uppercase tracking-wider text-base-content/70"
                  >
                    Angular
                  </th>
                  <th
                    scope="col"
                    class="py-3 px-4 sm:px-5 text-xs font-mono font-bold uppercase tracking-wider text-base-content/70"
                  >
                    Status
                  </th>
                  <th
                    scope="col"
                    class="py-3 px-4 sm:px-5 text-xs font-mono font-bold uppercase tracking-wider text-base-content/70"
                  >
                    Package Support
                  </th>
                  <th
                    scope="col"
                    class="py-3 px-4 sm:px-5 text-xs font-mono font-bold uppercase tracking-wider text-base-content/70"
                  >
                    Notes
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border-subtle">
                @for (row of angularVersions; track row.angular) {
                  <tr class="hover:bg-base-content/5 transition-colors">
                    <td class="py-3 px-4 sm:px-5 font-mono font-bold text-base-content">
                      {{ row.angular }}
                    </td>
                    <td class="py-3 px-4 sm:px-5">
                      <span
                        class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold"
                        [class.bg-primary/15]="row.status === 'Recommended'"
                        [class.text-primary]="row.status === 'Recommended'"
                        [class.bg-base-content/10]="row.status !== 'Recommended'"
                        [class.text-base-content/80]="row.status !== 'Recommended'"
                      >
                        {{ row.status }}
                      </span>
                    </td>
                    <td class="py-3 px-4 sm:px-5 text-base-content/80">{{ row.packageSupport }}</td>
                    <td class="py-3 px-4 sm:px-5 text-base-content/70">{{ row.notes }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>

        <!-- Angular Version Matrix (Mobile Cards) -->
        <ul
          class="md:hidden space-y-3 list-none p-0 m-0"
          aria-label="Angular version support matrix"
          data-testid="angular-versions-mobile-cards"
        >
          @for (row of angularVersions; track row.angular) {
            <li>
              <article
                class="rounded-2xl bg-base-200/70 border border-border-subtle p-4 space-y-3.5"
              >
                <div class="flex items-center justify-between gap-2">
                  <h3 class="font-mono text-base font-bold text-base-content m-0 min-w-0">
                    {{ row.angular }}
                  </h3>
                  <span
                    class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold shrink-0 border"
                    [class.bg-primary/15]="row.status === 'Recommended'"
                    [class.border-primary/25]="row.status === 'Recommended'"
                    [class.text-primary]="row.status === 'Recommended'"
                    [class.bg-base-content/10]="row.status !== 'Recommended'"
                    [class.border-border-subtle]="row.status !== 'Recommended'"
                    [class.text-base-content/80]="row.status !== 'Recommended'"
                  >
                    {{ row.status }}
                  </span>
                </div>
                <dl class="space-y-3 m-0">
                  <div>
                    <dt
                      class="text-[11px] font-mono font-semibold uppercase tracking-wider text-base-content/70"
                    >
                      Package Support
                    </dt>
                    <dd class="mt-1 text-sm text-base-content/85 break-words m-0">
                      {{ row.packageSupport }}
                    </dd>
                  </div>
                  <div>
                    <dt
                      class="text-[11px] font-mono font-semibold uppercase tracking-wider text-base-content/70"
                    >
                      Notes
                    </dt>
                    <dd class="mt-1 text-sm leading-relaxed text-base-content/75 break-words m-0">
                      {{ row.notes }}
                    </dd>
                  </div>
                </dl>
              </article>
            </li>
          }
        </ul>

        <!-- 9-Package Peer Dependencies Table (Desktop/Tablet) -->
        <div
          class="hidden md:block bg-base-200/70 border border-border-subtle rounded-2xl overflow-hidden"
        >
          <div
            class="overflow-x-auto rounded-2xl focus-visible:outline-2 focus-visible:outline-primary focus-visible:-outline-offset-2"
            [appScrollableRegion]="'Package peer dependencies table'"
          >
            <table
              class="w-full text-left border-collapse text-sm"
              data-testid="peer-dependencies-table"
            >
              <thead>
                <tr class="border-b border-border-subtle bg-base-200/90">
                  <th
                    scope="col"
                    class="py-3 px-4 sm:px-5 text-xs font-mono font-bold uppercase tracking-wider text-base-content/70"
                  >
                    Package
                  </th>
                  <th
                    scope="col"
                    class="py-3 px-4 sm:px-5 text-xs font-mono font-bold uppercase tracking-wider text-base-content/70"
                  >
                    Angular
                  </th>
                  <th
                    scope="col"
                    class="py-3 px-4 sm:px-5 text-xs font-mono font-bold uppercase tracking-wider text-base-content/70"
                  >
                    External Peers
                  </th>
                  <th
                    scope="col"
                    class="py-3 px-4 sm:px-5 text-xs font-mono font-bold uppercase tracking-wider text-base-content/70 text-right"
                  >
                    Registry
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-border-subtle">
                @for (entry of compatibilityMatrix; track entry.npmPackage) {
                  <tr class="hover:bg-base-content/5 transition-colors">
                    <td class="py-3.5 px-4 sm:px-5 font-mono text-xs sm:text-sm">
                      <a
                        [routerLink]="entry.docsLink"
                        queryParamsHandling="merge"
                        class="text-base-content hover:text-primary font-semibold no-underline transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 rounded"
                      >
                        {{ entry.npmPackage }}
                      </a>
                    </td>
                    <td
                      class="py-3.5 px-4 sm:px-5 text-base-content/75 font-mono text-xs whitespace-nowrap"
                    >
                      {{ entry.angularRange }}
                    </td>
                    <td class="py-3.5 px-4 sm:px-5">
                      @if (entry.externalPeers.length === 0) {
                        <span class="text-text-muted text-xs font-medium">None</span>
                      } @else {
                        <div class="flex flex-wrap gap-1.5">
                          @for (peer of entry.externalPeers; track peer.name) {
                            <span
                              class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono text-xs border"
                              [class.bg-primary/10]="!peer.optional"
                              [class.border-primary/25]="!peer.optional"
                              [class.text-base-content]="!peer.optional"
                              [class.bg-base-100/70]="peer.optional"
                              [class.border-border-subtle]="peer.optional"
                              [class.text-base-content/75]="peer.optional"
                            >
                              <span>{{ peer.name }} {{ peer.range }}</span>
                              @if (peer.optional) {
                                <span class="text-[10px] text-text-muted">(opt)</span>
                              }
                            </span>
                          }
                        </div>
                      }
                    </td>
                    <td class="py-3.5 px-4 sm:px-5 text-right whitespace-nowrap">
                      <a
                        [href]="npmUrl(entry.npmPackage)"
                        target="_blank"
                        rel="noopener noreferrer"
                        [attr.aria-label]="
                          'npm — view ' + entry.npmPackage + ' on npmjs.com (opens in a new tab)'
                        "
                        class="inline-flex items-center min-h-7 px-3 py-1 rounded-full bg-primary/15 hover:bg-primary/25 border border-primary/25 text-primary text-xs font-mono font-bold no-underline transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                      >
                        npm <app-external-link-icon [size]="11" class="ml-1" />
                      </a>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>

        <!-- 9-Package Peer Dependencies Cards (Mobile) -->
        <ul
          class="md:hidden space-y-3 list-none p-0 m-0"
          aria-label="Package peer dependencies"
          data-testid="peer-dependencies-mobile-cards"
        >
          @for (entry of compatibilityMatrix; track entry.npmPackage) {
            <li>
              <article class="rounded-2xl bg-base-200/70 border border-border-subtle p-4 space-y-3">
                <div class="flex items-start justify-between gap-2.5">
                  <h3 class="m-0 min-w-0 flex-1 font-mono text-sm font-semibold leading-snug">
                    <a
                      [routerLink]="entry.docsLink"
                      queryParamsHandling="merge"
                      class="block min-w-0 break-words text-base-content hover:text-primary no-underline transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 rounded"
                    >
                      {{ entry.npmPackage }}
                    </a>
                  </h3>
                  <a
                    [href]="npmUrl(entry.npmPackage)"
                    target="_blank"
                    rel="noopener noreferrer"
                    [attr.aria-label]="
                      'npm — view ' + entry.npmPackage + ' on npmjs.com (opens in a new tab)'
                    "
                    class="inline-flex items-center min-h-7 px-3 py-1 rounded-full bg-primary/15 hover:bg-primary/25 border border-primary/25 text-primary text-xs font-mono font-bold no-underline shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                  >
                    npm <app-external-link-icon [size]="11" class="ml-1" />
                  </a>
                </div>
                <div class="pt-2.5 border-t border-border-subtle/60 space-y-2.5 text-sm">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-xs font-medium text-base-content/70">Angular</span>
                    <span class="font-mono text-xs text-base-content/85">{{
                      entry.angularRange
                    }}</span>
                  </div>
                  @if (entry.externalPeers.length === 0) {
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-xs font-medium text-base-content/70">External Peers</span>
                      <span class="text-xs font-medium text-text-muted">None</span>
                    </div>
                  } @else {
                    <div class="space-y-2">
                      <span class="block text-xs font-medium text-base-content/70"
                        >External Peers</span
                      >
                      <div class="flex flex-wrap gap-1.5 min-w-0">
                        @for (peer of entry.externalPeers; track peer.name) {
                          <span
                            class="inline-flex flex-wrap items-center gap-1 max-w-full min-w-0 break-words px-2.5 py-1 rounded-md font-mono text-xs border"
                            [class.bg-primary/10]="!peer.optional"
                            [class.border-primary/25]="!peer.optional"
                            [class.text-base-content]="!peer.optional"
                            [class.bg-base-100/70]="peer.optional"
                            [class.border-border-subtle]="peer.optional"
                            [class.text-base-content/80]="peer.optional"
                          >
                            <span class="min-w-0 break-words"
                              >{{ peer.name }} {{ peer.range }}</span
                            >
                            @if (peer.optional) {
                              <span class="text-[10px] text-text-muted">(opt)</span>
                            }
                          </span>
                        }
                      </div>
                    </div>
                  }
                </div>
              </article>
            </li>
          }
        </ul>
      </section>

      <!-- Highlight Cards matching approved layout -->
      <section
        aria-label="Architecture and upgrade highlights"
        class="grid grid-cols-1 md:grid-cols-2 gap-6"
      >
        <a
          [routerLink]="[]"
          fragment="ssr-zoneless"
          queryParamsHandling="preserve"
          class="group block bg-base-200/70 hover:bg-base-200 border border-border-subtle hover:border-primary/40 rounded-2xl p-6 no-underline transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
        >
          <div class="flex items-center justify-between mb-3">
            <div
              class="w-9 h-9 rounded-lg bg-primary/15 border border-primary/30 flex items-center justify-center text-primary"
              aria-hidden="true"
            >
              <svg
                class="w-4.5 h-4.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <rect x="2" y="3" width="20" height="7" rx="2" />
                <rect x="2" y="14" width="20" height="7" rx="2" />
                <line x1="6" y1="6.5" x2="6.01" y2="6.5" />
                <line x1="6" y1="17.5" x2="6.01" y2="17.5" />
              </svg>
            </div>
            <span
              class="text-text-muted group-hover:text-primary transition-colors text-base"
              aria-hidden="true"
              >→</span
            >
          </div>
          <h3 class="text-lg font-bold text-base-content m-0 mb-2">SSR &amp; Zoneless Setup</h3>
          <p class="text-sm text-base-content/75 leading-relaxed m-0">
            Every browser helper uses
            <code class="docs-inline-code">injectPlatform()</code> for SSR safety and works
            seamlessly in zoneless Angular applications without Zone.js.
          </p>
        </a>

        <a
          [routerLink]="[]"
          fragment="migration"
          queryParamsHandling="preserve"
          class="group block bg-base-200/70 hover:bg-base-200 border border-border-subtle hover:border-primary/40 rounded-2xl p-6 no-underline transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
        >
          <div class="flex items-center justify-between mb-3">
            <div
              class="w-9 h-9 rounded-lg bg-primary/15 border border-primary/30 flex items-center justify-center text-primary"
              aria-hidden="true"
            >
              <svg
                class="w-4.5 h-4.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M12 19V5" />
                <path d="m5 12 7-7 7 7" />
              </svg>
            </div>
            <span
              class="text-text-muted group-hover:text-primary transition-colors text-base"
              aria-hidden="true"
              >→</span
            >
          </div>
          <h3 class="text-lg font-bold text-base-content m-0 mb-2">Angular v21 → v22 Migration</h3>
          <p class="text-sm text-base-content/75 leading-relaxed m-0">
            Upgrade smoothly with {{ totalV22Apis }} new v22 signal and platform APIs, automated CLI
            schematics, and zero breaking changes for existing standalone providers.
          </p>
        </a>
      </section>

      <!-- Detailed SSR & Zoneless Section -->
      <section
        id="ssr-zoneless"
        aria-labelledby="ssr-zoneless-heading"
        class="scroll-mt-20 bg-base-200/70 border border-border-subtle rounded-2xl p-5 sm:p-6 space-y-5"
      >
        <div>
          <h2
            id="ssr-zoneless-heading"
            class="text-xl sm:text-2xl font-bold text-base-content tracking-tight m-0"
          >
            SSR &amp; Zoneless Setup
          </h2>
          <p class="text-sm text-base-content/75 mt-1.5 mb-0 leading-relaxed">
            Angular Helpers is built for Angular SSR (prerendering &amp; hydration) and
            <code class="docs-inline-code">provideZonelessChangeDetection()</code>. Services never
            touch <code class="docs-inline-code">window</code>,
            <code class="docs-inline-code">document</code>, or
            <code class="docs-inline-code">navigator</code> during server renders, and reactive
            state updates flow through Angular Signals rather than Zone.js patching.
          </p>
        </div>

        <ul class="list-disc pl-5 space-y-2 text-sm text-base-content/80 m-0">
          <li>
            <strong class="text-base-content">Platform guards:</strong> Use
            <code class="docs-inline-code">injectPlatform()</code> from
            <code class="docs-inline-code">&#64;angular-helpers/core</code> to check
            <code class="docs-inline-code">platform.isBrowser</code> and access SSR-safe
            <code class="docs-inline-code">window</code>/<code class="docs-inline-code"
              >document</code
            >
            references.
          </li>
          <li>
            <strong class="text-base-content">Browser-only APIs:</strong> Every
            <code class="docs-inline-code">&#64;angular-helpers/browser-web-apis</code> helper
            exposes an <code class="docs-inline-code">isSupported()</code> signal that resolves to
            <code class="docs-inline-code">false</code> on the server without throwing.
          </li>
          <li>
            <strong class="text-base-content">Zoneless by default:</strong> All signal primitives,
            worker pools, and OpenLayers wrappers notify views via signals so you can drop
            <code class="docs-inline-code">zone.js</code> without extra configuration.
          </li>
        </ul>

        <app-code-block language="ts" filename="app.config.ts" [code]="ssrZonelessSnippet" />
      </section>

      <!-- Detailed Angular v21 -> v22 Migration Section -->
      <section
        id="migration"
        aria-labelledby="migration-heading"
        class="scroll-mt-20 bg-base-200/70 border border-border-subtle rounded-2xl p-5 sm:p-6 space-y-5"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="migration-heading"
              class="text-xl sm:text-2xl font-bold text-base-content tracking-tight m-0"
            >
              Angular v21 → v22 Migration
            </h2>
            <p class="text-sm text-base-content/75 mt-1.5 mb-0 leading-relaxed">
              Existing standalone providers (<code class="docs-inline-code"
                >provideBrowserWebApis()</code
              >, <code class="docs-inline-code">provideSecurity()</code>,
              <code class="docs-inline-code">provideStorage()</code>,
              <code class="docs-inline-code">provideWorkerHttpClient()</code>) remain backward
              compatible. Upgrading to Angular v22 unlocks {{ totalV22Apis }} new APIs across
              {{ v22ApiGroups.length }} packages.
            </p>
          </div>
          <span
            class="px-2.5 py-1 rounded-full bg-primary/10 border border-primary/25 text-primary text-xs font-mono font-bold"
          >
            {{ totalV22Apis }} new APIs in v22
          </span>
        </div>

        <app-code-block language="bash" filename="terminal" [code]="migrationSnippet" />

        <div class="space-y-4">
          <h3 class="text-base font-bold text-base-content m-0">APIs introduced in Angular v22</h3>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4" data-testid="v22-apis-grid">
            @for (group of v22ApiGroups; track group.libraryId) {
              <div class="rounded-xl bg-base-100/70 border border-border-subtle p-4 space-y-2.5">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-sm font-bold text-base-content">{{ group.libraryLabel }}</span>
                  <span
                    class="px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[11px] font-mono font-bold"
                  >
                    {{ group.items.length }}
                  </span>
                </div>
                <ul class="list-none p-0 m-0 flex flex-wrap gap-1.5">
                  @for (api of group.items; track api.route) {
                    <li>
                      <a
                        [routerLink]="api.route"
                        [queryParams]="{ v: '22' }"
                        queryParamsHandling="merge"
                        class="inline-flex items-center px-2 py-0.5 rounded-md bg-base-200 hover:bg-primary/15 border border-border-subtle hover:border-primary/35 text-xs font-mono text-base-content/85 hover:text-primary no-underline transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-1"
                      >
                        {{ api.label }}
                      </a>
                    </li>
                  }
                </ul>
              </div>
            }
          </div>
        </div>
      </section>
    </div>
  `,
})
export class GettingStartedComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly hostEl = inject(ElementRef<HTMLElement>);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly seo = inject(SeoService);
  private readonly docsMarkdown = inject(DocsMarkdownService);
  private readonly sectionService = inject(GettingStartedSectionService);
  private readonly versionService = inject(DocsVersionService);
  private readonly pmService = inject(PackageManagerService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly guideItems = GETTING_STARTED_GUIDE_ITEMS;
  private readonly sectionOrder: readonly GuideSectionId[] = GETTING_STARTED_GUIDE_ITEMS.map(
    (item) => item.id,
  );
  private readonly routeFragment = toSignal(this.route.fragment, {
    initialValue: this.route.snapshot.fragment,
  });

  protected readonly activeSection = signal<GuideSectionId>(
    this.resolveSectionId(this.route.snapshot.fragment),
  );
  private suppressObserverUntil = 0;

  protected readonly angularVersions = ANGULAR_VERSION_MATRIX;
  protected readonly compatibilityMatrix = PACKAGE_COMPATIBILITY_MATRIX;
  protected readonly v21PackageCount = V21_DOCUMENTED_PACKAGE_COUNT;
  protected readonly appConfigSnippet = APP_CONFIG_SNIPPET;
  protected readonly ssrZonelessSnippet = SSR_ZONELESS_SNIPPET;
  protected readonly migrationSnippet = MIGRATION_UPGRADE_SNIPPET;
  protected readonly v22ApiGroups = getV22NewApisByLibrary();
  protected readonly totalV22Apis = this.v22ApiGroups.reduce(
    (sum, group) => sum + group.items.length,
    0,
  );

  protected readonly packageOptions: readonly PackageInstallOption[] =
    PACKAGE_COMPATIBILITY_MATRIX.map((entry) => ({
      label: entry.label,
      npmPackage: entry.npmPackage,
    }));

  protected readonly selectedPackage = signal('@angular-helpers/browser-web-apis');
  protected readonly isV22 = computed(() => this.versionService.version() === AngularVersion.v22);
  protected readonly versionLabel = computed(() =>
    this.versionService.version() === AngularVersion.v21 ? 'v21' : 'v22',
  );

  private registeredPage?: GettingStartedMarkdownData;

  constructor() {
    this.seo.updateMetadata({
      title: 'Getting Started',
      description:
        'Install modular Angular Helpers packages, verify Angular v20-v22 peer dependencies, configure SSR and zoneless apps, and migrate from Angular v21 to v22.',
      keywords:
        'Angular Helpers, Getting Started, Installation, Peer Dependencies, SSR, Zoneless, Angular v22 Migration',
      url: '/docs/getting-started',
    });

    const normalizeFragment = (value: string | null | undefined): string | null =>
      value && value.length > 0 ? value : null;

    const initialFragment = normalizeFragment(this.route.snapshot.fragment);
    if (
      initialFragment &&
      initialFragment !== 'installation' &&
      initialFragment !== 'getting-started'
    ) {
      this.suppressObserverUntil = Date.now() + 700;
    }

    let previousFragment: string | null = initialFragment;
    effect(() => {
      const fragment = normalizeFragment(this.routeFragment());
      if (fragment === previousFragment) {
        return;
      }
      previousFragment = fragment;
      const next = this.resolveSectionId(fragment);
      this.suppressObserverUntil = Date.now() + 700;
      this.activeSection.set(next);
    });

    effect(() => {
      this.sectionService.setActiveSection(this.activeSection());
    });

    afterNextRender(() => {
      this.setupSectionScrollspy();
    });

    effect(() => {
      const pageData: GettingStartedMarkdownData = {
        kind: 'getting-started',
        title: 'Getting Started',
        description:
          'Install modular Angular Helpers packages, verify Angular v20–v22 peer dependencies, and configure SSR or zoneless apps.',
        activeVersion: this.versionLabel(),
        installCommand: this.pmService.getInstallCommand(this.selectedPackage()),
        appConfigCode: this.appConfigSnippet,
        angularVersions: this.angularVersions,
        compatibilityMatrix: this.compatibilityMatrix,
        ssrZonelessCode: this.ssrZonelessSnippet,
        migrationCode: this.migrationSnippet,
        v22ApiGroups: this.v22ApiGroups,
      };
      this.registeredPage = pageData;
      this.docsMarkdown.register(pageData);
    });

    this.destroyRef.onDestroy(() => {
      this.sectionService.clear();
      if (this.registeredPage) {
        this.docsMarkdown.clear(this.registeredPage);
      }
    });
  }

  protected selectSection(id: GuideSectionId): void {
    this.suppressObserverUntil = Date.now() + 700;
    this.activeSection.set(id);
  }

  private resolveSectionId(fragment: string | null | undefined): GuideSectionId {
    if (!fragment || fragment === 'getting-started') {
      return 'installation';
    }
    const matched = this.sectionOrder.find((id) => id === fragment);
    return matched ?? 'installation';
  }

  private setupSectionScrollspy(): void {
    if (!isPlatformBrowser(this.platformId) || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const host = this.hostEl.nativeElement as HTMLElement;
    const sections = this.sectionOrder
      .map((id) => host.querySelector<HTMLElement>(`#${id}`))
      .filter((el): el is HTMLElement => el !== null);

    if (sections.length === 0) {
      return;
    }

    const intersecting = new Map<GuideSectionId, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.id as GuideSectionId;
          if (!this.sectionOrder.includes(id)) {
            continue;
          }
          if (entry.isIntersecting) {
            intersecting.set(id, entry.intersectionRect?.height ?? 0);
          } else {
            intersecting.delete(id);
          }
        }

        if (Date.now() < this.suppressObserverUntil || intersecting.size === 0) {
          return;
        }

        let bestSection: GuideSectionId | null = null;
        let bestHeight = -1;
        for (const id of this.sectionOrder) {
          const visibleHeight = intersecting.get(id);
          if (visibleHeight !== undefined && visibleHeight > bestHeight) {
            bestHeight = visibleHeight;
            bestSection = id;
          }
        }

        if (bestSection) {
          this.activeSection.set(bestSection);
        }
      },
      {
        root: null,
        rootMargin: '-140px 0px -50% 0px',
        threshold: [0, 0.1, 0.25, 0.5],
      },
    );

    for (const section of sections) {
      observer.observe(section);
    }

    this.destroyRef.onDestroy(() => {
      observer.disconnect();
    });
  }

  protected npmUrl(npmPackage: string): string {
    return getNpmPackageUrl(npmPackage);
  }
}
