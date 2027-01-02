import type {
  AiEmbeddingBatchResult,
  AiEmbeddingOptions,
  AiEmbeddingOutputFormat,
  AiEmbeddingResult,
  AiEmbeddingUsage,
  AiEmbeddingVector,
} from '@angular-helpers/ai';
import { createDeterministicEmbeddingVector } from './mock-embedding.helpers';

/** Embedding provider method intercepted by `AiEmbeddingTestingController`. */
export type AiEmbeddingTestRequestMethod = 'embed' | 'embedBatch';

/** Optional metadata overrides accepted when flushing an `AiEmbeddingTestRequest`. */
export interface AiEmbeddingTestFlushMetadata {
  /** Override model identifier reported on the flushed embedding result. */
  readonly model?: string;
  /** Override token usage snapshot reported on the flushed embedding result. */
  readonly usage?: AiEmbeddingUsage;
}

/** Accepted payload types for `AiEmbeddingTestRequest.flush()`. */
export type AiEmbeddingTestFlushInput =
  | AiEmbeddingVector
  | AiEmbeddingResult
  | readonly AiEmbeddingVector[]
  | AiEmbeddingBatchResult;

/** @internal */
export interface AiEmbeddingTestRequestInternalOptions {
  readonly method: AiEmbeddingTestRequestMethod;
  readonly inputs: readonly string[];
  readonly options?: AiEmbeddingOptions;
  readonly providerId: string;
  readonly model: string;
  readonly defaultDimensions: number;
  readonly defaultOutputFormat: AiEmbeddingOutputFormat;
  readonly onSettled: (request: AiEmbeddingTestRequest) => void;
}

function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error) {
    return reason;
  }
  const error = new Error(
    typeof reason === 'string' && reason.length > 0 ? reason : 'The operation was aborted.',
  );
  error.name = 'AbortError';
  return error;
}

function normalizeError(err: unknown): unknown {
  if (
    err instanceof Error ||
    (typeof DOMException !== 'undefined' && err instanceof DOMException)
  ) {
    return err;
  }
  return new Error(String(err));
}

function isEmbeddingResult(value: unknown): value is AiEmbeddingResult {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Float32Array) &&
    'vector' in value
  );
}

function isEmbeddingBatchResult(value: unknown): value is AiEmbeddingBatchResult {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Float32Array) &&
    'vectors' in value &&
    'results' in value
  );
}

function isEmbeddingVector(value: unknown): value is AiEmbeddingVector {
  if (value instanceof Float32Array) {
    return true;
  }
  if (!Array.isArray(value)) {
    return false;
  }
  return value.length === 0 || typeof value[0] === 'number';
}

function estimateUsage(inputs: readonly string[]): AiEmbeddingUsage {
  if (inputs.length === 0) {
    return { inputTokens: 0, totalTokens: 0 };
  }
  const total = inputs.reduce((acc, text) => {
    const trimmed = text.trim();
    const words = trimmed.length > 0 ? trimmed.split(/\s+/).length : 0;
    return acc + Math.max(1, words);
  }, 0);
  return { inputTokens: total, totalTokens: total };
}

function formatFlushedVector(
  vector: AiEmbeddingVector,
  options?: AiEmbeddingOptions,
): Float32Array | number[] {
  const len = vector.length;
  const shouldNormalize = options?.normalize ?? false;
  let mag = 1;
  if (shouldNormalize && len > 0) {
    let sumSq = 0;
    for (let i = 0; i < len; i += 1) {
      const value = vector[i];
      sumSq += value * value;
    }
    mag = Math.sqrt(sumSq);
  }

  const targetFormat =
    options?.outputFormat ?? (vector instanceof Float32Array ? 'float32' : 'number-array');

  if (targetFormat === 'number-array') {
    return Array.from({ length: len }, (_, i) =>
      shouldNormalize ? (mag > 0 ? vector[i] / mag : 0) : vector[i],
    );
  }

  const out = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = shouldNormalize ? (mag > 0 ? vector[i] / mag : 0) : vector[i];
  }
  return out;
}

