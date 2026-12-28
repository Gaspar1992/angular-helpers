import { chain, type Rule, type SchematicContext, type Tree } from '@angular-devkit/schematics';
import {
  addRootProviderRule,
  checkAngularPeerDependency,
  schedulePackageInstall,
} from '../../../../scripts/schematics/ng-add-utils';
import type { Schema } from './schema';

const PACKAGE_NAME = '@angular-helpers/browser-web-apis';

/**
 * ng-add schematic for @angular-helpers/browser-web-apis.
 *
 * Wires provideBrowserWebApis() into the application root and verifies Angular 20-22 peers.
 */
export function ngAdd(options: Schema = {}): Rule {
  return chain([
    (tree: Tree, context: SchematicContext) => {
      checkAngularPeerDependency(tree, context, { packageName: '@angular/core', required: true });
      checkAngularPeerDependency(tree, context, { packageName: '@angular/common', required: true });
      return tree;
    },
    addRootProviderRule({
      project: options.project,
      importPath: PACKAGE_NAME,
      importSymbols: ['provideBrowserWebApis'],
      providerExpression: 'provideBrowserWebApis()',
      alreadyConfiguredToken: 'provideBrowserWebApis',
    }),
    (tree: Tree, context: SchematicContext) => {
      schedulePackageInstall(context, options.skipInstall, PACKAGE_NAME);

      context.logger.info(`✓ ${PACKAGE_NAME} setup complete!`);
      context.logger.info('  Next steps:');
      context.logger.info(
        '  1. Inject signal primitives (e.g. injectGeolocation, injectClipboard, injectBattery) in components',
      );
      context.logger.info(
        '  2. Pass with*() feature functions to provideBrowserWebApis(...) as needed (e.g. withCamera(), withGeolocation())',
      );

      return tree;
    },
  ]);
}
