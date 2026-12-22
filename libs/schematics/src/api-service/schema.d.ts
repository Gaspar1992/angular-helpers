export type BrowserApiPreset =
  | 'custom'
  | 'geolocation'
  | 'clipboard'
  | 'battery'
  | 'notifications'
  | 'fullscreen'
  | 'wake-lock'
  | 'web-share';

export interface Schema {
  /** The name of the API service to generate. */
  name: string;
  /** The @angular-helpers/browser-web-apis primitive to wrap. */
  api?: BrowserApiPreset;
  /** The directory path where the service should be created. */
  path?: string;
  /** The name of the Angular project. */
  project?: string;
  /** Create files directly in the target path without a subdirectory. */
  flat?: boolean;
  /** Do not generate a unit test (.spec.ts) file. */
  skipTests?: boolean;
}
