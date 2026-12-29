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
import type { Schema } from './schema';

const VALID_NAME_REGEX = /^[a-zA-Z][a-zA-Z0-9-_]*$/;

function escapeSingleQuotes(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * Schematic that scaffolds a typed `defineAiTool(...)` module and optional unit test.
 */
export function aiTool(options: Schema): Rule {
  return (tree: Tree) => {
    const rawName = options.name?.trim();
    if (!rawName || !VALID_NAME_REGEX.test(rawName)) {
      throw new SchematicsException(
        `Invalid AI tool name: "${options.name ?? ''}". Name must start with a letter and contain only letters, numbers, hyphens, or underscores.`,
      );
    }

    const dasherizedName = strings.dasherize(rawName);
    const toolName = strings.underscore(dasherizedName);
    const description = escapeSingleQuotes(
      options.description?.trim() || `Execute the ${dasherizedName} AI tool.`,
    );

    const sourceRoot = getProjectSourceRoot(tree, options.project);
    const basePath = options.path ? options.path.replace(/\/$/, '') : `${sourceRoot}/app/ai/tools`;
    const targetDir = normalize(options.flat ? basePath : `${basePath}/${dasherizedName}`);
    const toolFilePath = `${targetDir}/${dasherizedName}.tool.ts`;

    if (tree.exists(toolFilePath)) {
      throw new SchematicsException(`AI tool file "${toolFilePath}" already exists.`);
    }

    const templateSource = apply(url('./files'), [
      options.skipTests ? filter((filePath) => !filePath.endsWith('.spec.ts.template')) : noop(),
      applyTemplates({
        ...strings,
        name: dasherizedName,
        toolName,
        description,
      }),
      move(targetDir),
    ]);

    return mergeWith(templateSource);
  };
}
