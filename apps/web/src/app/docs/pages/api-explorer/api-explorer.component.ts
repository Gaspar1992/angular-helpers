import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink, type ParamMap } from '@angular/router';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { SeoService } from '../../../core/services/seo.service';
import { FocusHandoffDirective } from '../../../shared/directives/focus-handoff.directive';
import type { ApiSymbolKind } from '../../models/doc-meta.model';
import { AngularVersion, DocsVersionService } from '../../services/docs-version.service';
import {
  ALL_API_STATUSES,
  API_SYMBOL_KIND_LABELS,
  DEFAULT_API_STATUSES,
  buildApiCatalogForVersion,
  buildPackageOptionsForVersion,
  buildStatusOptionsForVersion,
  buildSymbolKindOptionsForVersion,
  isDefaultStatusSelection,
  parseSortOption,
  parseStatusParam,
  sortApiEntries,
  type ApiCatalogEntry,
  type ApiSortOption,
  type ApiStabilityStatus,
  type ApiStatusOption,
} from './api-explorer.models';

const SEARCH_URL_SYNC_DEBOUNCE_MS = 200;
const LIVE_ANNOUNCE_DEBOUNCE_MS = 200;

const SYMBOL_KIND_BADGE_CLASSES: Readonly<Record<ApiSymbolKind, string>> = {
  service: 'bg-primary/12 text-pill-active-text border-primary/30',
  function: 'bg-accent/12 text-accent border-accent/30',
  component: 'bg-secondary/12 text-badge-secondary-text border-secondary/30',
  directive: 'bg-error/12 text-badge-error-text border-error/30',
  class: 'bg-base-300/70 text-base-content border-border',
  schematic: 'bg-secondary/10 text-badge-secondary-text border-secondary/30 border-dashed',
  utility: 'bg-base-100 text-text-secondary border-border-subtle',
};

