/**
 * Options for the `@angular-helpers/ai:ai-rag` generator schematic.
 */
export interface Schema {
  /**
   * Name of the RAG service to generate (e.g. `knowledge-base` or `docs`).
   */
  name: string;

  /**
   * Default number of top-K chunks returned by the RAG retriever.
   * @default 5
   */
  topK?: number;

  /**
   * Expose a `createRagRetrievalTool()` helper for wiring semantic retrieval into `injectAiAgent()`.
   * @default true
   */
  includeTool?: boolean;

  /**
   * Directory path where the RAG service should be generated.
   * Defaults to `<sourceRoot>/app/ai/rag`.
   */
  path?: string;

  /**
   * Name of the Angular project to target.
   */
  project?: string;

  /**
   * When true, create files directly in `path` without a nested subdirectory.
   * @default false
   */
  flat?: boolean;

  /**
   * When true, skip generating the `.spec.ts` unit test file.
   * @default false
   */
  skipTests?: boolean;
}
