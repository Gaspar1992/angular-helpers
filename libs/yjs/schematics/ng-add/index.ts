import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import {
  addPackageJsonDependency,
  checkPeerDependencyRange,
  schedulePackageInstall,
} from '../../../../scripts/schematics/ng-add-utils';
import type { Schema, YjsOptionalPeer } from './schema';

const PACKAGE_NAME = '@angular-helpers/yjs';
const YJS_VERSION = '^13.6.0';

const OPTIONAL_PEER_VERSIONS: Record<YjsOptionalPeer, string> = {
  'y-websocket': '^2.0.0 || ^3.0.0',
  'y-indexeddb': '^9.0.0',
  'y-protocols': '^1.0.5',
};

/**
 * ng-add schematic for @angular-helpers/yjs.
 *
 * Installs required `yjs` (^13.6.0) peer and optional sync/persistence peers
 * (`y-websocket`, `y-indexeddb`, `y-protocols`).
 */
export function ngAdd(options: Schema = {}): Rule {
  return (tree: Tree, context: SchematicContext) => {
    checkPeerDependencyRange(tree, context, {
      packageName: '@angular/core',
      expectedMajors: [22],
      rangeLabel: '^22.0.0',
      required: true,
    });

    const addedYjs = addPackageJsonDependency(tree, {
      name: 'yjs',
      version: YJS_VERSION,
      type: 'dependencies',
    });
    if (addedYjs) {
      context.logger.info(`Added required peer yjs@${YJS_VERSION} to dependencies.`);
    }

    const selectedPeers = options.optionalPeers ?? [];
    for (const peer of selectedPeers) {
      const version = OPTIONAL_PEER_VERSIONS[peer];
      if (!version) {
        continue;
      }
      const added = addPackageJsonDependency(tree, {
        name: peer,
        version,
        type: 'dependencies',
      });
      if (added) {
        context.logger.info(`Added optional peer ${peer}@${version} to dependencies.`);
      }
    }

    schedulePackageInstall(context, options.skipInstall);

    context.logger.info(`✓ ${PACKAGE_NAME} setup complete!`);
    context.logger.info('  Next steps:');
    context.logger.info(
      '  1. Use yjsSignal() and YjsDocService from @angular-helpers/yjs for reactive CRDT state',
    );
    context.logger.info(
      '  2. Import sync helpers from @angular-helpers/yjs/websocket, /indexeddb, or /awareness as needed',
    );

    return tree;
  };
}
