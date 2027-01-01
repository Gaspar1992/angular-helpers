import type { Signal } from '@angular/core';
import type {
  AiEmbeddingBatchResult,
  AiEmbeddingOptions,
  AiEmbeddingOutputFormat,
  AiEmbeddingProvider,
  AiEmbeddingResult,
  AiEmbeddingUsage,
  AiEmbeddingVector,
} from '@angular-helpers/ai';

export type {
  AiEmbeddingBatchResult,
  AiEmbeddingOptions,
  AiEmbeddingOutputFormat,
  AiEmbeddingProvider,
  AiEmbeddingResult,
  AiEmbeddingUsage,
  AiEmbeddingVector,
};

/** Document indexed in an `AiVectorStore`. */
export interface AiVectorDocument<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly id: string;
  readonly content: string;
  readonly vector: AiEmbeddingVector;
  readonly metadata?: TMetadata;
}

/**
 * Filter applied when querying an `AiVectorStore`.
 * Accepts either a partial metadata equality object or a predicate function.
 */
export type AiVectorMetadataFilter<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> =
  | Partial<TMetadata>
  | ((metadata: TMetadata | undefined, document: AiVectorDocument<TMetadata>) => boolean);

/** Query options for `AiVectorStore.query()`. */
export interface AiVectorQueryOptions<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> {
  /** Maximum number of nearest neighbors to return. Default: `5`. */
  readonly topK?: number;
  /** Optional inclusive minimum similarity score threshold. */
  readonly minScore?: number;
  /** Optional metadata filter (partial object equality or predicate function). */
  readonly filter?: AiVectorMetadataFilter<TMetadata>;
  /** Optional abort signal to cancel querying. */
  readonly signal?: AbortSignal;
}

/** Ranked search result returned by `AiVectorStore.query()`. */
export interface AiVectorSearchResult<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly document: AiVectorDocument<TMetadata>;
  readonly score: number;
}

/** Pluggable vector store contract for indexing and querying embedded documents. */
export interface AiVectorStore<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> {
  upsert(
    documents: AiVectorDocument<TMetadata> | readonly AiVectorDocument<TMetadata>[],
  ): Promise<void>;
  query(
    vector: AiEmbeddingVector,
    options?: AiVectorQueryOptions<TMetadata>,
  ): Promise<readonly AiVectorSearchResult<TMetadata>[]>;
  delete(ids: string | readonly string[]): Promise<void>;
  clear(): Promise<void>;
  get(id: string): Promise<AiVectorDocument<TMetadata> | undefined>;
  count(): Promise<number>;
}

/** Optional IndexedDB persistence configuration for `createInMemoryVectorStore()`. */
export interface InMemoryVectorStorePersistenceOptions {
  /** IndexedDB database name. Default: `'angular-helpers-ai-vectors'`. */
  readonly dbName?: string;
  /** IndexedDB object store name. Default: `'documents'`. */
  readonly storeName?: string;
  /**
   * Optional Angular `PLATFORM_ID` token value. When provided and not running in a browser
   * (`!isPlatformBrowser(platformId)`), IndexedDB persistence degrades safely to a no-op.
   */
  readonly platformId?: object;
}

/** Configuration options for `createInMemoryVectorStore()`. */
export interface InMemoryVectorStoreOptions {
  /** Optional SSR-safe IndexedDB persistence configuration. */
  readonly persistence?: InMemoryVectorStorePersistenceOptions;
}

/** In-memory `AiVectorStore` with optional SSR-safe IndexedDB hydration support. */
export interface InMemoryVectorStore<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> extends AiVectorStore<TMetadata> {
  /** Loads persisted vectors from IndexedDB into memory (no-op on SSR or when persistence is disabled). */
  hydrate(): Promise<void>;
}

