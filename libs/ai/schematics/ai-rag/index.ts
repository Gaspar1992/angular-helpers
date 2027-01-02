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

/**
 * Schematic that scaffolds a typed Angular RAG service using `@angular-helpers/ai/rag`
 * (`injectRagRetriever()`, `createInMemoryVectorStore()`, `chunkText()`, and optional
 * `createRagRetrievalTool()`) paired with a Vitest `TestBed` spec.
 */
export function aiRag(options: Schema): Rule {
  return (tree: Tree) => {
    const rawName = options.name?.trim();
    if (!rawName || !VALID_NAME_REGEX.test(rawName)) {
      throw new SchematicsException(
        `Invalid RAG service name: "${options.name ?? ''}". Name must start with a letter and contain only letters, numbers, hyphens, or underscores.`,
      );
    }

    const dasherizedName = strings.dasherize(rawName);
    const toolName = `search_${strings.underscore(dasherizedName)}`;
    const topK =
      typeof options.topK === 'number' && Number.isFinite(options.topK) && options.topK >= 1
        ? Math.floor(options.topK)
        : 5;
    const includeTool = options.includeTool !== false;

    const sourceRoot = getProjectSourceRoot(tree, options.project);
    const basePath = options.path ? options.path.replace(/\/$/, '') : `${sourceRoot}/app/ai/rag`;
    const targetDir = normalize(options.flat ? basePath : `${basePath}/${dasherizedName}`);
    const serviceFilePath = `${targetDir}/${dasherizedName}.rag.service.ts`;
    const specFilePath = `${targetDir}/${dasherizedName}.rag.service.spec.ts`;

    if (tree.exists(serviceFilePath)) {
      throw new SchematicsException(`RAG service file "${serviceFilePath}" already exists.`);
    }
    if (!options.skipTests && tree.exists(specFilePath)) {
      throw new SchematicsException(`RAG service spec file "${specFilePath}" already exists.`);
    }

    const templateSource = apply(url('./files'), [
      options.skipTests ? filter((filePath) => !filePath.endsWith('.spec.ts.template')) : noop(),
      applyTemplates({
        ...strings,
        name: dasherizedName,
        toolName,
        topK,
        includeTool,
      }),
      move(targetDir),
    ]);

    return mergeWith(templateSource);
  };
}
