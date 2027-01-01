import type { Provider } from '@angular/core';

export { withRegexSecurity } from '@angular-helpers/security/regex';
export {
  withWebCrypto,
  withSecureStorage,
  withSecureMessage,
  withSensitiveClipboard,
} from '@angular-helpers/security/crypto';
export { withInputSanitizer, withCsp } from '@angular-helpers/security/sanitization';
export {
  withPasswordStrength,
  withJwt,
  withHibp,
  withCsrf,
  withWebAuthn,
  withOAuthPkce,
} from '@angular-helpers/security/auth';
export { withRateLimiter, withSessionIdle } from '@angular-helpers/security/session';

export type SecurityFeatureKind =
  | 'regex-security'
  | 'web-crypto'
  | 'secure-storage'
  | 'input-sanitizer'
  | 'password-strength'
  | 'jwt'
  | 'sensitive-clipboard'
  | 'hibp'
  | 'rate-limiter'
  | 'csrf'
  | 'session-idle'
  | 'secure-message'
  | 'web-authn'
  | 'csp'
  | 'oauth-pkce';

export interface SecurityFeature<Kind extends SecurityFeatureKind = SecurityFeatureKind> {
  readonly kind: Kind;
  readonly providers: Provider[];
}
