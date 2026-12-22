import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SeoService } from '../../../core/services/seo.service';
import { PACKAGES } from '../../../core/config/packages.data';
import { PackageIconComponent } from '../../../shared/components/package-icon/package-icon.component';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';

@Component({
  selector: 'app-docs-landing',
  imports: [RouterLink, PackageIconComponent, ScrollableRegionDirective],
  template: `
    <div class="max-width-container py-12 sm:py-20 animate-in fade-in duration-700">
      <!-- Premium Hero Header -->
      <div class="mb-16">
        <h1
          class="text-[2.5rem] sm:text-[3.5rem] font-black text-base-content tracking-tighter leading-none m-0 mb-6"
        >
          Documentation
        </h1>
        <p class="text-lg sm:text-xl text-base-content/70 max-w-2xl font-medium leading-relaxed">
          Explore the libraries, utilities, and architectural patterns that make Angular Helpers the
          premier choice for modern, high-performance web applications.
        </p>
      </div>

      <!-- Grid of Packages -->
      <section
        class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 sm:gap-10 mt-16"
        aria-labelledby="packages-title"
      >
        <h2 id="packages-title" class="sr-only">Available Packages</h2>

        @for (pkg of packages; track pkg.npmPackage) {
          <a
            [routerLink]="pkg.docsLink"
            queryParamsHandling="merge"
            class="bg-base-200 border border-base-content/5 rounded-3xl p-6 sm:p-10 flex flex-col gap-6 hover:border-primary/40 hover:shadow-2xl transition-all duration-300 group no-underline"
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
            <div
              class="bg-base-content/5 border border-base-content/5 rounded-xl px-4 py-3 mt-auto"
            >
              <code class="text-xs text-base-content/80 font-mono">
                {{ pkg.installCmd }}
              </code>
            </div>
          </a>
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

        <div
          class="bg-base-200 border border-base-content/5 rounded-[2rem] overflow-hidden shadow-2xl relative"
        >
          <div
            class="flex items-center px-6 py-4 border-b border-base-content/10 bg-base-content/5"
          >
            <div class="flex gap-2" aria-hidden="true">
              <div class="w-3 h-3 rounded-full bg-error/20 border border-error/30"></div>
              <div class="w-3 h-3 rounded-full bg-warning/20 border border-warning/30"></div>
              <div class="w-3 h-3 rounded-full bg-success/20 border border-success/30"></div>
            </div>
            <span class="text-xs font-mono text-base-content/70 ml-6">app.config.ts</span>
          </div>
          <pre
            class="m-0 p-10 overflow-x-auto focus-visible:-outline-offset-2"
            [appScrollableRegion]="'app.config.ts code example'"
          ><code class="font-mono text-sm leading-relaxed text-base-content/90">bootstrapApplication(AppComponent, &#123;
  providers: [
    provideBrowserWebApis(),
    provideWorkerHttpClient(&#123;
      workerUrl: <span class="text-green-400">'/assets/workers/http-api.worker.js'</span>,
    &#125;),
  ],
&#125;);</code></pre>
        </div>
      </section>
    </div>
  `,
})
export class DocsLandingComponent {
  private readonly seo = inject(SeoService);
  protected readonly packages = PACKAGES;

  constructor() {
    this.seo.updateMetadata({
      title: 'Documentation',
      description:
        'Explore the libraries, utilities, and architectural patterns of Angular Helpers including Web Workers, Crypto, Storage, and Browser Web APIs.',
      keywords: 'Angular, Documentation, Web Workers, Browser APIs, Security',
      url: '/docs',
    });
  }
}
