import { normalize, strings } from '@angular-devkit/core';
import {
  apply,
  applyTemplates,
  filter,
  mergeWith,
  move,
  noop,
  SchematicsException,
  url,
  type Rule,
  type Tree,
} from '@angular-devkit/schematics';
import { getProjectSourceRoot } from '../../../../scripts/schematics/ng-add-utils';
import { PROVIDER_PRESET_SPECS } from '../provider-presets';
import type { AiProviderPreset, Schema } from './schema';

const VALID_NAME_REGEX = /^[a-zA-Z][a-zA-Z0-9-_]*$/;

/**
 * Schematic that scaffolds a streaming `AiProvider` built on `@angular-helpers/ai/providers`
 * (`defineAiProviderDriver()` + `createAiProvider()` or a built-in driver preset) and an optional unit test.
 */
export function aiProvider(options: Schema): Rule {
  return (tree: Tree) => {
    const rawName = options.name?.trim();
    if (!rawName || !VALID_NAME_REGEX.test(rawName)) {
      throw new SchematicsException(
        `Invalid AI provider name: "${options.name ?? ''}". Name must start with a letter and contain only letters, numbers, hyphens, or underscores.`,
      );
    }

    const dasherizedName = strings.dasherize(rawName);
    const preset: AiProviderPreset = options.preset ?? 'custom';
    const sourceRoot = getProjectSourceRoot(tree, options.project);
    const basePath = options.path
      ? options.path.replace(/\/$/, '')
      : `${sourceRoot}/app/ai/providers`;
    const targetDir = normalize(options.flat ? basePath : `${basePath}/${dasherizedName}`);
    const providerFilePath = `${targetDir}/${dasherizedName}.provider.ts`;

    if (tree.exists(providerFilePath)) {
      throw new SchematicsException(`AI provider file "${providerFilePath}" already exists.`);
    }

    const presetSpec = preset === 'custom' ? undefined : PROVIDER_PRESET_SPECS[preset];

    const templateSource = apply(url('./files'), [
      options.skipTests ? filter((filePath) => !filePath.endsWith('.spec.ts.template')) : noop(),
      applyTemplates({
        ...strings,
        name: dasherizedName,
        preset,
        presetSpec,
      }),
      move(targetDir),
    ]);

    return mergeWith(templateSource);
  };
}
