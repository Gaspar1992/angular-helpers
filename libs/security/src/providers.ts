import { makeEnvironmentProviders, type EnvironmentProviders, type Provider } from '@angular/core';
import {
  type SecurityFeature,
  withRegexSecurity,
  withWebCrypto,
  withSecureStorage,
  withInputSanitizer,
  withPasswordStrength,
  withJwt,
  withSensitiveClipboard,
  withHibp,
  withRateLimiter,
  withCsrf,
  withSessionIdle,
  withSecureMessage,
  withWebAuthn,
  withCsp,
} from './features';

export { provideSecurity } from './provide-security';
export { provideRegexSecurity } from '@angular-helpers/security/regex';
export {
  provideWebCrypto,
  provideSecureStorage,
  provideSensitiveClipboard,
  provideSecureMessage,
} from '@angular-helpers/security/crypto';
export { provideInputSanitizer, provideCsp } from '@angular-helpers/security/sanitization';
export {
  providePasswordStrength,
  provideJwt,
  provideHibp,
  provideCsrf,
  provideWebAuthn,
  provideOAuthPkce,
} from '@angular-helpers/security/auth';
export { provideRateLimiter, provideSessionIdle } from '@angular-helpers/security/session';

export interface SecurityConfig {
  enableRegexSecurity?: boolean;
  enableWebCrypto?: boolean;
  enableSecureStorage?: boolean;
  enableInputSanitizer?: boolean;
  enablePasswordStrength?: boolean;
  enableJwt?: boolean;
  enableSensitiveClipboard?: boolean;
  enableHibp?: boolean;
  enableRateLimiter?: boolean;
  enableCsrf?: boolean;
  enableSessionIdle?: boolean;
  enableSecureMessage?: boolean;
  enableWebAuthn?: boolean;
  enableCsp?: boolean;
  defaultTimeout?: number;
  safeMode?: boolean;
}

export const defaultSecurityConfig: SecurityConfig = {
  enableRegexSecurity: true,
  enableWebCrypto: true,
  enableSecureStorage: false,
  enableInputSanitizer: false,
  enablePasswordStrength: false,
  enableJwt: false,
  enableSensitiveClipboard: false,
  enableHibp: false,
  enableRateLimiter: false,
  enableCsrf: false,
  enableSessionIdle: false,
  enableSecureMessage: false,
  enableWebAuthn: false,
  enableCsp: false,
  defaultTimeout: 5000,
  safeMode: false,
};

/**
 * Legacy configuration-object provider for `@angular-helpers/security`.
 *
 * @deprecated Prefer `provideSecurity(withWebCrypto(), withRateLimiter(), ...)` for tree-shaking.
 */
export function provideSecurityConfig(config: SecurityConfig = {}): EnvironmentProviders {
  const mergedConfig = { ...defaultSecurityConfig, ...config };
  const features: SecurityFeature[] = [];

  if (mergedConfig.enableRegexSecurity) {
    features.push(
      withRegexSecurity({
        defaultTimeout: mergedConfig.defaultTimeout,
        safeMode: mergedConfig.safeMode,
      }),
    );
  }
  if (mergedConfig.enableWebCrypto) features.push(withWebCrypto());
  if (mergedConfig.enableSecureStorage) features.push(withSecureStorage());
  if (mergedConfig.enableInputSanitizer) features.push(withInputSanitizer());
  if (mergedConfig.enablePasswordStrength) features.push(withPasswordStrength());
  if (mergedConfig.enableJwt) features.push(withJwt());
  if (mergedConfig.enableSensitiveClipboard) features.push(withSensitiveClipboard());
  if (mergedConfig.enableHibp) features.push(withHibp());
  if (mergedConfig.enableRateLimiter) features.push(withRateLimiter());
  if (mergedConfig.enableCsrf) features.push(withCsrf());
  if (mergedConfig.enableSessionIdle) features.push(withSessionIdle());
  if (mergedConfig.enableSecureMessage) features.push(withSecureMessage());
  if (mergedConfig.enableWebAuthn) features.push(withWebAuthn());
  if (mergedConfig.enableCsp) features.push(withCsp());

  const providers = new Set<Provider>();
  for (const feature of features) {
    for (const provider of feature.providers) {
      providers.add(provider);
    }
  }

  return makeEnvironmentProviders([...providers]);
}
