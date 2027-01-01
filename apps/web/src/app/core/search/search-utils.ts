export type SearchResultType = 'docs' | 'blog' | 'demo';

export type SearchResultKind =
  | 'function'
  | 'service'
  | 'method'
  | 'input'
  | 'output'
  | 'guide'
  | 'blog'
  | 'demo';

export type SearchFilterCategory =
  | 'all'
  | 'functions'
  | 'services'
  | 'methods'
  | 'guides'
  | 'demos';

export interface SearchResult {
  id?: string;
  type: SearchResultType;
  kind?: SearchResultKind;
  category?: Exclude<SearchFilterCategory, 'all'>;
  packageId?: string;
  symbolName?: string;
  subtitle?: string;
  title: string;
  description: string;
  snippet?: string;
  url: string;
  fragment?: string;
  queryParams?: Record<string, string>;
  icon: string;
  tags?: string[];
  lang?: 'en' | 'es';
}

export interface HighlightSegment {
  text: string;
  highlighted: boolean;
}

export const SUGGESTED_SEARCH_QUERIES: readonly string[] = [
  'injectBattery',
  'injectClipboard',
  'injectWorkerPool',
  'injectStorageSignal',
  'WebCryptoService',
  'OlMapComponent',
];

/**
 * Splits plain text into highlighted and non-highlighted segments without using HTML strings.
 */
export function splitHighlightSegments(text: string, rawQuery: string): HighlightSegment[] {
  if (!text) {
    return [];
  }
  const normalizedQuery = (rawQuery ?? '').trim().toLowerCase().replace(/\(\)$/, '');
  if (!normalizedQuery) {
    return [{ text, highlighted: false }];
  }

  const tokens = normalizedQuery
    .split(/\s+/)
    .filter((token) => token.length >= 2)
    .sort((a, b) => b.length - a.length);

  if (tokens.length === 0) {
    return [{ text, highlighted: false }];
  }

  const lower = text.toLowerCase();
  const ranges: Array<[number, number]> = [];

  for (const token of tokens) {
    let searchFrom = 0;
    while (searchFrom < lower.length) {
      const idx = lower.indexOf(token, searchFrom);
      if (idx === -1) break;
      ranges.push([idx, idx + token.length]);
      searchFrom = idx + token.length;
    }
  }

  if (ranges.length === 0) {
    return [{ text, highlighted: false }];
  }

  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);

  const merged: Array<[number, number]> = [ranges[0]];
  for (let i = 1; i < ranges.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = ranges[i];
    if (curr[0] <= prev[1]) {
      prev[1] = Math.max(prev[1], curr[1]);
    } else {
      merged.push(curr);
    }
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), highlighted: false });
    }
    segments.push({ text: text.slice(start, end), highlighted: true });
    cursor = end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), highlighted: false });
  }

  return segments;
}
