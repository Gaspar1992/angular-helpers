export interface SearchResult {
  type: 'docs' | 'blog' | 'demo';
  title: string;
  description: string;
  url: string;
  icon: string;
  tags?: string[];
}

export function rankSearchResults(
  index: readonly SearchResult[],
  rawQuery: string,
  limit = 10,
): SearchResult[] {
  const query = rawQuery.toLowerCase().trim();
  if (!query) {
    return [];
  }

  return index
    .map((item) => {
      const title = item.title.toLowerCase();
      const desc = item.description.toLowerCase();
      const tags = (item.tags ?? []).map((t) => t.toLowerCase());
      let score = 0;

      if (title === query) score += 100;
      else if (title.startsWith(query)) score += 60;
      else if (title.includes(query)) score += 40;

      if (tags.some((t) => t === query)) score += 30;
      else if (tags.some((t) => t.includes(query))) score += 20;

      if (desc.includes(query)) score += 10;

      if (score > 0 && item.type === 'docs') score += 5;

      return { item, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item)
    .slice(0, limit);
}
