import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import {
  addProviderToAppConfig,
  checkPeerDependencyRange,
  schedulePackageInstall,
} from '../../../../scripts/schematics/ng-add-utils';
import type { Schema } from './schema';

const PACKAGE_NAME = '@angular-helpers/browser-web-apis';

/**
 * ng-add schematic for @angular-helpers/browser-web-apis.
 *
 * Wires provideBrowserWebApis() into app.config.ts and verifies Angular 22 peers.
 */
export function ngAdd(options: Schema = {}): Rule {
  return (tree: Tree, context: SchematicContext) => {
    checkPeerDependencyRange(tree, context, {
      packageName: '@angular/core',
      expectedMajors: [22],
      rangeLabel: '^22.0.0',
      required: true,
    });
    checkPeerDependencyRange(tree, context, {
      packageName: '@angular/common',
      expectedMajors: [22],
      rangeLabel: '^22.0.0',
      required: true,
    });

    addProviderToAppConfig(tree, context, {
      project: options.project,
      importPath: PACKAGE_NAME,
      importSymbols: ['provideBrowserWebApis'],
      providerExpression: 'provideBrowserWebApis()',
      alreadyConfiguredToken: 'provideBrowserWebApis',
    });

    schedulePackageInstall(context, options.skipInstall, PACKAGE_NAME);

    context.logger.info(`✓ ${PACKAGE_NAME} setup complete!`);
    context.logger.info('  Next steps:');
    context.logger.info(
      '  1. Inject signal primitives (e.g. injectGeolocation, injectClipboard, injectBattery) in components',
    );
    context.logger.info(
      '  2. Pass specific service providers to provideBrowserWebApis({ services: [...] }) as needed',
    );

    return tree;
  };
}
