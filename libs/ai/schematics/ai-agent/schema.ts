/**
 * Options for the `@angular-helpers/ai:ai-agent` generator schematic.
 */
export interface Schema {
  /**
   * Name of the AI agent service to generate (e.g. `support` or `research-assistant`).
   */
  name: string;

  /**
   * Optional system prompt instructing the AI agent.
   */
  systemPrompt?: string;

  /**
   * Maximum number of autonomous reasoning/tool steps per turn.
   * @default 5
   */
  maxSteps?: number;

  /**
   * Scaffold a typed sample `defineAiTool()` wired into `injectAiAgent()`.
   * @default true
   */
  includeTool?: boolean;

  /**
   * Directory path where the AI agent service should be generated.
   * Defaults to `<sourceRoot>/app/ai/agents`.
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
