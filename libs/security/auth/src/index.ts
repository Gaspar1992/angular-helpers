import { makeEnvironmentProviders, type EnvironmentProviders, type Provider } from '@angular/core';
import { WebCryptoService } from '@angular-helpers/security/crypto';
import { JwtService } from './services/jwt.service';
import { WebAuthnService } from './services/web-authn.service';
import { PasswordStrengthService } from './services/password-strength.service';
import { HibpService, HIBP_CONFIG, type HibpConfig } from './services/hibp.service';
import { CsrfService, CSRF_CONFIG, type CsrfConfig } from './services/csrf.service';
import {
  OAuthPkceService,
  OAUTH_PKCE_CONFIG,
  type OAuthPkceConfig,
} from './services/oauth-pkce.service';

export * from './services/jwt.service';
export * from './fns/inject-jwt';
export * from './services/web-authn.service';
export * from './fns/inject-web-authn';
export * from './services/password-strength.service';
export * from './fns/inject-password-strength';
export * from './services/hibp.service';
export * from './fns/inject-hibp';
export * from './services/csrf.service';
export * from './services/oauth-pkce.service';
export * from './fns/inject-oauth-pkce';
export * from './interceptors/bearer-token.interceptor';
export * from './interceptors/token-refresh.interceptor';

export function withJwt(): { readonly kind: 'jwt'; readonly providers: Provider[] } {
  return { kind: 'jwt', providers: [JwtService] };
}

export function withWebAuthn(): { readonly kind: 'web-authn'; readonly providers: Provider[] } {
  return { kind: 'web-authn', providers: [WebAuthnService] };
}

export function withPasswordStrength(): {
  readonly kind: 'password-strength';
  readonly providers: Provider[];
} {
  return { kind: 'password-strength', providers: [PasswordStrengthService] };
}

export function withHibp(config?: HibpConfig): {
  readonly kind: 'hibp';
  readonly providers: Provider[];
} {
  return {
    kind: 'hibp',
    providers: [
      WebCryptoService,
      HibpService,
      ...(config ? [{ provide: HIBP_CONFIG, useValue: config }] : []),
    ],
  };
}

export function withCsrf(config?: CsrfConfig): {
  readonly kind: 'csrf';
  readonly providers: Provider[];
} {
  return {
    kind: 'csrf',
    providers: [
      WebCryptoService,
      CsrfService,
      ...(config ? [{ provide: CSRF_CONFIG, useValue: config }] : []),
    ],
  };
}

export function withOAuthPkce(config?: OAuthPkceConfig): {
  readonly kind: 'oauth-pkce';
  readonly providers: Provider[];
} {
  return {
    kind: 'oauth-pkce',
    providers: [
      WebCryptoService,
      OAuthPkceService,
      ...(config ? [{ provide: OAUTH_PKCE_CONFIG, useValue: config }] : []),
    ],
  };
}

export function provideJwt(): EnvironmentProviders {
  return makeEnvironmentProviders(withJwt().providers);
}

export function provideWebAuthn(): EnvironmentProviders {
  return makeEnvironmentProviders(withWebAuthn().providers);
}

export function providePasswordStrength(): EnvironmentProviders {
  return makeEnvironmentProviders(withPasswordStrength().providers);
}

export function provideHibp(config?: HibpConfig): EnvironmentProviders {
  return makeEnvironmentProviders(withHibp(config).providers);
}

export function provideCsrf(config?: CsrfConfig): EnvironmentProviders {
  return makeEnvironmentProviders(withCsrf(config).providers);
}

export function provideOAuthPkce(config?: OAuthPkceConfig): EnvironmentProviders {
  return makeEnvironmentProviders(withOAuthPkce(config).providers);
}
