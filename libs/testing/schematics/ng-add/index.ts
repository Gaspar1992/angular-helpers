import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import {
  checkAngularPeerDependency,
  checkPeerDependencyRange,
  ensureDevDependency,
  schedulePackageInstall,
} from '../../../../scripts/schematics/ng-add-utils';
import type { Schema } from './schema';

declare const __ANGULAR_HELPERS_PACKAGE_VERSION__: string;

const PACKAGE_NAME = '@angular-helpers/testing';
const PACKAGE_VERSION = __ANGULAR_HELPERS_PACKAGE_VERSION__;

/**
 * ng-add schematic for @angular-helpers/testing.
 *
 * Ensures @angular-helpers/testing is installed in devDependencies and checks
 * test runner (Vitest ^3.0.0 || ^4.0.0) compatibility.
 */
export function ngAdd(options: Schema = {}): Rule {
  return (tree: Tree, context: SchematicContext) => {
    checkAngularPeerDependency(tree, context, { packageName: '@angular/core', required: true });

    const modified = ensureDevDependency(tree, PACKAGE_NAME, PACKAGE_VERSION);
    if (modified) {
      context.logger.info(`Configured ${PACKAGE_NAME} in devDependencies.`);
    }

    const vitestCheck = checkPeerDependencyRange(tree, context, {
      packageName: 'vitest',
      expectedMajors: [3, 4],
      rangeLabel: '^3.0.0 || ^4.0.0',
      required: false,
    });

    if (vitestCheck.found && vitestCheck.compatible) {
      context.logger.info(`Detected compatible Vitest runner (${vitestCheck.declaredVersion}).`);
    } else if (!vitestCheck.found) {
      context.logger.info(
        'Vitest was not detected in package.json. @angular-helpers/testing works with Vitest (^3.0.0 || ^4.0.0) and Jest.',
      );
    }

    schedulePackageInstall(context, options.skipInstall);

    context.logger.info(`✓ ${PACKAGE_NAME} setup complete!`);
    context.logger.info('  Next steps:');
    context.logger.info(
      '  1. Import render, provideMockService, and setupHeadlessBrowserMocks from @angular-helpers/testing in your spec files',
    );
    context.logger.info('  2. Run your test suite with vitest or ng test');

    return tree;
  };
}
