import type { BuiltInProviderPreset } from '../provider-presets';

export type AiProviderPreset = 'custom' | BuiltInProviderPreset;

/**
 * Options for the @angular-helpers/ai:ai-provider schematic.
 */
export interface Schema {
  /**
   * Name of the custom AI provider adapter to generate.
   */
  name: string;

  /**
   * Driver preset to scaffold.
   * @default "custom"
   */
  preset?: AiProviderPreset;

  /**
   * Directory path where the provider files should be created.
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
