export type SecurityFeatureOption =
  | 'web-crypto'
  | 'rate-limiter'
  | 'regex-security'
  | 'secure-storage'
  | 'input-sanitizer'
  | 'password-strength'
  | 'jwt'
  | 'csrf'
  | 'session-idle'
  | 'csp'
  | 'web-authn'
  | 'hibp'
  | 'sensitive-clipboard'
  | 'secure-message';

/**
 * Options for the @angular-helpers/security ng-add schematic.
 */
export interface Schema {
  /**
   * Name of the Angular project to target.
   */
  project?: string;

  /**
   * Tree-shakable security features to configure in provideSecurity(...).
   * @default ["web-crypto", "rate-limiter"]
   */
  features?: SecurityFeatureOption[];

  /**
   * Skip scheduling package installation.
   * @default false
   */
  skipInstall?: boolean;
}
