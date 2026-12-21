import {
  Component,
  DOCUMENT,
  inject,
  ElementRef,
  viewChild,
  effect,
  linkedSignal,
  computed,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { NgOptimizedImage } from '@angular/common';
import { SearchService, type SearchResult } from '../../../core/services/search.service';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { DocsHistoryService } from '../../../docs/services/docs-history.service';
import { DialogFocusTrapDirective } from '../../directives/dialog-focus-trap.directive';

export type SearchCategoryFilter = 'all' | 'docs' | 'blog' | 'demo';

interface CategoryChip {
  id: SearchCategoryFilter;
  label: string;
  count: number;
}

interface QuickPackageLink {
  name: string;
  url: string;
}

const POPULAR_PACKAGES: readonly QuickPackageLink[] = [
  { name: 'browser-web-apis', url: '/docs/browser-web-apis' },
  { name: 'storage', url: '/docs/storage' },
  { name: 'worker-http', url: '/docs/worker-http' },
  { name: 'security', url: '/docs/security' },
];

@Component({
  selector: 'app-search-modal',
  imports: [RouterLink, NgOptimizedImage, DialogFocusTrapDirective],
  host: {
    '(window:keydown)': 'onWindowKeydown($event)',
  },
  template: `
    @if (search.isOpen()) {
      @let queryText = search.query().trim();
      @let allResults = search.results();
      @let results = filteredResults();
      @let historyItems = historyService.historyItems();
      @let isError = queryText.length > 0 && search.status() === 'error';
      @let hasResultsList = queryText.length > 0 && !isError && results.length > 0;
      @let hasHistoryList = queryText.length === 0 && historyItems.length > 0;
      <div
        class="fixed inset-0 z-[200] flex items-start justify-center pt-[12vh] px-4"
        (click)="onBackdropClick($event)"
        (keydown.escape)="close()"
        tabindex="-1"
        role="dialog"
        aria-modal="true"
        aria-labelledby="search-modal-title"
      >
        <!-- Backdrop -->
        <div
          class="fixed inset-0 bg-black/60 backdrop-blur-md animate-in fade-in duration-300 pointer-events-none"
        ></div>

        <!-- Modal Container -->
        <div
          #modalContainer
          [appDialogFocusTrap]="search.isOpen()"
          class="relative w-full max-w-[650px] bg-base-200 border border-base-content/10 rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-200"
        >
          <h2 id="search-modal-title" class="sr-only">Search Ecosystem</h2>

          <!-- Search Input Header -->
          <div
            class="flex items-center gap-3 px-4 pt-3.5 pb-3 border-b border-base-content/10 bg-base-100"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.4"
              stroke-linecap="round"
              stroke-linejoin="round"
              class="text-primary shrink-0 ml-1"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <div class="relative flex-1 flex items-center">
              <input
                #searchInput
                type="text"
                class="w-full bg-base-200/80 text-base-content text-[15px] font-semibold tracking-tight pl-3.5 pr-10 py-2 rounded-lg border border-primary/70 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 placeholder:text-base-content/50"
                placeholder="Search documentation, blog, demos..."
                [value]="search.query()"
                (input)="onQueryInput($event)"
                (keydown.esc)="close()"
                (keydown.enter)="selectActiveResult()"
                (keydown.arrowDown)="$event.preventDefault(); navigateResults(1)"
                (keydown.arrowUp)="$event.preventDefault(); navigateResults(-1)"
                aria-label="Search documentation, blog, and demos"
                role="combobox"
                [attr.aria-expanded]="hasResultsList || hasHistoryList ? 'true' : 'false'"
                aria-autocomplete="list"
                [attr.aria-controls]="
                  hasResultsList
                    ? 'search-results-list'
                    : hasHistoryList
                      ? 'search-history-list'
                      : null
                "
                [attr.aria-activedescendant]="
                  hasResultsList
                    ? 'result-' + activeIndex()
                    : hasHistoryList
                      ? 'history-' + activeIndex()
                      : null
                "
              />
              @if (search.query()) {
                <button
                  type="button"
                  class="absolute right-2 w-6 h-6 min-w-6 min-h-6 rounded-full bg-base-300 hover:bg-base-content/20 text-base-content/75 hover:text-base-content flex items-center justify-center transition-colors"
                  aria-label="Clear search query"
                  (click)="clearQuery()"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.5"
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
            <button
              type="button"
              class="shrink-0 min-h-6 min-w-6 px-2.5 py-1 rounded-md bg-base-200 hover:bg-base-300 border border-base-content/15 text-[10px] font-mono font-bold uppercase tracking-wider text-base-content/75 hover:text-base-content transition-colors"
              (click)="close()"
            >
              <span class="sr-only">Close search modal </span>ESC
            </button>
          </div>

          @if (search.searching()) {
            <div class="search-progress-bar" aria-hidden="true"></div>
          }

          <!-- Category Filter Chips -->
          @if (queryText.length > 0 && !isError && allResults.length > 0) {
            <nav
              aria-label="Search result filters"
              class="px-4 py-2.5 border-b border-base-content/10 bg-base-100/70 flex items-center gap-2 overflow-x-auto no-scrollbar"
            >
              @for (chip of categoryChips(); track chip.id) {
                <button
                  type="button"
                  class="min-h-6 px-2.5 py-1 rounded-full text-[11px] font-semibold border flex items-center gap-1.5 transition-colors shrink-0"
                  [class.bg-primary/15]="activeCategory() === chip.id"
                  [class.text-primary]="activeCategory() === chip.id"
                  [class.border-primary/40]="activeCategory() === chip.id"
                  [class.bg-base-200]="activeCategory() !== chip.id"
                  [class.hover:bg-base-300]="activeCategory() !== chip.id"
                  [class.text-base-content/80]="activeCategory() !== chip.id"
                  [class.border-base-content/15]="activeCategory() !== chip.id"
                  [attr.aria-pressed]="activeCategory() === chip.id ? 'true' : 'false'"
                  (click)="selectCategory(chip.id)"
                >
                  <span>{{ chip.label }}</span
                  >{{ ' '
                  }}<span
                    class="font-bold"
                    [class.text-primary]="activeCategory() === chip.id"
                    [class.text-text-muted]="activeCategory() !== chip.id"
                    >{{ chip.count }}</span
                  >
                </button>
              }
            </nav>
          }

          <!-- Results / History / Error / Empty Body -->
          <div class="max-h-[450px] overflow-y-auto search-results-scroll py-2">
            @if (isError) {
              <div class="py-10 px-6 text-center flex flex-col items-center gap-3" role="alert">
                <div
                  class="w-12 h-12 rounded-full bg-error/10 flex items-center justify-center text-xl text-error border border-error/25"
                  aria-hidden="true"
                >
                  !
                </div>
                <p class="text-sm font-bold text-base-content m-0">Unable to complete search</p>
                <p class="text-xs text-text-muted m-0 max-w-sm">
                  {{ search.errorMessage() || 'Search failed. Please try again.' }}
                </p>
                <div class="flex items-center gap-2 mt-2">
                  <button
                    type="button"
                    class="px-3.5 py-1.5 rounded-lg bg-primary text-primary-content hover:opacity-90 text-xs font-bold transition-opacity"
                    (click)="retrySearch()"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    class="px-3.5 py-1.5 rounded-lg bg-base-100 hover:bg-base-300 border border-base-content/15 text-xs font-semibold text-base-content transition-colors"
                    (click)="clearQuery()"
                  >
                    Clear query
                  </button>
                </div>
              </div>
            } @else if (hasResultsList) {
              <div
                class="px-4 py-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-text-muted"
              >
                Found {{ results.length }} {{ results.length === 1 ? 'result' : 'results' }}
              </div>
              <div
                id="search-results-list"
                role="listbox"
                aria-label="Search results"
                class="px-2 space-y-1"
              >
                @for (res of results; track res.url; let i = $index) {
                  <a
                    [routerLink]="res.url"
                    class="flex items-center gap-3.5 px-3 py-2.5 rounded-xl transition-colors duration-150 no-underline hover:bg-primary/10 group relative border border-transparent hover:border-primary/20 focus:bg-primary/10 focus:border-primary/20"
                    (click)="close()"
                    (mouseenter)="activeIndex.set(i)"
                    [class.bg-base-content/10]="i === activeIndex()"
                    [class.border-base-content/15]="i === activeIndex()"
                    role="option"
                    [id]="'result-' + i"
                    [attr.aria-selected]="i === activeIndex() ? 'true' : 'false'"
                  >
                    <div
                      class="w-10 h-10 bg-base-100/80 rounded-lg border border-base-content/10 group-hover:border-primary/30 transition-colors flex items-center justify-center shrink-0"
                      aria-hidden="true"
                    >
                      <span class="text-xl leading-none">{{ res.icon }}</span>
                    </div>
                    <div class="flex-1 min-w-0">
                      <div class="flex items-center gap-2.5 mb-0.5">
                        <span
                          class="text-sm font-bold text-base-content group-hover:text-primary transition-colors truncate"
                          >{{ res.title }}</span
                        >
                        <span
                          class="badge font-black px-2.5 py-0.5 scale-90 origin-left shrink-0"
                          [class]="getTypeClass(res.type)"
                        >
                          {{ res.type }}
                        </span>
                      </div>
                      <p
                        class="text-xs text-text-muted font-medium m-0 leading-relaxed truncate group-hover:text-base-content/75"
                      >
                        {{ res.description }}
                      </p>
                    </div>
                    <span
                      class="text-text-muted group-hover:text-primary transition-colors text-base font-bold shrink-0"
                      aria-hidden="true"
                      >→</span
                    >
                  </a>
                }
              </div>
            } @else if (queryText.length > 0 && allResults.length > 0) {
              <div class="py-10 px-6 text-center flex flex-col items-center gap-3">
                <p class="text-sm font-bold text-base-content m-0">
                  No {{ activeCategoryLabel() }} results for "{{ search.query() }}"
                </p>
                <button
                  type="button"
                  class="px-3.5 py-1.5 rounded-lg bg-primary/15 text-primary hover:bg-primary/25 border border-primary/30 text-xs font-bold transition-colors"
                  (click)="selectCategory('all')"
                >
                  Show all results
                </button>
              </div>
            } @else if (queryText.length > 0 && !search.searching()) {
              <div class="py-10 px-6 text-center flex flex-col items-center gap-4">
                <div
                  class="w-12 h-12 rounded-full bg-base-content/5 flex items-center justify-center text-xl border border-base-content/10"
                  aria-hidden="true"
                >
                  🔍
                </div>
                <p class="text-sm text-text-muted font-bold tracking-wide m-0">
                  No results for "{{ search.query() }}"
                </p>
                <button
                  type="button"
                  class="px-3.5 py-1.5 rounded-lg bg-base-100 hover:bg-base-300 border border-base-content/15 text-xs font-semibold text-base-content transition-colors"
                  (click)="clearQuery()"
                >
                  Clear query
                </button>
                <div class="w-full max-w-md pt-3 border-t border-base-content/10">
                  <p class="text-[10px] font-bold uppercase tracking-[0.14em] text-text-muted mb-2">
                    Popular packages
                  </p>
                  <div class="flex flex-wrap items-center justify-center gap-2">
                    @for (pkg of popularPackages; track pkg.url) {
                      <a
                        [routerLink]="pkg.url"
                        class="inline-flex items-center min-h-6 px-2.5 py-1 rounded-full bg-base-100 hover:bg-primary/15 border border-base-content/15 hover:border-primary/40 text-xs font-semibold text-base-content/85 hover:text-primary no-underline transition-colors"
                        (click)="close()"
                      >
                        {{ pkg.name }}
                      </a>
                    }
                  </div>
                </div>
              </div>
            } @else if (hasHistoryList) {
              <div
                class="px-4 py-2 flex items-center justify-between border-b border-base-content/10 bg-base-100/40"
              >
                <span
                  class="text-[10px] font-bold uppercase tracking-[0.14em] text-text-muted flex items-center gap-1.5"
                >
                  <span aria-hidden="true">🕒</span> Recent History
                </span>
                <button
                  type="button"
                  class="min-h-6 text-[11px] font-semibold text-text-muted hover:text-error transition-colors bg-transparent border-none cursor-pointer py-0.5 px-2 rounded hover:bg-base-content/10"
                  (click)="historyService.clearHistory()"
                >
                  Clear history
                </button>
              </div>
              <div
                id="search-history-list"
                role="listbox"
                aria-label="Recent history"
                class="px-2 py-2 space-y-1"
              >
                @for (item of historyItems; track item.route; let i = $index) {
                  <a
                    [routerLink]="item.route"
                    class="flex items-center gap-3.5 px-3 py-2.5 rounded-xl transition-colors duration-150 no-underline hover:bg-primary/10 group relative border border-transparent hover:border-primary/20"
                    (click)="close()"
                    (mouseenter)="activeIndex.set(i)"
                    [class.bg-base-content/10]="i === activeIndex()"
                    [class.border-base-content/15]="i === activeIndex()"
                    role="option"
                    [id]="'history-' + i"
                    [attr.aria-selected]="i === activeIndex() ? 'true' : 'false'"
                  >
                    <div
                      class="w-9 h-9 bg-base-100/80 rounded-lg border border-base-content/10 text-text-muted group-hover:text-primary group-hover:border-primary/30 transition-colors flex items-center justify-center shrink-0"
                      aria-hidden="true"
                    >
                      🕒
                    </div>
                    <div class="flex-1 min-w-0">
                      <span
                        class="text-sm font-bold text-base-content group-hover:text-primary transition-colors truncate block"
                      >
                        {{ item.label }}
                      </span>
                      <span class="text-xs text-text-muted font-mono truncate block">
                        {{ item.route }}
                      </span>
                    </div>
                    <span
                      class="text-text-muted group-hover:text-primary transition-colors text-sm font-bold shrink-0"
                      aria-hidden="true"
                      >→</span
                    >
                  </a>
                }
              </div>
            } @else {
              <div class="py-12 text-center flex flex-col items-center gap-4">
                <div
                  class="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center text-2xl text-primary border border-primary/20"
                  aria-hidden="true"
                >
                  ⌨️
                </div>
                <p class="text-sm text-text-muted font-bold uppercase tracking-widest m-0">
                  Type to search the ecosystem
                </p>
                <div class="flex gap-4 mt-1">
                  <div class="flex flex-col items-center gap-1">
                    <span class="text-[10px] font-bold text-text-muted uppercase tracking-widest"
                      >Select</span
                    >
                    <kbd
                      class="px-2 py-1 rounded bg-base-100 border border-base-content/15 text-[10px] text-base-content/80"
                      >ENTER</kbd
                    >
                  </div>
                  <div class="flex flex-col items-center gap-1">
                    <span class="text-[10px] font-bold text-text-muted uppercase tracking-widest"
                      >Navigate</span
                    >
                    <kbd
                      class="px-2 py-1 rounded bg-base-100 border border-base-content/15 text-[10px] text-base-content/80"
                      >↑↓</kbd
                    >
                  </div>
                </div>
              </div>
            }
          </div>

          <!-- Footer -->
          <div
            class="px-4 py-2.5 border-t border-base-content/10 bg-base-100/90 flex justify-between items-center gap-3"
          >
            <div class="flex items-center gap-2 shrink-0">
              <img
                ngSrc="icon.webp"
                alt=""
                width="16"
                height="16"
                class="opacity-50"
                aria-hidden="true"
              />
              <span class="text-[10px] font-bold text-text-muted uppercase tracking-wider"
                >Angular Helpers Search</span
              >
            </div>
            <div
              class="hidden sm:flex items-center gap-3 text-[11px] font-medium text-text-muted"
              aria-hidden="true"
            >
              <span><kbd class="font-mono text-base-content/75">↑↓</kbd> Navigate</span>
              <span><kbd class="font-mono text-base-content/75">↵</kbd> Open</span>
              <span><kbd class="font-mono text-base-content/75">ESC</kbd> Close</span>
            </div>
            <div class="flex gap-4 shrink-0">
              <a
                routerLink="/docs"
                class="text-[10px] font-bold text-primary hover:underline no-underline uppercase tracking-wider"
                (click)="close()"
                >Full Documentation</a
              >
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
      .search-results-scroll {
        scrollbar-width: thin;
        scrollbar-color: rgba(255, 255, 255, 0.16) transparent;
      }
      .search-results-scroll::-webkit-scrollbar {
        width: 5px;
      }
      .search-results-scroll::-webkit-scrollbar-track {
        background: transparent;
      }
      .search-results-scroll::-webkit-scrollbar-thumb {
        background-color: rgba(255, 255, 255, 0.16);
        border-radius: 9999px;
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
    `,
  ],
})
export class SearchModalComponent {
  protected readonly search = inject(SearchService);
  protected readonly historyService = inject(DocsHistoryService);
  protected readonly popularPackages = POPULAR_PACKAGES;

  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private previousFocus: HTMLElement | null = null;