/**
 * Pending embedding request handle returned by `AiEmbeddingTestingController.expectOne()`
 * and `match()`. Allows tests to deterministically flush vectors, inject errors, and
 * observe `AbortSignal` cancellation for `AI_EMBEDDING_PROVIDER` calls in `TestBed`.
 */
export class AiEmbeddingTestRequest {
  readonly method: AiEmbeddingTestRequestMethod;
  /** Single input string when `method === 'embed'`, otherwise `undefined`. */
  readonly input?: string;
  /** All input strings (`[input]` for `embed()`, `[...inputs]` for `embedBatch()`). */
  readonly inputs: readonly string[];
  readonly options?: AiEmbeddingOptions;
  readonly signal?: AbortSignal;
  readonly providerId: string;
  readonly model: string;

  private readonly defaultDimensions: number;
  private readonly defaultOutputFormat: AiEmbeddingOutputFormat;
  private readonly onSettled: (request: AiEmbeddingTestRequest) => void;

  private _settled = false;
  private _aborted = false;
  private resolvePromise?: (value: unknown) => void;
  private rejectPromise?: (reason?: unknown) => void;
  private readonly pendingPromise: Promise<unknown>;
  private readonly abortListener?: () => void;

  /** @internal */
  constructor(options: AiEmbeddingTestRequestInternalOptions) {
    this.method = options.method;
    this.inputs = [...options.inputs];
    this.input = options.method === 'embed' ? options.inputs[0] : undefined;
    this.options = options.options;
    this.signal = options.options?.signal;
    this.providerId = options.providerId;
    this.model = options.options?.model ?? options.model;
    this.defaultDimensions = options.defaultDimensions;
    this.defaultOutputFormat = options.defaultOutputFormat;
    this.onSettled = options.onSettled;

    this.pendingPromise = new Promise<unknown>((resolve, reject) => {
      this.resolvePromise = resolve;
      this.rejectPromise = reject;
    });

    if (this.signal) {
      if (this.signal.aborted) {
        this.handleAbort();
      } else {
        this.abortListener = () => this.handleAbort();
        this.signal.addEventListener('abort', this.abortListener, { once: true });
      }
    }
  }

  /** Whether this request's `AbortSignal` has been aborted. */
  get aborted(): boolean {
    return this._aborted || Boolean(this.signal?.aborted);
  }

  /** Whether this request has been flushed, errored, or aborted. */
  get settled(): boolean {
    return this._settled;
  }

  /** @internal */
  getPromise<T>(): Promise<T> {
    return this.pendingPromise as Promise<T>;
  }

  /**
   * Resolves the pending `embed()` or `embedBatch()` request.
   *
   * - Omit `response` to auto-generate deterministic FNV-1a vectors.
   * - Pass a vector (`Float32Array | number[]`) or full `AiEmbeddingResult` for `embed()`.
   * - Pass a vector list (`readonly AiEmbeddingVector[]`) or full `AiEmbeddingBatchResult`
   *   for `embedBatch()`.
   */
  flush(response?: AiEmbeddingTestFlushInput, metadata?: AiEmbeddingTestFlushMetadata): void {
    this.assertOpen('flush');

    const resolvedModel = metadata?.model ?? this.model;
    const dimensions = this.options?.dimensions ?? this.defaultDimensions;
    const outputFormat = this.options?.outputFormat ?? this.defaultOutputFormat;

    if (this.method === 'embed') {
      const result = this.buildSingleResult(
        response,
        resolvedModel,
        dimensions,
        outputFormat,
        metadata?.usage,
      );
      this.markSettled();
      this.resolvePromise?.(result);
      return;
    }

    const batchResult = this.buildBatchResult(
      response,
      resolvedModel,
      dimensions,
      outputFormat,
      metadata?.usage,
    );
    this.markSettled();
    this.resolvePromise?.(batchResult);
  }

