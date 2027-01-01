import { normalize, strings } from '@angular-devkit/core';
import {
  apply,
  applyTemplates,
  chain,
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
import type { AdkHandlerRuntime, Schema } from './schema';

const VALID_NAME_REGEX = /^[a-zA-Z][a-zA-Z0-9-_]*$/;

function normalizeRoute(rawRoute: string | undefined, dasherizedName: string): string {
  const trimmed = rawRoute?.trim();
  if (!trimmed) {
    return `/api/ai/${dasherizedName}`;
  }
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/**
 * Schematic that scaffolds an `@angular-helpers/ai/adk` server handler
 * (`createAdkExpressHandler()` or `createAdkWebHandler()`), an optional paired
 * browser-safe `createAdkProxyProvider()` client adapter, and unit tests.
 */
export function aiAdkHandler(options: Schema): Rule {
  return (tree: Tree) => {
    const rawName = options.name?.trim();
    if (!rawName || !VALID_NAME_REGEX.test(rawName)) {
      throw new SchematicsException(
        `Invalid ADK handler name: "${options.name ?? ''}". Name must start with a letter and contain only letters, numbers, hyphens, or underscores.`,
      );
    }

    const dasherizedName = strings.dasherize(rawName);
    const upperSnakeName = strings.underscore(dasherizedName).toUpperCase();
    const runtime: AdkHandlerRuntime = options.runtime ?? 'express';
    const route = normalizeRoute(options.route, dasherizedName);
    const includeClient = options.includeClient !== false;

    const sourceRoot = getProjectSourceRoot(tree, options.project);
    const handlerBasePath = options.path
      ? options.path.replace(/\/$/, '')
      : `${sourceRoot}/server/ai`;
    const handlerTargetDir = normalize(
      options.flat ? handlerBasePath : `${handlerBasePath}/${dasherizedName}`,
    );

    const handlerFilePath = `${handlerTargetDir}/${dasherizedName}.adk-handler.ts`;
    const handlerSpecPath = `${handlerTargetDir}/${dasherizedName}.adk-handler.spec.ts`;

    if (tree.exists(handlerFilePath)) {
      throw new SchematicsException(`ADK handler file "${handlerFilePath}" already exists.`);
    }
    if (!options.skipTests && tree.exists(handlerSpecPath)) {
      throw new SchematicsException(`ADK handler spec file "${handlerSpecPath}" already exists.`);
    }

    const clientBasePath = options.clientPath
      ? options.clientPath.replace(/\/$/, '')
      : `${sourceRoot}/app/ai/providers`;
    const clientTargetDir = normalize(
      options.flat ? clientBasePath : `${clientBasePath}/${dasherizedName}`,
    );
    const clientFilePath = `${clientTargetDir}/${dasherizedName}.adk-provider.ts`;

    if (includeClient && tree.exists(clientFilePath)) {
      throw new SchematicsException(`ADK client provider file "${clientFilePath}" already exists.`);
    }

    const templateContext = {
      ...strings,
      name: dasherizedName,
      upperSnakeName,
      runtime,
      route,
    };

    const handlerSource = apply(url('./files/handler'), [
      options.skipTests ? filter((filePath) => !filePath.endsWith('.spec.ts.template')) : noop(),
      applyTemplates(templateContext),
      move(handlerTargetDir),
    ]);

    const rules: Rule[] = [mergeWith(handlerSource)];

    if (includeClient) {
      const clientSource = apply(url('./files/client'), [
        applyTemplates(templateContext),
        move(clientTargetDir),
      ]);
      rules.push(mergeWith(clientSource));
    }

    return chain(rules);
  };
}
