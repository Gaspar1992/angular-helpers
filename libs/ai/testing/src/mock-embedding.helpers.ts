import type {
  AiEmbeddingBatchResult,
  AiEmbeddingOptions,
  AiEmbeddingOutputFormat,
  AiEmbeddingProvider,
  AiEmbeddingResult,
  AiEmbeddingUsage,
} from '@angular-helpers/ai';

/** Recorded invocation on a `MockEmbeddingProvider`. */
export interface MockEmbeddingCall {
  readonly method: 'embed' | 'embedBatch';
  readonly inputs: readonly string[];
  readonly options?: AiEmbeddingOptions;
}

/** Configuration options for `createMockEmbeddingProvider()`. */
export interface MockEmbeddingProviderOptions {
  /** Provider identifier. Default: `'mock-embedding'`. */
  readonly id?: string;
  /** Model identifier reported on results. Default: `'mock-embedding-v1'`. */
  readonly model?: string;
  /** Vector dimensionality for deterministic hash embeddings. Default: `16`. */
  readonly dimensions?: number;
  /** Optional static map of exact input strings to predefined numeric vectors. */
  readonly vectors?: Readonly<Record<string, readonly number[]>>;
  /** Optional custom deterministic/async embedding function overriding the default hash generator. */
  readonly embedFn?: (
    input: string,
    options?: AiEmbeddingOptions,
  ) => readonly number[] | Float32Array | Promise<readonly number[] | Float32Array>;
  /** Default output vector format. Default: `'float32'`. */
  readonly outputFormat?: AiEmbeddingOutputFormat;
  /** Optional artificial delay (ms) before resolving, respecting `AbortSignal`. */
  readonly delayMs?: number;
  /** Optional error thrown on every `embed()` / `embedBatch()` call. */
  readonly failWith?: unknown;
}

/** Test-runner-agnostic mock `AiEmbeddingProvider` returned by `createMockEmbeddingProvider()`. */
export interface MockEmbeddingProvider extends AiEmbeddingProvider {
  readonly calls: readonly MockEmbeddingCall[];
  reset(): void;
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

function hashToken(token: string): number {
  let hash = 2166136261;
  for (let i = 0; i < token.length; i += 1) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function normalizeToFormat(
  values: readonly number[] | Float32Array,
  normalize: boolean,
  outputFormat: AiEmbeddingOutputFormat,
): Float32Array | number[] {
  const len = values.length;
  let mag = 1;
  if (normalize && len > 0) {
    let sumSq = 0;
    for (let i = 0; i < len; i += 1) {
      const v = values[i];
      sumSq += v * v;
    }
    mag = Math.sqrt(sumSq);
  }

  if (outputFormat === 'number-array') {
    return Array.from({ length: len }, (_, i) =>
      normalize ? (mag > 0 ? values[i] / mag : 0) : values[i],
    );
  }

  const out = new Float32Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = normalize ? (mag > 0 ? values[i] / mag : 0) : values[i];
  }
  return out;
}

function sleepWithAbort(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError(signal.reason));
  }
  if (delayMs <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(createAbortError(signal?.reason));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Generates a deterministic, L2-normalized embedding vector from `text` using
 * token-level FNV-1a feature hashing. Texts that share words naturally yield higher
 * cosine similarity, making offline RAG unit tests reproducible and meaningful.
 */
export function createDeterministicEmbeddingVector(
  text: string,
  dimensions: number = 16,
  outputFormat: AiEmbeddingOutputFormat = 'float32',
): Float32Array | number[] {
  if (!Number.isFinite(dimensions) || dimensions <= 0) {
    throw new RangeError(
      'createDeterministicEmbeddingVector: "dimensions" must be a positive number.',
    );
  }
  const dim = Math.floor(dimensions);
  const raw = new Float32Array(dim);
  const tokens = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);

  if (tokens.length === 0) {
    raw[0] = 1;
  } else {
    for (const token of tokens) {
      const h1 = hashToken(token);
      const h2 = hashToken(`${token}#alt`);
      const bucket = h1 % dim;
      const sign = (h2 & 1) === 0 ? 1 : -1;
      raw[bucket] += sign;
    }
  }

  return normalizeToFormat(raw, true, outputFormat);
}

