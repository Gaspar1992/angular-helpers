import type {
  AiEmbeddingBatchResult,
  AiEmbeddingOptions,
  AiEmbeddingOutputFormat,
  AiEmbeddingResult,
  AiEmbeddingUsage,
} from '@angular-helpers/ai';
import { executeWireFetch } from '../http-utils';
import type { AiBaseHttpProviderConfig, AiWireRequest } from '../providers.types';

export function createEmbeddingAbortError(reason?: unknown): Error {
  if (reason instanceof Error) {
    return reason;
  }
  const error = new Error(
    typeof reason === 'string' && reason.length > 0 ? reason : 'The operation was aborted.',
  );
  error.name = 'AbortError';
  return error;
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createEmbeddingAbortError(signal.reason);
  }
}

export function formatEmbeddingVector(
  rawValues: readonly number[],
  normalize: boolean,
  outputFormat: AiEmbeddingOutputFormat,
): Float32Array | number[] {
  const length = rawValues.length;
  let magnitude = 1;

  if (normalize && length > 0) {
    let sumSquares = 0;
    for (let i = 0; i < length; i += 1) {
      const value = rawValues[i];
      sumSquares += value * value;
    }
    magnitude = Math.sqrt(sumSquares);
  }

  if (outputFormat === 'number-array') {
    return Array.from({ length }, (_, i) =>
      normalize ? (magnitude > 0 ? rawValues[i] / magnitude : 0) : rawValues[i],
    );
  }

  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    out[i] = normalize ? (magnitude > 0 ? rawValues[i] / magnitude : 0) : rawValues[i];
  }
  return out;
}

export function isNumericVector(value: unknown): value is readonly number[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'number');
}

export function buildBatchResult(
  rawVectors: readonly (readonly number[])[],
  normalize: boolean,
  outputFormat: AiEmbeddingOutputFormat,
  model?: string,
  usage?: AiEmbeddingUsage,
): AiEmbeddingBatchResult {
  const vectors = rawVectors.map((vec) => formatEmbeddingVector(vec, normalize, outputFormat));
  const results: AiEmbeddingResult[] = vectors.map((vector) => ({
    vector,
    dimensions: vector.length,
    ...(model !== undefined ? { model } : {}),
  }));

  return {
    vectors,
    results,
    ...(model !== undefined ? { model } : {}),
    ...(usage !== undefined ? { usage } : {}),
  };
}

export function buildSingleResultFromBatch(
  batch: AiEmbeddingBatchResult,
  providerLabel: string,
): AiEmbeddingResult {
  const first = batch.results[0];
  if (!first) {
    throw new Error(`${providerLabel}: response did not contain any embedding vectors.`);
  }
  return {
    ...first,
    ...(batch.usage !== undefined ? { usage: batch.usage } : {}),
  };
}

export async function fetchEmbeddingJson(
  request: AiWireRequest,
  config: AiBaseHttpProviderConfig,
  options?: AiEmbeddingOptions,
): Promise<Record<string, unknown>> {
  throwIfAborted(options?.signal);
  const response = await executeWireFetch(request, config, options?.signal);
  throwIfAborted(options?.signal);
  const parsed: unknown = await response.json();
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Embedding provider received a non-object JSON response.');
  }
  return parsed as Record<string, unknown>;
}
