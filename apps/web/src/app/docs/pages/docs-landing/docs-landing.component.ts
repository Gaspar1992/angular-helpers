import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SeoService } from '../../../core/services/seo.service';
import { PackageManagerService } from '../../../core/services/package-manager.service';
import { PACKAGES } from '../../../core/config/packages.data';
import { PackageIconComponent } from '../../../shared/components/package-icon/package-icon.component';
import { PackageManagerSwitcherComponent } from '../../shared/package-manager-switcher/package-manager-switcher.component';
import { CodeBlockComponent } from '../../shared/code-block/code-block.component';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';

interface CompatibilityRow {
  angular: string;
  current?: boolean;
  node: string;
  rxjs: string;
}

@Component({
  selector: 'app-docs-landing',
  imports: [
    RouterLink,
    PackageIconComponent,
    PackageManagerSwitcherComponent,
    CodeBlockComponent,
    ScrollableRegionDirective,
  ],
  template: `
    <div class="max-width-container py-10 sm:py-16 animate-in fade-in duration-700">
      <!-- Premium Hero Header -->
      <div class="mb-8">
        <h1
          class="text-[2.5rem] sm:text-[3.5rem] font-black text-base-content tracking-tighter leading-none m-0 mb-4"
        >
          Documentation
        </h1>
        <p class="text-lg sm:text-xl text-base-content/70 max-w-2xl font-medium leading-relaxed">
          Explore the libraries, utilities, and architectural patterns that make Angular Helpers the
          premier choice for modern, high-performance web applications.
        </p>
      </div>

      <!-- Onboarding Strip: Synced Package Manager Switcher + Compatibility Matrix -->
      <section
        class="mb-10 flex flex-col lg:flex-row items-stretch gap-4"
        aria-label="Quick install and compatibility"
      >
        <div class="flex-1 min-w-0 flex flex-col justify-center">
          <app-package-manager-switcher pkg="@angular-helpers/browser-web-apis" />
        </div>

        <div
          class="bg-base-200 border border-border-subtle rounded-2xl px-4 py-3 shrink-0 flex flex-col justify-center overflow-x-auto"
          [appScrollableRegion]="'Compatibility matrix'"
        >
          <h2
            class="text-[11px] font-bold uppercase tracking-wider text-base-content/60 m-0 mb-1.5"
          >
            Compatibility
          </h2>
          <table class="text-left border-collapse text-xs w-full">
            <thead>
              <tr class="text-base-content/60 border-b border-border-subtle">
                <th scope="col" class="font-semibold pr-4 pb-1">Angular</th>
                <th scope="col" class="font-semibold pr-4 pb-1">Node.js</th>
                <th scope="col" class="font-semibold pb-1">RxJS</th>
              </tr>
            </thead>
            <tbody class="font-mono text-base-content/85 divide-y divide-base-content/5">
              @for (row of compatibilityRows; track row.angular) {
                <tr>
                  <td
                    class="pr-4 py-1 font-sans whitespace-nowrap"
                    [class.text-primary]="row.current"
                    [class.font-semibold]="row.current"
                  >
                    {{ row.angular }}
                  </td>
                  <td class="pr-4 py-1 whitespace-nowrap">{{ row.node }}</td>
                  <td class="py-1 whitespace-nowrap">{{ row.rxjs }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>

      <!-- Grid of Packages -->
      <section
        class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8"
        aria-labelledby="packages-title"
      >
        <h2 id="packages-title" class="sr-only">Available Packages</h2>

        @for (pkg of packages; track pkg.npmPackage) {
          <a
            [routerLink]="pkg.docsLink"
            queryParamsHandling="merge"
            class="bg-base-200 border border-base-content/5 rounded-3xl p-6 sm:p-8 flex flex-col gap-5 hover:border-primary/40 hover:shadow-2xl transition-all duration-300 group no-underline min-w-0"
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
              class="bg-base-100/80 border border-base-content/10 rounded-xl px-3.5 py-2.5 mt-auto min-w-0"
            >
              <code class="text-xs text-base-content/85 font-mono block truncate">
                {{ pmService.getInstallCommand(pkg.npmPackage) }}
              </code>
            </div>
          </a>
        }
      </section>

      <!-- Advanced Integration Sample -->
      <section class="mt-24 sm:mt-32" aria-labelledby="integration-title">
        <div class="flex flex-col items-center text-center gap-6 mb-12">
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

        <app-code-block [code]="appConfigSnippet" language="ts" filename="app.config.ts" />
      </section>
    </div>
  `,
})
export class DocsLandingComponent {
  private readonly seo = inject(SeoService);
  protected readonly pmService = inject(PackageManagerService);
  protected readonly packages = PACKAGES;

  protected readonly compatibilityRows: readonly CompatibilityRow[] = [
    { angular: 'v22 (Current)', current: true, node: '>=24.15.0', rxjs: '^7.0.0 || ^8.0.0' },
    { angular: 'v21', node: '>=24.15.0', rxjs: '^7.0.0 || ^8.0.0' },
  ];

  protected readonly appConfigSnippet = `bootstrapApplication(AppComponent, {
  providers: [
    provideBrowserWebApis(),
    provideWorkerHttpClient({
      workerUrl: '/assets/workers/http-api.worker.js',
    }),
  ],
});`;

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
