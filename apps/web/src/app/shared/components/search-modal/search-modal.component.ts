import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  PLATFORM_ID,
  inject,
  ElementRef,
  signal,
  viewChild,
  effect,
  linkedSignal,
  computed,
} from '@angular/core';
import { type NavigationExtras, Router, RouterLink } from '@angular/router';
import { isPlatformBrowser, NgOptimizedImage } from '@angular/common';
import {
  SearchService,
  type SearchFilterCategory,
  type SearchResult,
  type SearchResultKind,
} from '../../../core/services/search.service';
import {
  splitHighlightSegments,
  SUGGESTED_SEARCH_QUERIES,
  type HighlightSegment,
} from '../../../core/search/search-utils';
import { PACKAGES, type PackageInfo } from '../../../core/config/packages.data';
import { injectKeyStroke } from '@angular-helpers/browser-web-apis';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { getNavLibrariesForVersion } from '../../../docs/config/docs-nav.data';
import { DocsHistoryService } from '../../../docs/services/docs-history.service';
import { DocsVersionService } from '../../../docs/services/docs-version.service';
import { DialogFocusTrapDirective } from '../../directives/dialog-focus-trap.directive';

interface CategoryFilterChip {
  id: SearchFilterCategory;
  label: string;
}

const CATEGORY_FILTER_CHIPS: readonly CategoryFilterChip[] = [
  { id: 'all', label: 'All' },
  { id: 'functions', label: 'Functions' },
  { id: 'services', label: 'Services' },
  { id: 'methods', label: 'Methods' },
  { id: 'guides', label: 'Guides & Blog' },
  { id: 'demos', label: 'Demos' },
];

interface PackageFilterChip {
  id: string;
  label: string;
}

type FilterStripKey = 'category' | 'package';

const KNOWN_PACKAGE_IDS = new Set(PACKAGES.map((pkg) => pkg.name));

