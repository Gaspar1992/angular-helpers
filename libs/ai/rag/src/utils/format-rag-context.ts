import type { AiVectorSearchResult, FormatRagContextOptions } from '../rag.types';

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
