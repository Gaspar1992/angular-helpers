import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';
import { SeoService } from '../../../core/services/seo.service';
import { AnalyticsService } from '../../../core/services/analytics.service';
import { PackageManagerService } from '../../../core/services/package-manager.service';
import { getPackageReleaseChannel } from '../../../core/config/release-channel';
import { PACKAGES, type PackageInfo } from '../../../core/config/packages.data';
import { ExternalLinkIconComponent } from '../../../shared/components/external-link-icon/external-link-icon.component';
import { PackageIconComponent } from '../../../shared/components/package-icon/package-icon.component';
import {
  PackageManagerSwitcherComponent,
  type PackageInstallOption,
} from '../../../shared/components/package-manager-switcher/package-manager-switcher.component';
import { getNavLibrariesForVersion } from '../../config/docs-nav.data';
import { getNpmPackageUrl } from '../../config/getting-started.data';
import { DocsVersionService } from '../../services/docs-version.service';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
import { CodeBlockComponent } from '../../shared/code-block/code-block.component';
import {
  DocsMarkdownService,
  type LandingMarkdownData,
} from '../../services/docs-markdown.service';

const INTEGRATION_CODE = `bootstrapApplication(AppComponent, {
  providers: [
    provideBrowserWebApis(),
    provideWorkerHttpClient({
      workerUrl: '/assets/workers/http-api.worker.js',
    }),
  ],
});`;

