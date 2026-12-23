import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import {
  addProviderToAppConfig,
  checkAngularPeerDependency,
  schedulePackageInstall,
} from '../../../../scripts/schematics/ng-add-utils';
import type { Schema } from './schema';

const PACKAGE_NAME = '@angular-helpers/browser-web-apis';

/**
 * ng-add schematic for @angular-helpers/browser-web-apis.
 *
 * Wires provideBrowserWebApis() into app.config.ts and verifies Angular 20-22 peers.
 */
export function ngAdd(options: Schema = {}): Rule {
  return (tree: Tree, context: SchematicContext) => {
    checkAngularPeerDependency(tree, context, { packageName: '@angular/core', required: true });
    checkAngularPeerDependency(tree, context, { packageName: '@angular/common', required: true });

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
