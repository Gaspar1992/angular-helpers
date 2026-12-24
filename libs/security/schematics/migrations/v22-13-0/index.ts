import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import {
  parseSourceFile,
  relocateNamedImports,
  visitTypeScriptFiles,
} from '../../../../../scripts/schematics/migration-utils';

const SOURCE_MODULE = '@angular-helpers/security';

const RELOCATED_EXPORTS: Readonly<Record<string, string>> = {
  withWebCrypto: '@angular-helpers/security/crypto',
  withSecureStorage: '@angular-helpers/security/crypto',
  withSecureMessage: '@angular-helpers/security/crypto',
  withSensitiveClipboard: '@angular-helpers/security/crypto',
  provideWebCrypto: '@angular-helpers/security/crypto',
  provideSecureStorage: '@angular-helpers/security/crypto',
  provideSecureMessage: '@angular-helpers/security/crypto',
  provideSensitiveClipboard: '@angular-helpers/security/crypto',
  HashAlgorithm: '@angular-helpers/security/crypto',
  HmacAlgorithm: '@angular-helpers/security/crypto',
  AesKeyLength: '@angular-helpers/security/crypto',
  AesEncryptResult: '@angular-helpers/security/crypto',
  WebCryptoService: '@angular-helpers/security/crypto',
  StorageTarget: '@angular-helpers/security/crypto',
  SecureStorageConfig: '@angular-helpers/security/crypto',
  SECURE_STORAGE_CONFIG: '@angular-helpers/security/crypto',
  SecureStorageService: '@angular-helpers/security/crypto',
  SecureMessageConfig: '@angular-helpers/security/crypto',
  SecureMessage: '@angular-helpers/security/crypto',
  SecureMessageService: '@angular-helpers/security/crypto',
  ClipboardUnsupportedError: '@angular-helpers/security/crypto',
  SensitiveCopyOptions: '@angular-helpers/security/crypto',
  CopyStatus: '@angular-helpers/security/crypto',
  SensitiveClipboardService: '@angular-helpers/security/crypto',
  withJwt: '@angular-helpers/security/auth',
  withWebAuthn: '@angular-helpers/security/auth',
  withPasswordStrength: '@angular-helpers/security/auth',
  withHibp: '@angular-helpers/security/auth',
  withCsrf: '@angular-helpers/security/auth',
  provideJwt: '@angular-helpers/security/auth',
  provideWebAuthn: '@angular-helpers/security/auth',
  providePasswordStrength: '@angular-helpers/security/auth',
  provideHibp: '@angular-helpers/security/auth',
  provideCsrf: '@angular-helpers/security/auth',
  InvalidJwtError: '@angular-helpers/security/auth',
  JwtStandardClaims: '@angular-helpers/security/auth',
  JwtService: '@angular-helpers/security/auth',
  PublicKeyCredentialUserEntityJSON: '@angular-helpers/security/auth',
  PublicKeyCredentialDescriptorJSON: '@angular-helpers/security/auth',
  PublicKeyCredentialCreationOptionsJSON: '@angular-helpers/security/auth',
  AuthenticatorAttestationResponseJSON: '@angular-helpers/security/auth',
  PublicKeyCredentialRegistrationJSON: '@angular-helpers/security/auth',
  PublicKeyCredentialRequestOptionsJSON: '@angular-helpers/security/auth',
  AuthenticatorAssertionResponseJSON: '@angular-helpers/security/auth',
  PublicKeyCredentialAuthenticationJSON: '@angular-helpers/security/auth',
  WebAuthnService: '@angular-helpers/security/auth',
  PasswordStrengthResult: '@angular-helpers/security/auth',
  PasswordStrengthService: '@angular-helpers/security/auth',
  HibpConfig: '@angular-helpers/security/auth',
  HIBP_CONFIG: '@angular-helpers/security/auth',
  HibpResult: '@angular-helpers/security/auth',
  HibpService: '@angular-helpers/security/auth',
  withCsrfHeader: '@angular-helpers/security/auth',
  CsrfStorageTarget: '@angular-helpers/security/auth',
  HttpMethod: '@angular-helpers/security/auth',
  CsrfConfig: '@angular-helpers/security/auth',
  CSRF_CONFIG: '@angular-helpers/security/auth',
  CsrfService: '@angular-helpers/security/auth',
  CsrfHeaderOptions: '@angular-helpers/security/auth',
  withInputSanitizer: '@angular-helpers/security/sanitization',
  withCsp: '@angular-helpers/security/sanitization',
  provideInputSanitizer: '@angular-helpers/security/sanitization',
  provideCsp: '@angular-helpers/security/sanitization',
  assessPasswordStrength: '@angular-helpers/security/sanitization',
  containsScriptInjection: '@angular-helpers/security/sanitization',
  containsSqlInjectionHints: '@angular-helpers/security/sanitization',
  isHtmlSafe: '@angular-helpers/security/sanitization',
  isUrlSafe: '@angular-helpers/security/sanitization',
  HtmlSanitizerOptions: '@angular-helpers/security/sanitization',
  PasswordScore: '@angular-helpers/security/sanitization',
  PasswordAssessment: '@angular-helpers/security/sanitization',
  SanitizerConfig: '@angular-helpers/security/sanitization',
  TrustedHTML: '@angular-helpers/security/sanitization',
  TrustedScript: '@angular-helpers/security/sanitization',
  TrustedScriptURL: '@angular-helpers/security/sanitization',
  TrustedTypePolicyOptions: '@angular-helpers/security/sanitization',
  TrustedTypePolicy: '@angular-helpers/security/sanitization',
  SANITIZER_CONFIG: '@angular-helpers/security/sanitization',
  InputSanitizerService: '@angular-helpers/security/sanitization',
  SafeHtmlDirective: '@angular-helpers/security/sanitization',
  serializeCsp: '@angular-helpers/security/sanitization',
  parseCsp: '@angular-helpers/security/sanitization',
  CspDirectives: '@angular-helpers/security/sanitization',
  CspAuditIssue: '@angular-helpers/security/sanitization',
  CspAuditReport: '@angular-helpers/security/sanitization',
  CspPolicyBuilder: '@angular-helpers/security/sanitization',
  CspService: '@angular-helpers/security/sanitization',
  withRegexSecurity: '@angular-helpers/security/regex',
  provideRegexSecurity: '@angular-helpers/security/regex',
  RegexSecurityService: '@angular-helpers/security/regex',
  RegexSecurityDefaults: '@angular-helpers/security/regex',
  REGEX_SECURITY_DEFAULTS: '@angular-helpers/security/regex',
  RegexSecurityConfig: '@angular-helpers/security/regex',
  RegexTestResult: '@angular-helpers/security/regex',
  RegexSecurityResult: '@angular-helpers/security/regex',
  RegexBuilderOptions: '@angular-helpers/security/regex',
  RegexAnalyzerService: '@angular-helpers/security/regex',
  RegexWorkerConfig: '@angular-helpers/security/regex',
  REGEX_WORKER_CONFIG: '@angular-helpers/security/regex',
  RegexWorkerPoolService: '@angular-helpers/security/regex',
  withSessionIdle: '@angular-helpers/security/session',
  withRateLimiter: '@angular-helpers/security/session',
  provideSessionIdle: '@angular-helpers/security/session',
  provideRateLimiter: '@angular-helpers/security/session',
  SessionIdleConfig: '@angular-helpers/security/session',
  SessionIdleService: '@angular-helpers/security/session',
  injectSessionIdle: '@angular-helpers/security/session',
  SessionIdleRef: '@angular-helpers/security/session',
  RateLimitPolicy: '@angular-helpers/security/session',
  RateLimiterConfig: '@angular-helpers/security/session',
  RATE_LIMITER_CONFIG: '@angular-helpers/security/session',
  RateLimitExceededError: '@angular-helpers/security/session',
  RateLimiterService: '@angular-helpers/security/session',
  injectRateLimiter: '@angular-helpers/security/session',
  RateLimiterRef: '@angular-helpers/security/session',
};

/**
 * Migration schematic for `@angular-helpers/security@22.13.0`.
 *
 * Relocates root barrel imports from `@angular-helpers/security` to their domain secondary entry points (`./crypto`, `./auth`, `./sanitization`, `./regex`, `./session`).
 */
export function migrate(): Rule {
  return (tree: Tree, context: SchematicContext) => {
    let updatedFiles = 0;

    visitTypeScriptFiles(tree, (filePath, content) => {
      if (!content.includes(SOURCE_MODULE)) {
        return;
      }

      const sourceFile = parseSourceFile(filePath, content);
      const result = relocateNamedImports(sourceFile, SOURCE_MODULE, RELOCATED_EXPORTS);

      if (result.changed && result.content !== content) {
        tree.overwrite(filePath, result.content);
        updatedFiles++;
        context.logger.info(
          `Updated imports in ${filePath} (${result.relocatedSymbols.join(', ')})`,
        );
      }
    });

    if (updatedFiles > 0) {
      context.logger.info(
        `✓ Migrated @angular-helpers/security@22.13.0 domain entry-point imports in ${updatedFiles} file(s).`,
      );
    }

    return tree;
  };
}
