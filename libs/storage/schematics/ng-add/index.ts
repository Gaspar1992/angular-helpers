import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import {
  addPackageJsonDependency,
  addProviderToAppConfig,
  checkPeerDependencyRange,
  schedulePackageInstall,
} from '../../../../scripts/schematics/ng-add-utils';
import type { Schema } from './schema';

const PACKAGE_NAME = '@angular-helpers/storage';
const TOON_PACKAGE = '@toon-format/toon';
const TOON_VERSION = '^2.0.0';

/**
 * ng-add schematic for @angular-helpers/storage.
 *
 * Wires provideStorage() into app.config.ts and optionally installs @toon-format/toon.
 */
export function ngAdd(options: Schema = {}): Rule {
  return (tree: Tree, context: SchematicContext) => {
    checkPeerDependencyRange(tree, context, {
      packageName: '@angular/core',
      expectedMajors: [22],
      rangeLabel: '^22.0.0',
      required: true,
    });

    addProviderToAppConfig(tree, context, {
      project: options.project,
      importPath: PACKAGE_NAME,
      importSymbols: ['provideStorage'],
      providerExpression: 'provideStorage()',
      alreadyConfiguredToken: 'provideStorage',
    });

    if (options.installToon) {
      const added = addPackageJsonDependency(tree, {
        name: TOON_PACKAGE,
        version: TOON_VERSION,
        type: 'dependencies',
      });
      if (added) {
        context.logger.info(`Added optional peer ${TOON_PACKAGE}@${TOON_VERSION} to dependencies.`);
      }
    }

    schedulePackageInstall(context, options.skipInstall);

    context.logger.info(`✓ ${PACKAGE_NAME} setup complete!`);
    context.logger.info('  Next steps:');
    context.logger.info(
      '  1. Use injectStorageSignal() or injectStorageResource() in your components and services',
    );
    context.logger.info(
      '  2. Configure passphrase or workerFactory inside provideStorage({ ... }) if using encryption or workers',
    );

    return tree;
  };
}