@Component({
  selector: 'app-search-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, NgOptimizedImage, DialogFocusTrapDirective],
  template: `
    @if (search.isOpen()) {
      @let results = filteredResults();
      @let hasQuery = search.query().trim().length > 0;
      <div
        lang="en"
        class="fixed inset-0 z-[200] flex items-start justify-center overflow-y-auto px-4 py-4 sm:py-[8vh]"
        (click)="onBackdropClick($event)"
        (keydown.escape)="close()"
        tabindex="-1"
        role="dialog"
        aria-modal="true"
        aria-labelledby="search-modal-title"
      >
        <!-- Backdrop (design-token-allow: modal-scrim) -->
        <div
          class="fixed inset-0 bg-black/60 backdrop-blur-md animate-in fade-in duration-300 pointer-events-none"
        ></div>

        <!-- Modal Container -->
        <div
          #modalContainer
          [appDialogFocusTrap]="search.isOpen()"
          data-testid="search-modal-card"
          class="search-modal-card surface-elevated relative w-full max-w-[648px] rounded-2xl overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col"
        >
          <h2 id="search-modal-title" class="sr-only">Search Ecosystem</h2>

          <!-- Search Input Header -->
          <div
            data-testid="search-modal-header"
            class="shrink-0 p-3.5 pb-3 border-b border-base-content/10 bg-base-100 space-y-3"
          >
            <div class="flex items-center gap-3">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
                class="text-primary shrink-0 ml-1"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <div
                class="search-input-container flex-1 flex items-center bg-base-200/80 border border-primary/70 rounded-lg px-3.5 py-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary transition-colors"
              >
                <input
                  #searchInput
                  type="text"
                  class="w-full bg-transparent border-none p-0 text-[15px] text-base-content font-medium placeholder:text-text-muted focus:outline-none"
                  placeholder="Search functions, services, methods, demos..."
                  [value]="search.query()"
                  (input)="onQueryInput($event)"
                  (keydown.esc)="close()"
                  (keydown.enter)="selectActiveResult()"
                  (keydown.arrowDown)="$event.preventDefault(); navigateResults(1)"
                  (keydown.arrowUp)="$event.preventDefault(); navigateResults(-1)"
                  aria-label="Search documentation, blog, and demos"
                  role="combobox"
                  [attr.aria-expanded]="results.length > 0 ? 'true' : 'false'"
                  aria-autocomplete="list"
                  [attr.aria-controls]="results.length > 0 ? 'search-results-list' : null"
                  [attr.aria-activedescendant]="
                    results.length > 0 ? 'result-' + activeIndex() : null
                  "
                />
                @if (search.query().length > 0) {
                  <button
                    type="button"
                    aria-label="Clear search query"
                    class="ml-2 p-1 rounded-md text-base-content/65 hover:text-base-content hover:bg-base-content/10 transition-colors cursor-pointer bg-transparent border-none"
                    (click)="clearQuery()"
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M18 6 6 18" />
                      <path d="m6 6 12 12" />
                    </svg>
                  </button>
                }
              </div>
              <kbd
                class="px-2 py-1 text-[11px] font-semibold tracking-wider text-base-content/75 bg-base-200 border border-base-content/15 rounded-md shrink-0"
              >
                ESC
              </kbd>
            </div>

            <!-- Category & Package Filter Chips -->
            @if (hasQuery) {
              <div class="space-y-2 pl-1">
                <div class="flex items-center gap-1.5">
                  @if (categoryHasOverflow()) {
                    <button
                      type="button"
                      data-testid="search-category-scroll-left"
                      aria-label="Scroll category filters left"
                      [attr.aria-disabled]="categoryCanScrollLeft() ? null : 'true'"
                      (click)="scrollFilterStrip('category', 'left')"
                      class="shrink-0 h-[26px] w-[26px] flex items-center justify-center rounded-full border border-base-content/20 bg-base-200/80 text-base-content/80 transition-colors not-aria-disabled:hover:bg-base-content/10 not-aria-disabled:hover:text-base-content not-aria-disabled:hover:border-base-content/35 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 aria-disabled:opacity-35 aria-disabled:bg-base-200/40 aria-disabled:border-base-content/10 aria-disabled:cursor-not-allowed cursor-pointer"
                    >
                      <svg
                        aria-hidden="true"
                        xmlns="http://www.w3.org/2000/svg"
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <path d="m15 18-6-6 6-6" />
                      </svg>
                    </button>
                  }
                  <div class="relative flex-1 min-w-0">
                    <div
                      #categoryFilters
                      class="flex items-center gap-1.5 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar scroll-smooth py-1 -my-1"
                      role="group"
                      aria-label="Filter search results by category"
                      data-testid="search-category-filters"
                      (scroll)="onFilterStripScroll('category')"
                    >
                      @for (chip of filterChips; track chip.id) {
                        <button
                          type="button"
                          class="shrink-0 whitespace-nowrap min-h-6 px-2.5 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer border scroll-mx-2 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                          [class.bg-primary/20]="selectedCategory() === chip.id"
                          [class.text-primary]="selectedCategory() === chip.id"
                          [class.border-primary/50]="selectedCategory() === chip.id"
                          [class.bg-base-200/80]="selectedCategory() !== chip.id"
                          [class.text-base-content/75]="selectedCategory() !== chip.id"
                          [class.border-base-content/15]="selectedCategory() !== chip.id"
                          [class.hover:text-base-content]="selectedCategory() !== chip.id"
                          [class.hover:border-base-content/30]="selectedCategory() !== chip.id"
                          [attr.aria-pressed]="selectedCategory() === chip.id ? 'true' : 'false'"
                          (focus)="onFilterChipFocus($event, 'category')"
                          (click)="onCategoryChipClick(chip.id, $event)"
                        >
                          {{ chip.label }}
                        </button>
                      }
                    </div>
                    @if (categoryCanScrollLeft()) {
                      <div
                        aria-hidden="true"
                        data-testid="search-category-fade-left"
                        class="pointer-events-none absolute inset-y-0 left-0 w-7 bg-gradient-to-r from-base-100 via-base-100/80 to-transparent"
                      ></div>
                    }
                    @if (categoryCanScrollRight()) {
                      <div
                        aria-hidden="true"
                        data-testid="search-category-fade-right"
                        class="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-base-100 via-base-100/80 to-transparent"
                      ></div>
                    }
                  </div>
                  @if (categoryHasOverflow()) {
                    <button
                      type="button"
                      data-testid="search-category-scroll-right"
                      aria-label="Scroll category filters right"
                      [attr.aria-disabled]="categoryCanScrollRight() ? null : 'true'"
                      (click)="scrollFilterStrip('category', 'right')"
                      class="shrink-0 h-[26px] w-[26px] flex items-center justify-center rounded-full border border-base-content/20 bg-base-200/80 text-base-content/80 transition-colors not-aria-disabled:hover:bg-base-content/10 not-aria-disabled:hover:text-base-content not-aria-disabled:hover:border-base-content/35 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 aria-disabled:opacity-35 aria-disabled:bg-base-200/40 aria-disabled:border-base-content/10 aria-disabled:cursor-not-allowed cursor-pointer"
                    >
                      <svg
                        aria-hidden="true"
                        xmlns="http://www.w3.org/2000/svg"
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <path d="m9 18 6-6-6-6" />
                      </svg>
                    </button>
                  }
                </div>

                <div class="flex items-center gap-1.5">
                  @if (packageHasOverflow()) {
                    <button
                      type="button"
                      data-testid="search-package-scroll-left"
                      aria-label="Scroll package filters left"
                      [attr.aria-disabled]="packageCanScrollLeft() ? null : 'true'"
                      (click)="scrollFilterStrip('package', 'left')"
                      class="shrink-0 h-[26px] w-[26px] flex items-center justify-center rounded-full border border-base-content/20 bg-base-200/80 text-base-content/80 transition-colors not-aria-disabled:hover:bg-base-content/10 not-aria-disabled:hover:text-base-content not-aria-disabled:hover:border-base-content/35 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 aria-disabled:opacity-35 aria-disabled:bg-base-200/40 aria-disabled:border-base-content/10 aria-disabled:cursor-not-allowed cursor-pointer"
                    >
                      <svg
                        aria-hidden="true"
                        xmlns="http://www.w3.org/2000/svg"
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <path d="m15 18-6-6 6-6" />
                      </svg>
                    </button>
                  }
                  <div class="relative flex-1 min-w-0">
                    <div
                      #packageFilters
                      class="flex items-center gap-1.5 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar scroll-smooth py-1 -my-1"
                      role="group"
                      aria-label="Filter search results by package"
                      data-testid="search-package-filters"
                      (scroll)="onFilterStripScroll('package')"
                    >
                      @for (pkgChip of packageFilterChips(); track pkgChip.id) {
                        <button
                          type="button"
                          [attr.data-testid]="'search-pkg-' + pkgChip.id"
                          class="shrink-0 whitespace-nowrap min-h-6 px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer border scroll-mx-2 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                          [class.bg-info/15]="selectedPackage() === pkgChip.id"
                          [class.text-info]="selectedPackage() === pkgChip.id"
                          [class.border-info/50]="selectedPackage() === pkgChip.id"
                          [class.bg-base-200/60]="selectedPackage() !== pkgChip.id"
                          [class.text-base-content/70]="selectedPackage() !== pkgChip.id"
                          [class.border-base-content/15]="selectedPackage() !== pkgChip.id"
                          [class.hover:text-base-content]="selectedPackage() !== pkgChip.id"
                          [class.hover:border-base-content/30]="selectedPackage() !== pkgChip.id"
                          [attr.aria-pressed]="selectedPackage() === pkgChip.id ? 'true' : 'false'"
                          (focus)="onFilterChipFocus($event, 'package')"
                          (click)="onPackageChipClick(pkgChip.id, $event)"
                        >
                          {{ pkgChip.label }}
                        </button>
                      }
                    </div>
                    @if (packageCanScrollLeft()) {
                      <div
                        aria-hidden="true"
                        data-testid="search-package-fade-left"
                        class="pointer-events-none absolute inset-y-0 left-0 w-7 bg-gradient-to-r from-base-100 via-base-100/80 to-transparent"
                      ></div>
                    }
                    @if (packageCanScrollRight()) {
                      <div
                        aria-hidden="true"
                        data-testid="search-package-fade-right"
                        class="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-base-100 via-base-100/80 to-transparent"
                      ></div>
                    }
                  </div>
                  @if (packageHasOverflow()) {
                    <button
                      type="button"
                      data-testid="search-package-scroll-right"
                      aria-label="Scroll package filters right"
                      [attr.aria-disabled]="packageCanScrollRight() ? null : 'true'"
                      (click)="scrollFilterStrip('package', 'right')"
                      class="shrink-0 h-[26px] w-[26px] flex items-center justify-center rounded-full border border-base-content/20 bg-base-200/80 text-base-content/80 transition-colors not-aria-disabled:hover:bg-base-content/10 not-aria-disabled:hover:text-base-content not-aria-disabled:hover:border-base-content/35 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 aria-disabled:opacity-35 aria-disabled:bg-base-200/40 aria-disabled:border-base-content/10 aria-disabled:cursor-not-allowed cursor-pointer"
                    >
                      <svg
                        aria-hidden="true"
                        xmlns="http://www.w3.org/2000/svg"
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <path d="m9 18 6-6-6-6" />
                      </svg>
                    </button>
                  }
                </div>
              </div>
            }
          </div>

          @if (search.searching() || isPendingQuery()) {
            <div class="search-progress-bar shrink-0"></div>
          }

          <!-- Results List -->
          <div
            data-testid="search-results-container"
            class="flex-1 min-h-0 overflow-y-auto no-scrollbar p-3.5 pt-3"
          >
            @if (results.length > 0) {
              <div class="px-1.5 pb-2 flex items-center justify-between">
                <span
                  class="text-[11px] font-semibold tracking-[0.08em] uppercase text-base-content/70"
                >
                  Found {{ results.length }} {{ results.length === 1 ? 'result' : 'results' }}
                </span>
              </div>
              <div
                id="search-results-list"
                role="listbox"
                aria-label="Search results"
                class="space-y-1.5"
              >
                @for (res of results; track res.id ?? res.url + ':' + res.title; let i = $index) {
                  <a
                    [routerLink]="res.url"
                    [queryParams]="getResultQueryParams(res)"
                    [fragment]="res.fragment"
                    class="group flex items-start justify-between gap-3 p-3 rounded-xl border transition-colors no-underline"
                    (click)="close()"
                    [class.bg-primary/10]="i === activeIndex()"
                    [class.border-primary/40]="i === activeIndex()"
                    [class.border-transparent]="i !== activeIndex()"
                    [class.hover:bg-base-content/5]="i !== activeIndex()"
                    [class.hover:border-base-content/15]="i !== activeIndex()"
                    role="option"
                    [id]="'result-' + i"
                    [attr.aria-selected]="i === activeIndex() ? 'true' : 'false'"
                  >
                    <div class="space-y-1 min-w-0 flex-1">
                      <div class="flex items-center gap-2 flex-wrap">
                        <span
                          class="text-sm font-semibold text-base-content group-hover:text-primary transition-colors truncate"
                          [class.font-mono]="isCodeKind(res.kind)"
                        >
                          @for (
                            seg of getHighlightSegments(res.title, search.query());
                            track $index
                          ) {
                            @if (seg.highlighted) {
                              <mark
                                class="bg-transparent text-primary font-semibold p-0"
                                [textContent]="seg.text"
                              ></mark>
                            } @else {
                              <span [textContent]="seg.text"></span>
                            }
                          }
                        </span>
                        <span
                          class="px-1.5 py-0.5 text-[10px] font-semibold tracking-wider uppercase rounded border shrink-0"
                          [class]="getKindBadgeClass(res)"
                        >
                          {{ getKindLabel(res) }}
                        </span>
                        @if (res.subtitle) {
                          <span class="text-xs text-base-content/65 truncate">{{
                            res.subtitle
                          }}</span>
                        }
                      </div>
                      <p class="text-[13px] text-base-content/75 leading-snug m-0 line-clamp-2">
                        @for (
                          seg of getHighlightSegments(
                            res.snippet ?? res.description,
                            search.query()
                          );
                          track $index
                        ) {
                          @if (seg.highlighted) {
                            <mark
                              class="bg-transparent text-primary font-medium p-0"
                              [textContent]="seg.text"
                            ></mark>
                          } @else {
                            <span [textContent]="seg.text"></span>
                          }
                        }
                      </p>
                    </div>
                    <span
                      class="text-sm shrink-0 mt-1 transition-colors"
                      [class.text-primary]="i === activeIndex()"
                      [class.text-text-muted]="i !== activeIndex()"
                      [class.group-hover:text-base-content/80]="i !== activeIndex()"
                      aria-hidden="true"
                      >→</span
                    >
                  </a>
                }
              </div>
            } @else if (hasQuery && isPendingQuery()) {
              <div class="py-2 px-1.5 space-y-2" aria-busy="true" data-search-loading>
                <div class="pb-1 flex items-center justify-between">
                  <span
                    class="text-[11px] font-semibold tracking-[0.08em] uppercase text-base-content/70"
                  >
                    Searching…
                  </span>
                </div>
                <div class="space-y-1.5" aria-hidden="true">
                  @for (row of [1, 2, 3]; track row) {
                    <div class="p-3 rounded-xl border border-base-content/10 space-y-2">
                      <div class="flex items-center gap-2">
                        <div class="h-4 w-36 rounded bg-base-content/10 animate-pulse"></div>
                        <div class="h-4 w-14 rounded bg-base-content/10 animate-pulse"></div>
                      </div>
                      <div class="h-3 w-4/5 rounded bg-base-content/10 animate-pulse"></div>
                    </div>
                  }
                </div>
              </div>
            } @else if (hasQuery) {
              <div class="py-6 px-2 space-y-6">
                <div class="text-center space-y-2">
                  <p class="text-sm font-semibold text-base-content m-0">
                    No results for "{{ search.query() }}"
                  </p>
                  @if (
                    (selectedCategory() !== 'all' || selectedPackage() !== 'all') &&
                    search.results().length > 0
                  ) {
                    <p class="text-xs text-base-content/70 m-0">
                      {{ search.results().length }}
                      {{ search.results().length === 1 ? 'result exists' : 'results exist' }} with
                      other filters.
                    </p>
                    <button
                      type="button"
                      class="mt-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary/15 text-primary border border-primary/40 hover:bg-primary/25 transition-colors cursor-pointer"
                      (click)="resetModalFilters()"
                    >
                      Show all results
                    </button>
                  } @else {
                    <p class="text-xs text-base-content/70 m-0">
                      Try a popular API symbol or jump directly to a package overview.
                    </p>
                  }
                </div>

                <!-- Suggested Searches -->
                <div class="space-y-2">
                  <div
                    class="text-[11px] font-semibold uppercase tracking-[0.08em] text-base-content/70"
                  >
                    Suggested searches
                  </div>
                  <div class="flex flex-wrap gap-1.5">
                    @for (suggestion of suggestedQueries; track suggestion) {
                      <button
                        type="button"
                        class="px-2.5 py-1 rounded-full text-xs font-mono font-medium bg-base-100 text-base-content/85 border border-base-content/15 hover:border-primary/50 hover:text-primary transition-colors cursor-pointer"
                        (click)="applySuggestion(suggestion)"
                      >
                        {{ suggestion }}
                      </button>
                    }
                  </div>
                </div>

                <!-- Quick-Jump Package Links -->
                <div class="space-y-2">
                  <div
                    class="text-[11px] font-semibold uppercase tracking-[0.08em] text-base-content/70"
                  >
                    Browse packages
                  </div>
                  <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    @for (pkg of packages(); track pkg.name) {
                      <a
                        [routerLink]="pkg.docsLink"
                        [queryParams]="getQueryParamsForUrl(pkg.docsLink)"
                        class="flex items-center gap-2 px-3 py-2 rounded-xl bg-base-100/80 border border-base-content/10 hover:border-primary/40 hover:bg-primary/10 transition-colors no-underline group"
                        (click)="close()"
                      >
                        <span class="text-base leading-none shrink-0" aria-hidden="true">{{
                          pkg.icon
                        }}</span>
                        <span
                          class="text-xs font-semibold text-base-content group-hover:text-primary truncate"
                        >
                          {{ pkg.title ?? pkg.name }}
                        </span>
                      </a>
                    }
                  </div>
                </div>
              </div>
            } @else {
              @if (historyService.historyItems().length > 0) {
                <div
                  class="px-2 py-2 flex items-center justify-between border-b border-base-content/10 mb-2"
                >
                  <span
                    class="text-[11px] font-semibold uppercase tracking-[0.08em] text-base-content/70 flex items-center gap-1.5"
                  >
                    <span aria-hidden="true">🕒</span> Recent History
                  </span>
                  <button
                    type="button"
                    class="text-[11px] font-semibold text-base-content/70 hover:text-error transition-colors bg-transparent border-none cursor-pointer py-0.5 px-2 rounded hover:bg-base-content/10"
                    (click)="historyService.clearHistory()"
                  >
                    Clear history
                  </button>
                </div>
                <div class="space-y-1">
                  @for (item of historyService.historyItems(); track item.route) {
                    <a
                      [routerLink]="item.route"
                      [queryParams]="getQueryParamsForUrl(item.route)"
                      class="flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors no-underline hover:bg-primary/10 group border border-transparent hover:border-primary/25"
                      (click)="close()"
                    >
                      <div
                        class="p-2 bg-base-content/5 rounded-lg text-base-content/70 group-hover:text-primary group-hover:bg-primary/10 transition-colors shrink-0"
                        aria-hidden="true"
                      >
                        🕒
                      </div>
                      <div class="flex-1 min-w-0">
                        <span
                          class="text-sm font-semibold text-base-content group-hover:text-primary transition-colors truncate block"
                        >
                          {{ item.label }}
                        </span>
                        <span class="text-xs text-base-content/65 font-mono truncate block">
                          {{ item.route }}
                        </span>
                      </div>
                      <span
                        class="text-text-muted group-hover:text-primary transition-colors text-sm font-bold"
                        aria-hidden="true"
                        >→</span
                      >
                    </a>
                  }
                </div>
              } @else {
                <div class="py-10 text-center flex flex-col items-center gap-4">
                  <div
                    class="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center text-2xl text-primary border border-primary/20"
                    aria-hidden="true"
                  >
                    ⌨️
                  </div>
                  <p class="text-sm text-base-content/75 font-semibold tracking-wide m-0">
                    Type to search functions, services, methods, and guides
                  </p>
                  <div class="flex gap-4 mt-1">
                    <div class="flex flex-col items-center gap-1">
                      <span
                        class="text-[10px] font-semibold text-base-content/65 uppercase tracking-wider"
                        >Select</span
                      >
                      <kbd
                        class="px-2 py-1 rounded bg-base-content/5 border border-base-content/15 text-[10px] text-base-content/75"
                        >ENTER</kbd
                      >
                    </div>
                    <div class="flex flex-col items-center gap-1">
                      <span
                        class="text-[10px] font-semibold text-base-content/65 uppercase tracking-wider"
                        >Navigate</span
                      >
                      <kbd
                        class="px-2 py-1 rounded bg-base-content/5 border border-base-content/15 text-[10px] text-base-content/75"
                        >↑↓</kbd
                      >
                    </div>
                  </div>
                </div>
              }
            }
          </div>

          <!-- Footer -->
          <div
            data-testid="search-modal-footer"
            class="shrink-0 px-3.5 sm:px-4 py-2.5 border-t border-base-content/10 bg-base-100/80 flex justify-between items-center gap-2 sm:gap-3 text-[10px] sm:text-[11px]"
          >
            <div class="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0">
              <img ngSrc="icon.webp" alt="" width="16" height="16" class="opacity-60 shrink-0" />
              <span
                class="font-semibold text-base-content/70 uppercase tracking-[0.06em] whitespace-nowrap"
                >Angular Helpers</span
              >
            </div>
            <div
              class="text-base-content/65 font-medium tracking-wide hidden md:block whitespace-nowrap"
            >
              ↑↓ Navigate · ↵ Open
            </div>
            <div class="flex items-center gap-3 sm:gap-4 shrink-0">
              <a
                routerLink="/docs/api"
                [queryParams]="versionQueryParams()"
                data-testid="search-modal-api-explorer-link"
                class="font-semibold text-primary hover:underline no-underline uppercase tracking-[0.06em] whitespace-nowrap"
                (click)="close()"
                >API Explorer</a
              >
              <a
                routerLink="/docs"
                [queryParams]="versionQueryParams()"
                data-testid="search-modal-full-docs-link"
                class="font-semibold text-base-content/75 hover:text-primary hover:underline no-underline uppercase tracking-[0.06em] whitespace-nowrap"
                (click)="close()"
              >
                <span class="sm:hidden">Full Docs</span>
                <span class="hidden sm:inline">Full Documentation</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: contents;
      }
      .search-modal-card {
        max-height: calc(100vh - 2rem);
        max-height: calc(100dvh - 2rem);
      }
      @media (min-width: 640px) {
        .search-modal-card {
          max-height: 84vh;
          max-height: 84dvh;
        }
      }
      .search-progress-bar {
        height: 2px;
        width: 100%;
        background: linear-gradient(90deg, transparent, var(--color-primary), transparent);
        background-size: 200% 100%;
        animation: slide-glow 1.5s infinite linear;
      }
      @keyframes slide-glow {
        0% {
          background-position: 200% 0;
        }
        100% {
          background-position: -200% 0;
        }
      }
      @media (forced-colors: active) {
        .search-input-container:focus-within {
          outline: 2px solid Highlight;
          outline-offset: 2px;
        }
      }
    `,
  ],
})
export class SearchModalComponent {
  protected readonly search = inject(SearchService);
  protected readonly historyService = inject(DocsHistoryService);
  protected readonly filterChips = CATEGORY_FILTER_CHIPS;
  protected readonly suggestedQueries = SUGGESTED_SEARCH_QUERIES;

  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly document = inject(DOCUMENT);
  private readonly docsVersion = inject(DocsVersionService);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly router = inject(Router);

