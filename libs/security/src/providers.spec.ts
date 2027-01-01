import '@angular/compiler';
import { describe, it, expect } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  provideSecurity,
  provideSecurityConfig,
  provideRegexSecurity,
  provideWebCrypto,
  provideSecureStorage,
  provideInputSanitizer,
  providePasswordStrength,
  provideJwt,
  provideSensitiveClipboard,
  provideHibp,
  provideRateLimiter,
  provideCsrf,
  provideSessionIdle,
  provideSecureMessage,
  provideWebAuthn,
  provideCsp,
  provideOAuthPkce,
} from './providers';
import { withWebCrypto, withRegexSecurity, withRateLimiter, withOAuthPkce } from './features';
import { RegexSecurityService, REGEX_SECURITY_DEFAULTS } from '@angular-helpers/security/regex';
import { RegexAnalyzerService } from '@angular-helpers/security/regex';
import { RegexWorkerPoolService } from '@angular-helpers/security/regex';
import { WebCryptoService } from '@angular-helpers/security/crypto';
import { SecureStorageService, SECURE_STORAGE_CONFIG } from '@angular-helpers/security/crypto';
import { InputSanitizerService, SANITIZER_CONFIG } from '@angular-helpers/security/sanitization';
import { PasswordStrengthService } from '@angular-helpers/security/auth';
import { JwtService } from '@angular-helpers/security/auth';
import { SensitiveClipboardService } from '@angular-helpers/security/crypto';
import { HibpService, HIBP_CONFIG } from '@angular-helpers/security/auth';
import { RateLimiterService, RATE_LIMITER_CONFIG } from '@angular-helpers/security/session';
import { CsrfService, CSRF_CONFIG } from '@angular-helpers/security/auth';
import { SessionIdleService } from '@angular-helpers/security/session';
import { SecureMessageService } from '@angular-helpers/security/crypto';
import { WebAuthnService } from '@angular-helpers/security/auth';
import { OAuthPkceService, OAUTH_PKCE_CONFIG } from '@angular-helpers/security/auth';
import { CspService } from '@angular-helpers/security/sanitization';