/** Options for deterministic text chunking via `chunkText()`. */
export interface ChunkTextOptions {
  /** Maximum character length per chunk. Default: `500`. */
  readonly chunkSize?: number;
  /** Character overlap between consecutive chunks. Default: `50`. */
  readonly overlap?: number;
  /** Optional separator used to split text into logical segments before packing chunks. */
  readonly separator?: string | RegExp;
  /** When `true`, avoids splitting mid-word when a whitespace boundary exists. Default: `true`. */
  readonly preserveWords?: boolean;
  /** When `true`, trims leading and trailing whitespace on each chunk. Default: `true`. */
  readonly trim?: boolean;
}

/** Deterministic chunk produced by `chunkText()`. */
export interface TextChunk {
  readonly index: number;
  readonly content: string;
  readonly start: number;
  readonly end: number;
}

/** Formatting options for `formatRagContext()`. */
export interface FormatRagContextOptions {
  /** Optional header prepended before retrieved chunks. */
  readonly header?: string;
  /** Separator placed between formatted chunks. Default: `'\n\n'`. */
  readonly separator?: string;
  /** When `true`, includes similarity score metadata in each chunk header. Default: `false`. */
  readonly includeScore?: boolean;
}

/** Named embedding provider entry registered via `AI_EMBEDDING_PROVIDERS` (`multi: true`). */
export interface AiRegisteredEmbeddingProvider {
  readonly id: string;
  readonly provider: AiEmbeddingProvider;
}

/** Named embedding provider registration descriptor accepted by `withEmbeddingProviders()`. */
export interface NamedEmbeddingProviderConfig {
  readonly id: string;
  readonly provider: AiEmbeddingProvider | (() => AiEmbeddingProvider);
}

/** Registration entry accepted by `withEmbeddingProviders()`. */
export type EmbeddingProviderRegistration =
  | AiEmbeddingProvider
  | (() => AiEmbeddingProvider)
  | NamedEmbeddingProviderConfig;

/** Options for `injectEmbedding()`. */
export interface InjectEmbeddingOptions {
  /** Optional explicit embedding provider overriding `AI_EMBEDDING_PROVIDER`. */
  readonly provider?: AiEmbeddingProvider;
  /** Optional default per-call embedding options. */
  readonly defaultOptions?: Omit<AiEmbeddingOptions, 'signal'>;
}

/** Reactive handle returned by `injectEmbedding()`. */
export interface AiEmbeddingHandle {
  /** `true` while an embedding request is in flight. */
  readonly isLoading: Signal<boolean>;
  /** Last non-abort error encountered, or `null`. */
  readonly error: Signal<unknown>;
  /** Most recent single embedding result (or first result of a batch), or `null`. */
  readonly result: Signal<AiEmbeddingResult | null>;
  /** Most recent embedding results list (length 1 for `embed()`, N for `embedBatch()`). */
  readonly results: Signal<readonly AiEmbeddingResult[]>;
  /** Token usage metadata from the most recent completed call, or `null`. */
  readonly usage: Signal<AiEmbeddingUsage | null>;
  embed(input: string, options?: AiEmbeddingOptions): Promise<AiEmbeddingResult>;
  embedBatch(
    inputs: readonly string[],
    options?: AiEmbeddingOptions,
  ): Promise<AiEmbeddingBatchResult>;
  abort(): void;
  clear(): void;
}