  /**
   * Fails the pending embedding request with `err`.
   */
  error(err: unknown): void {
    this.assertOpen('error');
    const errorValue = normalizeError(err);
    this.markSettled();
    this.rejectPromise?.(errorValue);
  }

  private buildSingleResult(
    response: AiEmbeddingTestFlushInput | undefined,
    resolvedModel: string,
    dimensions: number,
    outputFormat: AiEmbeddingOutputFormat,
    usageOverride?: AiEmbeddingUsage,
  ): AiEmbeddingResult {
    if (response === undefined) {
      const vector = createDeterministicEmbeddingVector(
        this.inputs[0] ?? '',
        dimensions,
        outputFormat,
      );
      return {
        vector,
        dimensions: vector.length,
        model: resolvedModel,
        usage: usageOverride ?? estimateUsage(this.inputs),
      };
    }

    if (isEmbeddingResult(response)) {
      return {
        ...response,
        model: resolvedModel,
        ...(usageOverride !== undefined ? { usage: usageOverride } : {}),
      };
    }

    if (isEmbeddingVector(response)) {
      const vector = formatFlushedVector(response, this.options);
      return {
        vector,
        dimensions: vector.length,
        model: resolvedModel,
        usage: usageOverride ?? estimateUsage(this.inputs),
      };
    }

    throw new Error(
      'AiEmbeddingTestRequest.flush() for "embed" expects an embedding vector, AiEmbeddingResult, or undefined.',
    );
  }

  private buildBatchResult(
    response: AiEmbeddingTestFlushInput | undefined,
    resolvedModel: string,
    dimensions: number,
    outputFormat: AiEmbeddingOutputFormat,
    usageOverride?: AiEmbeddingUsage,
  ): AiEmbeddingBatchResult {
    if (response === undefined) {
      const vectors = this.inputs.map((text) =>
        createDeterministicEmbeddingVector(text, dimensions, outputFormat),
      );
      const results: AiEmbeddingResult[] = vectors.map((vector) => ({
        vector,
        dimensions: vector.length,
        model: resolvedModel,
      }));
      return {
        vectors,
        results,
        model: resolvedModel,
        usage: usageOverride ?? estimateUsage(this.inputs),
      };
    }

    if (isEmbeddingBatchResult(response)) {
      return {
        ...response,
        model: resolvedModel,
        ...(usageOverride !== undefined ? { usage: usageOverride } : {}),
      };
    }

    if (Array.isArray(response) && response.every((item) => isEmbeddingVector(item))) {
      const vectors = (response as readonly AiEmbeddingVector[]).map((vector) =>
        formatFlushedVector(vector, this.options),
      );
      const results: AiEmbeddingResult[] = vectors.map((vector) => ({
        vector,
        dimensions: vector.length,
        model: resolvedModel,
      }));
      return {
        vectors,
        results,
        model: resolvedModel,
        usage: usageOverride ?? estimateUsage(this.inputs),
      };
    }

    throw new Error(
      'AiEmbeddingTestRequest.flush() for "embedBatch" expects a vector array, AiEmbeddingBatchResult, or undefined.',
    );
  }

  private assertOpen(action: string): void {
    if (this._settled) {
      const summary = this.inputs.join(', ');
      throw new Error(
        `Cannot call ${action}() on an already settled embedding request (${this.method}: "${summary}").`,
      );
    }
  }

  private handleAbort(): void {
    this._aborted = true;
    if (this._settled) {
      return;
    }
    this.markSettled();
    this.rejectPromise?.(createAbortError(this.signal?.reason));
  }

  private markSettled(): void {
    if (this._settled) {
      return;
    }
    this._settled = true;
    if (this.signal && this.abortListener) {
      this.signal.removeEventListener('abort', this.abortListener);
    }
    this.onSettled(this);
  }
}