  protected readonly versionQueryParams = this.docsVersion.versionQueryParams;

  protected readonly packages = computed<readonly PackageInfo[]>(() => {
    const allowedIds = new Set(
      getNavLibrariesForVersion(this.docsVersion.version()).map((lib) => lib.id),
    );
    return PACKAGES.filter((pkg) => allowedIds.has(pkg.name));
  });

  protected readonly packageFilterChips = computed<readonly PackageFilterChip[]>(() => [
    { id: 'all', label: 'All Packages' },
    ...this.packages().map((pkg) => ({ id: pkg.name, label: pkg.title ?? pkg.name })),
  ]);

  private inputEl = viewChild<ElementRef<HTMLInputElement>>('searchInput');
  private readonly categoryFiltersRef = viewChild<ElementRef<HTMLDivElement>>('categoryFilters');
  private readonly packageFiltersRef = viewChild<ElementRef<HTMLDivElement>>('packageFilters');

  protected readonly categoryHasOverflow = signal(false);
  protected readonly categoryCanScrollLeft = signal(false);
  protected readonly categoryCanScrollRight = signal(false);

  protected readonly packageHasOverflow = signal(false);
  protected readonly packageCanScrollLeft = signal(false);
  protected readonly packageCanScrollRight = signal(false);

  readonly selectedCategory = linkedSignal({
    source: () => this.search.isOpen(),
    computation: (): SearchFilterCategory => 'all',
  });

