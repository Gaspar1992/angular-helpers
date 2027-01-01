export type {
  AiEmbeddingBatchResult,
  AiEmbeddingHandle,
  AiEmbeddingOptions,
  AiEmbeddingOutputFormat,
  AiEmbeddingProvider,
  AiEmbeddingResult,
  AiEmbeddingUsage,
  AiEmbeddingVector,
  AiRagRetrieverHandle,
  AiVectorDocument,
  AiVectorMetadataFilter,
  AiVectorQueryOptions,
  AiVectorSearchResult,
  AiVectorStore,
  ChunkTextOptions,
  CreateRagRetrievalToolOptions,
  FormatRagContextOptions,
  InMemoryVectorStore,
  InMemoryVectorStoreOptions,
  InMemoryVectorStorePersistenceOptions,
  IndexTextOptions,
  InjectEmbeddingOptions,
  InjectRagRetrieverOptions,
  RagRetrievalToolResult,
  TextChunk,
} from './rag.types';

export { AI_EMBEDDING_PROVIDER, withEmbeddingProvider } from './providers/rag.providers';
export {
  cosineSimilarity,
  dotProduct,
  normalizeVector,
  vectorMagnitude,
} from './utils/vector-math';
export { chunkText } from './utils/chunk-text';
export { formatRagContext } from './utils/format-rag-context';
export { createInMemoryVectorStore } from './stores/in-memory-vector-store';
export { injectEmbedding } from './fns/inject-embedding';
export { injectRagRetriever } from './fns/inject-rag-retriever';
export { createRagRetrievalTool } from './tools/rag-retrieval-tool';
