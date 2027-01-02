export type {
  AiCitation,
  AiEmbeddingBatchResult,
  AiEmbeddingHandle,
  AiEmbeddingOptions,
  AiEmbeddingOutputFormat,
  AiEmbeddingProvider,
  AiEmbeddingResult,
  AiEmbeddingUsage,
  AiEmbeddingVector,
  AiHybridSearchOptions,
  AiRagRetrieverHandle,
  AiRegisteredEmbeddingProvider,
  AiVectorDocument,
  AiVectorMetadataFilter,
  AiVectorQueryOptions,
  AiVectorRerankContext,
  AiVectorRerankFn,
  AiVectorSearchResult,
  AiVectorStore,
  ChunkTextMode,
  ChunkTextOptions,
  CreateRagRetrievalToolOptions,
  EmbeddingProviderRegistration,
  FormatRagContextOptions,
  InMemoryVectorStore,
  InMemoryVectorStoreOptions,
  InMemoryVectorStorePersistenceOptions,
  IndexTextOptions,
  InjectEmbeddingOptions,
  InjectRagRetrieverOptions,
  NamedEmbeddingProviderConfig,
  RagRetrievalToolResult,
  TextChunk,
  ToRagCitationsOptions,
} from './rag.types';

export {
  AI_EMBEDDING_PROVIDER,
  AI_EMBEDDING_PROVIDERS,
  withEmbeddingProvider,
  withEmbeddingProviders,
} from './providers/rag.providers';
export {
  cosineSimilarity,
  dotProduct,
  normalizeVector,
  vectorMagnitude,
} from './utils/vector-math';
export { chunkCode, chunkMarkdown, chunkText } from './utils/chunk-text';
export { formatRagContext, toRagCitations } from './utils/format-rag-context';
export { createInMemoryVectorStore } from './stores/in-memory-vector-store';
export { injectEmbedding } from './fns/inject-embedding';
export { injectRagRetriever } from './fns/inject-rag-retriever';
export { createRagRetrievalTool } from './tools/rag-retrieval-tool';
