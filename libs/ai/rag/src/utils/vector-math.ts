import type { AiEmbeddingOutputFormat, AiEmbeddingVector } from '@angular-helpers/ai';

/**
 * Computes the dot product of two equal-length numeric vectors.
 * Throws a `RangeError` if the vectors have different dimensions.
 */
export function dotProduct(a: AiEmbeddingVector, b: AiEmbeddingVector): number {
  if (a.length !== b.length) {
    throw new RangeError(
      `dotProduct: vector dimensions must match (received ${a.length} and ${b.length}).`,
    );
  }
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    sum += a[i] * b[i];
  }
  return sum;
}

/**
 * Computes the Euclidean (L2) norm of a numeric vector.
 */
export function vectorMagnitude(vector: AiEmbeddingVector): number {
  let sumSquares = 0;
  for (let i = 0; i < vector.length; i += 1) {
    const value = vector[i];
    sumSquares += value * value;
  }
  return Math.sqrt(sumSquares);
}

/**
 * Returns an L2-normalized copy of `vector` in either `Float32Array` (default) or `number[]` format.
 * Zero-magnitude vectors are returned unchanged without producing `NaN`.
 */
export function normalizeVector(
  vector: AiEmbeddingVector,
  outputFormat: AiEmbeddingOutputFormat = 'float32',
): Float32Array | number[] {
  const magnitude = vectorMagnitude(vector);
  const length = vector.length;

  if (outputFormat === 'number-array') {
    if (magnitude === 0) {
      return Array.from({ length }, () => 0);
    }
    return Array.from({ length }, (_, i) => vector[i] / magnitude);
  }

  const out = new Float32Array(length);
  if (magnitude === 0) {
    return out;
  }
  for (let i = 0; i < length; i += 1) {
    out[i] = vector[i] / magnitude;
  }
  return out;
}

/**
 * Computes cosine similarity in `[-1, 1]` between two equal-length numeric vectors.
 * Returns `0` when either vector is empty or has zero magnitude.
 * Throws a `RangeError` if the vectors have different dimensions.
 */
export function cosineSimilarity(a: AiEmbeddingVector, b: AiEmbeddingVector): number {
  if (a.length !== b.length) {
    throw new RangeError(
      `cosineSimilarity: vector dimensions must match (received ${a.length} and ${b.length}).`,
    );
  }
  if (a.length === 0) {
    return 0;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i += 1) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) {
    return 0;
  }
  return dot / denom;
}