  readonly selectedPackage = linkedSignal<readonly [boolean, readonly PackageFilterChip[]], string>(
    {
      source: () => [this.search.isOpen(), this.packageFilterChips()] as const,
      computation: ([isOpen, chips], previous) => {
        if (!isOpen || !previous || previous.source[0] !== isOpen) {
          return 'all';
        }
        return chips.some((chip) => chip.id === previous.value) ? previous.value : 'all';
      },
    },
  );

  readonly isPendingQuery = computed(() => {
    const normalizedQuery = this.search.query().toLowerCase().trim();
    if (!normalizedQuery) {
      return false;
    }
    return this.search.searching() || this.search.settledQuery() !== normalizedQuery;
  });

  readonly filteredResults = computed<SearchResult[]>(() => {
    const allResults = this.search.results();
    const category = this.selectedCategory();
    const pkg = this.selectedPackage();
    if (category === 'all' && pkg === 'all') {
      return allResults;
    }
    return allResults.filter((res) => {
      if (category !== 'all' && this.resolveCategory(res) !== category) {
        return false;
      }
      if (pkg !== 'all' && this.resolvePackageId(res) !== pkg) {
        return false;
      }
      return true;
    });
  });

  activeIndex = linkedSignal({
    source: () =>
      [
        this.search.query(),
        this.search.isOpen(),
        this.selectedCategory(),
        this.selectedPackage(),
      ] as const,
    computation: () => 0,
  });

