import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import {
  checkAngularPeerDependency,
  schedulePackageInstall,
} from '../../../../scripts/schematics/ng-add-utils';
import type { Schema } from './schema';

const PACKAGE_NAME = '@angular-helpers/core';

/**
 * ng-add schematic for @angular-helpers/core.
 *
 * Verifies @angular/core and @angular/common (^20.0.0 || ^21.0.0 || ^22.0.0) peer compatibility
 * and schedules package installation.
 */
export function ngAdd(options: Schema = {}): Rule {
  return (tree: Tree, context: SchematicContext) => {
    const corePeer = checkAngularPeerDependency(tree, context, {
      packageName: '@angular/core',
      required: true,
    });
    const commonPeer = checkAngularPeerDependency(tree, context, {
      packageName: '@angular/common',
      required: true,
    });

    if (corePeer.compatible && commonPeer.compatible) {
      context.logger.info(
        'Verified Angular 20-22 peer compatibility (@angular/core, @angular/common).',
      );
    }

    schedulePackageInstall(context, options.skipInstall, PACKAGE_NAME);

    context.logger.info(`✓ ${PACKAGE_NAME} setup complete!`);
    context.logger.info('  Next steps:');
    context.logger.info(
      '  1. Import utilities such as injectPlatform, injectWorkerPool, or debouncedSignal from @angular-helpers/core',
    );
    context.logger.info(
      '  2. No root provider registration is required for @angular-helpers/core primitives',
    );

    return tree;
  };
}