describe('Security Providers', () => {
  describe('provideSecurity', () => {
    it('registers zero services when called with no features', () => {
      TestBed.configureTestingModule({
        providers: [provideSecurity()],
      });

      expect(TestBed.inject(RegexSecurityService, null)).toBeNull();
      expect(TestBed.inject(WebCryptoService, null)).toBeNull();
      expect(TestBed.inject(RateLimiterService, null)).toBeNull();
    });

    it('registers only the selected with*() features', () => {
      TestBed.configureTestingModule({
        providers: [provideSecurity(withWebCrypto(), withRateLimiter({ maxRequests: 5 }))],
      });

      expect(TestBed.inject(WebCryptoService)).toBeTruthy();
      expect(TestBed.inject(RateLimiterService)).toBeTruthy();
      expect(TestBed.inject(RATE_LIMITER_CONFIG)).toEqual({ maxRequests: 5 });
      expect(TestBed.inject(RegexSecurityService, null)).toBeNull();
      expect(TestBed.inject(RegexWorkerPoolService, null)).toBeNull();
    });

    it('supports withRegexSecurity config', () => {
      TestBed.configureTestingModule({
        providers: [provideSecurity(withRegexSecurity({ defaultTimeout: 1200, safeMode: true }))],
      });

      expect(TestBed.inject(RegexAnalyzerService)).toBeTruthy();
      expect(TestBed.inject(RegexWorkerPoolService)).toBeTruthy();
      expect(TestBed.inject(RegexSecurityService)).toBeTruthy();
      expect(TestBed.inject(REGEX_SECURITY_DEFAULTS)).toEqual({
        defaultTimeout: 1200,
        safeMode: true,
      });
    });
  });

  describe('provideSecurityConfig (legacy)', () => {
    it('provides default security services (RegexSecurity and WebCrypto)', () => {
      TestBed.configureTestingModule({
        providers: [provideSecurityConfig()],
      });

      expect(TestBed.inject(RegexAnalyzerService)).toBeTruthy();
      expect(TestBed.inject(RegexWorkerPoolService)).toBeTruthy();
      expect(TestBed.inject(RegexSecurityService)).toBeTruthy();
      expect(TestBed.inject(WebCryptoService)).toBeTruthy();
      expect(TestBed.inject(REGEX_SECURITY_DEFAULTS)).toEqual({
        defaultTimeout: 5000,
        safeMode: false,
      });
    });

    it('propagates custom defaultTimeout and safeMode to REGEX_SECURITY_DEFAULTS', () => {
      TestBed.configureTestingModule({
        providers: [
          provideSecurityConfig({
            defaultTimeout: 1500,
            safeMode: true,
          }),
        ],
      });

      expect(TestBed.inject(REGEX_SECURITY_DEFAULTS)).toEqual({
        defaultTimeout: 1500,
        safeMode: true,
      });
    });

    it('provides WebCryptoService automatically when enableSecureMessage is true even if enableWebCrypto is false', () => {
      TestBed.configureTestingModule({
        providers: [
          provideSecurityConfig({
            enableWebCrypto: false,
            enableSecureMessage: true,
          }),
        ],
      });

      expect(TestBed.inject(WebCryptoService)).toBeTruthy();
      expect(TestBed.inject(SecureMessageService)).toBeTruthy();
    });

    it('can disable default services via config', () => {
      TestBed.configureTestingModule({
        providers: [
          provideSecurityConfig({
            enableRegexSecurity: false,
            enableWebCrypto: false,
          }),
        ],
      });

      expect(TestBed.inject(RegexSecurityService, null)).toBeNull();
      expect(TestBed.inject(WebCryptoService, null)).toBeNull();
      expect(TestBed.inject(REGEX_SECURITY_DEFAULTS, null)).toBeNull();
    });

    it('provides all optional services when enabled via config', () => {
      TestBed.configureTestingModule({
        providers: [
          provideSecurityConfig({
            enableSecureStorage: true,
            enableInputSanitizer: true,
            enablePasswordStrength: true,
            enableJwt: true,
            enableSensitiveClipboard: true,
            enableHibp: true,
            enableRateLimiter: true,
            enableCsrf: true,
            enableSessionIdle: true,
            enableSecureMessage: true,
            enableWebAuthn: true,
            enableCsp: true,
          }),
        ],
      });

      expect(TestBed.inject(SecureStorageService)).toBeTruthy();
      expect(TestBed.inject(InputSanitizerService)).toBeTruthy();
      expect(TestBed.inject(PasswordStrengthService)).toBeTruthy();
      expect(TestBed.inject(JwtService)).toBeTruthy();
      expect(TestBed.inject(SensitiveClipboardService)).toBeTruthy();
      expect(TestBed.inject(HibpService)).toBeTruthy();
      expect(TestBed.inject(RateLimiterService)).toBeTruthy();
      expect(TestBed.inject(CsrfService)).toBeTruthy();
      expect(TestBed.inject(SessionIdleService)).toBeTruthy();
      expect(TestBed.inject(SecureMessageService)).toBeTruthy();
      expect(TestBed.inject(WebAuthnService)).toBeTruthy();
      expect(TestBed.inject(CspService)).toBeTruthy();
    });

    it('deduplicates WebCryptoService across overlapping config flags', () => {
      const envProviders = provideSecurityConfig({
        enableRegexSecurity: false,
        enableWebCrypto: true,
        enableHibp: true,
        enableCsrf: true,
        enableSecureMessage: true,
      });

      const registeredProviders = (envProviders as unknown as { ɵproviders: unknown[] }).ɵproviders;
      expect(registeredProviders.filter((provider) => provider === WebCryptoService)).toHaveLength(
        1,
      );

      TestBed.configureTestingModule({
        providers: [envProviders],
      });

      expect(TestBed.inject(WebCryptoService)).toBeTruthy();
      expect(TestBed.inject(HibpService)).toBeTruthy();
      expect(TestBed.inject(CsrfService)).toBeTruthy();
      expect(TestBed.inject(SecureMessageService)).toBeTruthy();
    });
  });

  describe('individual provider functions', () => {
    it('provideRegexSecurity with and without config', () => {
      TestBed.configureTestingModule({
        providers: [provideRegexSecurity({ defaultTimeout: 2500, safeMode: true })],
      });
      expect(TestBed.inject(RegexSecurityService)).toBeTruthy();
      expect(TestBed.inject(RegexAnalyzerService)).toBeTruthy();
      expect(TestBed.inject(RegexWorkerPoolService)).toBeTruthy();
      expect(TestBed.inject(REGEX_SECURITY_DEFAULTS)).toEqual({
        defaultTimeout: 2500,
        safeMode: true,
      });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideRegexSecurity()] });
      expect(TestBed.inject(RegexSecurityService)).toBeTruthy();
      expect(TestBed.inject(REGEX_SECURITY_DEFAULTS, null)).toBeNull();
    });

    it('provideWebCrypto', () => {
      TestBed.configureTestingModule({ providers: [provideWebCrypto()] });
      expect(TestBed.inject(WebCryptoService)).toBeTruthy();
    });

    it('provideSecureStorage with and without config', () => {
      TestBed.configureTestingModule({
        providers: [provideSecureStorage({ storage: 'session' })],
      });
      expect(TestBed.inject(SecureStorageService)).toBeTruthy();
      expect(TestBed.inject(SECURE_STORAGE_CONFIG)).toEqual({ storage: 'session' });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideSecureStorage()],
      });
      expect(TestBed.inject(SecureStorageService)).toBeTruthy();
      expect(TestBed.inject(SECURE_STORAGE_CONFIG, null)).toBeNull();
    });

    it('provideInputSanitizer with and without config', () => {
      TestBed.configureTestingModule({
        providers: [provideInputSanitizer({ allowedTags: ['p', 'div'] })],
      });
      expect(TestBed.inject(InputSanitizerService)).toBeTruthy();
      expect(TestBed.inject(SANITIZER_CONFIG)).toEqual({ allowedTags: ['p', 'div'] });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideInputSanitizer()],
      });
      expect(TestBed.inject(InputSanitizerService)).toBeTruthy();
      expect(TestBed.inject(SANITIZER_CONFIG, null)).toBeNull();
    });

    it('providePasswordStrength', () => {
      TestBed.configureTestingModule({ providers: [providePasswordStrength()] });
      expect(TestBed.inject(PasswordStrengthService)).toBeTruthy();
    });

    it('provideJwt', () => {
      TestBed.configureTestingModule({ providers: [provideJwt()] });
      expect(TestBed.inject(JwtService)).toBeTruthy();
    });

    it('provideSensitiveClipboard', () => {
      TestBed.configureTestingModule({ providers: [provideSensitiveClipboard()] });
      expect(TestBed.inject(SensitiveClipboardService)).toBeTruthy();
    });

    it('provideHibp with and without config', () => {
      TestBed.configureTestingModule({
        providers: [provideHibp({ endpoint: 'https://custom.hibp/' })],
      });
      expect(TestBed.inject(HibpService)).toBeTruthy();
      expect(TestBed.inject(WebCryptoService)).toBeTruthy();
      expect(TestBed.inject(HIBP_CONFIG)).toEqual({ endpoint: 'https://custom.hibp/' });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideHibp()],
      });
      expect(TestBed.inject(HibpService)).toBeTruthy();
      expect(TestBed.inject(HIBP_CONFIG, null)).toBeNull();
    });

    it('provideRateLimiter with and without config', () => {
      TestBed.configureTestingModule({
        providers: [provideRateLimiter({ maxRequests: 10, windowMs: 1000 })],
      });
      expect(TestBed.inject(RateLimiterService)).toBeTruthy();
      expect(TestBed.inject(RATE_LIMITER_CONFIG)).toEqual({ maxRequests: 10, windowMs: 1000 });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideRateLimiter()],
      });
      expect(TestBed.inject(RateLimiterService)).toBeTruthy();
      expect(TestBed.inject(RATE_LIMITER_CONFIG, null)).toBeNull();
    });

    it('provideCsrf with and without config', () => {
      TestBed.configureTestingModule({
        providers: [provideCsrf({ storage: 'local' })],
      });
      expect(TestBed.inject(CsrfService)).toBeTruthy();
      expect(TestBed.inject(WebCryptoService)).toBeTruthy();
      expect(TestBed.inject(CSRF_CONFIG)).toEqual({ storage: 'local' });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideCsrf()],
      });
      expect(TestBed.inject(CsrfService)).toBeTruthy();
      expect(TestBed.inject(CSRF_CONFIG, null)).toBeNull();
    });

    it('provideSessionIdle', () => {
      TestBed.configureTestingModule({ providers: [provideSessionIdle()] });
      expect(TestBed.inject(SessionIdleService)).toBeTruthy();
    });

    it('provideSecureMessage', () => {
      TestBed.configureTestingModule({ providers: [provideSecureMessage()] });
      expect(TestBed.inject(SecureMessageService)).toBeTruthy();
      expect(TestBed.inject(WebCryptoService)).toBeTruthy();
    });

    it('provideWebAuthn', () => {
      TestBed.configureTestingModule({ providers: [provideWebAuthn()] });
      expect(TestBed.inject(WebAuthnService)).toBeTruthy();
    });

    it('provideCsp', () => {
      TestBed.configureTestingModule({ providers: [provideCsp()] });
      expect(TestBed.inject(CspService)).toBeTruthy();
    });

    it('provideOAuthPkce and provideSecurity(withOAuthPkce) with and without config', () => {
      TestBed.configureTestingModule({
        providers: [provideSecurity(withOAuthPkce({ storageKeyPrefix: 'pkce_test:' }))],
      });
      expect(TestBed.inject(OAuthPkceService)).toBeTruthy();
      expect(TestBed.inject(WebCryptoService)).toBeTruthy();
      expect(TestBed.inject(OAUTH_PKCE_CONFIG)).toEqual({ storageKeyPrefix: 'pkce_test:' });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideOAuthPkce()],
      });
      expect(TestBed.inject(OAuthPkceService)).toBeTruthy();
      expect(TestBed.inject(WebCryptoService)).toBeTruthy();
      expect(TestBed.inject(OAUTH_PKCE_CONFIG, null)).toBeNull();
    });
  });
});
