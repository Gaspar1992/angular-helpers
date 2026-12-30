/**
 * Options for the ng-add schematic
 */
export interface Schema {
  /**
   * Name of the project to target
   */
  project?: string;

  /**
   * Path where the worker file will be created.
   * Defaults to `<projectSourceRoot>/app/workers/http-api.worker.ts`.
   */
  workerPath?: string;

  /**
   * Whether to configure the esbuild plugin in angular.json
   * (requires a custom esbuild builder such as `@angular-builders/custom-esbuild:application` or `@angular-builders/custom-esbuild:browser`)
   * @default false
   */
  installEsbuildPlugin?: boolean;

  /**
   * Skip scheduling package installation.
   * @default false
   */
  skipInstall?: boolean;
}
