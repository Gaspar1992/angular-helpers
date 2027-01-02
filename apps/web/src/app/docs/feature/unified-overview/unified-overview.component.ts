import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { resolveReleaseChannel, type ReleaseChannel } from '../../../core/config/release-channel';
import { SeoService, getPackageSpotlightImage } from '../../../core/services/seo.service';
import { CodeBlockComponent } from '../../../shared/components/code-block/code-block.component';
import { DocsHeadingAnchorComponent } from '../../../docs/shared/heading-anchor/docs-heading-anchor.component';
import { DocsPageHeaderComponent } from '../../../docs/shared/page-header/docs-page-header.component';
import { DocsTocComponent } from '../../../shared/components/toc/docs-toc.component';
import { DocsTocScrollSpyService } from '../../../shared/components/toc/docs-toc-scroll-spy.service';
import {
  type DocsTocItem,
  deduplicateTocItems,
} from '../../../shared/components/toc/docs-toc.utils';
import { PackageManagerSwitcherComponent } from '../../../shared/components/package-manager-switcher/package-manager-switcher.component';
import { V21_DOCUMENTED_PACKAGE_COUNT, getNpmPackageUrl } from '../../config/getting-started.data';
import {
  DocsMarkdownService,
  type OverviewMarkdownData,
} from '../../services/docs-markdown.service';
import { AngularVersion, DocsVersionService } from '../../services/docs-version.service';

export interface ServiceGroupItem {
  id: string;
  name: string;
  description: string;
  experimental?: boolean;
}

export interface ServiceGroup {
  label: string;
  icon: string;
  items: ServiceGroupItem[];
  filterId?: string;
  badge?: string;
}

export interface OverviewEntryPointFilter {
  id: string;
  label: string;
  count: number;
}

export interface OverviewConfig {
  packageName: string;
  npmPackage: string;
  releaseChannel?: ReleaseChannel;
  lead: string;
  providerExample: string;
  providerLanguage?: string;
  providerFilename?: string;
  compatibilityChips?: readonly string[];
  entryPointFilters?: readonly OverviewEntryPointFilter[];
  serviceGroups: ServiceGroup[];
}