/** Options for `injectRagRetriever()`. */
export interface InjectRagRetrieverOptions<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> {
  /** Vector store searched during retrieval. */
  readonly store: AiVectorStore<TMetadata>;
  /** Optional explicit embedding provider overriding `AI_EMBEDDING_PROVIDER`. */
  readonly provider?: AiEmbeddingProvider;
  /**
   * Optional reactive query signal or getter. Whenever its non-empty value changes,
   * any in-flight retrieval is aborted and a fresh top-K query runs automatically.
   */
  readonly query?: Signal<string> | (() => string | undefined);
  /** Default number of top-K results to retrieve. Default: `5`. */
  readonly topK?: number;
  /** Optional default minimum cosine similarity score. */
  readonly minScore?: number;
  /** Optional default metadata filter. */
  readonly filter?: AiVectorMetadataFilter<TMetadata>;
  /** Optional custom formatter for the derived `context` signal. */
  readonly formatContext?: (results: readonly AiVectorSearchResult<TMetadata>[]) => string;
  /** Optional default embedding options forwarded to `provider.embed()`. */
  readonly embeddingOptions?: Omit<AiEmbeddingOptions, 'signal'>;
  /**
   * Opts this retriever into or out of server-side (SSR) reactive query execution.
   * Defaults to the DI-configured `AI_SSR_SUPPORT` token (`false` unless `withSsrSupport()`
   * is passed to `provideAi()`).
   */
  readonly ssr?: boolean;
  /**
   * Optional deterministic `TransferState` key used to transfer server-rendered
   * retrieval results to the browser without triggering a duplicate embedding call.
   * When omitted, a deterministic hash key is derived from the query and retrieval options.
   */
  readonly transferKey?: string;
  /**
   * Optional timeout in milliseconds guarding server-side reactive retrieval inside
   * `PendingTasks.run()`. Defaults to `AI_SSR_TIMEOUT_MS` (or `10_000` ms).
   * Set to `0` or a negative value to disable the timeout guard.
   */
  readonly ssrTimeoutMs?: number;
}

/** Options for indexing raw text into a vector store via `AiRagRetrieverHandle.indexText()`. */
export interface IndexTextOptions<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly metadata?: TMetadata;
  readonly chunking?: ChunkTextOptions | false;
  readonly embeddingOptions?: AiEmbeddingOptions;
}

/** Reactive handle returned by `injectRagRetriever()`. */
export interface AiRagRetrieverHandle<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> {
  /** `true` while an embedding or vector search operation is in flight. */
  readonly isLoading: Signal<boolean>;
  /** Last non-abort error encountered, or `null`. */
  readonly error: Signal<unknown>;
  /** Ranked top-K vector search results from the most recent retrieval. */
  readonly results: Signal<readonly AiVectorSearchResult<TMetadata>[]>;
  /** Formatted context string derived from `results()` for grounding `injectChat()` or `injectAiAgent()`. */
  readonly context: Signal<string>;
  /** Last query string submitted to `retrieve()` or observed via reactive `query`. */
  readonly queryText: Signal<string>;
  retrieve(
    query: string,
    options?: AiVectorQueryOptions<TMetadata>,
  ): Promise<readonly AiVectorSearchResult<TMetadata>[]>;
  indexText(
    id: string,
    text: string,
    options?: IndexTextOptions<TMetadata>,
  ): Promise<readonly AiVectorDocument<TMetadata>[]>;
  buildGroundedPrompt(
    userPrompt: string,
    results?: readonly AiVectorSearchResult<TMetadata>[],
  ): string;
  abort(): void;
  clear(): void;
}

/** Options for `createRagRetrievalTool()`. */
export interface CreateRagRetrievalToolOptions<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly store: AiVectorStore<TMetadata>;
  readonly provider: AiEmbeddingProvider;
  /** Tool name exposed to `injectAiAgent()`. Default: `'search_knowledge_base'`. */
  readonly name?: string;
  /** Tool description exposed to `injectAiAgent()`. */
  readonly description?: string;
  /** Default number of chunks returned when the agent omits `topK`. Default: `5`. */
  readonly defaultTopK?: number;
  /** Optional minimum similarity score filter. */
  readonly minScore?: number;
  /** Optional metadata filter applied to every retrieval call. */
  readonly filter?: AiVectorMetadataFilter<TMetadata>;
  /** Optional embedding options forwarded to `provider.embed()`. */
  readonly embeddingOptions?: Omit<AiEmbeddingOptions, 'signal'>;
  /** Optional custom context formatter. */
  readonly formatContext?: (results: readonly AiVectorSearchResult<TMetadata>[]) => string;
}

/** Structured result returned by the `AiToolDescriptor` created by `createRagRetrievalTool()`. */
export interface RagRetrievalToolResult<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly query: string;
  readonly context: string;
  readonly matches: readonly {
    readonly id: string;
    readonly content: string;
    readonly score: number;
    readonly metadata?: TMetadata;
  }[];
}
