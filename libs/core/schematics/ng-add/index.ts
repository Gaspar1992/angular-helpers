import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import {
  checkPeerDependencyRange,
  schedulePackageInstall,
} from '../../../../scripts/schematics/ng-add-utils';
import type { Schema } from './schema';

const PACKAGE_NAME = '@angular-helpers/core';

/**
 * ng-add schematic for @angular-helpers/core.
 *
 * Verifies @angular/core and @angular/common (^22.0.0) peer compatibility
 * and schedules package installation.
 */
export function ngAdd(options: Schema = {}): Rule {
  return (tree: Tree, context: SchematicContext) => {
    const corePeer = checkPeerDependencyRange(tree, context, {
      packageName: '@angular/core',
      expectedMajors: [22],
      rangeLabel: '^22.0.0',
      required: true,
    });
    const commonPeer = checkPeerDependencyRange(tree, context, {
      packageName: '@angular/common',
      expectedMajors: [22],
      rangeLabel: '^22.0.0',
      required: true,
    });

    if (corePeer.compatible && commonPeer.compatible) {
      context.logger.info(
        'Verified Angular 22 peer compatibility (@angular/core, @angular/common).',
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
