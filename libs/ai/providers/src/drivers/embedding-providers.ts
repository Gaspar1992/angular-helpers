import type {
  AiEmbeddingBatchResult,
  AiEmbeddingOptions,
  AiEmbeddingOutputFormat,
  AiEmbeddingProvider,
  AiEmbeddingResult,
  AiEmbeddingUsage,
} from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import type { AiBaseHttpProviderConfig } from '../providers.types';
import {
  buildBatchResult,
  buildSingleResultFromBatch,
  fetchEmbeddingJson,
  isNumericVector,
  throwIfAborted,
} from './embedding-driver-utils';

/** Common configuration shared across built-in HTTP embedding provider factories. */
export interface AiBaseEmbeddingProviderConfig extends AiBaseHttpProviderConfig {
  /** Default output vector container format. Defaults to `'float32'`. */
  readonly outputFormat?: AiEmbeddingOutputFormat;
  /** When `true`, L2-normalizes returned embedding vectors by default. */
  readonly normalize?: boolean;
  /** Optional default target output dimensions for models supporting truncation. */
  readonly dimensions?: number;
}

/** Configuration for OpenAI-compatible `/v1/embeddings` endpoints. */
export interface OpenAiEmbeddingProviderConfig extends AiBaseEmbeddingProviderConfig {
  readonly model: string;
  /** Optional `encoding_format` parameter forwarded to `/v1/embeddings` (e.g. `'float'`). */
  readonly encodingFormat?: 'float' | 'base64';
}

/** Configuration for Google Gemini `:embedContent` and `:batchEmbedContents` endpoints. */
export interface GeminiEmbeddingProviderConfig extends AiBaseEmbeddingProviderConfig {
  readonly model: string;
  /** Optional default Gemini embedding `taskType` (e.g. `'RETRIEVAL_DOCUMENT'`, `'RETRIEVAL_QUERY'`). */
  readonly taskType?: string;
}

/** Configuration for Ollama `/api/embed` endpoints. */
export interface OllamaEmbeddingProviderConfig extends AiBaseEmbeddingProviderConfig {
  readonly model: string;
  /** Optional Ollama `truncate` flag. */
  readonly truncate?: boolean;
  /** Optional Ollama `keep_alive` duration (e.g. `'5m'`). */
  readonly keepAlive?: string | number;
}

/** Parsed response shape returned by `HttpProxyEmbeddingProviderConfig.parseResponse`. */
export interface HttpProxyEmbeddingParsedResponse {
  readonly vectors: readonly (readonly number[])[];
  readonly model?: string;
  readonly usage?: AiEmbeddingUsage;
}

/** Configuration for generic backend-for-frontend (BFF) HTTP proxy embedding endpoints. */
export interface HttpProxyEmbeddingProviderConfig extends AiBaseEmbeddingProviderConfig {
  /** Full proxy embedding endpoint URL (e.g. `/api/ai/embed`). */
  readonly url: string;
  /** Optional custom request body builder. */
  readonly mapRequest?: (
    inputs: readonly string[],
    options: AiEmbeddingOptions | undefined,
    config: HttpProxyEmbeddingProviderConfig,
  ) => unknown;
  /** Optional custom response parser. */
  readonly parseResponse?: (payload: Record<string, unknown>) => HttpProxyEmbeddingParsedResponse;
}

function resolveNormalize(
  config: AiBaseEmbeddingProviderConfig,
  options?: AiEmbeddingOptions,
): boolean {
  return options?.normalize ?? config.normalize ?? false;
}

function resolveOutputFormat(
  config: AiBaseEmbeddingProviderConfig,
  options?: AiEmbeddingOptions,
): AiEmbeddingOutputFormat {
  return options?.outputFormat ?? config.outputFormat ?? 'float32';
}

function parseOpenAiUsage(raw: unknown): AiEmbeddingUsage | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const u = raw as Record<string, unknown>;
  const inputTokens =
    typeof u['prompt_tokens'] === 'number'
      ? u['prompt_tokens']
      : typeof u['inputTokens'] === 'number'
        ? u['inputTokens']
        : undefined;
  const totalTokens =
    typeof u['total_tokens'] === 'number'
      ? u['total_tokens']
      : typeof u['totalTokens'] === 'number'
        ? u['totalTokens']
        : undefined;
  if (inputTokens === undefined && totalTokens === undefined) {
    return undefined;
  }
  return {
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
  };
}

