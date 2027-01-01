import type { Signal } from '@angular/core';
import type {
  AiCitation,
  AiEmbeddingBatchResult,
  AiEmbeddingOptions,
  AiEmbeddingOutputFormat,
  AiEmbeddingProvider,
  AiEmbeddingResult,
  AiEmbeddingUsage,
  AiEmbeddingVector,
} from '@angular-helpers/ai';

export type {
  AiCitation,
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

/** Configuration for opt-in hybrid BM25 + vector search using Reciprocal Rank Fusion (RRF). */
export interface AiHybridSearchOptions {
  /** Lexical query string scored with BM25. Falls back to `AiVectorQueryOptions.queryText` when omitted. */
  readonly queryText?: string;
  /** Relative weight applied to semantic vector RRF rank contribution. Default: `1`. */
  readonly vectorWeight?: number;
  /** Relative weight applied to lexical BM25 RRF rank contribution. Default: `1`. */
  readonly lexicalWeight?: number;
  /** Reciprocal Rank Fusion damping constant `k` (`1 / (k + rank)`). Default: `60`. */
  readonly rrfK?: number;
  /** BM25 term-frequency saturation parameter `k1`. Default: `1.5`. */
  readonly bm25K1?: number;
  /** BM25 document-length normalization parameter `b`. Default: `0.75`. */
  readonly bm25B?: number;
}

/** Context passed to an `AiVectorRerankFn` post-retrieval reranking callback. */
export interface AiVectorRerankContext {
  readonly queryText?: string;
  readonly vector: AiEmbeddingVector;
  readonly topK: number;
  readonly signal?: AbortSignal;
}

/**
 * Optional post-retrieval reranking callback invoked with candidate search results.
 * May return a reordered or re-scored list synchronously or asynchronously.
 */
export type AiVectorRerankFn<TMetadata extends Record<string, unknown> = Record<string, unknown>> =
  (
    results: readonly AiVectorSearchResult<TMetadata>[],
    context: AiVectorRerankContext,
  ) =>
    | readonly AiVectorSearchResult<TMetadata>[]
    | Promise<readonly AiVectorSearchResult<TMetadata>[]>;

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
  /** Optional lexical query text used when `hybrid` search or `rerank` is enabled. */
  readonly queryText?: string;
  /**
   * Opt-in hybrid BM25 lexical + cosine vector search using Reciprocal Rank Fusion (RRF).
   * Pass `true` to use default weights with `queryText`, or pass `AiHybridSearchOptions` to customize.
   */
  readonly hybrid?: boolean | AiHybridSearchOptions;
  /** Optional post-retrieval reranking hook invoked with candidate search results. */
  readonly rerank?: AiVectorRerankFn<TMetadata>;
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
  /** Optional source-scoped cleanup deleting all documents whose `id` starts with `prefix`. */
  deleteByPrefix?(prefix: string): Promise<void>;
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
  /** Deletes all documents whose `id` starts with `prefix` from memory and IndexedDB. */
  deleteByPrefix(prefix: string): Promise<void>;
}

/** Chunking mode supported by `chunkText()`. */
export type ChunkTextMode = 'text' | 'markdown' | 'code';

/** Options for deterministic text chunking via `chunkText()`. */
export interface ChunkTextOptions {
  /** Maximum character length per chunk. Default: `500`. */
  readonly chunkSize?: number;
  /** Character overlap between consecutive chunks. Default: `50`. */
  readonly overlap?: number;
  /** Optional separator used to split text into logical segments before packing chunks. */
  readonly separator?: string | RegExp;
  /**
   * Optional structure-aware chunking mode.
   * - `'text'` (default): fixed character windows with optional word boundaries and separators.
   * - `'markdown'`: respects headings, paragraphs, and fenced code blocks.
   * - `'code'`: respects top-level declarations, blank lines, and brace/block boundaries.
   */
  readonly mode?: ChunkTextMode;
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

/** Options for converting vector search results into structured `AiCitation` items via `toRagCitations()`. */
export interface ToRagCitationsOptions<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> {
  /** Maximum character length for each citation `snippet`. Default: `200`. */
  readonly maxSnippetLength?: number;
  /** Optional custom resolver for the citation `title` (used for accessible link/badge labels). */
  readonly getTitle?: (
    result: AiVectorSearchResult<TMetadata>,
    index: number,
  ) => string | undefined;
  /** Optional custom resolver for the citation `url`. */
  readonly getUrl?: (result: AiVectorSearchResult<TMetadata>, index: number) => string | undefined;
  /** Optional custom resolver for the citation `snippet`. */
  readonly getSnippet?: (
    result: AiVectorSearchResult<TMetadata>,
    index: number,
  ) => string | undefined;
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
  /** Optional default hybrid BM25 + vector search configuration forwarded to `store.query()`. */
  readonly hybrid?: boolean | AiHybridSearchOptions;
  /** Optional default post-retrieval reranking hook forwarded to `store.query()`. */
  readonly rerank?: AiVectorRerankFn<TMetadata>;
  /** Optional custom formatter for the derived `context` signal. */
  readonly formatContext?: (results: readonly AiVectorSearchResult<TMetadata>[]) => string;
  /** Optional custom citation mapper for the derived `citations` signal. */
  readonly formatCitations?: (
    results: readonly AiVectorSearchResult<TMetadata>[],
  ) => readonly AiCitation[];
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
  /** Structured `AiCitation` items derived from `results()` for grounded UI source rendering. */
  readonly citations: Signal<readonly AiCitation[]>;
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
  /** Optional hybrid BM25 + vector search configuration forwarded to `store.query()`. */
  readonly hybrid?: boolean | AiHybridSearchOptions;
  /** Optional post-retrieval reranking hook forwarded to `store.query()`. */
  readonly rerank?: AiVectorRerankFn<TMetadata>;
  /** Optional embedding options forwarded to `provider.embed()`. */
  readonly embeddingOptions?: Omit<AiEmbeddingOptions, 'signal'>;
  /** Optional custom context formatter. */
  readonly formatContext?: (results: readonly AiVectorSearchResult<TMetadata>[]) => string;
  /** Optional custom citation mapper. */
  readonly formatCitations?: (
    results: readonly AiVectorSearchResult<TMetadata>[],
  ) => readonly AiCitation[];
}

/** Structured result returned by the `AiToolDescriptor` created by `createRagRetrievalTool()`. */
export interface RagRetrievalToolResult<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly query: string;
  readonly context: string;
  readonly citations: readonly AiCitation[];
  readonly matches: readonly {
    readonly id: string;
    readonly content: string;
    readonly score: number;
    readonly metadata?: TMetadata;
  }[];
}
