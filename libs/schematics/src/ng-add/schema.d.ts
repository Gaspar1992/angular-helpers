export interface Schema {
  /** Name of the Angular project to configure. */
  project?: string;
  /** Skip running the package manager install task. */
  skipInstall?: boolean;
  /** Skip installing @angular-helpers/browser-web-apis and updating app.config.ts. */
  skipBrowserWebApis?: boolean;
}
