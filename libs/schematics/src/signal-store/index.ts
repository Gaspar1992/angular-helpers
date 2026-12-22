import {
  type Rule,
  type Tree,
  apply,
  applyTemplates,
  filter,
  mergeWith,
  move,
  noop,
  SchematicsException,
  url,
} from '@angular-devkit/schematics';
import { normalize, strings } from '@angular-devkit/core';
import { getProjectSourceRoot } from '../utils/workspace.js';
import type { Schema } from './schema.js';

const VALID_NAME_REGEX = /^[a-zA-Z][a-zA-Z0-9-_]*$/;

export function signalStore(options: Schema): Rule {
  return (tree: Tree) => {
    const rawName = options.name?.trim();
    if (!rawName || !VALID_NAME_REGEX.test(rawName)) {
      throw new SchematicsException(
        `Invalid store name: "${options.name ?? ''}". Name must start with a letter and contain only letters, numbers, hyphens, or underscores.`,
      );
    }

    const dasherizedName = strings.dasherize(rawName);
    const classifiedName = strings.classify(dasherizedName);
    const entityName = options.entity?.trim()
      ? strings.classify(options.entity.trim())
      : `${classifiedName}Item`;

    const sourceRoot = getProjectSourceRoot(tree, options.project);
    const basePath = options.path ? options.path.replace(/\/$/, '') : `${sourceRoot}/app/stores`;
    const targetDir = normalize(options.flat ? basePath : `${basePath}/${dasherizedName}`);
    const storeFilePath = `${targetDir}/${dasherizedName}.store.ts`;

    if (tree.exists(storeFilePath)) {
      throw new SchematicsException(`Store file "${storeFilePath}" already exists.`);
    }

    const templateSource = apply(url('./files'), [
      options.skipTests ? filter((filePath) => !filePath.endsWith('.spec.ts.template')) : noop(),
      applyTemplates({
        ...strings,
        name: dasherizedName,
        entityName,
      }),
      move(targetDir),
    ]);

    return mergeWith(templateSource);
  };
}
