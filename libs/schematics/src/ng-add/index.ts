import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import {
  addPackageJsonDependency,
  addProviderToAppConfig,
  checkAngularPeerDependency,
  schedulePackageInstall,
} from '../utils/workspace.js';
import { BROWSER_WEB_APIS_PKG, getPackageVersion } from '../utils/versions.js';
import type { Schema } from './schema.js';

/**
 * ng-add schematic for @angular-helpers/schematics.
 *
 * Installs @angular-helpers/browser-web-apis, wires provideBrowserWebApis() into
 * app.config.ts idempotently (unless skipBrowserWebApis is true), and prints next-step CLI generator commands.
 */
export function ngAdd(options: Schema = {}): Rule {
  return (tree: Tree, context: SchematicContext) => {
    checkAngularPeerDependency(tree, context, { packageName: '@angular/core', required: true });
    checkAngularPeerDependency(tree, context, { packageName: '@angular/common', required: true });

    if (!options.skipBrowserWebApis) {
      const browserWebApisVersion = getPackageVersion(BROWSER_WEB_APIS_PKG);
      const addedDep = addPackageJsonDependency(tree, {
        name: BROWSER_WEB_APIS_PKG,
        version: browserWebApisVersion,
        type: 'dependencies',
      });

      if (addedDep) {
        context.logger.info(
          `Added ${BROWSER_WEB_APIS_PKG}@${browserWebApisVersion} to package.json dependencies.`,
        );
      }

      addProviderToAppConfig(tree, context, {
        project: options.project,
        importPath: BROWSER_WEB_APIS_PKG,
        importSymbols: ['provideBrowserWebApis'],
        providerExpression: 'provideBrowserWebApis()',
        alreadyConfiguredToken: 'provideBrowserWebApis',
      });

      schedulePackageInstall(context, options.skipInstall, BROWSER_WEB_APIS_PKG);
    } else {
      context.logger.info(
        `Skipped installing ${BROWSER_WEB_APIS_PKG} and updating app.config.ts (--skip-browser-web-apis).`,
      );
    }

    context.logger.info('✓ @angular-helpers/schematics setup complete!');
    context.logger.info('  Next steps:');
    context.logger.info(
      '  1. Generate a Browser API service: ng generate @angular-helpers/schematics:api-service <name>',
    );
    context.logger.info(
      '  2. Generate a zoneless signal store: ng generate @angular-helpers/schematics:signal-store <name>',
    );
    context.logger.info('  3. Docs: https://gaspar1992.github.io/angular-helpers/docs/schematics');

    return tree;
  };
}
