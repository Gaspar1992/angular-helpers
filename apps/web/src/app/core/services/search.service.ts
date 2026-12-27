import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  finalize,
  from,
  of,
  switchMap,
  tap,
} from 'rxjs';
import { injectWorkerPool, injectPlatform } from '@angular-helpers/core';
import { AngularVersion, DocsVersionService } from '../../docs/services/docs-version.service';
import type {
  SearchFilterCategory,
  SearchIndexEntry,
  SearchResult,
  SearchResultKind,
} from '../search/search-index';

export type { SearchFilterCategory, SearchResult, SearchResultKind };

interface LoadedSearchEngine {
  index: SearchIndexEntry[];
  search: (
    entries: readonly SearchIndexEntry[],
    rawQuery: string,
    options?: { limit?: number; category?: SearchFilterCategory },
  ) => SearchResult[];
}

@Injectable({
  providedIn: 'root',
})
export class SearchService {
  private readonly docsVersion = inject(DocsVersionService);

  readonly isOpen = signal(false);
  readonly query = signal('');
  readonly searching = signal(false);
  private readonly settledQueryState = signal('');
  readonly settledQuery = this.settledQueryState.asReadonly();

  private normalizeQuery(q: string): string {
    return q.toLowerCase().trim();
  }

  private enginePromise: Promise<LoadedSearchEngine> | null = null;
  private v21ExcludedRoutesPromise: Promise<ReadonlySet<string>> | null = null;
  private readonly v21ExcludedRoutes = signal<ReadonlySet<string> | null>(null);

  constructor() {
    effect(() => {
      if (this.docsVersion.version() === AngularVersion.v21) {
        void this.ensureV21ExcludedRoutes();
      }
    });
  }

  private ensureV21ExcludedRoutes(): Promise<ReadonlySet<string>> {
    if (!this.v21ExcludedRoutesPromise) {
      this.v21ExcludedRoutesPromise = import('../../docs/config/docs-nav.data').then((mod) => {
        const excluded = new Set(
          mod.DOCS_NAV_LIBRARIES.flatMap((lib) =>
            lib.sections.flatMap((section) =>
              section.items
                .filter((item) => item.experimental || item.since === AngularVersion.v22)
                .map((item) => item.route),
            ),
          ),
        );
        this.v21ExcludedRoutes.set(excluded);
        return excluded;
      });
    }
    return this.v21ExcludedRoutesPromise;
  }

  private loadSearchEngine(): Promise<LoadedSearchEngine> {
    if (!this.enginePromise) {
      this.enginePromise = import('../search/search-index').then((mod) => ({
        index: mod.buildSearchIndex(),
        search: mod.searchIndex,
      }));
    }
    return this.enginePromise;
  }

  private readonly pool = (() => {
    const { document } = injectPlatform();
    const workerUrl = document
      ? new URL('assets/workers/search.worker.js', document.baseURI)
      : new URL('assets/workers/search.worker.js', 'https://example.com');

    return injectWorkerPool(workerUrl, {
      defaultTimeout: 5000,
      lazy: true,
      fallbackExecutor: async (type, data) => {
        if (type !== 'search') {
          throw new Error(`Unknown task type: ${type}`);
        }
        const { q, category, limit } = (data ?? {}) as {
          q?: string;
          category?: SearchFilterCategory;
          limit?: number;
        };
        const query = (q || '').trim();
        if (!query) return [];

        const engine = await this.loadSearchEngine();
        return engine.search(engine.index, query, { category, limit });
      },
    });
  })();

  private readonly rawResults = toSignal(
    toObservable(this.query).pipe(
      tap((q) => {
        const normalized = this.normalizeQuery(q);
        if (!normalized) {
          this.searching.set(false);
          this.settledQueryState.set('');
          return;
        }
        this.searching.set(normalized !== this.settledQueryState());
      }),
      debounceTime(150),
      distinctUntilChanged(
        (prev, curr) => prev === curr && this.normalizeQuery(curr) === this.settledQueryState(),
      ),
      switchMap((q) => {
        const query = this.normalizeQuery(q);
        if (!query) {
          this.settledQueryState.set('');
          this.searching.set(false);
          return of([]);
        }
        this.searching.set(true);
        return from(this.pool.execute<SearchResult[]>('search', { q })).pipe(
          tap(() => {
            const current = this.normalizeQuery(this.query());
            if (!current) {
              this.settledQueryState.set('');
              this.searching.set(false);
              return;
            }
            this.settledQueryState.set(query);
            this.searching.set(current !== query);
          }),
          catchError((error) => {
            // oxlint-disable-next-line no-console
            console.error('Search worker error:', error);
            const current = this.normalizeQuery(this.query());
            if (!current) {
              this.settledQueryState.set('');
              this.searching.set(false);
            } else {
              this.settledQueryState.set(query);
              this.searching.set(current !== query);
            }
            return of([]);
          }),
          finalize(() => {
            const current = this.normalizeQuery(this.query());
            if (!current || current === this.settledQueryState()) {
              this.searching.set(false);
            }
          }),
        );
      }),
    ),
    { initialValue: [] },
  );

  readonly results = computed<SearchResult[]>(() =>
    this.filterResultsForVersion(
      this.rawResults(),
      this.docsVersion.version(),
      this.v21ExcludedRoutes(),
    ),
  );

  open(): void {
    this.pool.warmUp();
    this.isOpen.set(true);
    this.query.set('');
  }

  close(): void {
    this.isOpen.set(false);
  }

  toggle(): void {
    if (this.isOpen()) {
      this.close();
    } else {
      this.open();
    }
  }

  async searchSuggestions(rawQuery: string, limit = 4): Promise<SearchResult[]> {
    const query = rawQuery.trim();
    if (!query) {
      return [];
    }
    try {
      const results = await this.pool.execute<SearchResult[]>('search', { q: query, limit });
      const version = this.docsVersion.version();
      const excluded = version === AngularVersion.v21 ? await this.ensureV21ExcludedRoutes() : null;
      return this.filterResultsForVersion(results, version, excluded);
    } catch {
      return [];
    }
  }

  private filterResultsForVersion(
    items: readonly SearchResult[],
    version: AngularVersion,
    excluded: ReadonlySet<string> | null,
  ): SearchResult[] {
    if (version !== AngularVersion.v21) {
      return items as SearchResult[];
    }
    if (!excluded) {
      return [];
    }
    return items.filter((item) => !excluded.has(item.url));
  }
}