/**
 * Creates a deterministic, test-runner-agnostic mock `AiEmbeddingProvider`
 * for offline unit tests with zero network dependencies.
 */
export function createMockEmbeddingProvider(
  options: MockEmbeddingProviderOptions = {},
): MockEmbeddingProvider {
  const {
    id = 'mock-embedding',
    model = 'mock-embedding-v1',
    dimensions = 16,
    vectors,
    embedFn,
    outputFormat: defaultOutputFormat = 'float32',
    delayMs = 0,
    failWith,
  } = options;

  const calls: MockEmbeddingCall[] = [];

  async function computeVector(
    input: string,
    callOptions?: AiEmbeddingOptions,
  ): Promise<Float32Array | number[]> {
    const targetDimensions = callOptions?.dimensions ?? dimensions;
    const outputFormat = callOptions?.outputFormat ?? defaultOutputFormat;
    const shouldNormalize = callOptions?.normalize ?? false;

    if (embedFn) {
      const custom = await embedFn(input, callOptions);
      return normalizeToFormat(custom, shouldNormalize, outputFormat);
    }

    if (vectors && Object.prototype.hasOwnProperty.call(vectors, input)) {
      return normalizeToFormat(vectors[input], shouldNormalize, outputFormat);
    }

    return createDeterministicEmbeddingVector(input, targetDimensions, outputFormat);
  }

  function estimateTokens(inputs: readonly string[]): AiEmbeddingUsage {
    const total = inputs.reduce((acc, text) => {
      const words = text.trim().length > 0 ? text.trim().split(/\s+/).length : 0;
      return acc + Math.max(1, words);
    }, 0);
    return { inputTokens: total, totalTokens: total };
  }

  return {
    id,
    model,
    get calls(): readonly MockEmbeddingCall[] {
      return calls;
    },
    reset(): void {
      calls.length = 0;
    },
    async embed(input: string, callOptions?: AiEmbeddingOptions): Promise<AiEmbeddingResult> {
      calls.push({ method: 'embed', inputs: [input], options: callOptions });
      if (callOptions?.signal?.aborted) {
        throw createAbortError(callOptions.signal.reason);
      }
      if (delayMs > 0) {
        await sleepWithAbort(delayMs, callOptions?.signal);
      }
      if (callOptions?.signal?.aborted) {
        throw createAbortError(callOptions.signal.reason);
      }
      if (failWith !== undefined) {
        throw failWith;
      }

      const vector = await computeVector(input, callOptions);
      const usage = estimateTokens([input]);
      return {
        vector,
        dimensions: vector.length,
        model: callOptions?.model ?? model,
        usage,
      };
    },

    async embedBatch(
      inputs: readonly string[],
      callOptions?: AiEmbeddingOptions,
    ): Promise<AiEmbeddingBatchResult> {
      calls.push({ method: 'embedBatch', inputs: [...inputs], options: callOptions });
      if (callOptions?.signal?.aborted) {
        throw createAbortError(callOptions.signal.reason);
      }
      if (delayMs > 0) {
        await sleepWithAbort(delayMs, callOptions?.signal);
      }
      if (callOptions?.signal?.aborted) {
        throw createAbortError(callOptions.signal.reason);
      }
      if (failWith !== undefined) {
        throw failWith;
      }

      const resolvedModel = callOptions?.model ?? model;
      const computedVectors: (Float32Array | number[])[] = [];
      for (const input of inputs) {
        if (callOptions?.signal?.aborted) {
          throw createAbortError(callOptions.signal.reason);
        }
        computedVectors.push(await computeVector(input, callOptions));
      }

      const results: AiEmbeddingResult[] = computedVectors.map((vector) => ({
        vector,
        dimensions: vector.length,
        model: resolvedModel,
      }));
      const usage = inputs.length > 0 ? estimateTokens(inputs) : { inputTokens: 0, totalTokens: 0 };

      return {
        vectors: computedVectors,
        results,
        model: resolvedModel,
        usage,
      };
    },
  };
}
