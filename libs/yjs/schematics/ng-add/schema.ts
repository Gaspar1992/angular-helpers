export type YjsOptionalPeer = 'y-websocket' | 'y-indexeddb' | 'y-protocols';

/**
 * Options for the @angular-helpers/yjs ng-add schematic.
 */
export interface Schema {
  /**
   * Name of the Angular project to target.
   */
  project?: string;

  /**
   * Optional Yjs peer packages to install.
   * @default []
   */
  optionalPeers?: YjsOptionalPeer[];

  /**
   * Skip scheduling package installation.
   * @default false
   */
  skipInstall?: boolean;
}
