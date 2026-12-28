import { chain, type Rule, type SchematicContext, type Tree } from '@angular-devkit/schematics';
import {
  addRootProviderRule,
  checkAngularPeerDependency,
  schedulePackageInstall,
} from '../../../../scripts/schematics/ng-add-utils';
import type { AiFeatureOption, Schema } from './schema';

const PACKAGE_NAME = '@angular-helpers/ai';

const FEATURE_FN_MAP: Record<AiFeatureOption, string> = {
  'built-in-prompt': 'withBuiltInPrompt',
  'tool-registry': 'withToolRegistry',
};

const DEFAULT_FEATURES: AiFeatureOption[] = ['built-in-prompt', 'tool-registry'];

/**
 * ng-add schematic for @angular-helpers/ai.
 *
 * Prompts for tree-shakable with*() feature functions and wires provideAi(...)
 * into the application root using stable core exports.
 */
export function ngAdd(options: Schema = {}): Rule {
  const selectedFeatures = options.features ?? DEFAULT_FEATURES;
  const featureFns = selectedFeatures
    .map((feature) => FEATURE_FN_MAP[feature])
    .filter((fn): fn is string => Boolean(fn));
  const uniqueFeatureFns = [...new Set(featureFns)];

  const importSymbols = ['provideAi', ...uniqueFeatureFns];
  const providerExpression =
    uniqueFeatureFns.length > 0
      ? `provideAi(${uniqueFeatureFns.map((fn) => `${fn}()`).join(', ')})`
      : 'provideAi()';

  return chain([
    (tree: Tree, context: SchematicContext) => {
      checkAngularPeerDependency(tree, context, { packageName: '@angular/core', required: true });
      return tree;
    },
    addRootProviderRule({
      project: options.project,
      importPath: PACKAGE_NAME,
      importSymbols,
      providerExpression,
      alreadyConfiguredToken: 'provideAi',
    }),
    (tree: Tree, context: SchematicContext) => {
      schedulePackageInstall(context, options.skipInstall, PACKAGE_NAME);

      context.logger.info(`✓ ${PACKAGE_NAME} setup complete!`);
      context.logger.info('  Next steps:');
      context.logger.info(
        '  1. Inject injectLanguageModel() or AiToolRegistry in your components and customize provideAi(...) at any time',
      );
      context.logger.info(
        '  2. On Angular 22+, opt into @angular-helpers/ai/webmcp with withWebMcpBridge(), provideAiTools(), and registerAiTool()',
      );

      return tree;
    },
  ]);
}
