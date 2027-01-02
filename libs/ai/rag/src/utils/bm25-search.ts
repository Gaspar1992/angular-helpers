import type { AiHybridSearchOptions, AiVectorDocument, AiVectorSearchResult } from '../rag.types';

const DEFAULT_RRF_K = 60;
const DEFAULT_BM25_K1 = 1.5;
const DEFAULT_BM25_B = 0.75;
const TOKEN_REGEX = /[\p{L}\p{N}_]+/gu;

export interface ResolvedHybridOptions {
  readonly queryText: string;
  readonly vectorWeight: number;
  readonly lexicalWeight: number;
  readonly rrfK: number;
  readonly bm25K1: number;
  readonly bm25B: number;
}

/** Tokenizes text into normalized lowercase lexical terms preserving identifiers and error codes. */
export function tokenizeForBm25(text: string): string[] {
  const matches = text.toLowerCase().match(TOKEN_REGEX);
  return matches ?? [];
}

/** Normalizes optional `hybrid` and `queryText` query options into resolved numeric parameters. */
export function resolveHybridOptions(
  hybrid: boolean | AiHybridSearchOptions | undefined,
  queryText: string | undefined,
): ResolvedHybridOptions | null {
  if (!hybrid) {
    return null;
  }

  const config = typeof hybrid === 'object' ? hybrid : {};
  const resolvedQueryText = (config.queryText ?? queryText ?? '').trim();
  if (resolvedQueryText.length === 0) {
    return null;
  }

  const vectorWeight =
    config.vectorWeight !== undefined &&
    Number.isFinite(config.vectorWeight) &&
    config.vectorWeight >= 0
      ? config.vectorWeight
      : 1;
  const lexicalWeight =
    config.lexicalWeight !== undefined &&
    Number.isFinite(config.lexicalWeight) &&
    config.lexicalWeight >= 0
      ? config.lexicalWeight
      : 1;
  const rrfK =
    config.rrfK !== undefined && Number.isFinite(config.rrfK) && config.rrfK >= 0
      ? config.rrfK
      : DEFAULT_RRF_K;
  const bm25K1 =
    config.bm25K1 !== undefined && Number.isFinite(config.bm25K1) && config.bm25K1 >= 0
      ? config.bm25K1
      : DEFAULT_BM25_K1;
  const bm25B =
    config.bm25B !== undefined &&
    Number.isFinite(config.bm25B) &&
    config.bm25B >= 0 &&
    config.bm25B <= 1
      ? config.bm25B
      : DEFAULT_BM25_B;

  return {
    queryText: resolvedQueryText,
    vectorWeight,
    lexicalWeight,
    rrfK,
    bm25K1,
    bm25B,
  };
}

function compareByScoreDescThenId<TMetadata extends Record<string, unknown>>(
  a: AiVectorSearchResult<TMetadata>,
  b: AiVectorSearchResult<TMetadata>,
): number {
  if (b.score !== a.score) {
    return b.score - a.score;
  }
  return a.document.id.localeCompare(b.document.id);
}

/**
 * Computes Okapi BM25 scores (with non-negative Lucene-smoothed IDF) for a set of candidate
 * documents and combines them with vector similarity rankings via Reciprocal Rank Fusion (RRF).
 */
export function fuseHybridBm25AndVector<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
>(
  vectorCandidates: readonly AiVectorSearchResult<TMetadata>[],
  options: ResolvedHybridOptions,
): AiVectorSearchResult<TMetadata>[] {
  const queryTokens = tokenizeForBm25(options.queryText);
  if (queryTokens.length === 0 || vectorCandidates.length === 0) {
    return [...vectorCandidates].sort(compareByScoreDescThenId);
  }

  const uniqueQueryTerms = Array.from(new Set(queryTokens));
  const docCount = vectorCandidates.length;

  // Build per-document term frequency maps and document lengths
  const docTermFreqs: Map<string, number>[] = [];
  const docLengths: number[] = [];
  const docFreqs = new Map<string, number>();
  let totalLength = 0;

  for (let i = 0; i < docCount; i += 1) {
    const tokens = tokenizeForBm25(vectorCandidates[i].document.content);
    const tf = new Map<string, number>();
    for (let j = 0; j < tokens.length; j += 1) {
      const term = tokens[j];
      tf.set(term, (tf.get(term) ?? 0) + 1);
    }
    docTermFreqs.push(tf);
    docLengths.push(tokens.length);
    totalLength += tokens.length;

    for (let q = 0; q < uniqueQueryTerms.length; q += 1) {
      const qTerm = uniqueQueryTerms[q];
      if (tf.has(qTerm)) {
        docFreqs.set(qTerm, (docFreqs.get(qTerm) ?? 0) + 1);
      }
    }
  }

  const avgDocLength = totalLength / docCount;
  const lexicalCandidates: AiVectorSearchResult<TMetadata>[] = [];

  if (avgDocLength > 0 && docFreqs.size > 0) {
    const { bm25K1, bm25B } = options;
    for (let i = 0; i < docCount; i += 1) {
      const tf = docTermFreqs[i];
      const dl = docLengths[i];
      let bm25Score = 0;

      for (let q = 0; q < uniqueQueryTerms.length; q += 1) {
        const term = uniqueQueryTerms[q];
        const freq = tf.get(term);
        if (freq === undefined || freq === 0) {
          continue;
        }
        const df = docFreqs.get(term) ?? 0;
        const idf = Math.log(1 + (docCount - df + 0.5) / (df + 0.5));
        const denom = freq + bm25K1 * (1 - bm25B + bm25B * (dl / avgDocLength));
        bm25Score += idf * ((freq * (bm25K1 + 1)) / denom);
      }

      if (bm25Score > 0) {
        lexicalCandidates.push({
          document: vectorCandidates[i].document,
          score: bm25Score,
        });
      }
    }
  }

  const sortedVector = [...vectorCandidates].sort(compareByScoreDescThenId);
  const sortedLexical = lexicalCandidates.sort(compareByScoreDescThenId);

  const fusedScores = new Map<string, { document: AiVectorDocument<TMetadata>; score: number }>();
  const { rrfK, vectorWeight, lexicalWeight } = options;

  for (let i = 0; i < sortedVector.length; i += 1) {
    const doc = sortedVector[i].document;
    const vectorRrf = vectorWeight / (rrfK + (i + 1));
    fusedScores.set(doc.id, { document: doc, score: vectorRrf });
  }

  for (let i = 0; i < sortedLexical.length; i += 1) {
    const doc = sortedLexical[i].document;
    const lexicalRrf = lexicalWeight / (rrfK + (i + 1));
    const existing = fusedScores.get(doc.id);
    if (existing) {
      existing.score += lexicalRrf;
    } else {
      fusedScores.set(doc.id, { document: doc, score: lexicalRrf });
    }
  }

  return Array.from(fusedScores.values()).sort(compareByScoreDescThenId);
}
