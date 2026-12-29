import { NgTemplateOutlet, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  PLATFORM_ID,
  RESPONSE_INIT,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';
import { SearchService, type SearchResult } from '../../../core/services/search.service';
import { SeoService } from '../../../core/services/seo.service';
import {
  buildSuggestionQueries,
  formatSuggestionBadge,
  getFallbackSuggestionQuery,
  normalizeDisplayPath,
} from './not-found.utils';

const MAX_SUGGESTIONS = 4;

@Component({
  selector: 'app-not-found',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, NgTemplateOutlet],
  template: `
    @if (scoped()) {
      <div
        class="relative flex-1 flex items-center justify-center px-4 py-12 sm:px-6 lg:px-8 overflow-x-clip"
        data-testid="not-found-view"
      >
        <ng-container *ngTemplateOutlet="contentTpl" />
      </div>
    } @else {
      <main
        id="main-content"
        class="relative min-h-[calc(100dvh-56px)] flex items-center justify-center bg-base-100 text-base-content px-4 py-16 sm:px-6 lg:px-8 overflow-x-clip"
        data-testid="not-found-view"
      >
        <ng-container *ngTemplateOutlet="contentTpl" />
      </main>
    }

    <ng-template #contentTpl>
      <div
        aria-hidden="true"
        class="pointer-events-none absolute -top-24 left-1/4 h-96 w-96 rounded-full bg-primary/10 blur-3xl"
      ></div>

      <div class="relative mx-auto w-full max-w-6xl">
        <div class="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-14">
          <!-- Left column: Error recovery details -->
          <section aria-labelledby="not-found-heading" class="lg:col-span-6 space-y-6">
            <div>
              <span
                class="inline-block font-mono text-xs font-semibold uppercase tracking-widest text-primary"
              >
                ERROR 404
              </span>
            </div>

            <div class="space-y-4">
              <h1
                id="not-found-heading"
                class="text-4xl font-bold tracking-tight text-base-content sm:text-5xl m-0"
              >
                Page not found
              </h1>
              <p class="max-w-lg text-base leading-relaxed text-text-secondary sm:text-lg m-0">
                We couldn't find a page at this address. The link may be outdated or the path may
                have moved.
              </p>
            </div>

            <div>
              <code
                data-testid="requested-url-pill"
                class="inline-block max-w-full break-all rounded-lg border border-border-subtle bg-base-200 px-3.5 py-1.5 font-mono text-xs text-base-content/90 sm:text-sm"
              >
                {{ requestedPath() }}
              </code>
            </div>

            <div class="flex flex-wrap items-center gap-3.5 pt-1">
              <button
                type="button"
                (click)="openSearch()"
                data-testid="not-found-search-btn"
                class="btn btn-primary rounded-lg px-5 text-sm font-semibold shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Search Docs
              </button>
              <a
                routerLink="/"
                data-testid="not-found-home-link"
                class="btn rounded-lg border border-border bg-base-200 px-5 text-sm font-medium text-base-content hover:border-primary/40 hover:bg-base-300/70 no-underline transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Back to Home
              </a>
            </div>

            <nav
              aria-label="Recovery destinations"
              class="flex flex-wrap items-center gap-4 pt-2 text-sm text-text-muted"
            >
              <a
                routerLink="/docs"
                class="text-text-muted hover:text-base-content no-underline transition-colors"
              >
                Docs
              </a>
              <!-- design-token-allow: decorative-contrast -->
              <span aria-hidden="true" class="text-base-content/20">·</span>
              <a
                routerLink="/demo"
                class="text-text-muted hover:text-base-content no-underline transition-colors"
              >
                Demo
              </a>
              <!-- design-token-allow: decorative-contrast -->
              <span aria-hidden="true" class="text-base-content/20">·</span>
              <a
                routerLink="/blog"
                class="text-text-muted hover:text-base-content no-underline transition-colors"
              >
                Blog
              </a>
            </nav>
          </section>

          <!-- Right column: Suggested matches card -->
          <section aria-labelledby="suggested-matches-heading" class="lg:col-span-6">
            <div
              class="overflow-hidden rounded-xl border border-border-subtle bg-base-200 shadow-2xl"
              data-testid="suggested-matches-card"
            >
              <div class="border-b border-border-subtle px-6 py-5">
                <h2
                  id="suggested-matches-heading"
                  class="text-base font-semibold text-base-content m-0"
                >
                  Suggested matches
                </h2>
                <p class="mt-1 text-sm text-text-muted m-0">Closest pages matching your URL</p>
              </div>

              <div class="divide-y divide-border-subtle" aria-live="polite">
                @if (loadingSuggestions()) {
                  <div class="px-6 py-5 text-sm text-text-muted" data-testid="suggestions-loading">
                    Finding closest matches…
                  </div>
                } @else if (suggestions().length > 0) {
                  @for (
                    item of suggestions();
                    track item.id ?? item.url + '#' + (item.fragment ?? '')
                  ) {
                    <a
                      [routerLink]="item.url"
                      [fragment]="item.fragment"
                      data-testid="suggested-match-row"
                      class="group flex items-center justify-between gap-4 px-6 py-5 hover:bg-base-content/5 transition-colors no-underline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                    >
                      <div class="min-w-0 space-y-1">
                        <div class="flex flex-wrap items-center gap-2.5">
                          <span
                            class="text-sm font-semibold text-base-content group-hover:text-primary transition-colors"
                          >
                            {{ item.title }}
                          </span>
                          <span
                            class="inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium"
                            [class.border-primary/25]="item.type === 'docs'"
                            [class.bg-primary/10]="item.type === 'docs'"
                            [class.text-primary]="item.type === 'docs'"
                            [class.border-border-subtle]="item.type !== 'docs'"
                            [class.bg-base-content/5]="item.type !== 'docs'"
                            [class.text-text-secondary]="item.type !== 'docs'"
                          >
                            {{ formatBadge(item) }}
                          </span>
                        </div>
                        <p class="truncate font-mono text-xs text-text-muted m-0">
                          {{ item.url }}
                        </p>
                      </div>
                      <svg
                        aria-hidden="true"
                        class="h-4 w-4 shrink-0 text-text-muted group-hover:translate-x-0.5 group-hover:text-base-content transition-all"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        viewBox="0 0 24 24"
                      >
                        <path
                          d="M9 5l7 7-7 7"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        ></path>
                      </svg>
                    </a>
                  }
                } @else {
                  <div class="px-6 py-5 text-sm text-text-muted" data-testid="suggestions-empty">
                    No close matches were found for this URL. Use Search Docs or explore a section
                    from the links on the left.
                  </div>
                }
              </div>
            </div>
          </section>
        </div>
      </div>
    </ng-template>
  `,
})
export class NotFoundComponent {
  readonly scoped = input<boolean>(false);
  readonly requestedPathOverride = input<string | undefined>(undefined);

