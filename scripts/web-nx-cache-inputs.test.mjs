import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NX_JSON_PATH = path.join(REPO_ROOT, 'nx.json');
const WEB_PROJECT_ROOT = 'apps/web';
const WEB_PROJECT_JSON_PATH = path.join(REPO_ROOT, WEB_PROJECT_ROOT, 'project.json');
const VITE_CONFIG_PATH = path.join(REPO_ROOT, 'vite.config.ts');
const NX_JSON = JSON.parse(fs.readFileSync(NX_JSON_PATH, 'utf8'));
const NX_NAMED_INPUTS = NX_JSON.namedInputs ?? {};

function toPosixPath(filePath) {
  return filePath.replace(/\\/g, '/');
}

function getInputFileset(input) {
  if (typeof input === 'string') {
    return input;
  }
  if (input && typeof input === 'object' && typeof input.fileset === 'string') {
    return input.fileset;
  }
  return null;
}

function resolveInputPattern(pattern) {
  if (pattern.startsWith('{workspaceRoot}/')) {
    return pattern.slice('{workspaceRoot}/'.length);
  }
  if (pattern.startsWith('{projectRoot}/')) {
    return `${WEB_PROJECT_ROOT}/${pattern.slice('{projectRoot}/'.length)}`;
  }
  return null;
}

function expandRepoPatternToFiles(repoPattern) {
  const matches = fs.globSync(repoPattern, { cwd: REPO_ROOT });
  const files = [];
  for (const match of matches) {
    const normalized = toPosixPath(match);
    const absolute = path.join(REPO_ROOT, normalized);
    if (fs.existsSync(absolute) && fs.statSync(absolute).isFile()) {
      files.push(normalized);
    }
  }
  return files;
}

function getNamedInputRef(input) {
  if (typeof input === 'string') {
    return input;
  }
  if (
    input &&
    typeof input === 'object' &&
    typeof input.input === 'string' &&
    (!input.projects || input.projects === 'self')
  ) {
    return input.input;
  }
  return null;
}

function expandNamedInputs(inputs, namedInputs, visited = new Set()) {
  const expanded = [];

  for (const rawInput of inputs ?? []) {
    const namedRef = getNamedInputRef(rawInput);
    if (namedRef && !namedRef.startsWith('^') && Object.hasOwn(namedInputs, namedRef)) {
      if (visited.has(namedRef)) {
        continue;
      }
      visited.add(namedRef);
      expanded.push(...expandNamedInputs(namedInputs[namedRef], namedInputs, visited));
      visited.delete(namedRef);
      continue;
    }

    expanded.push(rawInput);
  }

  return expanded;
}

function collectCoveredFiles(inputs, namedInputs = NX_NAMED_INPUTS) {
  const included = new Set();
  const excluded = new Set();
  const expandedInputs = expandNamedInputs(inputs, namedInputs);

  for (const rawInput of expandedInputs) {
    const fileset = getInputFileset(rawInput);
    if (!fileset) {
      continue;
    }

    const isNegated = fileset.startsWith('!');
    const pattern = isNegated ? fileset.slice(1) : fileset;
    const repoPattern = resolveInputPattern(pattern);
    if (!repoPattern) {
      continue;
    }

    const targetSet = isNegated ? excluded : included;
    for (const file of expandRepoPatternToFiles(repoPattern)) {
      targetSet.add(file);
    }
  }

  for (const file of excluded) {
    included.delete(file);
  }

  return included;
}

function getPropertyNameText(name) {
  if (
    ts.isIdentifier(name) ||
    ts.isStringLiteral(name) ||
    ts.isNoSubstitutionTemplateLiteral(name)
  ) {
    return name.text;
  }
  return null;
}

function getPropertyInitializer(objectLiteral, propName) {
  for (const prop of objectLiteral.properties) {
    if (!ts.isPropertyAssignment(prop)) {
      continue;
    }
    if (getPropertyNameText(prop.name) === propName) {
      return prop.initializer;
    }
  }
  return null;
}

