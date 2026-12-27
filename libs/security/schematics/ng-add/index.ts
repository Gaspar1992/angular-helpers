import { chain, type Rule, type SchematicContext, type Tree } from '@angular-devkit/schematics';
import {
  addRootProviderRule,
  checkAngularPeerDependency,
  schedulePackageInstall,
} from '../../../../scripts/schematics/ng-add-utils';
import type { Schema, SecurityFeatureOption } from './schema';

const PACKAGE_NAME = '@angular-helpers/security';

const FEATURE_FN_MAP: Record<SecurityFeatureOption, string> = {
  'web-crypto': 'withWebCrypto',
  'rate-limiter': 'withRateLimiter',
  'regex-security': 'withRegexSecurity',
  'secure-storage': 'withSecureStorage',
  'input-sanitizer': 'withInputSanitizer',
  'password-strength': 'withPasswordStrength',
  jwt: 'withJwt',
  csrf: 'withCsrf',
  'session-idle': 'withSessionIdle',
  csp: 'withCsp',
  'web-authn': 'withWebAuthn',
  hibp: 'withHibp',
  'sensitive-clipboard': 'withSensitiveClipboard',
  'secure-message': 'withSecureMessage',
};

const DEFAULT_FEATURES: SecurityFeatureOption[] = ['web-crypto', 'rate-limiter'];

/**
 * ng-add schematic for @angular-helpers/security.
 *
 * Prompts for tree-shakable with*() feature functions and wires provideSecurity(...)
 * into the application root.
 */
export function ngAdd(options: Schema = {}): Rule {
  const selectedFeatures = options.features ?? DEFAULT_FEATURES;
  const featureFns = selectedFeatures
    .map((feature) => FEATURE_FN_MAP[feature])
    .filter((fn): fn is string => Boolean(fn));
  const uniqueFeatureFns = [...new Set(featureFns)];

  const importSymbols = ['provideSecurity', ...uniqueFeatureFns];
  const providerExpression =
    uniqueFeatureFns.length > 0
      ? `provideSecurity(${uniqueFeatureFns.map((fn) => `${fn}()`).join(', ')})`
      : 'provideSecurity()';

  return chain([
    (tree: Tree, context: SchematicContext) => {
      checkAngularPeerDependency(tree, context, { packageName: '@angular/core', required: true });
      return tree;
    },
    addRootProviderRule({
      project: options.project,
      importPath: PACKAGE_NAME,
      importSymbols,
      providerExpression,
      alreadyConfiguredToken: 'provideSecurity',
    }),
    (tree: Tree, context: SchematicContext) => {
      schedulePackageInstall(context, options.skipInstall, PACKAGE_NAME);

      context.logger.info(`✓ ${PACKAGE_NAME} setup complete!`);
      context.logger.info('  Next steps:');
      context.logger.info(
        '  1. Inject enabled security services (e.g. WebCryptoService, injectRateLimiter) in your components',
      );
      context.logger.info(
        '  2. Add or remove with*() feature functions inside provideSecurity(...) at any time',
      );

      return tree;
    },
  ]);
}
