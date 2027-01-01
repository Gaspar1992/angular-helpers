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

interface BatchEmbeddingBodyContext<TModel extends string | undefined> {
  readonly inputs: readonly string[];
  readonly isSingle: boolean;
  readonly model: TModel;
  readonly dimensions: number | undefined;
  readonly options: AiEmbeddingOptions | undefined;
}

interface BatchEmbeddingProviderDefinition<TConfig extends AiBaseEmbeddingProviderConfig> {
  readonly id: string;
  readonly providerLabel: string;
  readonly url: string;
  readonly config: TConfig;
  readonly buildBody: (context: BatchEmbeddingBodyContext<TConfig['model']>) => unknown;
  readonly parseResponse: (payload: Record<string, unknown>) => HttpProxyEmbeddingParsedResponse;
}

function createBatchEmbeddingProvider<TConfig extends AiBaseEmbeddingProviderConfig>(
  definition: BatchEmbeddingProviderDefinition<TConfig>,
): AiEmbeddingProvider {
  const { id, providerLabel, url, config, buildBody, parseResponse } = definition;

  async function requestEmbeddings(
    inputs: readonly string[],
    isSingle: boolean,
    options?: AiEmbeddingOptions,
  ): Promise<AiEmbeddingBatchResult> {
    throwIfAborted(options?.signal);
    const model = (options?.model ?? config.model) as TConfig['model'];
    const normalize = resolveNormalize(config, options);
    const outputFormat = resolveOutputFormat(config, options);

    if (inputs.length === 0) {
      return buildBatchResult([], normalize, outputFormat, model);
    }

    const dimensions = options?.dimensions ?? config.dimensions;
    const body = buildBody({ inputs, isSingle, model, dimensions, options });

    const payload = await fetchEmbeddingJson(
      {
        url,
        method: 'POST',
        headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : undefined,
        body,
      },
      config,
      options,
    );

    const parsed = parseResponse(payload);
    return buildBatchResult(
      parsed.vectors,
      normalize,
      outputFormat,
      parsed.model ?? model,
      parsed.usage,
    );
  }

  return {
    id,
    ...(config.model !== undefined ? { model: config.model } : {}),
    async embed(input: string, options?: AiEmbeddingOptions): Promise<AiEmbeddingResult> {
      const batch = await requestEmbeddings([input], true, options);
      return buildSingleResultFromBatch(batch, providerLabel);
    },
    async embedBatch(
      inputs: readonly string[],
      options?: AiEmbeddingOptions,
    ): Promise<AiEmbeddingBatchResult> {
      return requestEmbeddings(inputs, false, options);
    },
  };
}

/**
 * Creates an `AiEmbeddingProvider` targeting OpenAI-compatible `/v1/embeddings` endpoints
 * (OpenAI, OpenRouter, Azure OpenAI, vLLM, LM Studio, Ollama `/v1`, or a BFF proxy).
 */