@Component({
  selector: 'app-unified-overview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    CodeBlockComponent,
    DocsHeadingAnchorComponent,
    DocsPageHeaderComponent,
    DocsTocComponent,
    PackageManagerSwitcherComponent,
  ],
  providers: [DocsTocScrollSpyService],
  template: `
    <div class="max-w-[900px] xl:max-w-[1160px] mx-auto py-8 sm:py-12">
      <div
        [class]="
          tocItems().length > 0
            ? 'xl:grid xl:grid-cols-[minmax(0,1fr)_220px] xl:gap-8 2xl:gap-10 items-start'
            : ''
        "
      >
        <div class="min-w-0">
          <app-docs-page-header
            [title]="config().npmPackage"
            badge="npm"
            [badgeHref]="npmUrl()"
            [badgeAriaLabel]="
              'npm — view ' + config().npmPackage + ' on npmjs.com (opens in a new tab)'
            "
            [lead]="config().lead"
            [showShareActions]="true"
          />

          @if (isVersionUnavailable()) {
            <section
              aria-labelledby="overview-version-unavailable-heading"
              data-testid="version-unavailable-panel"
              class="rounded-2xl border border-warning/30 bg-base-200/80 p-6 sm:p-8 shadow-xl space-y-5"
            >
              <div class="flex flex-wrap items-center gap-3">
                <span
                  class="inline-flex items-center rounded-md border border-warning/30 bg-warning/10 px-2.5 py-1 font-mono text-xs font-semibold uppercase tracking-wider text-warning"
                >
                  Requires Angular v22
                </span>
                <span class="font-mono text-xs text-text-muted">Viewing Angular v21</span>
              </div>

              <div class="space-y-2.5">
                <h2
                  id="overview-version-unavailable-heading"
                  class="text-xl sm:text-2xl font-bold tracking-tight text-base-content m-0"
                >
                  {{ config().npmPackage }} is not available in Angular v21
                </h2>
                <p class="text-base leading-relaxed text-text-secondary max-w-2xl m-0">
                  <code class="docs-inline-code">{{ config().npmPackage }}</code> is available
                  starting in Angular v22. Switch documentation versions to explore this package, or
                  browse the {{ v21PackageCount }} packages documented for Angular v21.
                </p>
              </div>

              <div class="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  data-testid="switch-version-btn"
                  (click)="switchToV22()"
                  class="btn btn-primary rounded-lg px-5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  Switch to Angular v22
                </button>
                <a
                  routerLink="/docs"
                  [queryParams]="versionQueryParams()"
                  data-testid="version-unavailable-docs-link"
                  class="btn rounded-lg border border-border bg-base-100 px-5 text-sm font-medium text-base-content hover:border-primary/40 hover:bg-base-300/60 no-underline transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  Browse Angular v21 Docs
                </a>
                <a
                  routerLink="/docs/getting-started"
                  fragment="compatibility"
                  [queryParams]="versionQueryParams()"
                  class="ml-1 text-sm font-medium text-text-secondary hover:text-base-content underline underline-offset-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded"
                >
                  View Compatibility &amp; Peers matrix
                </a>
              </div>
            </section>
          } @else {
            @if (config().compatibilityChips?.length) {
              <div
                class="mt-5 flex flex-wrap items-center gap-2"
                data-testid="overview-compatibility-strip"
              >
                @for (chip of config().compatibilityChips; track chip) {
                  <span
                    class="inline-flex items-center rounded-full border border-border bg-base-200/80 px-3 py-1 font-mono text-xs font-medium text-text-secondary"
                  >
                    {{ chip }}
                  </span>
                }
              </div>
            }

            <div class="mt-6 mb-8">
              <app-package-manager-switcher
                [pkg]="config().npmPackage"
                [releaseChannel]="resolvedReleaseChannel()"
              />
            </div>

            @if (tocItems().length > 0) {
              <app-docs-toc
                variant="mobile"
                [items]="tocItems()"
                [activeId]="activeTocId()"
                (itemSelect)="onTocItemSelect($event)"
              />
            }

            <div class="my-10">
              <app-code-block
                [language]="config().providerLanguage ?? 'ts'"
                [filename]="config().providerFilename ?? 'main.ts'"
                [code]="config().providerExample"
              />
            </div>

            @if (config().entryPointFilters?.length) {
              <div
                class="mt-10 flex flex-wrap items-center gap-2"
                role="group"
                aria-label="Filter APIs by entry point"
                data-testid="entry-point-filter-bar"
              >
                @for (filter of config().entryPointFilters; track filter.id) {
                  <button
                    type="button"
                    [attr.data-testid]="'entry-point-filter-' + filter.id"
                    [attr.aria-pressed]="selectedEntryPointFilter() === filter.id"
                    (click)="selectEntryPointFilter(filter.id)"
                    [class]="
                      selectedEntryPointFilter() === filter.id
                        ? 'inline-flex items-center gap-2 rounded-full border border-primary bg-primary/15 px-3.5 py-1.5 text-xs font-semibold text-primary transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'
                        : 'inline-flex items-center gap-2 rounded-full border border-border-control bg-base-200/70 px-3.5 py-1.5 text-xs font-medium text-text-secondary hover:border-border-control-primary hover:text-base-content transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'
                    "
                  >
                    <span>{{ filter.label }}</span>
                    <span class="font-mono text-[11px] opacity-80">{{ filter.count }}</span>
                  </button>
                }
              </div>
            }

            @for (group of groupEntries(); track group.id) {
              <section class="mt-14 scroll-mt-20 lg:scroll-mt-4" [id]="group.id">
                <h2
                  class="text-2xl font-black text-base-content flex flex-wrap items-center gap-3 sm:gap-4 mb-8 tracking-tight group"
                >
                  <div
                    class="p-3 bg-base-content/5 rounded-xl border border-base-content/10 shadow-inner shrink-0"
                  >
                    <span class="text-2xl leading-none">{{ group.icon }}</span>
                  </div>
                  <span class="min-w-0">{{ group.label }}</span>
                  @if (group.badge) {
                    <span
                      class="inline-flex items-center rounded-md border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-mono text-xs font-semibold text-primary"
                    >
                      {{ group.badge }}
                    </span>
                  }
                  <app-docs-heading-anchor [fragment]="group.id" [label]="group.label" />
                </h2>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
                  @for (service of group.items; track service.id) {
                    <a
                      [routerLink]="[service.id]"
                      [queryParams]="versionQueryParams()"
                      class="demo-card demo-card-interactive flex flex-col min-w-0 overflow-hidden p-6 group no-underline"
                    >
                      <h3
                        class="text-lg font-bold text-base-content m-0 mb-2.5 tracking-tight group-hover:text-primary transition-colors min-w-0 wrap-anywhere"
                        [innerHTML]="formatSymbolName(service.name)"
                      ></h3>
                      <p
                        class="text-sm text-base-content/70 leading-relaxed m-0 flex-1 font-normal min-w-0 wrap-break-word"
                        [innerHTML]="formatDescription(service.description)"
                      ></p>
                      <div
                        class="flex items-center gap-1.5 text-primary text-sm font-bold mt-5 group-hover:translate-x-1 transition-transform"
                      >
                        <span>Explore API</span>
                        <span>→</span>
                      </div>
                    </a>
                  }
                </div>
              </section>
            }
          }
        </div>

        <div class="hidden xl:block xl:sticky xl:top-4 shrink-0">
          @if (tocItems().length > 0) {
            <app-docs-toc
              variant="desktop"
              [items]="tocItems()"
              [activeId]="activeTocId()"
              (itemSelect)="onTocItemSelect($event)"
            />
          }
        </div>
      </div>
    </div>
  `,
  styles: [],
})
export class UnifiedOverviewComponent {
  readonly config = input.required<OverviewConfig>();
  protected readonly npmUrl = computed(() => getNpmPackageUrl(this.config().npmPackage));
  protected readonly resolvedReleaseChannel = computed<ReleaseChannel>(() =>
    resolveReleaseChannel(this.config().releaseChannel, this.config().npmPackage),
  );
  private readonly seo = inject(SeoService);
  private readonly docsMarkdown = inject(DocsMarkdownService);
  private readonly docsVersion = inject(DocsVersionService);
  private readonly tocScrollSpy = inject(DocsTocScrollSpyService);
  private readonly destroyRef = inject(DestroyRef);
  private registeredPage?: OverviewMarkdownData;
  protected readonly versionQueryParams = this.docsVersion.versionQueryParams;
  protected readonly v21PackageCount = V21_DOCUMENTED_PACKAGE_COUNT;