  private inputEl = viewChild<ElementRef<HTMLInputElement>>('searchInput');

  activeCategory = linkedSignal<readonly [string, boolean], SearchCategoryFilter>({
    source: () => [this.search.query(), this.search.isOpen()] as const,
    computation: () => 'all',
  });

  activeIndex = linkedSignal({
    source: () =>
      [
        this.search.query(),
        this.search.isOpen(),
        this.activeCategory(),
        this.historyService.historyItems().length,
      ] as const,
    computation: () => 0,
  });

  readonly categoryChips = computed<CategoryChip[]>(() => {
    const all = this.search.results();
    let docs = 0;
    let blog = 0;
    let demo = 0;
    for (const item of all) {
      if (item.type === 'docs') docs++;
      else if (item.type === 'blog') blog++;
      else if (item.type === 'demo') demo++;
    }
    return [
      { id: 'all', label: 'All', count: all.length },
      { id: 'docs', label: 'Docs', count: docs },
      { id: 'blog', label: 'Blog', count: blog },
      { id: 'demo', label: 'Demos', count: demo },
    ];
  });

  readonly filteredResults = computed<SearchResult[]>(() => {
    const category = this.activeCategory();
    const results = this.search.results();
    if (category === 'all') {
      return results;
    }
    return results.filter((item) => item.type === category);
  });

