/**
 * Options for the @angular-helpers/storage ng-add schematic.
 */
export interface Schema {
  /**
   * Name of the Angular project to target.
   */
  project?: string;

  /**
   * Install optional @toon-format/toon peer dependency for binary compression.
   * @default false
   */
  installToon?: boolean;

  /**
   * Skip scheduling package installation.
   * @default false
   */
  skipInstall?: boolean;
}
