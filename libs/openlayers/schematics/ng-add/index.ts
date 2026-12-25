import { chain, type Rule, type SchematicContext, type Tree } from '@angular-devkit/schematics';
import {
  addPackageJsonDependency,
  addRootProviderRule,
  addStyleToAngularJson,
  checkAngularPeerDependency,
  schedulePackageInstall,
} from '../../../../scripts/schematics/ng-add-utils';
import type { Schema } from './schema';

const PACKAGE_NAME = '@angular-helpers/openlayers';
const CORE_IMPORT_PATH = '@angular-helpers/openlayers/core';
const OL_PACKAGE = 'ol';
const OL_VERSION = '^10.0.0';
const OL_STYLE_PATH = 'node_modules/ol/ol.css';

/**
 * ng-add schematic for @angular-helpers/openlayers.
 *
 * Installs the required `ol` (^10.0.0) peer dependency, optionally registers
 * OpenLayers styles in angular.json, and wires `provideOpenLayers()` into the
 * application root configuration.
 */
export function ngAdd(options: Schema = {}): Rule {
  return chain([
    (tree: Tree, context: SchematicContext) => {
      checkAngularPeerDependency(tree, context, { packageName: '@angular/core', required: true });

      const addedOl = addPackageJsonDependency(tree, {
        name: OL_PACKAGE,
        version: OL_VERSION,
        type: 'dependencies',
      });
      if (addedOl) {
        context.logger.info(`Added required peer ${OL_PACKAGE}@${OL_VERSION} to dependencies.`);
      }

      if (options.addStyles !== false) {
        addStyleToAngularJson(tree, context, {
          project: options.project,
          stylePath: OL_STYLE_PATH,
        });
      }

      return tree;
    },
    addRootProviderRule({
      project: options.project,
      importPath: CORE_IMPORT_PATH,
      importSymbols: ['provideOpenLayers'],
      providerExpression: 'provideOpenLayers()',
      alreadyConfiguredToken: 'provideOpenLayers',
    }),
    (tree: Tree, context: SchematicContext) => {
      schedulePackageInstall(context, options.skipInstall);

      context.logger.info(`✓ ${PACKAGE_NAME} setup complete!`);
      context.logger.info('  Next steps:');
      context.logger.info(
        '  1. Pass optional features (e.g. withProjections(...)) to provideOpenLayers() in your root config',
      );
      context.logger.info(
        '  2. Import OlMapComponent from @angular-helpers/openlayers/core and layer/control components from secondary entry points',
      );

      return tree;
    },
  ]);
}