  protected readonly activeCategoryLabel = computed(() => {
    switch (this.activeCategory()) {
      case 'docs':
        return 'Docs';
      case 'blog':
        return 'Blog';
      case 'demo':
        return 'Demos';
      default:
        return 'All';
    }
  });

  constructor() {
    // Auto-focus input when modal opens and restore focus on close
    effect((onCleanup) => {
      if (this.search.isOpen()) {
        this.previousFocus = this.document.activeElement as HTMLElement | null;
        const timer = setTimeout(() => this.inputEl()?.nativeElement.focus(), 50);
        onCleanup(() => clearTimeout(timer));
      }
    });

    // Announce search result counts, empty states, and errors via role="status"
    effect(() => {
      if (!this.search.isOpen() || this.search.searching()) {
        return;
      }
      const query = this.search.query().trim();
      if (!query) {
        return;
      }
      if (this.search.status() === 'error') {
        this.liveAnnouncer.announce('Search failed. Please try again.');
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
  }

  protected onQueryInput(event: Event): void {
    const value = (event.target as HTMLInputElement | null)?.value ?? '';
    this.search.query.set(value);
  }

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.close();
    }
  }

  selectCategory(category: SearchCategoryFilter): void {
    this.activeCategory.set(category);
  }

  clearQuery(): void {
    this.search.clearQuery();
    this.activeCategory.set('all');
    this.activeIndex.set(0);
    this.inputEl()?.nativeElement.focus();
  }

  retrySearch(): void {
    this.search.retry();
  }

  onWindowKeydown(e: KeyboardEvent) {
    if (!this.search.isOpen()) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.close();
    }
  }

