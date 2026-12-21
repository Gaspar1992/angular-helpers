import { Component, inject, ElementRef, viewChild, effect, linkedSignal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { DOCUMENT, NgOptimizedImage } from '@angular/common';
import { SearchService, type SearchResult } from '../../../core/services/search.service';
import { LiveAnnouncerService } from '../../../core/services/live-announcer.service';
import { DocsHistoryService } from '../../../docs/services/docs-history.service';
import { DialogFocusTrapDirective } from '../../directives/dialog-focus-trap.directive';

@Component({
  selector: 'app-search-modal',
  imports: [RouterLink, NgOptimizedImage, DialogFocusTrapDirective],
  host: {
    '(window:keydown)': 'onWindowKeydown($event)',
  },
  template: `
    @if (search.isOpen()) {
      @let results = search.results();
      <div
        class="fixed inset-0 z-[200] flex items-start justify-center pt-[15vh] px-4"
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
          class="relative w-full max-w-[650px] bg-base-200 border border-base-content/10 rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200"
        >
          <h2 id="search-modal-title" class="sr-only">Search Ecosystem</h2>

          <!-- Search Input -->
          <div
            class="flex items-center gap-4 px-5 py-5 border-b border-base-content/10 bg-base-100"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
              class="text-primary"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              #searchInput
              type="text"
              class="flex-1 bg-transparent border-none focus-visible:outline-2 focus-visible:outline-primary rounded text-base-content text-lg font-bold placeholder:text-base-content/60"
              placeholder="Search documentation, blog, demos..."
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
              [attr.aria-activedescendant]="results.length > 0 ? 'result-' + activeIndex() : null"
            />
            <div
              class="flex items-center gap-2 px-2 py-1 rounded bg-base-content/5 border border-base-content/10 text-[10px] font-black uppercase text-base-content/70 tracking-widest"
            >
              ESC
            </div>
          </div>

          @if (search.searching()) {
            <div class="search-progress-bar"></div>
          }

          <!-- Results List -->
          <div class="max-h-[450px] overflow-y-auto no-scrollbar py-2">
            @if (results.length > 0) {
              <div
                class="px-3 py-2 text-[10px] font-black uppercase tracking-[0.2em] text-base-content/70"
              >
                Found {{ results.length }} {{ results.length === 1 ? 'result' : 'results' }}
              </div>
              <div id="search-results-list" role="listbox" aria-label="Search results">
                @for (res of results; track res.url; let i = $index) {
                  <a
                    [routerLink]="res.url"
                    class="flex items-start gap-4 px-4 py-4 mx-2 rounded-xl transition-all duration-200 no-underline hover:bg-primary/10 group relative border border-transparent hover:border-primary/20 focus:outline-none focus:bg-primary/10 focus:border-primary/20"
                    (click)="close()"
                    [class.bg-base-content/10]="i === activeIndex()"
                    [class.border-base-content/10]="i === activeIndex()"
                    role="option"
                    [id]="'result-' + i"
                    [attr.aria-selected]="i === activeIndex() ? 'true' : 'false'"
                  >
                    <div
                      class="p-3 bg-base-content/5 rounded-xl border border-base-content/10 group-hover:border-primary/30 transition-colors shadow-inner shrink-0"
                      aria-hidden="true"
                    >
                      <span class="text-2xl leading-none">{{ res.icon }}</span>
                    </div>
                    <div class="flex-1 min-w-0">
                      <div class="flex items-center gap-3 mb-1">
                        <span
                          class="text-sm font-black text-base-content group-hover:text-primary transition-colors truncate"
                          >{{ res.title }}</span
                        >
                        <span
                          class="badge font-black px-3 py-1 scale-90 origin-left"
                          [class]="getTypeClass(res.type)"
                        >
                          {{ res.type }}
                        </span>
                      </div>
                      <p
                        class="text-xs text-text-muted font-medium m-0 leading-relaxed line-clamp-1 group-hover:text-base-content/60"
                      >
                        {{ res.description }}
                      </p>
                    </div>
                    <span
                      class="text-text-muted group-hover:text-primary transition-colors text-xl font-bold"
                      aria-hidden="true"
                      >→</span
                    >
                  </a>
                }
              </div>
            } @else if (search.query()) {
              <div class="py-12 text-center flex flex-col items-center gap-4">
                <div
                  class="w-16 h-16 rounded-full bg-base-content/5 flex items-center justify-center text-2xl opacity-20 border border-base-content/10"
                  aria-hidden="true"
                >
                  🔍
                </div>
                <p class="text-sm text-text-muted font-black uppercase tracking-widest italic">
                  No results for "{{ search.query() }}"
                </p>
              </div>
            } @else {
              @if (historyService.historyItems().length > 0) {
                <div
                  class="px-5 py-2.5 flex items-center justify-between border-b border-base-content/10 bg-base-content/5"
                >
                  <span
                    class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted flex items-center gap-1.5"
                  >
                    <span>🕒</span> Recent History
                  </span>
                  <button
                    type="button"
                    class="text-[10px] font-bold text-text-muted hover:text-error transition-colors bg-transparent border-none cursor-pointer py-0.5 px-2 rounded hover:bg-base-content/10"
                    (click)="historyService.clearHistory()"
                  >
                    Clear history
                  </button>
                </div>
                <div class="py-2">
                  @for (item of historyService.historyItems(); track item.route) {
                    <a
                      [routerLink]="item.route"
                      class="flex items-center gap-4 px-4 py-3 mx-2 rounded-xl transition-all duration-200 no-underline hover:bg-primary/10 group relative border border-transparent hover:border-primary/20"
                      (click)="close()"
                    >
                      <div
                        class="p-2.5 bg-base-content/5 rounded-lg text-text-muted group-hover:text-primary group-hover:bg-primary/10 transition-colors shrink-0"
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
                        class="text-text-muted group-hover:text-primary transition-colors text-sm font-bold"
                        >→</span
                      >
                    </a>
                  }
                </div>
              } @else {
                <div class="py-12 text-center flex flex-col items-center gap-4">
                  <div
                    class="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center text-2xl text-primary animate-pulse border border-primary/20"
                  >
                    ⌨️
                  </div>
                  <p class="text-sm text-text-muted font-black uppercase tracking-widest">
                    Type to search the ecosystem
                  </p>
                  <div class="flex gap-4 mt-2">
                    <div class="flex flex-col items-center gap-1">
                      <span class="text-[9px] font-black text-text-muted uppercase tracking-widest"
                        >Select</span
                      >
                      <kbd
                        class="px-2 py-1 rounded bg-base-content/5 border border-base-content/5 text-[10px] text-text-muted"
                        >ENTER</kbd
                      >
                    </div>
                    <div class="flex flex-col items-center gap-1">
                      <span class="text-[9px] font-black text-text-muted uppercase tracking-widest"
                        >Navigate</span
                      >
                      <kbd
                        class="px-2 py-1 rounded bg-base-content/5 border border-base-content/5 text-[10px] text-text-muted"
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
            class="px-5 py-3 border-t border-base-content/5 bg-base-content/5 flex justify-between items-center"
          >
            <div class="flex items-center gap-2.5">
              <img ngSrc="icon.webp" alt="" width="16" height="16" class="opacity-30" />
              <span class="text-[10px] font-black text-text-muted uppercase tracking-widest"
                >Angular Helpers Search</span
              >
            </div>
            <div class="flex gap-4">
              <a
                routerLink="/docs"
                class="text-[10px] font-black text-primary hover:underline no-underline uppercase tracking-widest"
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
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private previousFocus: HTMLElement | null = null;

  private inputEl = viewChild<ElementRef<HTMLInputElement>>('searchInput');
  activeIndex = linkedSignal({
    source: () => [this.search.query(), this.search.isOpen()] as const,
    computation: () => 0,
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

    // Announce search result counts and empty states via role="status"
    effect(() => {
      if (!this.search.isOpen() || this.search.searching()) {
        return;
      }
      const query = this.search.query().trim();
      if (!query) {
        return;
      }
      const results = this.search.results();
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
    const results = this.search.results();
    if (results.length === 0) return;

    let nextIndex = this.activeIndex() + delta;
    if (nextIndex < 0) nextIndex = results.length - 1;
    if (nextIndex >= results.length) nextIndex = 0;

    this.activeIndex.set(nextIndex);
  }

  selectActiveResult() {
    const results = this.search.results();
    const index = this.activeIndex();
    if (results.length > 0 && index >= 0 && index < results.length) {
      this.router.navigateByUrl(results[index].url);
      this.close();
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
