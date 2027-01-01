import { Injectable, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
  catchError,
  combineLatest,
  debounce,
  distinctUntilChanged,
  finalize,
  from,
  map,
  of,
  switchMap,
  tap,
  timer,
} from 'rxjs';
import { injectWorkerPool, injectPlatform } from '@angular-helpers/core';
import { AngularVersion, DocsVersionService } from '../../docs/services/docs-version.service';
import type {
  SearchFilterCategory,
  SearchIndexEntry,
  SearchOptions,
  SearchResponse,
  SearchResult,
  SearchResultKind,
} from '../search/search-index';

export type { SearchFilterCategory, SearchResponse, SearchResult, SearchResultKind };

interface LoadedSearchEngine {
  index: SearchIndexEntry[];
  searchWithMeta: (
    entries: readonly SearchIndexEntry[],
    rawQuery: string,
    options?: SearchOptions,
  ) => SearchResponse;
}

const EMPTY_SEARCH_RESPONSE: SearchResponse = { results: [], unfilteredCount: 0 };

@Injectable({
  providedIn: 'root',
})
export class SearchService {
  private readonly docsVersion = inject(DocsVersionService);

  readonly isOpen = signal(false);
  readonly query = signal('');
  readonly category = signal<SearchFilterCategory>('all');
  readonly packageId = signal<string>('all');
  readonly searching = signal(false);
  private readonly settledQueryState = signal('');
  readonly settledQuery = this.settledQueryState.asReadonly();
  private settledRequestKey = '';

  private normalizeQuery(q: string): string {
    return q.toLowerCase().trim();
  }

  private buildRequestKey(
    q: string,
    category: SearchFilterCategory,
    packageId: string,
    version: AngularVersion,
  ): string {
    const normalized = this.normalizeQuery(q);
    return normalized ? `${normalized}|${category}|${packageId}|${version}` : '';
  }

  private currentRequestKey(): string {
    return this.buildRequestKey(
      this.query(),
      this.category(),
      this.packageId(),
      this.docsVersion.version(),
    );
  }

  private normalizeSearchResponse(
    response: SearchResponse | SearchResult[] | null | undefined,
  ): SearchResponse {
    if (Array.isArray(response)) {
      return { results: response, unfilteredCount: response.length };
    }
    if (response && Array.isArray(response.results)) {
      return {
        results: response.results,
        unfilteredCount:
          typeof response.unfilteredCount === 'number'
            ? response.unfilteredCount
            : response.results.length,
      };
    }
    return EMPTY_SEARCH_RESPONSE;
  }

  private enginePromise: Promise<LoadedSearchEngine> | null = null;

  private loadSearchEngine(): Promise<LoadedSearchEngine> {
    if (!this.enginePromise) {
      this.enginePromise = import('../search/search-index').then((mod) => ({
        index: mod.buildSearchIndex(),
        searchWithMeta: mod.searchIndexWithMeta,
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
        const { q, category, packageId, version, limit } = (data ?? {}) as {
          q?: string;
          category?: SearchFilterCategory;
          packageId?: string;
          version?: AngularVersion;
          limit?: number;
        };
        const query = (q || '').trim();
        if (!query) return EMPTY_SEARCH_RESPONSE;

        const engine = await this.loadSearchEngine();
        return engine.searchWithMeta(engine.index, query, { category, packageId, version, limit });
      },
    });
  })();

  private readonly debouncedQuery$ = toObservable(this.query).pipe(
    tap((q) => {
      const normalized = this.normalizeQuery(q);
      if (!normalized) {
        this.searching.set(false);
        this.settledQueryState.set('');
        this.settledRequestKey = '';
        return;
      }
      const nextKey = this.buildRequestKey(
        q,
        this.category(),
        this.packageId(),
        this.docsVersion.version(),
      );
      this.searching.set(nextKey !== this.settledRequestKey);
    }),
    debounce((q) => (this.normalizeQuery(q) ? timer(150) : of(0))),
  );

  private readonly searchResponse = toSignal(
    combineLatest([
      this.debouncedQuery$,
      toObservable(this.category),
      toObservable(this.packageId),
      toObservable(this.docsVersion.version),
    ]).pipe(
      map(([q, category, packageId, version]) => ({ q, category, packageId, version })),
      distinctUntilChanged(
        (prev, curr) =>
          prev.q === curr.q &&
          prev.category === curr.category &&
          prev.packageId === curr.packageId &&
          prev.version === curr.version &&
          this.buildRequestKey(curr.q, curr.category, curr.packageId, curr.version) ===
            this.settledRequestKey,
      ),
      switchMap(({ q, category, packageId, version }) => {
        const query = this.normalizeQuery(q);
        if (!query) {
          this.settledQueryState.set('');
          this.settledRequestKey = '';
          this.searching.set(false);
          return of(EMPTY_SEARCH_RESPONSE);
        }
        const requestKey = this.buildRequestKey(q, category, packageId, version);
        this.searching.set(true);
        return from(
          this.pool.execute<SearchResponse | SearchResult[]>('search', {
            q,
            category,
            packageId,
            version,
          }),
        ).pipe(
          map((response) => this.normalizeSearchResponse(response)),
          tap(() => {
            const currentKey = this.currentRequestKey();
            if (!currentKey) {
              this.settledQueryState.set('');
              this.settledRequestKey = '';
              this.searching.set(false);
              return;
            }
            this.settledQueryState.set(query);
            this.settledRequestKey = requestKey;
            this.searching.set(currentKey !== requestKey);
          }),
          catchError((error) => {
            // oxlint-disable-next-line no-console
            console.error('Search worker error:', error);
            const currentKey = this.currentRequestKey();
            if (!currentKey) {
              this.settledQueryState.set('');
              this.settledRequestKey = '';
              this.searching.set(false);
            } else {
              this.settledQueryState.set(query);
              this.settledRequestKey = requestKey;
              this.searching.set(currentKey !== requestKey);
            }
            return of(EMPTY_SEARCH_RESPONSE);
          }),
          finalize(() => {
            const currentKey = this.currentRequestKey();
            if (!currentKey || currentKey === this.settledRequestKey) {
              this.searching.set(false);
            }
          }),
        );
      }),
    ),
    { initialValue: EMPTY_SEARCH_RESPONSE },
  );

  readonly results = computed<SearchResult[]>(() => this.searchResponse().results);
  readonly unfilteredCount = computed<number>(() => this.searchResponse().unfilteredCount);

  open(): void {
    this.pool.warmUp();
    this.isOpen.set(true);
    this.query.set('');
    this.category.set('all');
    this.packageId.set('all');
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
      const response = await this.pool.execute<SearchResponse | SearchResult[]>('search', {
        q: query,
        limit,
        version: this.docsVersion.version(),
      });
      return this.normalizeSearchResponse(response).results;
    } catch {
      return [];
    }
  }
}
