import { chain, type Rule, type SchematicContext, type Tree } from '@angular-devkit/schematics';
import {
  addPackageJsonDependency,
  addRootProviderRule,
  checkAngularPeerDependency,
  schedulePackageInstall,
} from '../utils/workspace.js';
import type { Schema } from './schema.js';

const BROWSER_WEB_APIS_PKG = '@angular-helpers/browser-web-apis';
const BROWSER_WEB_APIS_VERSION = '^22.10.0';

/**
 * ng-add schematic for @angular-helpers/schematics.
 *
 * Installs @angular-helpers/browser-web-apis, wires provideBrowserWebApis() into
 * the application root idempotently, and prints next-step CLI generator commands.
 */
export function ngAdd(options: Schema = {}): Rule {
  return chain([
    (tree: Tree, context: SchematicContext) => {
      checkAngularPeerDependency(tree, context, { packageName: '@angular/core', required: true });
      checkAngularPeerDependency(tree, context, { packageName: '@angular/common', required: true });

      const addedDep = addPackageJsonDependency(tree, {
        name: BROWSER_WEB_APIS_PKG,
        version: BROWSER_WEB_APIS_VERSION,
        type: 'dependencies',
      });

      if (addedDep) {
        context.logger.info(
          `Added ${BROWSER_WEB_APIS_PKG}@${BROWSER_WEB_APIS_VERSION} to package.json dependencies.`,
        );
      }

      return tree;
    },
    addRootProviderRule({
      project: options.project,
      importPath: BROWSER_WEB_APIS_PKG,
      importSymbols: ['provideBrowserWebApis'],
      providerExpression: 'provideBrowserWebApis()',
      alreadyConfiguredToken: 'provideBrowserWebApis',
    }),
    (tree: Tree, context: SchematicContext) => {
      schedulePackageInstall(context, options.skipInstall, BROWSER_WEB_APIS_PKG);

      context.logger.info('✓ @angular-helpers/schematics setup complete!');
      context.logger.info('  Next steps:');
      context.logger.info(
        '  1. Generate a Browser API service: ng generate @angular-helpers/schematics:api-service <name>',
      );
      context.logger.info(
        '  2. Generate a zoneless signal store: ng generate @angular-helpers/schematics:signal-store <name>',
      );
      context.logger.info(
        '  3. Docs: https://gaspar1992.github.io/angular-helpers/docs/schematics',
      );

      return tree;
    },
  ]);
}