export function createOpenAiEmbeddingProvider(
  config: OpenAiEmbeddingProviderConfig,
): AiEmbeddingProvider {
  const baseUrl = trimTrailingSlash(config.baseUrl ?? 'https://api.openai.com/v1');

  return createBatchEmbeddingProvider({
    id: 'openai-compatible-embedding',
    providerLabel: 'createOpenAiEmbeddingProvider',
    url: `${baseUrl}/embeddings`,
    config,
    buildBody: ({ inputs, isSingle, model, dimensions }) => ({
      model,
      input: isSingle ? inputs[0] : inputs,
      ...(dimensions !== undefined ? { dimensions } : {}),
      ...(config.encodingFormat !== undefined ? { encoding_format: config.encodingFormat } : {}),
    }),
    parseResponse: (payload) => {
      const model = typeof payload['model'] === 'string' ? payload['model'] : undefined;
      const usage = parseOpenAiUsage(payload['usage']);
      return {
        vectors: parseOpenAiEmbeddingVectors(payload),
        ...(model !== undefined ? { model } : {}),
        ...(usage !== undefined ? { usage } : {}),
      };
    },
  });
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

  function prepareCall(options?: AiEmbeddingOptions): {
    readonly modelName: string;
    readonly normalize: boolean;
    readonly outputFormat: AiEmbeddingOutputFormat;
  } {
    throwIfAborted(options?.signal);
    return {
      modelName: normalizeGeminiModelName(options?.model ?? config.model),
      normalize: resolveNormalize(config, options),
      outputFormat: resolveOutputFormat(config, options),
    };
  }

  function postGeminiEmbedding(
    modelName: string,
    endpoint: ':embedContent' | ':batchEmbedContents',
    body: Record<string, unknown>,
    options?: AiEmbeddingOptions,
  ): Promise<Record<string, unknown>> {
    return fetchEmbeddingJson(
      {
        url: `${baseUrl}/models/${encodeURIComponent(modelName)}${endpoint}`,
        method: 'POST',
        headers: config.apiKey ? { 'x-goog-api-key': config.apiKey } : undefined,
        body,
      },
      config,
      options,
    );
  }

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
      const { modelName, normalize, outputFormat } = prepareCall(options);
      const payload = await postGeminiEmbedding(
        modelName,
        ':embedContent',
        buildGeminiEmbedRequestBody(input, modelName, options),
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
      const { modelName, normalize, outputFormat } = prepareCall(options);
      if (inputs.length === 0) {
        return buildBatchResult([], normalize, outputFormat, modelName);
      }

      const payload = await postGeminiEmbedding(
        modelName,
        ':batchEmbedContents',
        {
          requests: inputs.map((text) => buildGeminiEmbedRequestBody(text, modelName, options)),
        },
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

  return createBatchEmbeddingProvider({
    id: 'ollama-embedding',
    providerLabel: 'createOllamaEmbeddingProvider',
    url: `${baseUrl}/api/embed`,
    config,
    buildBody: ({ inputs, isSingle, model, dimensions }) => ({
      model,
      input: isSingle ? inputs[0] : inputs,
      ...(config.truncate !== undefined ? { truncate: config.truncate } : {}),
      ...(config.keepAlive !== undefined ? { keep_alive: config.keepAlive } : {}),
      ...(dimensions !== undefined ? { dimensions } : {}),
    }),
    parseResponse: (payload) => {
      const rawEmbeddings = payload['embeddings'];
      if (!Array.isArray(rawEmbeddings) || !rawEmbeddings.every(isNumericVector)) {
        throw new Error('Ollama /api/embed response is missing a valid "embeddings" matrix.');
      }

      const model = typeof payload['model'] === 'string' ? payload['model'] : undefined;
      const promptEvalCount =
        typeof payload['prompt_eval_count'] === 'number' ? payload['prompt_eval_count'] : undefined;
      const usage: AiEmbeddingUsage | undefined =
        promptEvalCount !== undefined
          ? { inputTokens: promptEvalCount, totalTokens: promptEvalCount }
          : undefined;

      return {
        vectors: rawEmbeddings,
        ...(model !== undefined ? { model } : {}),
        ...(usage !== undefined ? { usage } : {}),
      };
    },
  });
}

function extractDefaultProxyVectors(
  payload: Record<string, unknown>,
): readonly (readonly number[])[] {
  if (Array.isArray(payload['embeddings']) && payload['embeddings'].every(isNumericVector)) {
    return payload['embeddings'] as readonly (readonly number[])[];
  }
  if (Array.isArray(payload['vectors']) && payload['vectors'].every(isNumericVector)) {
    return payload['vectors'] as readonly (readonly number[])[];
  }
  if (isNumericVector(payload['embedding'])) {
    return [payload['embedding']];
  }
  if (Array.isArray(payload['data'])) {
    return parseOpenAiEmbeddingVectors(payload);
  }
  throw new Error(
    'HTTP proxy embedding response must contain "embeddings", "vectors", "embedding", or OpenAI-style "data".',
  );
}

function parseDefaultProxyEmbeddingResponse(
  payload: Record<string, unknown>,
): HttpProxyEmbeddingParsedResponse {
  const vectors = extractDefaultProxyVectors(payload);
  const model = typeof payload['model'] === 'string' ? payload['model'] : undefined;
  const usage = parseOpenAiUsage(payload['usage']);

  return {
    vectors,
    ...(model !== undefined ? { model } : {}),
    ...(usage !== undefined ? { usage } : {}),
  };
}

/**
 * Creates an `AiEmbeddingProvider` targeting a backend-for-frontend (BFF) HTTP proxy endpoint.
 */
export function createHttpProxyEmbeddingProvider(
  config: HttpProxyEmbeddingProviderConfig,
): AiEmbeddingProvider {
  return createBatchEmbeddingProvider({
    id: 'http-proxy-embedding',
    providerLabel: 'createHttpProxyEmbeddingProvider',
    url: config.url,
    config,
    buildBody: ({ inputs, isSingle, model, dimensions, options }) =>
      config.mapRequest
        ? config.mapRequest(inputs, options, config)
        : {
            ...(model !== undefined ? { model } : {}),
            input: isSingle ? inputs[0] : inputs,
            ...(dimensions !== undefined ? { dimensions } : {}),
            ...(options?.taskType !== undefined ? { taskType: options.taskType } : {}),
          },
    parseResponse: (payload) =>
      config.parseResponse
        ? config.parseResponse(payload)
        : parseDefaultProxyEmbeddingResponse(payload),
  });
}
