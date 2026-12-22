import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import {
  addPackageJsonDependency,
  addStyleToAngularJson,
  checkPeerDependencyRange,
  schedulePackageInstall,
} from '../../../../scripts/schematics/ng-add-utils';
import type { Schema } from './schema';

const PACKAGE_NAME = '@angular-helpers/openlayers';
const OL_PACKAGE = 'ol';
const OL_VERSION = '^10.0.0';
const OL_STYLE_PATH = 'node_modules/ol/ol.css';

/**
 * ng-add schematic for @angular-helpers/openlayers.
 *
 * Installs the required `ol` (^10.0.0) peer dependency and optionally registers
 * OpenLayers styles in angular.json.
 */
export function ngAdd(options: Schema = {}): Rule {
  return (tree: Tree, context: SchematicContext) => {
    checkPeerDependencyRange(tree, context, {
      packageName: '@angular/core',
      expectedMajors: [22],
      rangeLabel: '^22.0.0',
      required: true,
    });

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

    schedulePackageInstall(context, options.skipInstall);

    context.logger.info(`✓ ${PACKAGE_NAME} setup complete!`);
    context.logger.info('  Next steps:');
    context.logger.info(
      '  1. Import provideOpenLayers() from @angular-helpers/openlayers/core in app.config.ts',
    );
    context.logger.info(
      '  2. Import OlMapComponent from @angular-helpers/openlayers/core and layer/control components from secondary entry points',
    );

    return tree;
  };
}
