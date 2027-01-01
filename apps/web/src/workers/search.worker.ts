/// <reference lib="webworker" />
import {
  buildSearchIndex,
  DEFAULT_SEARCH_LIMIT,
  searchIndexWithMeta,
  type SearchFilterCategory,
  type SearchResponse,
  type SearchResult,
} from '../app/core/search/search-index';
import type { AngularVersion } from '../app/docs/models/angular-version.model';

export type { SearchResponse, SearchResult };

const index = buildSearchIndex();

self.addEventListener('message', (event: MessageEvent) => {
  const task = event.data;

  if (task && task.type === 'search') {
    const { q, category, packageId, version, limit } = (task.data || {}) as {
      q?: string;
      category?: SearchFilterCategory;
      packageId?: string;
      version?: AngularVersion;
      limit?: number;
    };

    const response = searchIndexWithMeta(index, q ?? '', {
      category,
      packageId,
      version,
      limit: limit ?? DEFAULT_SEARCH_LIMIT,
    });

    self.postMessage({
      id: task.id,
      type: 'search-result',
      data: response,
    });
  }
});
