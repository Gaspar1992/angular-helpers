import type { ServiceDoc } from '../../models/doc-meta.model';

export const AI_RAG_SERVICES: ServiceDoc[] = [
  {
    id: 'ai-rag',
    name: 'RAG & Embeddings',
    apiName: '@angular-helpers/ai/rag',
    symbolKind: 'utility',
    description:
      'Tree-shakeable secondary entry point (`@angular-helpers/ai/rag`) providing semantic search, vector math, text chunking, an SSR-safe in-memory vector store with optional IndexedDB persistence, DI configuration (`withEmbeddingProvider`), signal-based retrieval primitives (`injectEmbedding`, `injectRagRetriever`), and agent tool integration (`createRagRetrievalTool`).',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/rag',
    releaseChannel: 'next',
    category: 'ai-providers',
    ssrSupport: 'ssr-safe',
    related: ['builtin-ai-providers', 'provide-ai', 'inject-ai-agent', 'mock-ai-helpers'],
    methods: [
      {
        name: 'withEmbeddingProvider',
        signature:
          'withEmbeddingProvider(providerOrFactory: AiEmbeddingProvider | (() => AiEmbeddingProvider)): AiFeature | withEmbeddingProvider(id: string, providerOrFactory: AiEmbeddingProvider | (() => AiEmbeddingProvider)): AiFeature',
        description:
          'Registers an `AiEmbeddingProvider` instance or factory with `provideAi()` via `AI_EMBEDDING_PROVIDER` and `AI_EMBEDDING_PROVIDERS`, wrapping it with DI-configured `AI_INTERCEPTORS` and `AI_MIDDLEWARE` hooks and enabling ordered failover when called multiple times.',
        returns: 'AiFeature',
      },
      {
        name: 'withEmbeddingProviders',
        signature:
          'withEmbeddingProviders(...providers: readonly EmbeddingProviderRegistration[]): AiFeature',
        description:
          'Registers multiple named or unnamed `AiEmbeddingProvider` entries in ordered failover priority, applying DI-configured `AI_INTERCEPTORS` and `AI_MIDDLEWARE` hooks to each candidate provider.',
        returns: 'AiFeature',
      },
      {
        name: 'injectEmbedding',
        signature: 'injectEmbedding(options?: InjectEmbeddingOptions): AiEmbeddingHandle',
        description:
          'Signal-based Angular primitive for generating single and batch text embeddings with `isLoading`, `error`, `result`, `results`, `usage`, automatic stale-request aborting, and `DestroyRef` teardown.',
        returns: 'AiEmbeddingHandle',
      },
      {
        name: 'injectRagRetriever',
        signature:
          'injectRagRetriever<TMetadata extends Record<string, unknown> = Record<string, unknown>>(options: InjectRagRetrieverOptions<TMetadata>): AiRagRetrieverHandle<TMetadata>',
        description:
          'Signal-based RAG retrieval primitive that embeds queries, searches an `AiVectorStore` for top-K nearest neighbors, formats context for `injectChat()` / `injectAiAgent()`, aborts stale requests on rapid query changes, supports SSR gating with `PendingTasks` and `TransferState` hydration, and cleans up on `DestroyRef`.',
        returns: 'AiRagRetrieverHandle<TMetadata>',
      },
      {
        name: 'createInMemoryVectorStore',
        signature:
          'createInMemoryVectorStore<TMetadata extends Record<string, unknown> = Record<string, unknown>>(options?: InMemoryVectorStoreOptions): InMemoryVectorStore<TMetadata>',
        description:
          'Creates a deterministic in-memory `AiVectorStore` with cosine similarity top-K ranking, partial-object or predicate metadata filtering, `AbortSignal` support, and optional SSR-safe IndexedDB persistence.',
        returns: 'InMemoryVectorStore<TMetadata>',
      },
      {
        name: 'createRagRetrievalTool',
        signature:
          'createRagRetrievalTool<TMetadata extends Record<string, unknown> = Record<string, unknown>>(options: CreateRagRetrievalToolOptions<TMetadata>): AiToolDescriptor',
        description:
          'Converts an `AiVectorStore` and `AiEmbeddingProvider` into a standard `AiToolDescriptor` so `injectAiAgent()` can invoke semantic retrieval natively as a tool.',
        returns: 'AiToolDescriptor',
      },
      {
        name: 'cosineSimilarity',
        signature: 'cosineSimilarity(a: AiEmbeddingVector, b: AiEmbeddingVector): number',
        description:
          'Computes cosine similarity in `[-1, 1]` between two equal-length numeric vectors, returning `0` for empty or zero-magnitude vectors.',
        returns: 'number',
      },
      {
        name: 'dotProduct',
        signature: 'dotProduct(a: AiEmbeddingVector, b: AiEmbeddingVector): number',
        description: 'Computes the dot product of two equal-length numeric vectors.',
        returns: 'number',
      },
      {
        name: 'vectorMagnitude',
        signature: 'vectorMagnitude(vector: AiEmbeddingVector): number',
        description: 'Computes the Euclidean (L2) norm of a numeric vector.',
        returns: 'number',
      },
      {
        name: 'normalizeVector',
        signature:
          'normalizeVector(vector: AiEmbeddingVector, outputFormat?: AiEmbeddingOutputFormat): Float32Array | number[]',
        description:
          'Returns an L2-normalized copy of `vector` in `Float32Array` (default) or `number[]` format without producing `NaN` for zero vectors.',
        returns: 'Float32Array | number[]',
      },
      {
        name: 'chunkText',
        signature: 'chunkText(text: string, options?: ChunkTextOptions): readonly TextChunk[]',
        description:
          'Deterministically splits text into overlapping character-bounded chunks with optional word-boundary preservation, custom separators, and structure-aware `markdown` / `code` modes.',
        returns: 'readonly TextChunk[]',
      },
      {
        name: 'chunkMarkdown',
        signature:
          "chunkMarkdown(text: string, options?: Omit<ChunkTextOptions, 'mode'>): readonly TextChunk[]",
        description:
          'Splits Markdown text into structure-aware chunks that preserve heading boundaries, paragraphs, and fenced code blocks without breaking mid-block when sections fit within `chunkSize`.',
        returns: 'readonly TextChunk[]',
      },
      {
        name: 'chunkCode',
        signature:
          "chunkCode(text: string, options?: Omit<ChunkTextOptions, 'mode'>): readonly TextChunk[]",
        description:
          'Splits source code into structure-aware chunks that respect top-level declarations, comments/decorators, blank lines, and brace boundaries.',
        returns: 'readonly TextChunk[]',
      },
      {
        name: 'formatRagContext',
        signature:
          'formatRagContext<TMetadata extends Record<string, unknown> = Record<string, unknown>>(results: readonly AiVectorSearchResult<TMetadata>[], options?: FormatRagContextOptions): string',
        description:
          'Formats retrieved vector search results into a deterministic context block suitable for grounding `injectChat()` or `injectAiAgent()` prompts.',
        returns: 'string',
      },
      {
        name: 'toRagCitations',
        signature:
          'toRagCitations<TMetadata extends Record<string, unknown> = Record<string, unknown>>(results: readonly AiVectorSearchResult<TMetadata>[], options?: ToRagCitationsOptions<TMetadata>): readonly AiCitation[]',
        description:
          'Maps retrieved `AiVectorSearchResult` items into structured `AiCitation` records populated with accessible titles, optional source URLs, normalized snippets, and retrieval metadata.',
        returns: 'readonly AiCitation[]',
      },
    ],
    example: `import { provideAi } from '@angular-helpers/ai';
import { createOpenAiEmbeddingProvider } from '@angular-helpers/ai/providers';
import {
  chunkText,
  createInMemoryVectorStore,
  createRagRetrievalTool,
  formatRagContext,
  withEmbeddingProvider,
} from '@angular-helpers/ai/rag';

const embeddingProvider = createOpenAiEmbeddingProvider({
  baseUrl: '/api/openai/v1',
  model: 'text-embedding-3-small',
});

export const aiRagProviders = provideAi(withEmbeddingProvider(embeddingProvider));

export async function buildKnowledgeBaseTool(documentText: string) {
  const store = createInMemoryVectorStore<{ readonly source: string }>();
  const chunks = chunkText(documentText, { chunkSize: 400, overlap: 50 });
  const batch = await embeddingProvider.embedBatch(chunks.map((c) => c.content));

  await store.upsert(
    chunks.map((chunk, i) => ({
      id: \`doc-\${chunk.index}\`,
      content: chunk.content,
      vector: batch.vectors[i],
      metadata: { source: 'handbook' },
    })),
  );

  const queryVec = await embeddingProvider.embed('Angular signals');
  const matches = await store.query(queryVec.vector, { topK: 3 });
  const context = formatRagContext(matches, { includeScore: true });
  const tool = createRagRetrievalTool({ store, provider: embeddingProvider });

  return { context, tool };
}`,
    browserSupport: 'All modern browsers + SSR (Node)',
    requiresSecureContext: false,
    notes: [
      'Tree-shakeable secondary entry point (`@angular-helpers/ai/rag`) — adds zero bytes to the root `@angular-helpers/ai` bundle.',
      'Optional IndexedDB persistence in `createInMemoryVectorStore()` degrades cleanly to an in-memory no-op during SSR (`!isPlatformBrowser(platformId)` or when `indexedDB` is unavailable).',
      'Use `createMockEmbeddingProvider()` and `createDeterministicEmbeddingVector()` from `@angular-helpers/ai/testing` for deterministic offline RAG unit tests.',
    ],
  },
];