function parseOpenAiEmbeddingVectors(
  payload: Record<string, unknown>,
): readonly (readonly number[])[] {
  const data = payload['data'];
  if (!Array.isArray(data)) {
    throw new Error('OpenAI embedding response is missing a "data" array.');
  }

  const indexed: Array<{ index: number; vector: readonly number[] }> = [];
  for (let i = 0; i < data.length; i += 1) {
    const entry = data[i] as Record<string, unknown> | undefined;
    const embedding = entry?.['embedding'];
    if (!isNumericVector(embedding)) {
      throw new Error(
        `OpenAI embedding response entry at position ${i} has an invalid "embedding" vector.`,
      );
    }
    const index = typeof entry?.['index'] === 'number' ? entry['index'] : i;
    indexed.push({ index, vector: embedding });
  }

  indexed.sort((a, b) => a.index - b.index);
  return indexed.map((item) => item.vector);
}

/**
 * Creates an `AiEmbeddingProvider` targeting OpenAI-compatible `/v1/embeddings` endpoints
 * (OpenAI, OpenRouter, Azure OpenAI, vLLM, LM Studio, Ollama `/v1`, or a BFF proxy).
 */
export function createOpenAiEmbeddingProvider(
  config: OpenAiEmbeddingProviderConfig,
): AiEmbeddingProvider {
  const baseUrl = trimTrailingSlash(config.baseUrl ?? 'https://api.openai.com/v1');

  async function requestEmbeddings(
    input: string | readonly string[],
    options?: AiEmbeddingOptions,
  ): Promise<AiEmbeddingBatchResult> {
    throwIfAborted(options?.signal);
    const model = options?.model ?? config.model;
    const normalize = resolveNormalize(config, options);
    const outputFormat = resolveOutputFormat(config, options);

    if (Array.isArray(input) && input.length === 0) {
      return buildBatchResult([], normalize, outputFormat, model);
    }

    const dimensions = options?.dimensions ?? config.dimensions;
    const body: Record<string, unknown> = {
      model,
      input,
      ...(dimensions !== undefined ? { dimensions } : {}),
      ...(config.encodingFormat !== undefined ? { encoding_format: config.encodingFormat } : {}),
    };

    const payload = await fetchEmbeddingJson(
      {
        url: `${baseUrl}/embeddings`,
        method: 'POST',
        headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : undefined,
        body,
      },
      config,
      options,
    );

    const rawVectors = parseOpenAiEmbeddingVectors(payload);
    const responseModel = typeof payload['model'] === 'string' ? payload['model'] : model;
    const usage = parseOpenAiUsage(payload['usage']);

    return buildBatchResult(rawVectors, normalize, outputFormat, responseModel, usage);
  }

  return {
    id: 'openai-compatible-embedding',
    model: config.model,
    async embed(input: string, options?: AiEmbeddingOptions): Promise<AiEmbeddingResult> {
      const batch = await requestEmbeddings(input, options);
      return buildSingleResultFromBatch(batch, 'createOpenAiEmbeddingProvider');
    },
    async embedBatch(
      inputs: readonly string[],
      options?: AiEmbeddingOptions,
    ): Promise<AiEmbeddingBatchResult> {
      return requestEmbeddings(inputs, options);
    },
  };
}

function normalizeGeminiModelName(model: string): string {
  return model.startsWith('models/') ? model.slice('models/'.length) : model;
}

function extractGeminiEmbeddingValues(entry: unknown, label: string): readonly number[] {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    throw new Error(`Gemini ${label} response is missing an embedding object.`);
  }
  const values = (entry as Record<string, unknown>)['values'];
  if (!isNumericVector(values)) {
    throw new Error(`Gemini ${label} response has an invalid "values" array.`);
  }
  return values;
}

/**
 * Creates an `AiEmbeddingProvider` targeting Google Gemini native REST endpoints
 * (`:embedContent` for single inputs and `:batchEmbedContents` for batches).
 */