  constructor() {
    const escapeKey = injectKeyStroke(
      'Escape',
      (event) => {
        event.preventDefault();
        this.close();
      },
      { immediate: false },
    );

    effect(() => {
      if (this.search.isOpen()) {
        escapeKey.resume();
      } else {
        escapeKey.pause();
      }
    });

    // Auto-focus input when modal opens; DialogFocusTrapDirective restores focus on close
    effect((onCleanup) => {
      if (this.search.isOpen()) {
        const timer = setTimeout(() => this.inputEl()?.nativeElement.focus(), 50);
        onCleanup(() => clearTimeout(timer));
      }
    });

    // Announce search result counts and empty states via role="status"
    effect(() => {
      if (!this.search.isOpen() || this.isPendingQuery()) {
        return;
      }
      const query = this.search.query().trim();
      if (!query) {
        return;
      }
      const results = this.filteredResults();
      if (results.length > 0) {
        const noun = results.length === 1 ? 'result' : 'results';
        this.liveAnnouncer.announce(`Found ${results.length} ${noun} for ${query}`);
      } else {
        this.liveAnnouncer.announce(`No results for "${query}"`);
      }
    });

    // Track horizontal overflow on both filter strips via ResizeObserver
    effect((onCleanup) => {
      const isOpen = this.search.isOpen();
      const hasQuery = this.search.query().trim().length > 0;
      this.packageFilterChips();
      const categoryContainer = this.categoryFiltersRef()?.nativeElement;
      const packageContainer = this.packageFiltersRef()?.nativeElement;

      if (!this.isBrowser || !isOpen || !hasQuery) {
        this.resetFilterStripScrollState('category');
        this.resetFilterStripScrollState('package');
        return;
      }

      this.updateFilterStripScrollState('category');
      this.updateFilterStripScrollState('package');

      let frameId: number | null = null;
      if (typeof requestAnimationFrame === 'function') {
        frameId = requestAnimationFrame(() => {
          this.updateFilterStripScrollState('category');
          this.updateFilterStripScrollState('package');
        });
      }

      let observer: ResizeObserver | null = null;
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(() => {
          this.updateFilterStripScrollState('category');
          this.updateFilterStripScrollState('package');
        });
        if (categoryContainer) {
          observer.observe(categoryContainer);
        }
        if (packageContainer) {
          observer.observe(packageContainer);
        }
      }

      onCleanup(() => {
        if (frameId !== null && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(frameId);
        }
        observer?.disconnect();
      });
    });
  }

  protected onQueryInput(event: Event): void {
    const value = (event.target as HTMLInputElement | null)?.value ?? '';
    this.search.query.set(value);
  }

  clearQuery(): void {
    this.search.query.set('');
    this.selectedCategory.set('all');
    this.selectedPackage.set('all');
    this.inputEl()?.nativeElement.focus();
  }

  selectCategory(category: SearchFilterCategory): void {
    this.selectedCategory.set(category);
  }

  selectPackage(packageId: string): void {
    this.selectedPackage.set(packageId);
  }

  protected onCategoryChipClick(category: SearchFilterCategory, event: Event): void {
    this.selectCategory(category);
    this.scrollChipIntoView(event.currentTarget as HTMLElement | null, 'category');
  }

  protected onPackageChipClick(packageId: string, event: Event): void {
    this.selectPackage(packageId);
    this.scrollChipIntoView(event.currentTarget as HTMLElement | null, 'package');
  }

  protected onFilterChipFocus(event: FocusEvent, strip: FilterStripKey): void {
    this.scrollChipIntoView(event.currentTarget as HTMLElement | null, strip);
  }

  protected onFilterStripScroll(strip: FilterStripKey): void {
    this.updateFilterStripScrollState(strip);
  }

  protected scrollFilterStrip(strip: FilterStripKey, direction: 'left' | 'right'): void {
    if (!this.isBrowser || !this.canScrollFilterStrip(strip, direction)) return;
    const container = this.getFilterStripElement(strip);
    if (!container) return;

    const step = Math.max(120, Math.round(container.clientWidth * 0.7));
    const delta = direction === 'right' ? step : -step;

    if (typeof container.scrollBy === 'function') {
      container.scrollBy({ left: delta, behavior: 'smooth' });
    } else {
      const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth);
      container.scrollLeft = Math.max(0, Math.min(maxScrollLeft, container.scrollLeft + delta));
    }

    this.scheduleFilterStripScrollStateUpdate(strip);
  }

  protected updateFilterStripScrollState(strip: FilterStripKey): void {
    if (!this.isBrowser) return;
    const container = this.getFilterStripElement(strip);
    if (!container) {
      this.resetFilterStripScrollState(strip);
      return;
    }

    const tolerance = 1;
    const wasOverflowing =
      strip === 'category' ? this.categoryHasOverflow() : this.packageHasOverflow();
    const overflowing = container.scrollWidth > container.clientWidth + tolerance;
    const canLeft = overflowing && container.scrollLeft > tolerance;
    const canRight =
      overflowing &&
      container.scrollLeft + container.clientWidth < container.scrollWidth - tolerance;

    if (wasOverflowing && !overflowing) {
      this.recoverFocusIfScrollButtonUnmounting(strip);
    }

    if (strip === 'category') {
      this.categoryHasOverflow.set(overflowing);
      this.categoryCanScrollLeft.set(canLeft);
      this.categoryCanScrollRight.set(canRight);
    } else {
      this.packageHasOverflow.set(overflowing);
      this.packageCanScrollLeft.set(canLeft);
      this.packageCanScrollRight.set(canRight);
    }
  }

  private canScrollFilterStrip(strip: FilterStripKey, direction: 'left' | 'right'): boolean {
    if (strip === 'category') {
      return direction === 'left' ? this.categoryCanScrollLeft() : this.categoryCanScrollRight();
    }
    return direction === 'left' ? this.packageCanScrollLeft() : this.packageCanScrollRight();
  }

  private recoverFocusIfScrollButtonUnmounting(strip: FilterStripKey): void {
    const activeTestId = this.document.activeElement?.getAttribute('data-testid');
    if (
      activeTestId === `search-${strip}-scroll-left` ||
      activeTestId === `search-${strip}-scroll-right`
    ) {
      this.inputEl()?.nativeElement.focus();
    }
  }

  private scrollChipIntoView(element: HTMLElement | null, strip: FilterStripKey): void {
    if (!this.isBrowser || !element) return;
    if (typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    this.scheduleFilterStripScrollStateUpdate(strip);
  }

  private scheduleFilterStripScrollStateUpdate(strip: FilterStripKey): void {
    this.updateFilterStripScrollState(strip);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => this.updateFilterStripScrollState(strip));
    }
  }

  private resetFilterStripScrollState(strip: FilterStripKey): void {
    if (strip === 'category') {
      this.categoryHasOverflow.set(false);
      this.categoryCanScrollLeft.set(false);
      this.categoryCanScrollRight.set(false);
    } else {
      this.packageHasOverflow.set(false);
      this.packageCanScrollLeft.set(false);
      this.packageCanScrollRight.set(false);
    }
  }

  private getFilterStripElement(strip: FilterStripKey): HTMLDivElement | null {
    return strip === 'category'
      ? (this.categoryFiltersRef()?.nativeElement ?? null)
      : (this.packageFiltersRef()?.nativeElement ?? null);
  }

  resetModalFilters(): void {
    this.selectedCategory.set('all');
    this.selectedPackage.set('all');
  }

  applySuggestion(suggestion: string): void {
    this.selectedCategory.set('all');
    this.selectedPackage.set('all');
    this.search.query.set(suggestion);
    this.inputEl()?.nativeElement.focus();
  }

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.close();
    }
  }

  close() {
    this.search.close();
  }

  navigateResults(delta: number) {
    const results = this.filteredResults();
    if (results.length === 0) return;

    let nextIndex = this.activeIndex() + delta;
    if (nextIndex < 0) nextIndex = results.length - 1;
    if (nextIndex >= results.length) nextIndex = 0;

    this.activeIndex.set(nextIndex);
  }

  selectActiveResult() {
    const results = this.filteredResults();
    const index = this.activeIndex();
    if (results.length > 0 && index >= 0 && index < results.length) {
      const selected = results[index];
      const queryParams = this.getResultQueryParams(selected);
      const extras: NavigationExtras = {
        ...(queryParams ? { queryParams } : {}),
        ...(selected.fragment ? { fragment: selected.fragment } : {}),
      };
      void this.router.navigate([selected.url], extras);
      this.close();
    }
  }

  protected getResultQueryParams(res: SearchResult): Record<string, string> | null {
    return this.getQueryParamsForUrl(res.url, res.queryParams);
  }

  protected getQueryParamsForUrl(
    url: string,
    extraParams?: Record<string, string>,
  ): Record<string, string> | null {
    const versionParams = this.isDocsUrl(url) ? this.versionQueryParams() : null;
    const merged: Record<string, string> = {
      ...versionParams,
      ...extraParams,
    };
    return Object.keys(merged).length > 0 ? merged : null;
  }

  private isDocsUrl(url: string): boolean {
    const path = (url ?? '').split(/[?#]/)[0];
    return path === '/docs' || path.startsWith('/docs/');
  }

  getHighlightSegments(text: string, query: string): HighlightSegment[] {
    return splitHighlightSegments(text, query);
  }

  isCodeKind(kind?: SearchResultKind): boolean {
    return kind === 'function' || kind === 'method' || kind === 'input' || kind === 'output';
  }

  getKindLabel(res: SearchResult): string {
    if (res.kind) {
      return res.kind.toUpperCase();
    }
    return res.type.toUpperCase();
  }

  getKindBadgeClass(res: SearchResult): string {
    switch (res.kind) {
      case 'function':
        return 'bg-info/10 text-info border-info/30';
      case 'service':
        return 'bg-primary/10 text-primary border-primary/30';
      case 'method':
      case 'input':
      case 'output':
        return 'bg-success/10 text-success border-success/30';
      case 'demo':
        return 'bg-warning/10 text-warning border-warning/30';
      case 'guide':
      case 'blog':
        return 'bg-secondary/10 text-badge-secondary-text border-secondary/30';
      default:
        return this.getTypeClass(res.type);
    }
  }

  getTypeClass(type: SearchResult['type']): string {
    switch (type) {
      case 'docs':
        return 'badge-primary';
      case 'blog':
        return 'badge-secondary';
      case 'demo':
        return 'badge-accent';
      default:
        return '';
    }
  }

  private resolvePackageId(res: SearchResult): string | null {
    if (res.packageId) {
      return res.packageId;
    }
    const path = (res.url ?? '').split(/[?#]/)[0];
    if (path.startsWith('/docs/')) {
      const seg = path.slice('/docs/'.length).split('/')[0];
      return KNOWN_PACKAGE_IDS.has(seg) ? seg : null;
    }
    if (path.startsWith('/demo/')) {
      const seg = path.slice('/demo/'.length).split('/')[0];
      if (seg === 'browser-apis') return 'browser-web-apis';
      return KNOWN_PACKAGE_IDS.has(seg) ? seg : null;
    }
    return null;
  }

  private resolveCategory(res: SearchResult): Exclude<SearchFilterCategory, 'all'> {
    if (res.category) {
      return res.category;
    }
    if (res.type === 'demo') {
      return 'demos';
    }
    if (res.type === 'blog') {
      return 'guides';
    }
    return 'services';
  }
}
