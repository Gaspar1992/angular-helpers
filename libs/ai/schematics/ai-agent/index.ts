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
 * Schematic that scaffolds a typed Angular AI agent service using `injectAiAgent()`
 * with optional `defineAiTool()` wiring and a deterministic Vitest `TestBed` spec.
 */
export function aiAgent(options: Schema): Rule {
  return (tree: Tree) => {
    const rawName = options.name?.trim();
    if (!rawName || !VALID_NAME_REGEX.test(rawName)) {
      throw new SchematicsException(
        `Invalid AI agent name: "${options.name ?? ''}". Name must start with a letter and contain only letters, numbers, hyphens, or underscores.`,
      );
    }

    const dasherizedName = strings.dasherize(rawName);
    const toolName = `${strings.underscore(dasherizedName)}_lookup`;
    const maxSteps =
      typeof options.maxSteps === 'number' &&
      Number.isFinite(options.maxSteps) &&
      options.maxSteps >= 1
        ? Math.floor(options.maxSteps)
        : 5;
    const includeTool = options.includeTool !== false;
    const systemPrompt = escapeSingleQuotes(
      options.systemPrompt?.trim() ||
        `You are the ${dasherizedName} assistant. Use available tools when helpful and answer concisely.`,
    );

    const sourceRoot = getProjectSourceRoot(tree, options.project);
    const basePath = options.path ? options.path.replace(/\/$/, '') : `${sourceRoot}/app/ai/agents`;
    const targetDir = normalize(options.flat ? basePath : `${basePath}/${dasherizedName}`);
    const serviceFilePath = `${targetDir}/${dasherizedName}.agent.service.ts`;
    const specFilePath = `${targetDir}/${dasherizedName}.agent.service.spec.ts`;

    if (tree.exists(serviceFilePath)) {
      throw new SchematicsException(`AI agent service file "${serviceFilePath}" already exists.`);
    }
    if (!options.skipTests && tree.exists(specFilePath)) {
      throw new SchematicsException(`AI agent spec file "${specFilePath}" already exists.`);
    }

    const templateSource = apply(url('./files'), [
      options.skipTests ? filter((filePath) => !filePath.endsWith('.spec.ts.template')) : noop(),
      applyTemplates({
        ...strings,
        name: dasherizedName,
        toolName,
        maxSteps,
        includeTool,
        systemPrompt,
      }),
      move(targetDir),
    ]);

    return mergeWith(templateSource);
  };
}