export function createGeminiEmbeddingProvider(
  config: GeminiEmbeddingProviderConfig,
): AiEmbeddingProvider {
  const baseUrl = trimTrailingSlash(
    config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta',
  );

  function buildGeminiEmbedRequestBody(
    text: string,
    modelName: string,
    options?: AiEmbeddingOptions,
  ): Record<string, unknown> {
    const taskType = options?.taskType ?? config.taskType;
    const dimensions = options?.dimensions ?? config.dimensions;
    return {
      model: `models/${modelName}`,
      content: {
        parts: [{ text }],
      },
      ...(taskType !== undefined ? { taskType } : {}),
      ...(dimensions !== undefined ? { outputDimensionality: dimensions } : {}),
    };
  }

  return {
    id: 'gemini-embedding',
    model: config.model,
    async embed(input: string, options?: AiEmbeddingOptions): Promise<AiEmbeddingResult> {
      throwIfAborted(options?.signal);
      const modelName = normalizeGeminiModelName(options?.model ?? config.model);
      const normalize = resolveNormalize(config, options);
      const outputFormat = resolveOutputFormat(config, options);

      const payload = await fetchEmbeddingJson(
        {
          url: `${baseUrl}/models/${encodeURIComponent(modelName)}:embedContent`,
          method: 'POST',
          headers: config.apiKey ? { 'x-goog-api-key': config.apiKey } : undefined,
          body: buildGeminiEmbedRequestBody(input, modelName, options),
        },
        config,
        options,
      );

      const rawVector = extractGeminiEmbeddingValues(payload['embedding'], ':embedContent');
      const batch = buildBatchResult([rawVector], normalize, outputFormat, modelName);
      return buildSingleResultFromBatch(batch, 'createGeminiEmbeddingProvider');
    },

    async embedBatch(
      inputs: readonly string[],
      options?: AiEmbeddingOptions,
    ): Promise<AiEmbeddingBatchResult> {
      throwIfAborted(options?.signal);
      const modelName = normalizeGeminiModelName(options?.model ?? config.model);
      const normalize = resolveNormalize(config, options);
      const outputFormat = resolveOutputFormat(config, options);

      if (inputs.length === 0) {
        return buildBatchResult([], normalize, outputFormat, modelName);
      }

      const payload = await fetchEmbeddingJson(
        {
          url: `${baseUrl}/models/${encodeURIComponent(modelName)}:batchEmbedContents`,
          method: 'POST',
          headers: config.apiKey ? { 'x-goog-api-key': config.apiKey } : undefined,
          body: {
            requests: inputs.map((text) => buildGeminiEmbedRequestBody(text, modelName, options)),
          },
        },
        config,
        options,
      );

      const embeddings = payload['embeddings'];
      if (!Array.isArray(embeddings)) {
        throw new Error('Gemini :batchEmbedContents response is missing an "embeddings" array.');
      }

      const rawVectors = embeddings.map((entry) =>
        extractGeminiEmbeddingValues(entry, ':batchEmbedContents'),
      );
      return buildBatchResult(rawVectors, normalize, outputFormat, modelName);
    },
  };
}

/**
 * Creates an `AiEmbeddingProvider` targeting Ollama's `/api/embed` endpoint.
 */
export function createOllamaEmbeddingProvider(
  config: OllamaEmbeddingProviderConfig,
): AiEmbeddingProvider {
  const baseUrl = trimTrailingSlash(config.baseUrl ?? 'http://localhost:11434');

  async function requestOllamaEmbeddings(
    input: string | readonly string[],
    options?: AiEmbeddingOptions,
  ): Promise<AiEmbeddingBatchResult> {
    throwIfAborted(options?.signal);
    const model = options?.model ?? config.model;
    const normalize = resolveNormalize(config, options);
    const outputFormat = resolveOutputFormat(config, options);

    if (Array.isArray(input) && input.length === 0) {
      return buildBatchResult([], normalize, outputFormat, model);
    }

    const dimensions = options?.dimensions ?? config.dimensions;
    const body: Record<string, unknown> = {
      model,
      input,
      ...(config.truncate !== undefined ? { truncate: config.truncate } : {}),
      ...(config.keepAlive !== undefined ? { keep_alive: config.keepAlive } : {}),
      ...(dimensions !== undefined ? { dimensions } : {}),
    };

    const payload = await fetchEmbeddingJson(
      {
        url: `${baseUrl}/api/embed`,
        method: 'POST',
        headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : undefined,
        body,
      },
      config,
      options,
    );

    const rawEmbeddings = payload['embeddings'];
    if (!Array.isArray(rawEmbeddings) || !rawEmbeddings.every(isNumericVector)) {
      throw new Error('Ollama /api/embed response is missing a valid "embeddings" matrix.');
    }

    const responseModel = typeof payload['model'] === 'string' ? payload['model'] : model;
    const promptEvalCount =
      typeof payload['prompt_eval_count'] === 'number' ? payload['prompt_eval_count'] : undefined;
    const usage: AiEmbeddingUsage | undefined =
      promptEvalCount !== undefined
        ? { inputTokens: promptEvalCount, totalTokens: promptEvalCount }
        : undefined;

    return buildBatchResult(rawEmbeddings, normalize, outputFormat, responseModel, usage);
  }

  return {
    id: 'ollama-embedding',
    model: config.model,
    async embed(input: string, options?: AiEmbeddingOptions): Promise<AiEmbeddingResult> {
      const batch = await requestOllamaEmbeddings(input, options);
      return buildSingleResultFromBatch(batch, 'createOllamaEmbeddingProvider');
    },
    async embedBatch(
      inputs: readonly string[],
      options?: AiEmbeddingOptions,
    ): Promise<AiEmbeddingBatchResult> {
      return requestOllamaEmbeddings(inputs, options);
    },
  };
}

