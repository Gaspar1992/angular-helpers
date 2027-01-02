import { defineAiTool, type AiToolDescriptor } from '@angular-helpers/ai';
import type { CreateRagRetrievalToolOptions, RagRetrievalToolResult } from '../rag.types';
import { formatRagContext, toRagCitations } from '../utils/format-rag-context';

const RAG_RETRIEVAL_TOOL_INPUT_SCHEMA = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      description: 'Natural-language search query used to find relevant document chunks.',
    },
    topK: {
      type: 'integer',
      description: 'Optional maximum number of relevant document chunks to return.',
    },
  },
  required: ['query'],
} as const;

/**
 * Converts an `AiVectorStore` and `AiEmbeddingProvider` into a standard `AiToolDescriptor`
 * so `injectAiAgent()` can invoke semantic retrieval natively as a tool.
 */
export function createRagRetrievalTool<
  TMetadata extends Record<string, unknown> = Record<string, unknown>,
>(
  options: CreateRagRetrievalToolOptions<TMetadata>,
): AiToolDescriptor<typeof RAG_RETRIEVAL_TOOL_INPUT_SCHEMA> {
  const defaultTopK = options.defaultTopK ?? 5;
  const formatContextFn = options.formatContext ?? ((results) => formatRagContext(results));
  const formatCitationsFn = options.formatCitations ?? ((results) => toRagCitations(results));

  return defineAiTool({
    name: options.name ?? 'search_knowledge_base',
    description:
      options.description ??
      'Search the indexed knowledge base using semantic vector similarity and return the most relevant chunks.',
    inputSchema: RAG_RETRIEVAL_TOOL_INPUT_SCHEMA,
    execute: async (args): Promise<RagRetrievalToolResult<TMetadata>> => {
      const topK =
        typeof args.topK === 'number' && Number.isFinite(args.topK) && args.topK > 0
          ? Math.floor(args.topK)
          : defaultTopK;

      const embedded = await options.provider.embed(args.query, options.embeddingOptions);
      const matches = await options.store.query(embedded.vector, {
        topK,
        minScore: options.minScore,
        filter: options.filter,
        ...(options.hybrid || options.rerank ? { queryText: args.query } : {}),
        ...(options.hybrid !== undefined ? { hybrid: options.hybrid } : {}),
        ...(options.rerank !== undefined ? { rerank: options.rerank } : {}),
      });

      return {
        query: args.query,
        context: formatContextFn(matches),
        citations: formatCitationsFn(matches),
        matches: matches.map((entry) => ({
          id: entry.document.id,
          content: entry.document.content,
          score: entry.score,
          ...(entry.document.metadata !== undefined ? { metadata: entry.document.metadata } : {}),
        })),
      };
    },
  });
}
