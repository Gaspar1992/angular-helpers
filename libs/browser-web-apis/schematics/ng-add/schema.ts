/**
 * Options for the @angular-helpers/browser-web-apis ng-add schematic.
 */
export interface Schema {
  /**
   * Name of the Angular project to target.
   */
  project?: string;

  /**
   * Skip scheduling package installation.
   * @default false
   */
  skipInstall?: boolean;
}