  close() {
    this.search.close();
    this.previousFocus?.focus();
    this.previousFocus = null;
  }

  navigateResults(delta: number) {
    const query = this.search.query().trim();
    const isResultsMode = query.length > 0 && this.search.status() !== 'error';
    const itemsLength = isResultsMode
      ? this.filteredResults().length
      : query.length === 0
        ? this.historyService.historyItems().length
        : 0;

    if (itemsLength === 0) return;

    let nextIndex = this.activeIndex() + delta;
    if (nextIndex < 0) nextIndex = itemsLength - 1;
    if (nextIndex >= itemsLength) nextIndex = 0;

    this.activeIndex.set(nextIndex);
    const optionId = isResultsMode ? `result-${nextIndex}` : `history-${nextIndex}`;
    this.scrollOptionIntoView(optionId);
  }

  selectActiveResult() {
    const query = this.search.query().trim();
    const index = this.activeIndex();

    if (query.length > 0) {
      if (this.search.status() === 'error') return;
      const results = this.filteredResults();
      if (results.length > 0 && index >= 0 && index < results.length) {
        this.router.navigateByUrl(results[index].url);
        this.close();
      }
      return;
    }

    const historyItems = this.historyService.historyItems();
    if (historyItems.length > 0 && index >= 0 && index < historyItems.length) {
      this.router.navigateByUrl(historyItems[index].route);
      this.close();
    }
  }

  private scrollOptionIntoView(optionId: string): void {
    const el = this.document.getElementById(optionId);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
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
}
