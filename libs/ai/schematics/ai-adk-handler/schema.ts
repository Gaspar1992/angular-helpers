export type AdkHandlerRuntime = 'express' | 'web';

/**
 * Options for the @angular-helpers/ai:ai-adk-handler schematic.
 */
export interface Schema {
  /**
   * Name of the Google ADK BFF handler to generate.
   */
  name: string;

  /**
   * Server runtime adapter to scaffold (`express` or `web`).
   * @default "express"
   */
  runtime?: AdkHandlerRuntime;

  /**
   * HTTP route path exposed by the server handler and targeted by the paired client proxy.
   */
  route?: string;

  /**
   * Generate a paired browser-safe `createAdkProxyProvider()` client adapter.
   * @default true
   */
  includeClient?: boolean;

  /**
   * Directory path where the server handler files should be created.
   */
  path?: string;

  /**
   * Directory path where the paired client proxy file should be created.
   */
  clientPath?: string;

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
