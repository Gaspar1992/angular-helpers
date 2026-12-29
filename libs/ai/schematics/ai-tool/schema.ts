/**
 * Options for the @angular-helpers/ai:ai-tool schematic.
 */
export interface Schema {
  /**
   * Name of the AI tool to generate.
   */
  name: string;

  /**
   * Optional human-readable description for the AI tool descriptor.
   */
  description?: string;

  /**
   * Directory path where the tool files should be created.
   */
  path?: string;

  /**
   * Name of the Angular project to target.
   */
  project?: string;

  /**
   * Create files directly in the target path without a subdirectory.
   * @default false
   */
  flat?: boolean;

  /**
   * Do not generate a unit test (.spec.ts) file.
   * @default false
   */
  skipTests?: boolean;
}