  private readonly router = inject(Router);
  private readonly search = inject(SearchService);
  private readonly seo = inject(SeoService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  private readonly responseInit = inject(RESPONSE_INIT, { optional: true });

  protected readonly suggestions = signal<SearchResult[]>([]);
  protected readonly loadingSuggestions = signal(false);

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  protected readonly requestedPath = computed(() =>
    normalizeDisplayPath(this.requestedPathOverride() ?? this.currentUrl()),
  );

  private requestSequence = 0;

  constructor() {
    if (this.responseInit) {
      this.responseInit.status = 404;
    }

    effect(() => {
      const path = this.requestedPath();
      this.seo.setNotFound(path);

      if (isPlatformBrowser(this.platformId)) {
        void this.loadSuggestions(path);
      }
    });

    this.destroyRef.onDestroy(() => {
      this.requestSequence++;
      if (isPlatformBrowser(this.platformId)) {
        this.seo.clearRobots();
      }
    });
  }

  protected openSearch(): void {
    this.search.open();
  }

  protected formatBadge(result: SearchResult): string {
    return formatSuggestionBadge(result);
  }

  private async loadSuggestions(path: string): Promise<void> {
    const reqId = ++this.requestSequence;
    this.loadingSuggestions.set(true);

    try {
      const queries = buildSuggestionQueries(path);
      const collected: SearchResult[] = [];
      const seenUrls = new Set<string>();

      for (const query of queries) {
        if (reqId !== this.requestSequence || collected.length >= MAX_SUGGESTIONS) {
          break;
        }
        const matches = await this.search.searchSuggestions(query, MAX_SUGGESTIONS);
        for (const match of matches) {
          if (!seenUrls.has(match.url)) {
            seenUrls.add(match.url);
            collected.push(match);
            if (collected.length >= MAX_SUGGESTIONS) {
              break;
            }
          }
        }
      }

      if (reqId === this.requestSequence && collected.length === 0) {
        const fallbackQuery = getFallbackSuggestionQuery(path);
        const fallbackMatches = await this.search.searchSuggestions(fallbackQuery, MAX_SUGGESTIONS);
        for (const match of fallbackMatches) {
          if (!seenUrls.has(match.url)) {
            seenUrls.add(match.url);
            collected.push(match);
            if (collected.length >= MAX_SUGGESTIONS) {
              break;
            }
          }
        }
      }

      if (reqId === this.requestSequence) {
        this.suggestions.set(collected);
      }
    } finally {
      if (reqId === this.requestSequence) {
        this.loadingSuggestions.set(false);
      }
    }
  }
}
