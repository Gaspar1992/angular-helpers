import type { BuiltInEmbeddingPreset, BuiltInProviderPreset } from '../provider-presets';

export type AiFeatureOption =
  | 'built-in-prompt'
  | 'tool-registry'
  | 'fallback-provider'
  | 'provider'
  | 'routing-policy'
  | 'task-prompt-fallback'
  | 'chat-persistence'
  | 'ssr-support'
  | 'rag'
  | 'middleware'
  | 'interceptors'
  | 'webmcp';

export type AiProviderPresetOption = 'none' | BuiltInProviderPreset;

export type AiEmbeddingPresetOption = BuiltInEmbeddingPreset;

export type AiChatPersistenceStorageOption = 'web-storage' | 'indexeddb';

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
   * Built-in embedding provider preset from @angular-helpers/ai/providers when `rag` is enabled.
   * @default "http-proxy"
   */
  embeddingPreset?: AiEmbeddingPresetOption;

  /**
   * Chat persistence storage backend for `withChatPersistence()`.
   * @default "web-storage"
   */
  chatPersistenceStorage?: AiChatPersistenceStorageOption;

  /**
   * Skip scheduling package installation.
   * @default false
   */
  skipInstall?: boolean;
}