@Component({
  selector: 'app-api-explorer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, FocusHandoffDirective],
  template: `
    <div class="max-w-7xl mx-auto space-y-5 animate-in fade-in duration-300">
      <!-- Compact Header -->
      <header class="space-y-1.5">
        <h1
          class="text-3xl sm:text-4xl font-black text-base-content tracking-tight leading-tight m-0"
        >
          API Explorer
        </h1>
        <p class="text-sm sm:text-base text-base-content/70 m-0">
          Browse and filter {{ totalCount() }} documented APIs across {{ packageOptions().length }}
          Angular packages.
        </p>
      </header>

      <!-- Unified Filter Bar -->
      <section
        aria-label="API catalog filters"
        class="bg-base-200/70 border border-border-subtle rounded-2xl p-4 space-y-3"
      >
        <!-- Top Row: Search + FN/EXP + Sort -->
        <div class="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <div class="relative flex-1 min-w-[240px]">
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
              class="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="text"
              id="api-explorer-search"
              data-testid="api-explorer-search"
              [value]="query()"
              (input)="onSearchInput($event)"
              (keydown.escape)="onSearchEscape($event)"
              placeholder="Filter APIs by name, package, or capability..."
              aria-label="Filter APIs by name, package, or capability"
              class="w-full min-h-10 pl-9 pr-9 py-2 rounded-xl bg-base-100 border border-border-control text-sm text-base-content placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-0 focus-visible:border-primary transition-colors"
            />
            @if (query().length > 0) {
              <button
                type="button"
                aria-label="Clear search query"
                appFocusHandoff="#api-explorer-search"
                (click)="clearSearch()"
                class="absolute right-2 top-1/2 -translate-y-1/2 min-h-7 min-w-7 inline-flex items-center justify-center rounded-lg text-text-muted hover:text-base-content hover:bg-base-content/10 transition-colors cursor-pointer bg-transparent border-none focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              >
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
                >
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            }
          </div>

          <!-- Capability Toggles -->
          <div class="flex items-center gap-2" role="group" aria-label="Capability filters">
            <button
              type="button"
              data-testid="api-toggle-fn"
              [attr.aria-pressed]="fnOnly() ? 'true' : 'false'"
              (click)="toggleFn()"
              title="Filter to signal-based inject() and functional helpers"
              class="min-h-10 min-w-11 px-3 py-1.5 rounded-xl border text-xs font-mono font-bold tracking-wider transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              [class.border-info]="fnOnly()"
              [class.bg-info/15]="fnOnly()"
              [class.text-info]="fnOnly()"
              [class.border-border-control]="!fnOnly()"
              [class.bg-base-100]="!fnOnly()"
              [class.text-base-content/75]="!fnOnly()"
              [class.hover:text-base-content]="!fnOnly()"
              [class.hover:border-primary]="!fnOnly()"
            >
              FN
            </button>
            <button
              type="button"
              data-testid="api-toggle-ssr"
              [attr.aria-pressed]="ssrOnly() ? 'true' : 'false'"
              (click)="toggleSsr()"
              title="Filter to SSR-safe APIs"
              class="min-h-10 min-w-11 px-3 py-1.5 rounded-xl border text-xs font-mono font-bold tracking-wider transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              [class.border-success]="ssrOnly()"
              [class.bg-success/15]="ssrOnly()"
              [class.text-success]="ssrOnly()"
              [class.border-border-control]="!ssrOnly()"
              [class.bg-base-100]="!ssrOnly()"
              [class.text-base-content/75]="!ssrOnly()"
              [class.hover:text-base-content]="!ssrOnly()"
              [class.hover:border-primary]="!ssrOnly()"
            >
              SSR
            </button>
          </div>

          <!-- Sort Selector -->
          <label
            class="inline-flex items-center gap-2 min-h-10 px-3 rounded-xl border border-border-control bg-base-100 text-xs text-text-muted focus-within:border-primary focus-within:outline-2 focus-within:outline-primary"
          >
            <span class="shrink-0 font-medium">Sort:</span>
            <select
              id="api-explorer-sort"
              data-testid="api-explorer-sort"
              aria-label="Sort APIs"
              [value]="sortBy()"
              (change)="onSortChange($event)"
              class="bg-transparent border-none text-xs font-semibold text-base-content focus:outline-none cursor-pointer pr-1"
            >
              <option value="package" class="bg-base-200 text-base-content">Package</option>
              <option value="az" class="bg-base-200 text-base-content">A–Z</option>
              <option value="section" class="bg-base-200 text-base-content">Section</option>
            </select>
          </label>
        </div>

        <!-- Stability Status Multi-select Chips -->
        @if (showStatusFilterRow()) {
          <div
            class="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Filter APIs by stability status"
          >
            <span class="text-xs font-medium text-text-muted me-0.5">Status:</span>
            @for (option of visibleStatusOptions(); track option.id) {
              @let active = isStatusSelected(option.id);
              @let isLastActive = isLastActiveStatus(option.id);
              <button
                type="button"
                [attr.data-testid]="'api-status-' + option.id"
                [attr.aria-pressed]="active ? 'true' : 'false'"
                [attr.aria-disabled]="isLastActive ? 'true' : null"
                [attr.title]="getStatusChipTitle(option)"
                (click)="toggleStatus(option.id)"
                class="inline-flex items-center gap-1.5 min-h-8 px-3 py-1 rounded-xl border text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                [class.cursor-pointer]="!isLastActive"
                [class.cursor-not-allowed]="isLastActive"
                [class.border-success]="active && option.id === 'stable'"
                [class.bg-success/15]="active && option.id === 'stable'"
                [class.text-success]="active && option.id === 'stable'"
                [class.border-warning]="active && option.id === 'experimental'"
                [class.bg-warning/15]="active && option.id === 'experimental'"
                [class.text-warning]="active && option.id === 'experimental'"
                [class.border-error]="active && option.id === 'deprecated'"
                [class.bg-error/15]="active && option.id === 'deprecated'"
                [class.text-badge-error-text]="active && option.id === 'deprecated'"
                [class.font-semibold]="active"
                [class.border-border-control]="!active"
                [class.bg-base-100]="!active"
                [class.text-base-content/75]="!active"
                [class.hover:text-base-content]="!active"
                [class.hover:border-primary]="!active"
              >
                <span>{{ option.label }}</span>
                <span
                  class="text-[11px] font-mono tabular-nums"
                  [class.text-success]="active && option.id === 'stable'"
                  [class.text-warning]="active && option.id === 'experimental'"
                  [class.text-badge-error-text]="active && option.id === 'deprecated'"
                  [class.text-text-muted]="!active"
                >
                  {{ option.count }}
                </span>
              </button>
            }
          </div>
        }

        <!-- Third Row: Multi-select Package Filter Chips -->
        <div class="relative">
          <div
            class="flex flex-nowrap items-center gap-2 py-1 pr-6 sm:pr-0 overflow-x-auto no-scrollbar sm:flex-wrap [mask-image:linear-gradient(to_right,black_88%,transparent_100%)] sm:[mask-image:none]"
            role="group"
            aria-label="Filter APIs by package"
          >
            <button
              type="button"
              data-testid="api-pkg-all"
              [attr.aria-pressed]="selectedPackages().length === 0 ? 'true' : 'false'"
              (click)="selectAllPackages()"
              class="shrink-0 inline-flex items-center gap-1.5 min-h-8 px-3 py-1 rounded-xl border text-xs font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              [class.border-primary]="selectedPackages().length === 0"
              [class.bg-primary/15]="selectedPackages().length === 0"
              [class.text-primary]="selectedPackages().length === 0"
              [class.font-semibold]="selectedPackages().length === 0"
              [class.border-border-control]="selectedPackages().length > 0"
              [class.bg-base-100]="selectedPackages().length > 0"
              [class.text-base-content/75]="selectedPackages().length > 0"
              [class.hover:text-base-content]="selectedPackages().length > 0"
              [class.hover:border-primary]="selectedPackages().length > 0"
            >
              <span>All Packages</span>
              <span
                class="text-[11px] font-mono tabular-nums"
                [class.text-primary]="selectedPackages().length === 0"
                [class.text-text-muted]="selectedPackages().length > 0"
              >
                {{ totalCount() }}
              </span>
            </button>

            @for (pkg of packageOptions(); track pkg.id) {
              @let active = isPackageSelected(pkg.id);
              <button
                type="button"
                [attr.data-testid]="'api-pkg-' + pkg.id"
                [attr.aria-pressed]="active ? 'true' : 'false'"
                (click)="togglePackage(pkg.id)"
                class="shrink-0 inline-flex items-center gap-1.5 min-h-8 px-3 py-1 rounded-xl border text-xs font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                [class.border-primary]="active"
                [class.bg-primary/15]="active"
                [class.text-primary]="active"
                [class.font-semibold]="active"
                [class.border-border-control]="!active"
                [class.bg-base-100]="!active"
                [class.text-base-content/75]="!active"
                [class.hover:text-base-content]="!active"
                [class.hover:border-primary]="!active"
              >
                <span>{{ pkg.label }}</span>
                <span
                  class="text-[11px] font-mono tabular-nums"
                  [class.text-primary]="active"
                  [class.text-text-muted]="!active"
                >
                  {{ pkg.count }}
                </span>
              </button>
            }
          </div>
        </div>

        <!-- Fourth Row: Multi-select Symbol-Kind Filter Chips -->
        <div class="relative">
          <div
            class="flex flex-nowrap items-center gap-2 py-1 pr-6 sm:pr-0 overflow-x-auto no-scrollbar sm:flex-wrap [mask-image:linear-gradient(to_right,black_88%,transparent_100%)] sm:[mask-image:none]"
            role="group"
            aria-label="Filter APIs by symbol kind"
          >
            <button
              type="button"
              data-testid="api-type-all"
              [attr.aria-pressed]="selectedSymbolKinds().length === 0 ? 'true' : 'false'"
              (click)="selectAllSymbolKinds()"
              class="shrink-0 inline-flex items-center gap-1.5 min-h-8 px-3 py-1 rounded-xl border text-xs font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              [class.border-primary]="selectedSymbolKinds().length === 0"
              [class.bg-primary/15]="selectedSymbolKinds().length === 0"
              [class.text-primary]="selectedSymbolKinds().length === 0"
              [class.font-semibold]="selectedSymbolKinds().length === 0"
              [class.border-border-control]="selectedSymbolKinds().length > 0"
              [class.bg-base-100]="selectedSymbolKinds().length > 0"
              [class.text-base-content/75]="selectedSymbolKinds().length > 0"
              [class.hover:text-base-content]="selectedSymbolKinds().length > 0"
              [class.hover:border-primary]="selectedSymbolKinds().length > 0"
            >
              <span>All Types</span>
              <span
                class="text-[11px] font-mono tabular-nums"
                [class.text-primary]="selectedSymbolKinds().length === 0"
                [class.text-text-muted]="selectedSymbolKinds().length > 0"
              >
                {{ totalCount() }}
              </span>
            </button>

            @for (kind of symbolKindOptions(); track kind.id) {
              @let active = isSymbolKindSelected(kind.id);
              <button
                type="button"
                [attr.data-testid]="'api-type-' + kind.id"
                [attr.aria-pressed]="active ? 'true' : 'false'"
                (click)="toggleSymbolKind(kind.id)"
                class="shrink-0 inline-flex items-center gap-1.5 min-h-8 px-3 py-1 rounded-xl border text-xs font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                [class.border-primary]="active"
                [class.bg-primary/15]="active"
                [class.text-primary]="active"
                [class.font-semibold]="active"
                [class.border-border-control]="!active"
                [class.bg-base-100]="!active"
                [class.text-base-content/75]="!active"
                [class.hover:text-base-content]="!active"
                [class.hover:border-primary]="!active"
              >
                <span>{{ kind.label }}</span>
                <span
                  class="text-[11px] font-mono tabular-nums"
                  [class.text-primary]="active"
                  [class.text-text-muted]="!active"
                >
                  {{ kind.count }}
                </span>
              </button>
            }
          </div>
        </div>
      </section>

      <!-- Status Line -->
      <div class="flex flex-wrap items-center justify-between gap-2 px-1">
        <p
          data-testid="api-explorer-count"
          class="text-xs sm:text-sm text-text-muted m-0 font-medium"
        >
          Showing {{ filteredEntries().length }} of {{ totalCount() }} APIs · Angular
          {{ activeVersionLabel() }}
        </p>

        @if (hasActiveFilters()) {
          <button
            type="button"
            data-testid="api-reset-filters"
            appFocusHandoff="#api-explorer-search"
            (click)="resetFilters()"
            class="min-h-7 px-2 py-1 text-xs sm:text-sm font-semibold text-primary hover:underline bg-transparent border-none cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
          >
            Reset filters
          </button>
        }
      </div>

      <!-- API Cards Grid -->
      @if (filteredEntries().length > 0) {
        <section
          aria-label="Filtered API results"
          data-testid="api-explorer-grid"
          class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"
        >
          @for (entry of filteredEntries(); track entry.id) {
            <a
              [routerLink]="entry.route"
              [queryParams]="cardQueryParams()"
              class="group block bg-base-200/70 border border-border-subtle rounded-2xl p-4 hover:border-primary/50 hover:bg-base-200 transition-all duration-150 no-underline focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
            >
              <div class="flex flex-wrap items-center gap-1.5 mb-2">
                <span
                  data-testid="api-card-symbol-kind"
                  [attr.data-symbol-kind]="entry.symbolKind"
                  class="px-2 py-0.5 text-[10px] font-semibold tracking-wide rounded-full border select-none leading-none"
                  [class]="getSymbolKindBadgeClass(entry.symbolKind)"
                  >{{ getSymbolKindLabel(entry.symbolKind) }}</span
                >
                @if (entry.deprecated) {
                  <span
                    data-testid="api-card-deprecated-badge"
                    title="Deprecated API"
                    aria-label="Deprecated"
                    class="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded-md bg-error/15 text-badge-error-text border border-error/30 select-none leading-none"
                    >DEP</span
                  >
                }
                @if (entry.ssrSupport === 'ssr-safe') {
                  <span
                    data-testid="api-card-ssr-badge"
                    title="Runs safely on both server (SSR) and browser"
                    class="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded-md bg-success/10 text-success border border-success/25 select-none leading-none"
                    >SSR</span
                  >
                }
                @if (entry.experimental) {
                  <span
                    class="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded-md bg-warning/10 text-warning border border-warning/25 select-none leading-none"
                    >EXP</span
                  >
                }
                @if (entry.hasFn) {
                  <span
                    class="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded-md bg-info/10 text-info border border-info/25 select-none leading-none"
                    >FN</span
                  >
                }
              </div>

              <h2
                class="min-w-0 font-mono text-[15px] font-semibold text-base-content group-hover:text-primary transition-colors break-words m-0 mb-1 leading-snug"
              >
                {{ getCardTitle(entry) }}
              </h2>

              <div
                class="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 font-mono text-xs text-text-muted mb-2"
              >
                <span class="min-w-0 break-words">{{ entry.npmPackage }}</span>
                @if (entry.fnName && entry.fnName !== getCardTitle(entry)) {
                  <span class="min-w-0 break-words text-base-content/70"
                    >· {{ entry.fnName }}()</span
                  >
                }
              </div>

              <p class="text-sm text-base-content/75 m-0 line-clamp-2 leading-relaxed">
                {{ entry.description }}
              </p>
            </a>
          }
        </section>
      } @else {
        <!-- Empty State -->
        <section
          data-testid="api-explorer-empty"
          class="bg-base-200/50 border border-border-subtle rounded-2xl p-10 text-center space-y-3"
        >
          <p class="text-base font-bold text-base-content m-0">
            No APIs match your current filters
          </p>
          <p class="text-sm text-text-muted max-w-md mx-auto m-0">
            @if (isExperimentalOnlySelected() && versionService.version() === AngularVersion.v21) {
              Experimental Web Platform APIs are only documented in Angular v22. Clear filters or
              switch to Angular v22 to view them.
            } @else {
              Try a broader search term, select additional packages, or reset your active filters.
            }
          </p>
          <div class="pt-1 flex flex-wrap items-center justify-center gap-3">
            @if (isExperimentalOnlySelected() && versionService.version() === AngularVersion.v21) {
              <button
                type="button"
                data-testid="api-switch-v22"
                appFocusHandoff="#api-explorer-search"
                (click)="switchToV22()"
                class="min-h-9 px-4 py-2 rounded-xl text-xs font-bold bg-primary text-primary-content border border-primary hover:brightness-110 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
              >
                Switch to Angular v22
              </button>
            }
            <button
              type="button"
              appFocusHandoff="#api-explorer-search"
              (click)="resetFilters()"
              class="min-h-9 px-4 py-2 rounded-xl text-xs font-bold bg-primary/15 text-primary border border-border-control-primary hover:bg-primary/25 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
            >
              Reset filters
            </button>
          </div>
        </section>
      }
    </div>
  `,
})
export class ApiExplorerComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly seo = inject(SeoService);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly versionService = inject(DocsVersionService);
  protected readonly AngularVersion = AngularVersion;
  private urlSyncTimer: ReturnType<typeof setTimeout> | null = null;

  readonly query = signal('');
  readonly selectedPackages = signal<readonly string[]>([]);
  readonly selectedSymbolKinds = signal<readonly ApiSymbolKind[]>([]);
  readonly selectedStatuses = signal<readonly ApiStabilityStatus[]>(DEFAULT_API_STATUSES);
  readonly fnOnly = signal(false);
  readonly ssrOnly = signal(false);
  readonly sortBy = signal<ApiSortOption>('package');
  private readonly hasUserInteracted = signal(false);

  protected readonly isExperimentalOnlySelected = computed(() => {
    const statuses = this.selectedStatuses();
    return statuses.length === 1 && statuses[0] === 'experimental';
  });

  readonly packageOptions = computed(() =>
    buildPackageOptionsForVersion(this.versionService.version()),
  );

  private readonly validPackageIds = computed(
    () => new Set(this.packageOptions().map((p) => p.id)),
  );

  readonly symbolKindOptions = computed(() =>
    buildSymbolKindOptionsForVersion(this.versionService.version()),
  );

  private readonly validSymbolKinds = computed(
    () => new Set<ApiSymbolKind>(this.symbolKindOptions().map((kind) => kind.id)),
  );

  readonly allEntries = computed(() => buildApiCatalogForVersion(this.versionService.version()));

  readonly statusOptions = computed<readonly ApiStatusOption[]>(() =>
    buildStatusOptionsForVersion(this.versionService.version(), this.allEntries()),
  );

  readonly visibleStatusOptions = computed<readonly ApiStatusOption[]>(() => {
    const selected = this.selectedStatuses();
    const isDefault = isDefaultStatusSelection(selected);
    const selectedSet = new Set(selected);
    return this.statusOptions().filter(
      (option) => option.count > 0 || (!isDefault && selectedSet.has(option.id)),
    );
  });

  readonly showStatusFilterRow = computed(
    () =>
      this.visibleStatusOptions().length > 1 || !isDefaultStatusSelection(this.selectedStatuses()),
  );

  private readonly sortedEntries = computed<readonly ApiCatalogEntry[]>(() =>
    sortApiEntries(this.allEntries(), this.sortBy()),
  );

  readonly totalCount = computed(() => this.allEntries().length);

  readonly activeVersionLabel = computed(() =>
    this.versionService.version() === AngularVersion.v21 ? 'v21' : 'v22',
  );

  readonly cardQueryParams = this.versionService.versionQueryParams;

  readonly hasActiveFilters = computed(
    () =>
      this.query().trim().length > 0 ||
      this.selectedPackages().length > 0 ||
      this.selectedSymbolKinds().length > 0 ||
      !isDefaultStatusSelection(this.selectedStatuses()) ||
      this.fnOnly() ||
      this.ssrOnly() ||
      this.sortBy() !== 'package',
  );

  readonly filteredEntries = computed<readonly ApiCatalogEntry[]>(() => {
    const entries = this.sortedEntries();
    const rawQuery = this.query().trim().toLowerCase();
    const tokens = rawQuery ? rawQuery.split(/\s+/).filter(Boolean) : [];
    const selectedPkgs = this.selectedPackages();
    const pkgSet = selectedPkgs.length > 0 ? new Set(selectedPkgs) : null;
    const selectedKinds = this.selectedSymbolKinds();
    const kindSet = selectedKinds.length > 0 ? new Set(selectedKinds) : null;
    const statusSet = new Set(this.selectedStatuses());
    const requireFn = this.fnOnly();
    const requireSsr = this.ssrOnly();

    return entries.filter((entry) => {
      if (!statusSet.has(entry.status)) {
        return false;
      }
      if (pkgSet && !pkgSet.has(entry.packageId)) {
        return false;
      }
      if (kindSet && !kindSet.has(entry.symbolKind)) {
        return false;
      }
      if (requireFn && !entry.hasFn) {
        return false;
      }
      if (requireSsr && entry.ssrSupport !== 'ssr-safe') {
        return false;
      }
      if (tokens.length > 0 && !tokens.every((token) => entry.searchHaystack.includes(token))) {
        return false;
      }
      return true;
    });
  });

  constructor() {
    this.seo.updateMetadata({
      title: 'API Explorer',
      description:
        'Browse and filter all documented Angular Helpers APIs by keyword, package, functional inject() support, and experimental status.',
      keywords: 'Angular, API Explorer, Signals, Browser Web APIs, Security, Storage, Worker HTTP',
      url: '/docs/api',
    });

    let isInitialSnapshot = true;
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((paramMap) => {
      isInitialSnapshot = false;
      this.applyQueryParams(paramMap);
    });
    if (isInitialSnapshot) {
      this.applyQueryParams(this.route.snapshot.queryParamMap);
    }

    this.destroyRef.onDestroy(() => this.clearPendingUrlSync());

    effect((onCleanup) => {
      const count = this.filteredEntries().length;
      const total = this.totalCount();
      const interacted = untracked(() => this.hasUserInteracted());
      if (!interacted || !isPlatformBrowser(this.platformId)) {
        return;
      }
      const noun = count === 1 ? 'API' : 'APIs';
      const timer = setTimeout(() => {
        this.liveAnnouncer.announce(`Showing ${count} of ${total} ${noun}`);
      }, LIVE_ANNOUNCE_DEBOUNCE_MS);
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected isPackageSelected(packageId: string): boolean {
    return this.selectedPackages().includes(packageId);
  }

  protected isSymbolKindSelected(kind: ApiSymbolKind): boolean {
    return this.selectedSymbolKinds().includes(kind);
  }

  protected getSymbolKindLabel(kind: ApiSymbolKind): string {
    return API_SYMBOL_KIND_LABELS[kind];
  }

  protected getSymbolKindBadgeClass(kind: ApiSymbolKind): string {
    return SYMBOL_KIND_BADGE_CLASSES[kind];
  }

  protected isStatusSelected(status: ApiStabilityStatus): boolean {
    return this.selectedStatuses().includes(status);
  }

  protected isLastActiveStatus(status: ApiStabilityStatus): boolean {
    const selected = this.selectedStatuses();
    return selected.length === 1 && selected[0] === status;
  }

  protected getStatusChipTitle(option: ApiStatusOption): string {
    if (this.isLastActiveStatus(option.id)) {
      return `${option.label} is the only active status filter (at least one status must stay selected)`;
    }
    return option.title;
  }

  protected toggleStatus(status: ApiStabilityStatus): void {
    if (this.isLastActiveStatus(status)) {
      return;
    }
    this.hasUserInteracted.set(true);
    const current = new Set(this.selectedStatuses());
    if (current.has(status)) {
      current.delete(status);
    } else {
      current.add(status);
    }
    const next = ALL_API_STATUSES.filter((item) => current.has(item));
    if (next.length === 0) {
      return;
    }
    this.selectedStatuses.set(next);
    this.syncFiltersToUrl();
  }

  protected getCardTitle(entry: ApiCatalogEntry): string {
    if (this.fnOnly() && entry.fnName) {
      return entry.fnName;
    }
    return entry.label;
  }

  protected onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement | null)?.value ?? '';
    this.hasUserInteracted.set(true);
    this.query.set(value);
    this.scheduleUrlSync();
  }

  protected onSearchEscape(event: Event): void {
    if (this.query().length > 0) {
      event.stopPropagation();
      this.clearSearch();
    }
  }

  protected clearSearch(): void {
    this.hasUserInteracted.set(true);
    this.query.set('');
    this.syncFiltersToUrl();
  }

  protected toggleFn(): void {
    this.hasUserInteracted.set(true);
    this.fnOnly.update((val) => !val);
    this.syncFiltersToUrl();
  }

  protected toggleSsr(): void {
    this.hasUserInteracted.set(true);
    this.ssrOnly.update((val) => !val);
    this.syncFiltersToUrl();
  }

  protected onSortChange(event: Event): void {
    const value = (event.target as HTMLSelectElement | null)?.value;
    this.hasUserInteracted.set(true);
    this.sortBy.set(parseSortOption(value));
    this.syncFiltersToUrl();
  }

  protected selectAllPackages(): void {
    if (this.selectedPackages().length === 0) {
      return;
    }
    this.hasUserInteracted.set(true);
    this.selectedPackages.set([]);
    this.syncFiltersToUrl();
  }

  protected togglePackage(packageId: string): void {
    this.hasUserInteracted.set(true);
    const current = this.selectedPackages();
    const next = current.includes(packageId)
      ? current.filter((id) => id !== packageId)
      : [...current, packageId];
    this.selectedPackages.set(next);
    this.syncFiltersToUrl();
  }

  protected selectAllSymbolKinds(): void {
    if (this.selectedSymbolKinds().length === 0) {
      return;
    }
    this.hasUserInteracted.set(true);
    this.selectedSymbolKinds.set([]);
    this.syncFiltersToUrl();
  }

  protected toggleSymbolKind(kind: ApiSymbolKind): void {
    this.hasUserInteracted.set(true);
    const current = this.selectedSymbolKinds();
    const next = current.includes(kind)
      ? current.filter((item) => item !== kind)
      : [...current, kind];
    this.selectedSymbolKinds.set(next);
    this.syncFiltersToUrl();
  }

  protected switchToV22(): void {
    this.hasUserInteracted.set(true);
    this.versionService.setVersion(AngularVersion.v22);
  }

  protected resetFilters(): void {
    this.hasUserInteracted.set(true);
    this.query.set('');
    this.selectedPackages.set([]);
    this.selectedSymbolKinds.set([]);
    this.selectedStatuses.set(DEFAULT_API_STATUSES);
    this.fnOnly.set(false);
    this.ssrOnly.set(false);
    this.sortBy.set('package');
    this.syncFiltersToUrl();
  }

  private applyQueryParams(paramMap: ParamMap): void {
    this.clearPendingUrlSync();
    const validIds = this.validPackageIds();
    const validKinds = this.validSymbolKinds();

    const q = paramMap.get('q') ?? '';
    const rawPkgParams = paramMap.getAll('pkg');
    const rawPkgs = rawPkgParams
      .flatMap((entry) => entry.split(','))
      .map((entry) => entry.trim())
      .filter((entry) => validIds.has(entry));
    const uniquePkgs = Array.from(new Set(rawPkgs));
    const rawTypeParams = paramMap.getAll('type');
    const rawTypes = rawTypeParams
      .flatMap((entry) => entry.split(','))
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry): entry is ApiSymbolKind => validKinds.has(entry as ApiSymbolKind));
    const uniqueTypes = Array.from(new Set(rawTypes));
    const fn = paramMap.get('fn') === '1' || paramMap.get('fn') === 'true';
    const rawExpParams = paramMap.getAll('exp');
    const legacyExp = paramMap.get('exp') === '1' || paramMap.get('exp') === 'true';
    const rawStatusParams = paramMap.getAll('status');
    const statuses = parseStatusParam(rawStatusParams, legacyExp);
    const ssr = paramMap.get('ssr') === '1' || paramMap.get('ssr') === 'true';
    const rawSortParams = paramMap.getAll('sort');
    const sort = parseSortOption(paramMap.get('sort'));

    if (this.query() !== q) {
      this.query.set(q);
    }
    if (!this.sameStringList(this.selectedPackages(), uniquePkgs)) {
      this.selectedPackages.set(uniquePkgs);
    }
    if (!this.sameStringList(this.selectedSymbolKinds(), uniqueTypes)) {
      this.selectedSymbolKinds.set(uniqueTypes);
    }
    if (!this.sameStringList(this.selectedStatuses(), statuses)) {
      this.selectedStatuses.set(statuses);
    }
    if (this.fnOnly() !== fn) {
      this.fnOnly.set(fn);
    }
    if (this.ssrOnly() !== ssr) {
      this.ssrOnly.set(ssr);
    }
    if (this.sortBy() !== sort) {
      this.sortBy.set(sort);
    }

    const canonicalPkg = uniquePkgs.length > 0 ? uniquePkgs.join(',') : null;
    const canonicalType = uniqueTypes.length > 0 ? uniqueTypes.join(',') : null;
    const canonicalStatus =
      statuses.length > 0 && !isDefaultStatusSelection(statuses) ? statuses.join(',') : null;
    const canonicalSort = sort !== 'package' ? sort : null;

    const needsUrlCanonicalization =
      !this.matchesCanonicalParam(rawPkgParams, canonicalPkg) ||
      !this.matchesCanonicalParam(rawTypeParams, canonicalType) ||
      !this.matchesCanonicalParam(rawStatusParams, canonicalStatus) ||
      !this.matchesCanonicalParam(rawExpParams, null) ||
      !this.matchesCanonicalParam(rawSortParams, canonicalSort);

    if (needsUrlCanonicalization) {
      if (this.router.currentNavigation?.()) {
        this.scheduleUrlSync(0);
      } else {
        this.syncFiltersToUrl();
      }
    }
  }

  private clearPendingUrlSync(): void {
    if (this.urlSyncTimer !== null) {
      clearTimeout(this.urlSyncTimer);
      this.urlSyncTimer = null;
    }
  }

  private scheduleUrlSync(delayMs = SEARCH_URL_SYNC_DEBOUNCE_MS): void {
    this.clearPendingUrlSync();
    this.urlSyncTimer = setTimeout(() => {
      this.urlSyncTimer = null;
      this.syncFiltersToUrl();
    }, delayMs);
  }

  private syncFiltersToUrl(): void {
    this.clearPendingUrlSync();
    const trimmedQuery = this.query().trim();
    const pkgs = this.selectedPackages();
    const types = this.selectedSymbolKinds();
    const statuses = this.selectedStatuses();
    const statusParam =
      statuses.length > 0 && !isDefaultStatusSelection(statuses) ? statuses.join(',') : null;
    const sort = this.sortBy();

    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        q: trimmedQuery.length > 0 ? trimmedQuery : null,
        pkg: pkgs.length > 0 ? pkgs.join(',') : null,
        type: types.length > 0 ? types.join(',') : null,
        status: statusParam,
        fn: this.fnOnly() ? '1' : null,
        exp: null,
        ssr: this.ssrOnly() ? '1' : null,
        sort: sort !== 'package' ? sort : null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private matchesCanonicalParam(
    rawValues: readonly string[],
    canonicalValue: string | null,
  ): boolean {
    if (canonicalValue === null) {
      return rawValues.length === 0;
    }
    return rawValues.length === 1 && rawValues[0] === canonicalValue;
  }

  private sameStringList(a: readonly string[], b: readonly string[]): boolean {
    if (a.length !== b.length) return false;
    return a.every((val, idx) => val === b[idx]);
  }
}
