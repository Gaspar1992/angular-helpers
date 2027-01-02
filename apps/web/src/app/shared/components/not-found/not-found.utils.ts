import type { SearchResult } from '../../../core/services/search.service';

const ROUTE_NOISE_TOKENS = new Set([
  'es',
  'docs',
  'demo',
  'blog',
  '404',
  'api',
  'page',
  'index',
  'html',
  'unknown',
  'missing',
  'invalid',
  'nonexistent',
  'not-found',
]);

const PACKAGE_DISPLAY_LABELS: Readonly<Record<string, string>> = {
  core: 'Core',
  'browser-web-apis': 'Browser Web APIs',
  security: 'Security',
  'worker-http': 'Worker HTTP',
  storage: 'Storage',
  openlayers: 'OpenLayers',
  yjs: 'Yjs',
  ai: 'AI',
  testing: 'Testing',
  schematics: 'Schematics',
};

export function normalizeDisplayPath(rawUrl: string): string {
  const withoutHashOrQuery = (rawUrl || '/').split(/[?#]/, 1)[0] || '/';
  let decoded = withoutHashOrQuery;
  try {
    decoded = decodeURIComponent(withoutHashOrQuery);
  } catch {
    decoded = withoutHashOrQuery;
  }
  return decoded.startsWith('/') ? decoded : `/${decoded}`;
}

export function extractUrlTokens(rawUrl: string): string[] {
  const cleanPath = normalizeDisplayPath(rawUrl);
  const segments = cleanPath
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean);

  const tokens: string[] = [];
  const seen = new Set<string>();

  for (const segment of segments) {
    const parts = segment
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .split(/[-_.\s]+/)
      .filter((part) => part.length >= 2 && !ROUTE_NOISE_TOKENS.has(part));

    for (const part of parts) {
      if (!seen.has(part)) {
        seen.add(part);
        tokens.push(part);
      }
    }
  }

  return tokens;
}

export function buildSuggestionQueries(rawUrl: string): string[] {
  const cleanPath = normalizeDisplayPath(rawUrl);
  const tokens = extractUrlTokens(cleanPath);
  const queries: string[] = [];
  const seen = new Set<string>();

  const pushQuery = (value: string) => {
    const normalized = value.trim().toLowerCase();
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      queries.push(normalized);
    }
  };

  if (tokens.length > 0) {
    pushQuery(tokens.join(' '));
  }

  // Last path segment tokens (most specific part of a deep docs/demo URL)
  const segments = cleanPath.split('/').filter(Boolean);
  const lastSegment = segments[segments.length - 1] ?? '';
  if (lastSegment) {
    const lastSegmentTokens = extractUrlTokens(`/${lastSegment}`);
    if (lastSegmentTokens.length > 0) {
      pushQuery(lastSegmentTokens.join(' '));
    }
  }

  // Individual meaningful tokens (longer first) to leverage fuzzy matching on typos
  const individualTokens = [...tokens].sort((a, b) => b.length - a.length);
  for (const token of individualTokens.slice(0, 4)) {
    pushQuery(token);
  }

  return queries;
}

export interface SuggestionBadgeLabels {
  readonly docs: string;
  readonly demo: string;
  readonly blog: string;
}

const DEFAULT_SUGGESTION_BADGE_LABELS: SuggestionBadgeLabels = {
  docs: 'Docs',
  demo: 'Demo',
  blog: 'Blog',
};

export function getFallbackSuggestionQuery(rawUrl: string): string {
  const normalizedPath = normalizeDisplayPath(rawUrl).toLowerCase();
  const cleanPath =
    normalizedPath === '/es'
      ? '/'
      : normalizedPath.startsWith('/es/')
        ? normalizedPath.slice('/es'.length)
        : normalizedPath;
  if (cleanPath.startsWith('/demo')) {
    return 'browser';
  }
  if (cleanPath.startsWith('/blog')) {
    return 'angular';
  }
  if (cleanPath.startsWith('/docs')) {
    return 'core';
  }
  return 'inject';
}

export function formatSuggestionBadge(
  result: SearchResult,
  labels: SuggestionBadgeLabels = DEFAULT_SUGGESTION_BADGE_LABELS,
): string {
  if (result.type === 'docs') {
    const parts = result.url.split('/').filter(Boolean);
    const pkgSlug = parts[1];
    if (pkgSlug && PACKAGE_DISPLAY_LABELS[pkgSlug]) {
      return `${labels.docs} · ${PACKAGE_DISPLAY_LABELS[pkgSlug]}`;
    }
    return labels.docs;
  }
  if (result.type === 'demo') {
    return labels.demo;
  }
  return labels.blog;
}
