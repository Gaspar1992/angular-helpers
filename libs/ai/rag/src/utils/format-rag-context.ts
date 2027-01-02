import type {
  AiCitation,
  AiVectorSearchResult,
  FormatRagContextOptions,
  ToRagCitationsOptions,
} from '../rag.types';

const DEFAULT_MAX_SNIPPET_LENGTH = 200;
const TITLE_METADATA_KEYS = [
  'title',
  'label',
  'source',
  'fileName',
  'filename',
  'name',
  'section',
] as const;
const URL_METADATA_KEYS = ['url', 'href', 'uri', 'link'] as const;

function readNonEmptyString(
  metadata: Record<string, unknown> | undefined,
  keys: readonly string[],
): string | undefined {
  if (!metadata) {
    return undefined;
  }
  for (let i = 0; i < keys.length; i += 1) {
    const value = metadata[keys[i]];
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed.length > 0) {
        return trimmed;
      }
    }
  }
  return undefined;
}

function readFiniteNonNegativeInt(
  metadata: Record<string, unknown> | undefined,
  keys: readonly string[],
): number | undefined {
  if (!metadata) {
    return undefined;
  }
  for (let i = 0; i < keys.length; i += 1) {
    const value = metadata[keys[i]];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      return Math.floor(value);
    }
  }
  return undefined;
}

function deriveFallbackTitle(id: string): string {
  const cleaned = id.replace(/#\d+$/, '').trim();
  return cleaned.length > 0 ? cleaned : id;
}

function buildCitationSnippet(content: string, maxLength: number): string {
  const normalized = content.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  if (maxLength <= 1) {
    return normalized.slice(0, Math.max(0, maxLength));
  }
  const budget = maxLength - 1;
  const slice = normalized.slice(0, budget);
  const lastSpace = slice.lastIndexOf(' ');
  const cutoff = lastSpace > Math.floor(budget * 0.5) ? slice.slice(0, lastSpace) : slice;
  return `${cutoff.trimEnd()}…`;
}

/**
 * Formats retrieved vector search results into a deterministic context block
 * suitable for grounding `injectChat()` or `injectAiAgent()` prompts.
 */
export function formatRagContext<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
>(
  results: readonly AiVectorSearchResult<TMetadata>[],
  options: FormatRagContextOptions = {},
): string {
  if (results.length === 0) {
    return '';
  }

  const separator = options.separator ?? '\n\n';
  const includeScore = options.includeScore ?? false;

  const entries = results.map((entry, idx) => {
    const scoreSuffix = includeScore ? ` (score: ${entry.score.toFixed(4)})` : '';
    return `[${idx + 1}] (${entry.document.id}${scoreSuffix})\n${entry.document.content}`;
  });

  const body = entries.join(separator);
  return options.header ? `${options.header}\n${body}` : body;
}

/**
 * Maps retrieved `AiVectorSearchResult` items into structured `AiCitation` records
 * populated with accessible titles, optional source URLs, normalized snippets, and
 * retrieval metadata (`score`, `rank`, plus original document metadata).
 */
export function toRagCitations<TMetadata extends Record<string, unknown> = Record<string, unknown>>(
  results: readonly AiVectorSearchResult<TMetadata>[],
  options: ToRagCitationsOptions<TMetadata> = {},
): readonly AiCitation[] {
  if (results.length === 0) {
    return [];
  }

  const maxSnippetLength =
    options.maxSnippetLength !== undefined &&
    Number.isFinite(options.maxSnippetLength) &&
    options.maxSnippetLength > 0
      ? Math.floor(options.maxSnippetLength)
      : DEFAULT_MAX_SNIPPET_LENGTH;

  return results.map((entry, idx): AiCitation => {
    const docMeta = entry.document.metadata;
    const customTitle = options.getTitle?.(entry, idx)?.trim();
    const title =
      customTitle && customTitle.length > 0
        ? customTitle
        : (readNonEmptyString(docMeta, TITLE_METADATA_KEYS) ??
          deriveFallbackTitle(entry.document.id));

    const customUrl = options.getUrl?.(entry, idx)?.trim();
    const url =
      customUrl && customUrl.length > 0
        ? customUrl
        : readNonEmptyString(docMeta, URL_METADATA_KEYS);

    const customSnippet = options.getSnippet?.(entry, idx);
    const snippet =
      customSnippet !== undefined
        ? customSnippet
        : buildCitationSnippet(entry.document.content, maxSnippetLength);

    const startIndex = readFiniteNonNegativeInt(docMeta, ['startIndex', 'start']);
    const endIndex = readFiniteNonNegativeInt(docMeta, ['endIndex', 'end']);

    const metadata: Record<string, unknown> = {
      ...docMeta,
      score: entry.score,
      rank: idx + 1,
    };

    return {
      id: entry.document.id,
      title,
      ...(url !== undefined ? { url } : {}),
      snippet,
      ...(startIndex !== undefined ? { startIndex } : {}),
      ...(endIndex !== undefined ? { endIndex } : {}),
      metadata,
    };
  });
}
