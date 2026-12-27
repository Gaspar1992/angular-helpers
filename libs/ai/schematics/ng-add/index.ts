import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import {
  checkAngularPeerDependency,
  schedulePackageInstall,
} from '../../../../scripts/schematics/ng-add-utils';
import type { Schema } from './schema';

const PACKAGE_NAME = '@angular-helpers/ai';

/**
 * ng-add schematic for @angular-helpers/ai.
 *
 * Verifies required Angular peer dependencies and logs setup guidance for
 * core prompting and the Angular 22+ `/webmcp` secondary entry point.
 */
export function ngAdd(options: Schema = {}): Rule {
  return (tree: Tree, context: SchematicContext) => {
    checkAngularPeerDependency(tree, context, { packageName: '@angular/core', required: true });

    schedulePackageInstall(context, options.skipInstall);

    context.logger.info(`✓ ${PACKAGE_NAME} setup complete!`);
    context.logger.info('  Next steps:');
    context.logger.info(
      '  1. Add provideAi(withBuiltInPrompt(), withToolRegistry()) to your app.config.ts',
    );
    context.logger.info(
      '  2. On Angular 22+, import withWebMcpBridge(), provideAiTools(), and registerAiTool() from @angular-helpers/ai/webmcp',
    );

    return tree;
  };
}
