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
import type { AiFormKind, Schema } from './schema';

const VALID_NAME_REGEX = /^[a-zA-Z][a-zA-Z0-9-_]*$/;

/**
 * Schematic that scaffolds a typed AI form helper using `@angular-helpers/ai/forms`
 * (`injectAiFormAutofill()`, `injectAiFieldCompletion()`, and `createAiAsyncValidator()`
 * or `createAiSignalFormValidator()`) paired with a Vitest `TestBed` spec.
 */
export function aiForm(options: Schema): Rule {
  return (tree: Tree) => {
    const rawName = options.name?.trim();
    if (!rawName || !VALID_NAME_REGEX.test(rawName)) {
      throw new SchematicsException(
        `Invalid AI form name: "${options.name ?? ''}". Name must start with a letter and contain only letters, numbers, hyphens, or underscores.`,
      );
    }

    const dasherizedName = strings.dasherize(rawName);
    const upperSnakeName = strings.underscore(dasherizedName).toUpperCase();
    const formKind: AiFormKind = options.formKind ?? 'reactive';

    const sourceRoot = getProjectSourceRoot(tree, options.project);
    const basePath = options.path ? options.path.replace(/\/$/, '') : `${sourceRoot}/app/ai/forms`;
    const targetDir = normalize(options.flat ? basePath : `${basePath}/${dasherizedName}`);
    const helperFilePath = `${targetDir}/${dasherizedName}.ai-form.ts`;
    const specFilePath = `${targetDir}/${dasherizedName}.ai-form.spec.ts`;

    if (tree.exists(helperFilePath)) {
      throw new SchematicsException(`AI form helper file "${helperFilePath}" already exists.`);
    }
    if (!options.skipTests && tree.exists(specFilePath)) {
      throw new SchematicsException(`AI form spec file "${specFilePath}" already exists.`);
    }

    const templateSource = apply(url('./files'), [
      options.skipTests ? filter((filePath) => !filePath.endsWith('.spec.ts.template')) : noop(),
      applyTemplates({
        ...strings,
        name: dasherizedName,
        upperSnakeName,
        formKind,
      }),
      move(targetDir),
    ]);

    return mergeWith(templateSource);
  };
}
