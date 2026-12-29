export type AiFeatureOption = 'built-in-prompt' | 'tool-registry' | 'fallback-provider' | 'webmcp';

/**
 * Options for the @angular-helpers/ai ng-add schematic.
 */
export interface Schema {
  /**
   * Name of the Angular project to target.
   */
  project?: string;

  /**
   * Tree-shakable AI features to configure in provideAi(...).
   * @default ["built-in-prompt", "tool-registry"]
   */
  features?: AiFeatureOption[];

  /**
   * Skip scheduling package installation.
   * @default false
   */
  skipInstall?: boolean;
}
