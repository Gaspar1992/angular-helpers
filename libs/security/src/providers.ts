import { makeEnvironmentProviders, type EnvironmentProviders, type Provider } from '@angular/core';
import type { RegexSecurityDefaults } from './services/regex-security.service';
import type { SecureStorageConfig } from './services/secure-storage.service';
import type { SanitizerConfig } from './services/input-sanitizer.service';
import type { HibpConfig } from './services/hibp.service';
import type { RateLimiterConfig } from './services/rate-limiter.service';
import type { CsrfConfig } from './services/csrf.service';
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

export function provideRegexSecurity(config?: RegexSecurityDefaults): EnvironmentProviders {
  return makeEnvironmentProviders(withRegexSecurity(config).providers);
}

export function provideWebCrypto(): EnvironmentProviders {
  return makeEnvironmentProviders(withWebCrypto().providers);
}

export function provideSecureStorage(config?: SecureStorageConfig): EnvironmentProviders {
  return makeEnvironmentProviders(withSecureStorage(config).providers);
}

export function provideInputSanitizer(config?: SanitizerConfig): EnvironmentProviders {
  return makeEnvironmentProviders(withInputSanitizer(config).providers);
}

export function providePasswordStrength(): EnvironmentProviders {
  return makeEnvironmentProviders(withPasswordStrength().providers);
}

export function provideJwt(): EnvironmentProviders {
  return makeEnvironmentProviders(withJwt().providers);
}

export function provideSensitiveClipboard(): EnvironmentProviders {
  return makeEnvironmentProviders(withSensitiveClipboard().providers);
}

export function provideHibp(config?: HibpConfig): EnvironmentProviders {
  return makeEnvironmentProviders(withHibp(config).providers);
}

export function provideRateLimiter(config?: RateLimiterConfig): EnvironmentProviders {
  return makeEnvironmentProviders(withRateLimiter(config).providers);
}

export function provideCsrf(config?: CsrfConfig): EnvironmentProviders {
  return makeEnvironmentProviders(withCsrf(config).providers);
}

export function provideSessionIdle(): EnvironmentProviders {
  return makeEnvironmentProviders(withSessionIdle().providers);
}

export function provideSecureMessage(): EnvironmentProviders {
  return makeEnvironmentProviders(withSecureMessage().providers);
}

export function provideWebAuthn(): EnvironmentProviders {
  return makeEnvironmentProviders(withWebAuthn().providers);
}

export function provideCsp(): EnvironmentProviders {
  return makeEnvironmentProviders(withCsp().providers);
}
