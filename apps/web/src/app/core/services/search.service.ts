import { Injectable, computed, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Subject, from, merge, of } from 'rxjs';
import {
  switchMap,
  catchError,
  tap,
  debounceTime,
  distinctUntilChanged,
  map,
} from 'rxjs/operators';
import { injectWorkerPool, injectPlatform } from '@angular-helpers/core';
import { PACKAGES } from '../config/packages.data';
import { rankSearchResults, type SearchResult } from './search-ranking';

export type { SearchResult };
export type SearchStatus = 'idle' | 'loading' | 'ready' | 'error';

const packageUrls = new Set(PACKAGES.map((p) => p.docsLink));
const packageIcons = new Map(PACKAGES.map((p) => [p.name, p.icon]));

@Injectable({
  providedIn: 'root',
})
export class SearchService {
  readonly isOpen = signal(false);
  readonly query = signal('');
  readonly status = signal<SearchStatus>('idle');
  readonly errorMessage = signal<string | null>(null);
  readonly searching = computed(() => this.status() === 'loading');

  private readonly retryTrigger$ = new Subject<void>();

  private readonly index: SearchResult[] = [
    // Packages / Docs available synchronously
    ...PACKAGES.map((p) => ({
      type: 'docs' as const,
      title: p.name,
      description: p.tagline,
      url: p.docsLink,
      icon: p.icon,
      tags: p.highlights,
    })),
  ];

  private loadedExtra = false;
  private extraIndexPromise: Promise<void> | null = null;

  protected importExtraIndexData() {
    return Promise.all([
      import('../../docs/config/docs-nav.data'),
      import('../../blog/config/posts.data'),
      import('../../demo/config/demo.config'),
    ]);
  }

  protected loadExtraIndex(): Promise<void> {
    if (this.loadedExtra) {
      return Promise.resolve();
    }
    if (this.extraIndexPromise) {
      return this.extraIndexPromise;
    }

    this.extraIndexPromise = (async () => {
      try {
        const [{ DOCS_NAV_LIBRARIES }, { BLOG_POSTS }, { PUBLIC_DEMO_SECTIONS }] =
          await this.importExtraIndexData();

        this.index.push(
          ...DOCS_NAV_LIBRARIES.flatMap((lib) =>
            lib.sections.flatMap((section) =>
              section.items
                .filter((item) => !packageUrls.has(item.route))
                .map((item) => ({
                  type: 'docs' as const,
                  title: item.label,
                  description: `${lib.label} — ${section.title}`,
                  url: item.route,
                  icon: packageIcons.get(lib.id) ?? '📘',
                  tags: [
                    lib.id,
                    lib.label,
                    section.title,
                    ...(item.hasFn ? ['inject', 'function'] : []),
                    ...(item.experimental ? ['experimental'] : []),
                  ],
                })),
            ),
          ),
          ...BLOG_POSTS.map((post) => ({
            type: 'blog' as const,
            title: post.title,
            description: post.excerpt,
            url: `/blog/${post.slug}`,
            icon: '📄',
            tags: post.tags,
          })),
          ...PUBLIC_DEMO_SECTIONS.map((demo) => ({
            type: 'demo' as const,
            title: demo.title,
            description: demo.description,
            url: demo.path,
            icon: demo.icon,
            tags: [demo.packageName],
          })),
        );
        this.loadedExtra = true;
      } finally {
        this.extraIndexPromise = null;
      }
    })();

    return this.extraIndexPromise;
  }

  private readonly pool = (() => {
    const { document } = injectPlatform();
    const workerUrl = document
      ? new URL('assets/workers/search.worker.js', document.baseURI)
      : new URL('assets/workers/search.worker.js', 'https://example.com');

    return injectWorkerPool(workerUrl, {
      defaultTimeout: 5000,
      fallbackExecutor: async (type, data) => {
        if (type !== 'search') {
          throw new Error(`Unknown task type: ${type}`);
        }
        const { q } = (data ?? {}) as { q?: string };
        const query = (q || '').toLowerCase().trim();
        if (!query) return [];

        void this.loadExtraIndex().catch(() => undefined);
        return rankSearchResults(this.index, query, 10);
      },
    });
  })();

  readonly results = toSignal(
    merge(
      toObservable(this.query).pipe(debounceTime(150), distinctUntilChanged()),
      this.retryTrigger$.pipe(map(() => this.query())),
    ).pipe(
      switchMap((q) => {
        const query = q.toLowerCase().trim();
        if (!query) {
          this.status.set('idle');
          this.errorMessage.set(null);
          return of([]);
        }
        this.status.set('loading');
        this.errorMessage.set(null);
        return from(this.pool.execute<SearchResult[]>('search', { q })).pipe(
          tap(() => {
            this.status.set('ready');
            this.errorMessage.set(null);
          }),
          catchError((error: unknown) => {
            console.error('Search worker error:', error);
            this.status.set('error');
            this.errorMessage.set(
              error instanceof Error && error.message
                ? error.message
                : 'Search failed. Please try again.',
            );
            return of([]);
          }),
        );
      }),
    ),
    { initialValue: [] },
  );

  open(): void {
    void this.loadExtraIndex().catch(() => undefined);
    this.isOpen.set(true);
    this.query.set('');
    this.status.set('idle');
    this.errorMessage.set(null);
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

  clearQuery(): void {
    this.query.set('');
    this.status.set('idle');
    this.errorMessage.set(null);
  }

  retry(): void {
    void this.loadExtraIndex().catch(() => undefined);
    if (this.query().trim()) {
      this.retryTrigger$.next();
    }
  }
}