@Component({
  selector: 'app-docs-landing',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    ExternalLinkIconComponent,
    PackageIconComponent,
    CodeBlockComponent,
    PackageManagerSwitcherComponent,
    ScrollableRegionDirective,
  ],
  template: `
    <div class="max-w-7xl mx-auto py-4 sm:py-8 animate-in fade-in duration-700">
      <!-- Premium Hero Header -->
      <div class="mb-8 sm:mb-10">
        <h1
          class="text-[2.5rem] sm:text-[3.5rem] font-black text-base-content tracking-tighter leading-none m-0 mb-6"
        >
          Documentation
        </h1>
        <p class="text-lg sm:text-xl text-base-content/70 max-w-2xl font-medium leading-relaxed">
          Explore the libraries, utilities, and architectural patterns that make Angular Helpers the
          premier choice for modern, high-performance web applications.
        </p>

        <div class="mt-6 flex flex-wrap items-center gap-3">
          <a
            routerLink="/docs/api"
            [queryParams]="versionQueryParams()"
            data-testid="docs-landing-api-explorer-link"
            class="inline-flex items-center gap-2 min-h-10 px-4 py-2 rounded-xl bg-primary/15 border border-primary/40 text-sm font-bold text-primary hover:bg-primary/25 hover:border-primary/60 no-underline transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
          >
            <svg
              aria-hidden="true"
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              class="w-4 h-4 shrink-0"
            >
              <circle cx="12" cy="12" r="10" />
              <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
            </svg>
            <span>Explore API Catalog ({{ totalApiCount() }} APIs)</span>
            <span aria-hidden="true">→</span>
          </a>
        </div>

        <div class="mt-6 max-w-4xl">
          <app-package-manager-switcher
            [pkg]="packages()[0]?.npmPackage ?? ''"
            [packages]="packageOptions()"
            [compact]="true"
          />
        </div>
      </div>

      <!-- Getting Started Callout Banner -->
      <section
        aria-labelledby="getting-started-callout-title"
        class="mb-8 sm:mb-10 rounded-2xl bg-base-200 border border-primary/25 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
        data-testid="getting-started-banner"
      >
        <div class="space-y-1.5 min-w-0">
          <div
            class="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-widest text-primary"
          >
            <span>New to Angular Helpers?</span>
          </div>
          <h2
            id="getting-started-callout-title"
            class="text-lg sm:text-xl font-bold text-base-content tracking-tight m-0"
          >
            Start with the Getting Started Guide
          </h2>
          <p class="text-sm text-base-content/75 leading-relaxed m-0 max-w-2xl">
            Step-by-step installation with <code class="docs-inline-code">ng add</code> or manual
            package managers, Angular v20–v22 peer dependency matrix, SSR &amp; zoneless setup, and
            v21 → v22 migration notes.
          </p>
        </div>
        <a
          routerLink="/docs/getting-started"
          queryParamsHandling="merge"
          class="inline-flex items-center justify-center gap-2 min-h-10 px-4 py-2.5 rounded-xl bg-primary text-primary-content text-sm font-bold no-underline whitespace-nowrap shrink-0 hover:brightness-110 transition-all focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
        >
          <span>Getting Started</span>
          <span aria-hidden="true">→</span>
        </a>
      </section>

      <!-- Grid of Packages -->
      <section
        class="grid grid-cols-1 md:grid-cols-2 gap-6 mt-8 sm:mt-10"
        aria-labelledby="packages-title"
      >
        <h2 id="packages-title" class="sr-only">Available Packages</h2>

        @for (pkg of packages(); track pkg.npmPackage) {
          <article
            class="bg-base-200 border border-base-content/5 rounded-3xl p-5 sm:p-6 flex flex-col gap-4 hover:border-primary/40 hover:shadow-2xl transition-all duration-300 group"
          >
            <a
              [routerLink]="pkg.docsLink"
              [queryParams]="versionQueryParams()"
              class="flex flex-col gap-4 flex-1 no-underline rounded-2xl focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-4"
            >
              <div class="flex flex-col gap-4 items-start">
                <div
                  class="p-3.5 bg-base-content/5 rounded-2xl border border-base-content/10 shadow-inner group-hover:scale-110 transition-transform"
                >
                  <app-package-icon [pkg]="pkg.name" [size]="36" />
                </div>
                <div class="flex flex-wrap gap-2">
                  @if (pkg.badge) {
                    <span class="badge badge-primary font-bold">{{ pkg.badge }}</span>
                  }
                  @if (isNextChannel(pkg.npmPackage)) {
                    <span
                      class="badge badge-sm badge-warning font-mono shrink-0 self-center"
                      data-testid="docs-package-channel-badge"
                      title="Prerelease (@next)"
                    >
                      &#64;next
                    </span>
                  }
                  @for (tag of pkg.tags; track tag) {
                    <span class="badge font-bold" [class.badge-primary]="$first && !pkg.badge">{{
                      tag
                    }}</span>
                  }
                </div>
              </div>
              <div>
                <h3
                  class="text-2xl font-black text-base-content m-0 mb-3 tracking-tight group-hover:text-primary transition-colors"
                >
                  {{ pkg.title ?? pkg.name }}
                </h3>
                <p class="text-base text-base-content/70 leading-relaxed font-medium">
                  {{ pkg.description }}
                </p>
              </div>
            </a>
            <div
              class="bg-base-content/5 border border-base-content/10 rounded-xl px-3.5 py-2 mt-auto flex items-center justify-between gap-2 min-w-0"
            >
              <code
                class="text-xs text-base-content/80 font-mono select-all overflow-x-auto whitespace-nowrap no-scrollbar min-w-0 flex-1 focus-visible:outline-2 focus-visible:outline-primary"
                [appScrollableRegion]="'Install command for ' + (pkg.title ?? pkg.name)"
              >
                {{ pmService.getInstallCommand(pkg.npmPackage) }}
              </code>
              <a
                [href]="npmUrl(pkg.npmPackage)"
                target="_blank"
                rel="noopener noreferrer"
                [attr.aria-label]="
                  'npm — view ' + pkg.npmPackage + ' on npmjs.com (opens in a new tab)'
                "
                class="inline-flex items-center min-h-7 px-2.5 py-1 rounded-lg text-[0.7rem] font-mono font-bold border border-primary/25 bg-primary/10 text-primary hover:bg-primary/20 no-underline transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              >
                npm <app-external-link-icon [size]="11" class="ml-0.5" />
              </a>
              <button
                type="button"
                class="inline-flex items-center justify-center min-h-11 sm:min-h-8 px-2.5 py-1 rounded-lg text-[0.7rem] font-bold uppercase tracking-wider border border-border-subtle bg-base-100/60 text-base-content/75 hover:text-base-content hover:border-base-content/30 transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                [class.text-success]="copiedPkg() === pkg.npmPackage"
                [class.border-success/40]="copiedPkg() === pkg.npmPackage"
                [class.bg-success/10]="copiedPkg() === pkg.npmPackage"
                (click)="copyInstallCommand(pkg)"
                [attr.aria-label]="
                  copiedPkg() === pkg.npmPackage
                    ? 'Copied install command for ' + (pkg.title ?? pkg.name)
                    : 'Copy install command for ' + (pkg.title ?? pkg.name)
                "
              >
                {{ copiedPkg() === pkg.npmPackage ? 'Copied!' : 'Copy' }}
              </button>
            </div>
            <div
              class="border-t border-base-content/10 pt-3.5 flex flex-wrap items-center justify-between gap-2"
            >
              <a
                [routerLink]="pkg.docsLink"
                queryParamsHandling="merge"
                data-testid="docs-card-docs-link"
                class="inline-flex items-center gap-1 min-h-11 sm:min-h-9 px-2 -ml-2 rounded-lg text-xs sm:text-sm font-semibold text-base-content/75 hover:text-base-content hover:bg-base-content/5 no-underline whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              >
                <span>Explore documentation</span>
                <span aria-hidden="true">→</span>
              </a>
              @if (pkg.demoLink) {
                <a
                  [routerLink]="pkg.demoLink"
                  data-testid="docs-card-demo-link"
                  class="inline-flex items-center gap-1.5 min-h-11 sm:min-h-9 px-3 py-1.5 rounded-full text-xs font-bold bg-primary/10 text-primary border border-primary/25 hover:bg-primary/20 no-underline whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                >
                  <svg aria-hidden="true" class="w-3 h-3 fill-current shrink-0" viewBox="0 0 16 16">
                    <path
                      d="M4 3.2v9.6a.6.6 0 0 0 .92.5l7.4-4.8a.6.6 0 0 0 0-1L4.92 2.7A.6.6 0 0 0 4 3.2z"
                    ></path>
                  </svg>
                  <span>Live Demo</span>
                </a>
              }
            </div>
          </article>
        }
      </section>

      <!-- Advanced Integration Sample -->
      <section class="mt-32" aria-labelledby="integration-title">
        <div class="flex flex-col items-center text-center gap-6 mb-16">
          <h2
            id="integration-title"
            class="text-[2.5rem] sm:text-[3.5rem] font-black text-base-content tracking-tighter leading-tight m-0"
          >
            Modular by design.
          </h2>
          <p class="text-lg text-base-content/70 max-w-2xl font-medium leading-relaxed">
            Pick only what you need. Our library is designed to be treeshakeable and lean, ensuring
            your bundle stays small.
          </p>
        </div>

        <app-code-block language="ts" filename="app.config.ts" [code]="integrationCode" />
      </section>
    </div>
  `,
})
export class DocsLandingComponent {
  private readonly seo = inject(SeoService);
  private readonly analytics = inject(AnalyticsService);
  private readonly clipboard = injectClipboard();
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly docsMarkdown = inject(DocsMarkdownService);
  private readonly docsVersion = inject(DocsVersionService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly pmService = inject(PackageManagerService);
  protected readonly versionQueryParams = this.docsVersion.versionQueryParams;
  private registeredPage?: LandingMarkdownData;

  private readonly navLibraries = computed(() =>
    getNavLibrariesForVersion(this.docsVersion.version()),
  );

  protected readonly packages = computed<readonly PackageInfo[]>(() => {
    const orderById = new Map(this.navLibraries().map((lib, index) => [lib.id, index]));
    return PACKAGES.filter((pkg) => orderById.has(pkg.name)).sort(
      (a, b) =>
        (orderById.get(a.name) ?? Number.MAX_SAFE_INTEGER) -
        (orderById.get(b.name) ?? Number.MAX_SAFE_INTEGER),
    );
  });

  protected readonly packageOptions = computed<readonly PackageInstallOption[]>(() =>
    this.packages().map((p) => ({
      label: p.title ?? p.name,
      npmPackage: p.npmPackage,
    })),
  );

  protected readonly totalApiCount = computed(() =>
    this.navLibraries().reduce(
      (sum, lib) => sum + lib.sections.reduce((secSum, sec) => secSum + sec.items.length, 0),
      0,
    ),
  );
  protected readonly integrationCode = INTEGRATION_CODE;
  protected readonly copiedPkg = signal<string | null>(null);
  private copyResetTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    this.seo.updateMetadata({
      title: 'Documentation',
      description:
        'Explore the libraries, utilities, and architectural patterns of Angular Helpers including Web Workers, Crypto, Storage, and Browser Web APIs.',
      keywords: 'Angular, Documentation, Web Workers, Browser APIs, Security',
      url: '/docs',
    });

    effect(() => {
      const pageData: LandingMarkdownData = {
        kind: 'landing',
        title: 'Documentation',
        description:
          'Explore the libraries, utilities, and architectural patterns that make Angular Helpers the premier choice for modern, high-performance web applications.',
        packages: this.packages(),
        integrationTitle: 'Modular by design.',
        integrationDescription:
          'Pick only what you need. Our library is designed to be treeshakeable and lean, ensuring your bundle stays small.',
        integrationFilename: 'app.config.ts',
        integrationCode: this.integrationCode,
      };
      this.registeredPage = pageData;
      this.docsMarkdown.register(pageData);
    });

    this.destroyRef.onDestroy(() => {
      if (this.copyResetTimer) {
        clearTimeout(this.copyResetTimer);
      }
      if (this.registeredPage) {
        this.docsMarkdown.clear(this.registeredPage);
      }
    });
  }

  protected isNextChannel(npmPackage: string): boolean {
    return getPackageReleaseChannel(npmPackage) === 'next';
  }

  protected npmUrl(npmPackage: string): string {
    return getNpmPackageUrl(npmPackage);
  }

  protected async copyInstallCommand(pkg: PackageInfo): Promise<void> {
    const command = this.pmService.getInstallCommand(pkg.npmPackage);
    const success = await this.clipboard.writeText(command);
    if (success) {
      this.copiedPkg.set(pkg.npmPackage);
      this.analytics.trackEvent('copy_install_command', {
        package: pkg.npmPackage,
        package_manager: this.pmService.current(),
        source: 'docs-landing',
      });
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
