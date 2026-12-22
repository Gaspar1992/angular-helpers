/**
 * Options for the @angular-helpers/openlayers ng-add schematic.
 */
export interface Schema {
  /**
   * Name of the Angular project to target.
   */
  project?: string;

  /**
   * Register OpenLayers stylesheet (node_modules/ol/ol.css) in angular.json.
   * @default true
   */
  addStyles?: boolean;

  /**
   * Skip scheduling package installation.
   * @default false
   */
  skipInstall?: boolean;
}