function extractViteWorkerEntries(viteConfigSource) {
  const sourceFile = ts.createSourceFile(
    VITE_CONFIG_PATH,
    viteConfigSource,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );

  let entryObject = null;

  const visit = (node) => {
    if (entryObject) {
      return;
    }
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'defineConfig'
    ) {
      const configArg = node.arguments[0];
      if (configArg && ts.isObjectLiteralExpression(configArg)) {
        const buildObj = getPropertyInitializer(configArg, 'build');
        if (buildObj && ts.isObjectLiteralExpression(buildObj)) {
          const libObj = getPropertyInitializer(buildObj, 'lib');
          if (libObj && ts.isObjectLiteralExpression(libObj)) {
            const entryInit = getPropertyInitializer(libObj, 'entry');
            if (entryInit && ts.isObjectLiteralExpression(entryInit)) {
              entryObject = entryInit;
              return;
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  assert.ok(entryObject, 'Expected vite.config.ts to define build.lib.entry as an object literal.');

  const entries = [];
  for (const prop of entryObject.properties) {
    if (!ts.isPropertyAssignment(prop)) {
      continue;
    }
    const entryName = getPropertyNameText(prop.name);
    assert.ok(entryName, 'Expected every build.lib.entry property to have a static name.');

    const init = prop.initializer;
    let relPath = null;
    if (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)) {
      relPath = init.text;
    } else if (ts.isCallExpression(init) && init.arguments.length >= 2) {
      const pathParts = [];
      for (const arg of init.arguments.slice(1)) {
        if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) {
          pathParts.push(arg.text);
        }
      }
      if (pathParts.length > 0) {
        relPath = pathParts.join('/');
      }
    }

    assert.ok(
      relPath,
      `Expected vite.config.ts build.lib.entry["${entryName}"] to resolve to a static relative path.`,
    );
    entries.push({ name: entryName, path: toPosixPath(relPath) });
  }

  return entries;
}

describe('apps/web/project.json Nx cache inputs', () => {
  const projectJson = JSON.parse(fs.readFileSync(WEB_PROJECT_JSON_PATH, 'utf8'));
  const targets = projectJson.targets ?? {};

  it('resolves every positive workspaceRoot and projectRoot input glob or path to at least one file on disk', () => {
    const emptyInputs = [];

    for (const [targetName, targetConfig] of Object.entries(targets)) {
      for (const rawInput of targetConfig.inputs ?? []) {
        const fileset = getInputFileset(rawInput);
        if (!fileset || fileset.startsWith('!')) {
          continue;
        }

        const repoPattern = resolveInputPattern(fileset);
        if (!repoPattern) {
          // Skip named inputs such as "production" or "^production".
          continue;
        }

        const matchedFiles = expandRepoPatternToFiles(repoPattern);
        if (matchedFiles.length === 0) {
          emptyInputs.push(`${targetName}: ${fileset} (resolved to ${repoPattern})`);
        }
      }
    }

    assert.deepEqual(
      emptyInputs,
      [],
      `Expected every positive Nx cache input in apps/web/project.json to match at least one file on disk, but found unmatched inputs:\n${emptyInputs.join('\n')}`,
    );
  });

  it('covers every Vite worker entry in build-workers.inputs', () => {
    const viteConfigSource = fs.readFileSync(VITE_CONFIG_PATH, 'utf8');
    const workerEntries = extractViteWorkerEntries(viteConfigSource);
    assert.ok(workerEntries.length > 0, 'Expected at least one worker entry in vite.config.ts.');

    const coveredFiles = collectCoveredFiles(targets['build-workers']?.inputs);

    for (const entry of workerEntries) {
      assert.ok(
        coveredFiles.has(entry.path),
        `Expected apps/web/project.json target "build-workers" inputs to cover vite.config.ts entry "${entry.name}" (${entry.path}).`,
      );
    }
  });

  it('covers imported scripts and config dependencies for generator targets and build', () => {
    const navFragmentFiles = expandRepoPatternToFiles('apps/web/src/app/docs/config/nav/*.nav.ts');
    assert.ok(
      navFragmentFiles.length >= 10,
      'Expected per-package nav fragment files under apps/web/src/app/docs/config/nav/*.nav.ts.',
    );

    const rootNgPackageFiles = expandRepoPatternToFiles('libs/*/ng-package.json');
    assert.ok(
      rootNgPackageFiles.length > 0,
      'Expected package manifest files matching libs/*/ng-package.json.',
    );

    const webDocGeneratorDependencies = [
      'scripts/generate-docs-source-map.ts',
      'scripts/generate-package-metadata.ts',
      'scripts/lib/discover-packages.ts',
      'scripts/lib/docs-datasets.ts',
      'scripts/lib/format-with-oxfmt.ts',
      'scripts/lib/ts-package-helpers.ts',
      'scripts/lib/workspace-packages.mjs',
      'libs/schematics/collection.json',
      ...rootNgPackageFiles,
    ];

    const requiredDependenciesByTarget = {
      'generate-llms': [
        'scripts/generate-llms-txt.mjs',
        'scripts/generate-feeds.mjs',
        'scripts/lib/published-packages.mjs',
        'scripts/lib/workspace-packages.mjs',
        'apps/web/src/app/docs/config/docs-nav.data.ts',
        ...navFragmentFiles,
      ],
      'generate-feeds': [
        'scripts/generate-feeds.mjs',
        'apps/web/src/app/app.routes.server.ts',
        'apps/web/src/app/docs/config/docs-nav.data.ts',
        ...navFragmentFiles,
        'apps/web/src/app/blog/config/posts.data.ts',
        'apps/web/src/app/demo/config/demo.config.ts',
        'apps/web/src/app/core/config/spotlight-slugs.ts',
      ],
      'generate-api-explorer-meta': [
        'scripts/generate-api-explorer-meta.ts',
        'scripts/lib/api-explorer-meta.ts',
        'scripts/lib/docs-datasets.ts',
        'scripts/lib/format-with-oxfmt.ts',
      ],
      'generate-docs-source-map': [
        'scripts/generate-docs-source-map.ts',
        'scripts/lib/discover-packages.ts',
        'scripts/lib/docs-datasets.ts',
        'scripts/lib/format-with-oxfmt.ts',
        'scripts/lib/ts-package-helpers.ts',
        'scripts/lib/workspace-packages.mjs',
      ],
      'generate-package-metadata': [
        'scripts/generate-package-metadata.ts',
        'scripts/lib/docs-datasets.ts',
        'scripts/lib/format-with-oxfmt.ts',
        'scripts/lib/ts-package-helpers.ts',
        'scripts/lib/workspace-packages.mjs',
        'libs/browser-web-apis/package.json',
        'libs/browser-web-apis/ng-package.json',
        'apps/web/src/app/docs/data/core.data.ts',
      ],
      'generate-schematics-preview': [
        'scripts/generate-schematics-preview.ts',
        'scripts/lib/format-with-oxfmt.ts',
        'scripts/lib/schematics-require-validator.mjs',
        'libs/schematics/src/utils/versions.ts',
        'libs/schematics/src/ng-add/schema.json',
        'libs/schematics/src/api-service/index.ts',
        'libs/schematics/src/api-service/schema.json',
        'libs/schematics/src/signal-store/schema.json',
        'libs/browser-web-apis/package.json',
        'libs/core/package.json',
      ],
      'build-workers': [...webDocGeneratorDependencies],
      build: [
        'vite.config.ts',
        'scripts/generate-llms-txt.mjs',
        'scripts/generate-feeds.mjs',
        'scripts/lib/published-packages.mjs',
        ...webDocGeneratorDependencies,
      ],
      lint: [...webDocGeneratorDependencies],
    };

    for (const [targetName, requiredFiles] of Object.entries(requiredDependenciesByTarget)) {
      const target = targets[targetName];
      assert.ok(target, `Expected target "${targetName}" to exist in apps/web/project.json.`);
      const coveredFiles = collectCoveredFiles(target.inputs);

      for (const filePath of requiredFiles) {
        assert.ok(
          coveredFiles.has(filePath),
          `Expected apps/web/project.json target "${targetName}" inputs to include "${filePath}".`,
        );
      }
    }
  });

  it('wires build-time doc generators into build, serve, test, and lint and excludes gitignored outputs from build/lint inputs', () => {
    for (const targetName of ['build', 'serve', 'test', 'lint']) {
      const dependsOn = targets[targetName]?.dependsOn ?? [];
      assert.ok(
        dependsOn.includes('generate-docs-source-map'),
        `Expected target "${targetName}" to depend on "generate-docs-source-map".`,
      );
      assert.ok(
        dependsOn.includes('generate-package-metadata'),
        `Expected target "${targetName}" to depend on "generate-package-metadata".`,
      );
    }

    const expectedExclusions = [
      '!{projectRoot}/src/app/docs/data/docs-source-map.generated.ts',
      '!{projectRoot}/src/app/docs/data/docs-source-map/**/*',
      '!{projectRoot}/src/app/core/config/packages.generated.ts',
    ];

    for (const targetName of ['build', 'lint']) {
      const inputs = targets[targetName]?.inputs ?? [];
      for (const exclusion of expectedExclusions) {
        assert.ok(
          inputs.includes(exclusion),
          `Expected target "${targetName}" inputs to exclude "${exclusion}".`,
        );
      }
    }
  });

  it('resolves every positive glob in nx.json webDocGeneratorInputs to at least one file on disk', () => {
    const webDocGeneratorInputs = NX_NAMED_INPUTS.webDocGeneratorInputs;
    assert.ok(
      Array.isArray(webDocGeneratorInputs) && webDocGeneratorInputs.length > 0,
      'Expected nx.json namedInputs.webDocGeneratorInputs to be a non-empty array.',
    );

    const emptyInputs = [];
    for (const rawInput of webDocGeneratorInputs) {
      const fileset = getInputFileset(rawInput);
      if (!fileset || fileset.startsWith('!')) {
        continue;
      }

      const repoPattern = resolveInputPattern(fileset);
      if (!repoPattern) {
        continue;
      }

      const matchedFiles = expandRepoPatternToFiles(repoPattern);
      if (matchedFiles.length === 0) {
        emptyInputs.push(`${fileset} (resolved to ${repoPattern})`);
      }
    }

    assert.deepEqual(
      emptyInputs,
      [],
      `Expected every positive glob in nx.json namedInputs.webDocGeneratorInputs to match at least one file on disk, but found unmatched inputs:\n${emptyInputs.join('\n')}`,
    );
  });

  it('includes scripts/lib/schematics-require-validator.mjs in nx.json sharedGlobals', () => {
    const sharedGlobals = NX_NAMED_INPUTS.sharedGlobals;
    assert.ok(
      Array.isArray(sharedGlobals) && sharedGlobals.length > 0,
      'Expected nx.json namedInputs.sharedGlobals to be a non-empty array.',
    );

    const coveredFiles = collectCoveredFiles(sharedGlobals);
    assert.ok(
      coveredFiles.has('scripts/lib/schematics-require-validator.mjs'),
      'Expected nx.json namedInputs.sharedGlobals to cover "scripts/lib/schematics-require-validator.mjs".',
    );
  });
});
