import type { BuiltInProviderPreset } from '../provider-presets';

export type AiFeatureOption =
  | 'built-in-prompt'
  | 'tool-registry'
  | 'fallback-provider'
  | 'provider'
  | 'routing-policy'
  | 'task-prompt-fallback'
  | 'chat-persistence'
  | 'middleware'
  | 'interceptors'
  | 'webmcp';

export type AiProviderPresetOption = 'none' | BuiltInProviderPreset;

export type AiRoutingPolicyOption = 'built-in-first' | 'ready-first' | 'fallback-first';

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
   * Built-in provider preset from @angular-helpers/ai/providers.
   * @default "none"
   */
  providerPreset?: AiProviderPresetOption;

  /**
   * Default provider routing policy passed to withRoutingPolicy().
   */
  routingPolicy?: AiRoutingPolicyOption;

  /**
   * Skip scheduling package installation.
   * @default false
   */
  skipInstall?: boolean;
}
