import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  inject,
  ElementRef,
  viewChild,
  effect,
  linkedSignal,
  computed,
} from '@angular/core';
import { type NavigationExtras, Router, RouterLink } from '@angular/router';
import { NgOptimizedImage, NgTemplateOutlet } from '@angular/common';
import { LocaleService } from '../../../core/services/locale.service';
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
import { FocusHandoffDirective } from '../../directives/focus-handoff.directive';
import { HorizontalScrollButtonDirective } from '../../directives/horizontal-scroll-button.directive';
import { HorizontalScrollStripDirective } from '../../directives/horizontal-scroll-strip.directive';
import { PackageIconComponent } from '../package-icon/package-icon.component';

interface CategoryFilterChip {
  id: SearchFilterCategory;
  label: string;
}

interface PackageFilterChip {
  id: string;
  label: string;
}

interface RenderedSearchResult {
  result: SearchResult;
  titleSegments: HighlightSegment[];
  snippetSegments: HighlightSegment[];
  queryParams: Record<string, string> | null;
  isCode: boolean;
  kindBadgeClass: string;
  kindLabel: string;
}

const KNOWN_PACKAGE_IDS = new Set(PACKAGES.map((pkg) => pkg.name));

@Component({
  selector: 'app-search-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    NgOptimizedImage,
    NgTemplateOutlet,
    DialogFocusTrapDirective,
    FocusHandoffDirective,
    HorizontalScrollStripDirective,
    HorizontalScrollButtonDirective,
    PackageIconComponent,
  ],
  template: `
    @if (search.isOpen()) {
      @let results = renderedResults();
      @let hasQuery = search.query().trim().length > 0;
      @let messages = locale.messages().searchModal;
      <div
        [attr.lang]="locale.locale()"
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
          <h2 id="search-modal-title" class="sr-only">{{ messages.dialogTitle }}</h2>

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
                  [placeholder]="messages.inputPlaceholder"
                  [value]="search.query()"
                  (input)="onQueryInput($event)"
                  (keydown.esc)="close()"
                  (keydown.enter)="selectActiveResult()"
                  (keydown.arrowDown)="$event.preventDefault(); navigateResults(1)"
                  (keydown.arrowUp)="$event.preventDefault(); navigateResults(-1)"
                  [attr.aria-label]="messages.inputAriaLabel"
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
                    [attr.aria-label]="messages.clearQueryAriaLabel"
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
                  @if (categoryScroll.hasOverflow()) {
                    <button
                      type="button"
                      data-testid="search-category-scroll-left"
                      [attr.aria-label]="messages.scrollCategoryLeftAriaLabel"
                      [appHorizontalScrollButton]="categoryScroll"
                      direction="left"
                      class="shrink-0 h-[26px] w-[26px] flex items-center justify-center rounded-full border border-border-control bg-base-200/80 text-base-content/80 transition-colors not-aria-disabled:hover:bg-base-content/10 not-aria-disabled:hover:text-base-content not-aria-disabled:hover:border-primary focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 aria-disabled:opacity-35 aria-disabled:bg-base-200/40 aria-disabled:border-base-content/10 aria-disabled:cursor-not-allowed cursor-pointer"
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
                      appHorizontalScroll
                      #categoryScroll="appHorizontalScroll"
                      (scrollStateChange)="
                        onFilterStripScrollStateChange('category', $event.hasOverflow)
                      "
                      class="flex items-center gap-1.5 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar scroll-smooth py-1 -my-1"
                      role="group"
                      [attr.aria-label]="messages.categoryFiltersAriaLabel"
                      data-testid="search-category-filters"
                    >
                      @for (chip of filterChips(); track chip.id) {
                        <button
                          type="button"
                          class="shrink-0 whitespace-nowrap min-h-6 px-2.5 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer border scroll-mx-2 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
                          [class.bg-primary/20]="selectedCategory() === chip.id"
                          [class.text-primary]="selectedCategory() === chip.id"
                          [class.border-primary/50]="selectedCategory() === chip.id"
                          [class.bg-base-200/80]="selectedCategory() !== chip.id"
                          [class.text-base-content/75]="selectedCategory() !== chip.id"
                          [class.border-border-control]="selectedCategory() !== chip.id"
                          [class.hover:text-base-content]="selectedCategory() !== chip.id"
                          [class.hover:border-primary]="selectedCategory() !== chip.id"
                          [attr.aria-pressed]="selectedCategory() === chip.id ? 'true' : 'false'"
                          (focus)="onFilterChipFocus($event, categoryScroll)"
                          (click)="onCategoryChipClick(chip.id, $event)"
                        >
                          {{ chip.label }}
                        </button>
                      }
                    </div>
                    @if (categoryScroll.canScrollLeft()) {
                      <div
                        aria-hidden="true"
                        data-testid="search-category-fade-left"
                        class="pointer-events-none absolute inset-y-0 left-0 w-7 bg-gradient-to-r from-base-100 via-base-100/80 to-transparent"
                      ></div>
                    }
                    @if (categoryScroll.canScrollRight()) {
                      <div
                        aria-hidden="true"
                        data-testid="search-category-fade-right"
                        class="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-base-100 via-base-100/80 to-transparent"
                      ></div>
                    }
                  </div>
                  @if (categoryScroll.hasOverflow()) {
                    <button
                      type="button"
                      data-testid="search-category-scroll-right"
                      [attr.aria-label]="messages.scrollCategoryRightAriaLabel"
                      [appHorizontalScrollButton]="categoryScroll"
                      direction="right"
                      class="shrink-0 h-[26px] w-[26px] flex items-center justify-center rounded-full border border-border-control bg-base-200/80 text-base-content/80 transition-colors not-aria-disabled:hover:bg-base-content/10 not-aria-disabled:hover:text-base-content not-aria-disabled:hover:border-primary focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 aria-disabled:opacity-35 aria-disabled:bg-base-200/40 aria-disabled:border-base-content/10 aria-disabled:cursor-not-allowed cursor-pointer"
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
                  @if (packageScroll.hasOverflow()) {
                    <button
                      type="button"
                      data-testid="search-package-scroll-left"
                      [attr.aria-label]="messages.scrollPackageLeftAriaLabel"
                      [appHorizontalScrollButton]="packageScroll"
                      direction="left"
                      class="shrink-0 h-[26px] w-[26px] flex items-center justify-center rounded-full border border-border-control bg-base-200/80 text-base-content/80 transition-colors not-aria-disabled:hover:bg-base-content/10 not-aria-disabled:hover:text-base-content not-aria-disabled:hover:border-primary focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 aria-disabled:opacity-35 aria-disabled:bg-base-200/40 aria-disabled:border-base-content/10 aria-disabled:cursor-not-allowed cursor-pointer"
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
                      appHorizontalScroll
                      #packageScroll="appHorizontalScroll"
                      (scrollStateChange)="
                        onFilterStripScrollStateChange('package', $event.hasOverflow)
                      "
                      class="flex items-center gap-1.5 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar scroll-smooth py-1 -my-1"
                      role="group"
                      [attr.aria-label]="messages.packageFiltersAriaLabel"
                      data-testid="search-package-filters"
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
                          [class.border-border-control]="selectedPackage() !== pkgChip.id"
                          [class.hover:text-base-content]="selectedPackage() !== pkgChip.id"
                          [class.hover:border-primary]="selectedPackage() !== pkgChip.id"
                          [attr.aria-pressed]="selectedPackage() === pkgChip.id ? 'true' : 'false'"
                          (focus)="onFilterChipFocus($event, packageScroll)"
                          (click)="onPackageChipClick(pkgChip.id, $event)"
                        >
                          {{ pkgChip.label }}
                        </button>
                      }
                    </div>
                    @if (packageScroll.canScrollLeft()) {
                      <div
                        aria-hidden="true"
                        data-testid="search-package-fade-left"
                        class="pointer-events-none absolute inset-y-0 left-0 w-7 bg-gradient-to-r from-base-100 via-base-100/80 to-transparent"
                      ></div>
                    }
                    @if (packageScroll.canScrollRight()) {
                      <div
                        aria-hidden="true"
                        data-testid="search-package-fade-right"
                        class="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-base-100 via-base-100/80 to-transparent"
                      ></div>
                    }
                  </div>
                  @if (packageScroll.hasOverflow()) {
                    <button
                      type="button"
                      data-testid="search-package-scroll-right"
                      [attr.aria-label]="messages.scrollPackageRightAriaLabel"
                      [appHorizontalScrollButton]="packageScroll"
                      direction="right"
                      class="shrink-0 h-[26px] w-[26px] flex items-center justify-center rounded-full border border-border-control bg-base-200/80 text-base-content/80 transition-colors not-aria-disabled:hover:bg-base-content/10 not-aria-disabled:hover:text-base-content not-aria-disabled:hover:border-primary focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 aria-disabled:opacity-35 aria-disabled:bg-base-200/40 aria-disabled:border-base-content/10 aria-disabled:cursor-not-allowed cursor-pointer"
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

          <!-- Shared Discovery Shortcuts Template -->
          <ng-template #discoveryShortcuts>
            <div class="space-y-5" data-testid="search-modal-discovery">
              <!-- Suggested Searches -->
              <section aria-labelledby="search-suggested-heading" class="space-y-2.5">
                <h3
                  id="search-suggested-heading"
                  class="m-0 text-[11px] font-semibold uppercase tracking-[0.08em] text-base-content/70"
                >
                  {{ messages.suggestedSearches }}
                </h3>
                <div class="flex flex-wrap gap-2">
                  @for (suggestion of suggestedQueries; track suggestion) {
                    <button
                      type="button"
                      data-testid="search-modal-suggestion-chip"
                      class="px-3 py-1.5 rounded-full text-xs font-mono font-medium bg-base-200/70 text-base-content/85 border border-border-control hover:border-primary hover:text-primary transition-colors cursor-pointer"
                      (click)="applySuggestion(suggestion)"
                    >
                      {{ suggestion }}
                    </button>
                  }
                </div>
              </section>

              <!-- Quick-Jump Package Links -->
              <section aria-labelledby="search-packages-heading" class="space-y-2.5">
                <h3
                  id="search-packages-heading"
                  class="m-0 text-[11px] font-semibold uppercase tracking-[0.08em] text-base-content/70"
                >
                  {{ messages.browsePackages }}
                </h3>
                <div
                  data-testid="search-modal-packages-grid"
                  class="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                >
                  @for (pkg of packages(); track pkg.name) {
                    <a
                      [routerLink]="pkg.docsLink"
                      [queryParams]="getQueryParamsForUrl(pkg.docsLink)"
                      data-testid="search-modal-package-card"
                      class="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-base-100/80 border border-base-content/10 hover:border-primary/40 hover:bg-primary/10 transition-colors no-underline group"
                      (click)="close()"
                    >
                      <app-package-icon [pkg]="pkg.name" [size]="18" />
                      <span
                        data-testid="search-modal-package-title"
                        class="text-[13px] font-semibold text-base-content group-hover:text-primary truncate"
                      >
                        {{ pkg.title ?? pkg.name }}
                      </span>
                    </a>
                  }
                </div>
              </section>
            </div>
          </ng-template>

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
                  {{ messages.resultsCount(results.length) }}
                </span>
              </div>
              <div
                id="search-results-list"
                role="listbox"
                [attr.aria-label]="messages.resultsAriaLabel"
                class="space-y-1.5"
              >
                @for (
                  item of results;
                  track item.result.id ?? item.result.url + ':' + item.result.title;
                  let i = $index
                ) {
                  @let res = item.result;
                  <a
                    [routerLink]="res.url"
                    [queryParams]="item.queryParams"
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
                          [class.font-mono]="item.isCode"
                          [attr.lang]="res.lang ?? 'en'"
                        >
                          @for (seg of item.titleSegments; track $index) {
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
                          [class]="item.kindBadgeClass"
                        >
                          {{ item.kindLabel }}
                        </span>
                        @if (res.subtitle) {
                          <span
                            class="text-xs text-base-content/65 truncate"
                            [attr.lang]="res.lang ?? 'en'"
                            >{{ res.subtitle }}</span
                          >
                        }
                      </div>
                      <p
                        class="text-[13px] text-base-content/75 leading-snug m-0 line-clamp-2"
                        [attr.lang]="res.lang ?? 'en'"
                      >
                        @for (seg of item.snippetSegments; track $index) {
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
                    {{ messages.searchingLabel }}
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
              <div class="py-4 px-2 space-y-6">
                <div class="text-center space-y-2">
                  <p class="text-sm font-semibold text-base-content m-0">
                    {{ messages.noResultsFor(search.query()) }}
                  </p>
                  @if (
                    (selectedCategory() !== 'all' || selectedPackage() !== 'all') &&
                    search.results().length > 0
                  ) {
                    <p class="text-xs text-base-content/70 m-0">
                      {{ messages.otherFiltersHint(search.results().length) }}
                    </p>
                    <button
                      type="button"
                      class="mt-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary/15 text-primary border border-primary/40 hover:bg-primary/25 transition-colors cursor-pointer"
                      [appFocusHandoff]="inputEl()"
                      (click)="resetModalFilters()"
                    >
                      {{ messages.showAllResults }}
                    </button>
                  } @else {
                    <p class="text-xs text-base-content/70 m-0">
                      {{ messages.noResultsHint }}
                    </p>
                  }
                </div>

                <ng-container [ngTemplateOutlet]="discoveryShortcuts" />
              </div>
            } @else {
              <div class="py-2 px-2 space-y-5">
                @if (historyService.historyItems().length > 0) {
                  <section aria-labelledby="search-recent-history-heading">
                    <div
                      class="pb-2 flex items-center justify-between border-b border-base-content/10 mb-2"
                    >
                      <h3
                        id="search-recent-history-heading"
                        class="m-0 text-[11px] font-semibold uppercase tracking-[0.08em] text-base-content/70 flex items-center gap-1.5"
                      >
                        <span aria-hidden="true">🕒</span> {{ messages.recentHistory }}
                      </h3>
                      <button
                        type="button"
                        class="text-[11px] font-semibold text-base-content/70 hover:text-error transition-colors bg-transparent border-none cursor-pointer py-0.5 px-2 rounded hover:bg-base-content/10"
                        [appFocusHandoff]="inputEl()"
                        (click)="historyService.clearHistory()"
                      >
                        {{ messages.clearHistory }}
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
                  </section>
                }

                <ng-container [ngTemplateOutlet]="discoveryShortcuts" />
              </div>
            }
          </div>

          <!-- Footer -->
          <div
            data-testid="search-modal-footer"
            class="shrink-0 px-3 sm:px-3.5 py-2.5 border-t border-base-content/10 bg-base-100/80 flex justify-between items-center gap-2 text-[10px] sm:text-[11px]"
          >
            <div class="flex items-center gap-1.5 min-w-0 shrink-0">
              <img ngSrc="icon.webp" alt="" width="16" height="16" class="opacity-60 shrink-0" />
              <span
                class="font-semibold text-base-content/70 uppercase tracking-[0.03em] whitespace-nowrap"
                >Angular Helpers</span
              >
            </div>
            <div class="text-base-content/65 font-medium hidden md:block whitespace-nowrap">
              {{ messages.keyboardHint }}
            </div>
            <div class="flex items-center gap-2.5 sm:gap-3 shrink-0">
              <a
                routerLink="/docs/api"
                [queryParams]="versionQueryParams()"
                data-testid="search-modal-api-explorer-link"
                class="font-semibold text-primary hover:underline no-underline uppercase tracking-[0.03em] whitespace-nowrap"
                (click)="close()"
                >{{ messages.apiExplorer }}</a
              >
              <a
                routerLink="/docs"
                [queryParams]="versionQueryParams()"
                data-testid="search-modal-full-docs-link"
                class="font-semibold text-base-content/75 hover:text-primary hover:underline no-underline uppercase tracking-[0.03em] whitespace-nowrap"
                (click)="close()"
              >
                <span class="sm:hidden">{{ messages.fullDocsShort }}</span>
                <span class="hidden sm:inline">{{ messages.fullDocsLong }}</span>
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
  protected readonly locale = inject(LocaleService);
  protected readonly suggestedQueries = SUGGESTED_SEARCH_QUERIES;

  private readonly document = inject(DOCUMENT);
  private readonly docsVersion = inject(DocsVersionService);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly router = inject(Router);
  private readonly stripOverflowState = { category: false, package: false };

  protected readonly versionQueryParams = this.docsVersion.versionQueryParams;

  protected readonly filterChips = computed<readonly CategoryFilterChip[]>(() => {
    const categories = this.locale.messages().searchModal.categories;
    return [
      { id: 'all', label: categories.all },
      { id: 'functions', label: categories.functions },
      { id: 'services', label: categories.services },
      { id: 'methods', label: categories.methods },
      { id: 'guides', label: categories.guides },
      { id: 'demos', label: categories.demos },
    ];
  });

  protected readonly packages = computed<readonly PackageInfo[]>(() => {
    const allowedIds = new Set(
      getNavLibrariesForVersion(this.docsVersion.version()).map((lib) => lib.id),
    );
    return PACKAGES.filter((pkg) => allowedIds.has(pkg.name));
  });

  protected readonly packageFilterChips = computed<readonly PackageFilterChip[]>(() => [
    { id: 'all', label: this.locale.messages().searchModal.allPackagesLabel },
    ...this.packages().map((pkg) => ({ id: pkg.name, label: pkg.title ?? pkg.name })),
  ]);

  private inputEl = viewChild<ElementRef<HTMLInputElement>>('searchInput');
  private readonly categoryScroll = viewChild<HorizontalScrollStripDirective>('categoryScroll');
  private readonly packageScroll = viewChild<HorizontalScrollStripDirective>('packageScroll');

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

  readonly renderedResults = computed<readonly RenderedSearchResult[]>(() => {
    const results = this.filteredResults();
    const query = this.search.query();
    return results.map((result) => ({
      result,
      titleSegments: this.getHighlightSegments(result.title, query),
      snippetSegments: this.getHighlightSegments(result.snippet ?? result.description, query),
      queryParams: this.getResultQueryParams(result),
      isCode: this.isCodeKind(result.kind),
      kindBadgeClass: this.getKindBadgeClass(result),
      kindLabel: this.getKindLabel(result),
    }));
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
      const messages = this.locale.messages().searchModal;
      if (results.length > 0) {
        this.liveAnnouncer.announce(messages.resultsAnnouncement(results.length, query));
      } else {
        this.liveAnnouncer.announce(messages.noResultsAnnouncement(query));
      }
    });

    // Re-measure package strip overflow when visible package chips change (e.g. version switch)
    effect(() => {
      this.packageFilterChips();
      this.packageScroll()?.refresh();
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
    this.scrollChipIntoView(event.currentTarget, this.categoryScroll());
  }

  protected onPackageChipClick(packageId: string, event: Event): void {
    this.selectPackage(packageId);
    this.scrollChipIntoView(event.currentTarget, this.packageScroll());
  }

  protected onFilterStripScrollStateChange(
    strip: 'category' | 'package',
    hasOverflow: boolean,
  ): void {
    const wasOverflowing = this.stripOverflowState[strip];
    this.stripOverflowState[strip] = hasOverflow;
    if (wasOverflowing && !hasOverflow) {
      const activeTestId = this.document.activeElement?.getAttribute('data-testid');
      if (
        activeTestId === `search-${strip}-scroll-left` ||
        activeTestId === `search-${strip}-scroll-right`
      ) {
        this.inputEl()?.nativeElement.focus();
      }
    }
  }

  protected onFilterChipFocus(
    event: FocusEvent,
    strip: HorizontalScrollStripDirective | undefined,
  ): void {
    this.scrollChipIntoView(event.currentTarget, strip);
  }

  private scrollChipIntoView(
    target: EventTarget | null,
    strip: HorizontalScrollStripDirective | undefined,
  ): void {
    if (target instanceof HTMLElement) {
      strip?.scrollElementIntoView(target);
    }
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
    const results = this.renderedResults();
    const index = this.activeIndex();
    if (results.length > 0 && index >= 0 && index < results.length) {
      const { result, queryParams } = results[index];
      const extras: NavigationExtras = {
        ...(queryParams ? { queryParams } : {}),
        ...(result.fragment ? { fragment: result.fragment } : {}),
      };
      void this.router.navigate([result.url], extras);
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
    const hasVersionParams = versionParams !== null && Object.keys(versionParams).length > 0;
    const hasExtraParams = extraParams !== undefined && Object.keys(extraParams).length > 0;

    if (!hasVersionParams) {
      return hasExtraParams && extraParams ? extraParams : null;
    }
    if (!hasExtraParams) {
      return versionParams;
    }
    return {
      ...versionParams,
      ...extraParams,
    };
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
    const kindLabels = this.locale.messages().searchModal.kindLabels;
    if (res.kind) {
      return kindLabels[res.kind];
    }
    return kindLabels[res.type];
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
