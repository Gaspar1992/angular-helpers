/// <reference lib="webworker" />
import {
  buildSearchIndex,
  DEFAULT_SEARCH_LIMIT,
  searchIndex,
  type SearchFilterCategory,
  type SearchResult,
} from '../app/core/search/search-index';

export type { SearchResult };

const index = buildSearchIndex();

self.addEventListener('message', (event: MessageEvent) => {
  const task = event.data;

  if (task && task.type === 'search') {
    const { q, category, limit } = (task.data || {}) as {
      q?: string;
      category?: SearchFilterCategory;
      limit?: number;
    };

    const results = searchIndex(index, q ?? '', {
      category,
      limit: limit ?? DEFAULT_SEARCH_LIMIT,
    });

    self.postMessage({
      id: task.id,
      type: 'search-result',
      data: results,
    });
  }
});
