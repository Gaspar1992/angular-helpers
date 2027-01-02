import { chain, type Rule, type SchematicContext, type Tree } from '@angular-devkit/schematics';
import {
  addPackageJsonDependency,
  addRootProviderRule,
  checkAngularPeerDependency,
  schedulePackageInstall,
} from '../../../../scripts/schematics/ng-add-utils';
import type { Schema } from './schema';

const PACKAGE_NAME = '@angular-helpers/storage';
const TOON_PACKAGE = '@toon-format/toon';
const TOON_VERSION = '^2.0.0';

/**
 * ng-add schematic for @angular-helpers/storage.
 *
 * Wires provideStorage() into the application root and optionally installs @toon-format/toon.
 */
export function ngAdd(options: Schema = {}): Rule {
  return chain([
    (tree: Tree, context: SchematicContext) => {
      checkAngularPeerDependency(tree, context, { packageName: '@angular/core', required: true });
      return tree;
    },
    addRootProviderRule({
      project: options.project,
      importPath: PACKAGE_NAME,
      importSymbols: ['provideStorage'],
      providerExpression: 'provideStorage()',
      alreadyConfiguredToken: 'provideStorage',
    }),
    (tree: Tree, context: SchematicContext) => {
      if (options.installToon) {
        const added = addPackageJsonDependency(tree, {
          name: TOON_PACKAGE,
          version: TOON_VERSION,
          type: 'dependencies',
        });
        if (added) {
          context.logger.info(
            `Added optional peer ${TOON_PACKAGE}@${TOON_VERSION} to dependencies.`,
          );
        }
      }

      schedulePackageInstall(context, options.skipInstall);

      context.logger.info(`✓ ${PACKAGE_NAME} setup complete!`);
      context.logger.info('  Next steps:');
      context.logger.info(
        '  1. Use injectStorageSignal() or injectStorageResource() in your components and services',
      );
      context.logger.info(
        '  2. Configure provideStorage(withCrypto(passphrase), withToon(), withWorker(...)) as needed',
      );
      context.logger.info(
        '  3. In your Web Worker, call attachStorageWorker(withWorkerCrypto(), withWorkerToon()) for encryption/TOON, or bare attachStorageWorker() for a minimal JSON worker',
      );

      return tree;
    },
  ]);
}