function parseDefaultProxyEmbeddingResponse(
  payload: Record<string, unknown>,
): HttpProxyEmbeddingParsedResponse {
  const model = typeof payload['model'] === 'string' ? payload['model'] : undefined;
  const usage = parseOpenAiUsage(payload['usage']);

  if (Array.isArray(payload['embeddings']) && payload['embeddings'].every(isNumericVector)) {
    return {
      vectors: payload['embeddings'] as readonly (readonly number[])[],
      ...(model !== undefined ? { model } : {}),
      ...(usage !== undefined ? { usage } : {}),
    };
  }

  if (Array.isArray(payload['vectors']) && payload['vectors'].every(isNumericVector)) {
    return {
      vectors: payload['vectors'] as readonly (readonly number[])[],
      ...(model !== undefined ? { model } : {}),
      ...(usage !== undefined ? { usage } : {}),
    };
  }

  if (isNumericVector(payload['embedding'])) {
    return {
      vectors: [payload['embedding']],
      ...(model !== undefined ? { model } : {}),
      ...(usage !== undefined ? { usage } : {}),
    };
  }

  if (Array.isArray(payload['data'])) {
    return {
      vectors: parseOpenAiEmbeddingVectors(payload),
      ...(model !== undefined ? { model } : {}),
      ...(usage !== undefined ? { usage } : {}),
    };
  }

  throw new Error(
    'HTTP proxy embedding response must contain "embeddings", "vectors", "embedding", or OpenAI-style "data".',
  );
}

/**
 * Creates an `AiEmbeddingProvider` targeting a backend-for-frontend (BFF) HTTP proxy endpoint.
 */
export function createHttpProxyEmbeddingProvider(
  config: HttpProxyEmbeddingProviderConfig,
): AiEmbeddingProvider {
  async function requestProxyEmbeddings(
    inputs: readonly string[],
    isSingle: boolean,
    options?: AiEmbeddingOptions,
  ): Promise<AiEmbeddingBatchResult> {
    throwIfAborted(options?.signal);
    const model = options?.model ?? config.model;
    const normalize = resolveNormalize(config, options);
    const outputFormat = resolveOutputFormat(config, options);

    if (inputs.length === 0) {
      return buildBatchResult([], normalize, outputFormat, model);
    }

    const dimensions = options?.dimensions ?? config.dimensions;
    const body = config.mapRequest
      ? config.mapRequest(inputs, options, config)
      : {
          ...(model !== undefined ? { model } : {}),
          input: isSingle ? inputs[0] : inputs,
          ...(dimensions !== undefined ? { dimensions } : {}),
          ...(options?.taskType !== undefined ? { taskType: options.taskType } : {}),
        };

    const payload = await fetchEmbeddingJson(
      {
        url: config.url,
        method: 'POST',
        headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : undefined,
        body,
      },
      config,
      options,
    );

    const parsed = config.parseResponse
      ? config.parseResponse(payload)
      : parseDefaultProxyEmbeddingResponse(payload);

    return buildBatchResult(
      parsed.vectors,
      normalize,
      outputFormat,
      parsed.model ?? model,
      parsed.usage,
    );
  }

  return {
    id: 'http-proxy-embedding',
    ...(config.model !== undefined ? { model: config.model } : {}),
    async embed(input: string, options?: AiEmbeddingOptions): Promise<AiEmbeddingResult> {
      const batch = await requestProxyEmbeddings([input], true, options);
      return buildSingleResultFromBatch(batch, 'createHttpProxyEmbeddingProvider');
    },
    async embedBatch(
      inputs: readonly string[],
      options?: AiEmbeddingOptions,
    ): Promise<AiEmbeddingBatchResult> {
      return requestProxyEmbeddings(inputs, false, options);
    },
  };
}