  protected readonly activeTocId = this.tocScrollSpy.activeId;

  protected readonly isVersionUnavailable = computed(
    () =>
      this.docsVersion.version() === AngularVersion.v21 &&
      this.config().serviceGroups.every((group) => group.items.length === 0),
  );

  protected readonly selectedEntryPointFilter = linkedSignal<string, string>({
    source: () => this.config().packageName,
    computation: () => 'all',
  });

  protected readonly groupEntries = computed(() => {
    const activeFilter = this.selectedEntryPointFilter();
    const groups = this.config().serviceGroups.filter(
      (group) => activeFilter === 'all' || group.filterId === activeFilter,
    );
    const deduped = deduplicateTocItems(
      groups.map((group) => ({
        id: 'group-' + this.groupId(group.label),
        label: group.label,
        level: 2 as const,
      })),
    );
    return groups.map((group, idx) => ({
      ...group,
      id: deduped[idx].id,
    }));
  });

  protected readonly tocItems = computed<DocsTocItem[]>(() => {
    if (this.isVersionUnavailable()) {
      return [];
    }
    return this.groupEntries().map((group) => ({
      id: group.id,
      label: group.label,
      level: 2 as const,
    }));
  });

  constructor() {
    effect(() => {
      const cfg = this.config();
      const spotlight = getPackageSpotlightImage(
        cfg.packageName,
        `${cfg.npmPackage} — Angular Helpers`,
      );
      this.seo.updateMetadata({
        title: cfg.npmPackage,
        description: cfg.lead,
        url: `/docs/${cfg.packageName}`,
        ...spotlight,
      });
      const entry: OverviewMarkdownData = { kind: 'overview', config: cfg };
      this.registeredPage = entry;
      this.docsMarkdown.register(entry);
    });

    this.tocScrollSpy.connect(this.tocItems);

    this.destroyRef.onDestroy(() => {
      if (this.registeredPage) {
        this.docsMarkdown.clear(this.registeredPage);
      }
    });
  }

  protected selectEntryPointFilter(filterId: string): void {
    this.selectedEntryPointFilter.set(filterId);
  }

  protected switchToV22(): void {
    this.docsVersion.setVersion(AngularVersion.v22);
  }

  protected onTocItemSelect(id: string): void {
    this.tocScrollSpy.selectHeading(id);
  }

  protected groupId(label: string): string {
    return label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  }

  protected formatSymbolName(name: string): string {
    const escaped = name
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
    return escaped
      .replace(/([a-z0-9])([A-Z])/g, '$1<wbr>$2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1<wbr>$2');
  }

  protected formatDescription(text: string): string {
    const withoutAnchors = text.replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, '$1');
    return withoutAnchors
      .replace(/`([^`]+)`/g, '<code class="docs-inline-code">$1</code>')
      .replace(/<\/code>\//g, '</code>/<wbr>');
  }
}
