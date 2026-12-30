import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  validateNgUpdate,
  validatePackageDependencies,
  validatePackageSchematics,
  validateSchematicsDependencies,
} from './lint-packages.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

const tempDirs = [];

function createTempDist() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-lint-packages-'));
  tempDirs.push(dir);
  return dir;
}

function writeFile(root, relPath, content) {
  const fullPath = path.join(root, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, 'utf8');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('validatePackageDependencies optional peer root bundle guard', () => {
  it('passes when root bundle only imports required peers and secondary entry point imports optional peers', () => {
    const distDir = createTempDist();
    writeFile(
      distDir,
      'package.json',
      JSON.stringify({
        name: '@angular-helpers/testing',
        exports: {
          '.': {
            types: './types/angular-helpers-testing.d.ts',
            default: './fesm2022/angular-helpers-testing.mjs',
          },
          './router': {
            types: './types/angular-helpers-testing-router.d.ts',
            default: './fesm2022/angular-helpers-testing-router.mjs',
          },
        },
        peerDependencies: {
          '@angular/core': '^20.0.0 || ^21.0.0 || ^22.0.0',
          '@angular/router': '^20.0.0 || ^21.0.0 || ^22.0.0',
          vitest: '^3.0.0 || ^4.0.0',
        },
        peerDependenciesMeta: {
          '@angular/router': { optional: true },
          vitest: { optional: true },
        },
      }),
    );
    writeFile(
      distDir,
      'fesm2022/angular-helpers-testing.mjs',
      `import { Component } from '@angular/core';\nexport const ok = Component;\n`,
    );
    writeFile(
      distDir,
      'fesm2022/angular-helpers-testing-router.mjs',
      `import { Router } from '@angular/router';\nexport const router = Router;\n`,
    );

    assert.equal(validatePackageDependencies('testing', distDir), true);
  });

  it('fails when root FESM2022 bundle statically imports an optional peer', () => {
    const distDir = createTempDist();
    writeFile(
      distDir,
      'package.json',
      JSON.stringify({
        name: '@angular-helpers/testing',
        exports: {
          '.': {
            types: './types/angular-helpers-testing.d.ts',
            default: './fesm2022/angular-helpers-testing.mjs',
          },
        },
        peerDependencies: {
          '@angular/core': '^20.0.0 || ^21.0.0 || ^22.0.0',
          vitest: '^3.0.0 || ^4.0.0',
        },
        peerDependenciesMeta: {
          vitest: { optional: true },
        },
      }),
    );
    writeFile(
      distDir,
      'fesm2022/angular-helpers-testing.mjs',
      `import { Component } from '@angular/core';\nimport { vi } from 'vitest';\nexport const spy = () => [Component, vi.fn()];\n`,
    );

    assert.equal(validatePackageDependencies('testing', distDir), false);
  });

  it('fails when browser-web-apis root bundle statically imports optional peers', () => {
    const distDir = createTempDist();
    writeFile(
      distDir,
      'package.json',
      JSON.stringify({
        name: '@angular-helpers/browser-web-apis',
        exports: {
          '.': {
            default: './fesm2022/angular-helpers-browser-web-apis.mjs',
          },
        },
        peerDependencies: {
          '@angular/core': '^20.0.0 || ^21.0.0 || ^22.0.0',
          '@angular/forms': '^20.0.0 || ^21.0.0 || ^22.0.0',
          '@angular/router': '^20.0.0 || ^21.0.0 || ^22.0.0',
          vitest: '^3.0.0 || ^4.0.0',
        },
        peerDependenciesMeta: {
          '@angular/forms': { optional: true },
          '@angular/router': { optional: true },
          vitest: { optional: true },
        },
      }),
    );

    const cases = [
      `import { Injectable } from '@angular/core';\nimport { NG_VALUE_ACCESSOR } from '@angular/forms';\nexport const bad = [Injectable, NG_VALUE_ACCESSOR];\n`,
      `import { Injectable } from '@angular/core';\nimport { Router } from '@angular/router';\nexport const bad = [Injectable, Router];\n`,
      `import { Injectable } from '@angular/core';\nimport { vi } from 'vitest';\nexport const bad = [Injectable, vi];\n`,
    ];

    for (const bundleContent of cases) {
      writeFile(distDir, 'fesm2022/angular-helpers-browser-web-apis.mjs', bundleContent);
      assert.equal(validatePackageDependencies('browser-web-apis', distDir), false);
    }
  });

  it('passes when browser-web-apis imports @angular/forms and @angular/router in secondary entry points', () => {
    const distDir = createTempDist();
    writeFile(
      distDir,
      'package.json',
      JSON.stringify({
        name: '@angular-helpers/browser-web-apis',
        exports: {
          '.': {
            default: './fesm2022/angular-helpers-browser-web-apis.mjs',
          },
          './media': {
            default: './fesm2022/angular-helpers-browser-web-apis-media.mjs',
          },
          './router': {
            default: './fesm2022/angular-helpers-browser-web-apis-router.mjs',
          },
        },
        peerDependencies: {
          '@angular/core': '^20.0.0 || ^21.0.0 || ^22.0.0',
          '@angular/forms': '^20.0.0 || ^21.0.0 || ^22.0.0',
          '@angular/router': '^20.0.0 || ^21.0.0 || ^22.0.0',
        },
        peerDependenciesMeta: {
          '@angular/forms': { optional: true },
          '@angular/router': { optional: true },
        },
      }),
    );
    writeFile(
      distDir,
      'fesm2022/angular-helpers-browser-web-apis.mjs',
      `import { Injectable } from '@angular/core';\nexport * from '@angular-helpers/browser-web-apis/media';\nexport const ok = Injectable;\n`,
    );
    writeFile(
      distDir,
      'fesm2022/angular-helpers-browser-web-apis-media.mjs',
      `import { NG_VALUE_ACCESSOR } from '@angular/forms';\nexport const media = NG_VALUE_ACCESSOR;\n`,
    );
    writeFile(
      distDir,
      'fesm2022/angular-helpers-browser-web-apis-router.mjs',
      `import { Router } from '@angular/router';\nexport const router = Router;\n`,
    );

    assert.equal(validatePackageDependencies('browser-web-apis', distDir), true);
  });
});

describe('isolated @angular-helpers/testing root bundle import', () => {
  const distTestingDir = path.join(REPO_ROOT, 'dist/testing');
  const distCoreDir = path.join(REPO_ROOT, 'dist/core');

  it(
    'imports @angular-helpers/testing without vitest, @angular/router, or @angular/forms installed',
    { skip: !fs.existsSync(distTestingDir) || !fs.existsSync(distCoreDir) },
    () => {
      const isolatedDir = createTempDist();
      const nm = path.join(isolatedDir, 'node_modules');
      fs.mkdirSync(path.join(nm, '@angular'), { recursive: true });
      fs.mkdirSync(path.join(nm, '@angular-helpers'), { recursive: true });

      // Copy built packages so Node resolves strictly inside isolatedDir/node_modules
      fs.cpSync(distCoreDir, path.join(nm, '@angular-helpers/core'), { recursive: true });
      fs.cpSync(distTestingDir, path.join(nm, '@angular-helpers/testing'), { recursive: true });

      // Copy ONLY required peers — explicitly excluding vitest, @angular/router, and @angular/forms
      for (const pkg of [
        '@angular/core',
        '@angular/common',
        '@angular/platform-browser',
        '@angular/compiler',
        'rxjs',
        'tslib',
      ]) {
        fs.cpSync(path.join(REPO_ROOT, 'node_modules', pkg), path.join(nm, pkg), {
          recursive: true,
          dereference: true,
        });
      }

      writeFile(isolatedDir, 'package.json', JSON.stringify({ type: 'module' }));
      writeFile(
        isolatedDir,
        'verify.mjs',
        `import assert from 'node:assert/strict';

for (const optionalPeer of ['vitest', '@angular/router', '@angular/forms']) {
  let missing = false;
  try {
    await import(optionalPeer);
  } catch (err) {
    missing = err?.code === 'ERR_MODULE_NOT_FOUND';
  }
  assert.equal(missing, true, 'Expected ' + optionalPeer + ' to be absent in isolated environment');
}

const testing = await import('@angular-helpers/testing');
assert.equal(typeof testing.provideMockService, 'function');
assert.equal(typeof testing.MockComponent, 'function');
assert.equal(typeof testing.createMockSpy, 'function');
assert.equal(typeof testing.render, 'function');
assert.equal(typeof testing.flushEffects, 'function');
assert.equal(typeof testing.setupHeadlessBrowserMocks, 'function');

class IsolatedService {
  ping(value) {
    return value;
  }
}

const provider = testing.provideMockService(IsolatedService);
provider.useValue.ping('ok');
assert.deepEqual(provider.useValue.ping.calls, [['ok']]);
`,
      );

      execFileSync(process.execPath, [path.join(isolatedDir, 'verify.mjs')], {
        cwd: isolatedDir,
        stdio: 'inherit',
      });
    },
  );
});

describe('isolated @angular-helpers/browser-web-apis root and media bundle import', () => {
  const distBrowserWebApisDir = path.join(REPO_ROOT, 'dist/browser-web-apis');
  const distCoreDir = path.join(REPO_ROOT, 'dist/core');

  it(
    'imports @angular-helpers/browser-web-apis and ./media without @angular/forms or @angular/router installed',
    { skip: !fs.existsSync(distBrowserWebApisDir) || !fs.existsSync(distCoreDir) },
    () => {
      const rootBundle = fs.readFileSync(
        path.join(distBrowserWebApisDir, 'fesm2022/angular-helpers-browser-web-apis.mjs'),
        'utf8',
      );
      const mediaBundle = fs.readFileSync(
        path.join(distBrowserWebApisDir, 'fesm2022/angular-helpers-browser-web-apis-media.mjs'),
        'utf8',
      );
      assert.doesNotMatch(rootBundle, /['"]@angular\/forms(?:\/[^'"]*)?['"]/);
      assert.doesNotMatch(mediaBundle, /['"]@angular\/forms(?:\/[^'"]*)?['"]/);

      const isolatedDir = createTempDist();
      const nm = path.join(isolatedDir, 'node_modules');
      fs.mkdirSync(path.join(nm, '@angular'), { recursive: true });
      fs.mkdirSync(path.join(nm, '@angular-helpers'), { recursive: true });

      fs.cpSync(distCoreDir, path.join(nm, '@angular-helpers/core'), { recursive: true });
      fs.cpSync(distBrowserWebApisDir, path.join(nm, '@angular-helpers/browser-web-apis'), {
        recursive: true,
      });

      // Copy ONLY required peers — explicitly excluding @angular/forms and @angular/router
      for (const pkg of [
        '@angular/core',
        '@angular/common',
        '@angular/compiler',
        'rxjs',
        'tslib',
      ]) {
        fs.cpSync(path.join(REPO_ROOT, 'node_modules', pkg), path.join(nm, pkg), {
          recursive: true,
          dereference: true,
        });
      }

      writeFile(isolatedDir, 'package.json', JSON.stringify({ type: 'module' }));
      writeFile(
        isolatedDir,
        'verify.mjs',
        `import '@angular/compiler';
import assert from 'node:assert/strict';

for (const excludedPeer of ['@angular/forms', '@angular/router']) {
  let missing = false;
  try {
    await import(excludedPeer);
  } catch (err) {
    missing = err?.code === 'ERR_MODULE_NOT_FOUND';
  }
  assert.equal(missing, true, 'Expected ' + excludedPeer + ' to be absent in isolated environment');
}

const rootEntry = await import('@angular-helpers/browser-web-apis');
assert.equal(typeof rootEntry.provideBrowserWebApis, 'function');
assert.equal(typeof rootEntry.VoiceInputDirective, 'function');

const mediaEntry = await import('@angular-helpers/browser-web-apis/media');
assert.equal(typeof mediaEntry.VoiceInputDirective, 'function');
assert.equal(rootEntry.VoiceInputDirective, mediaEntry.VoiceInputDirective);
`,
      );

      execFileSync(process.execPath, [path.join(isolatedDir, 'verify.mjs')], {
        cwd: isolatedDir,
        stdio: 'inherit',
      });
    },
  );
});

describe('validateSchematicsDependencies runtime require() guard', () => {
  it('passes when all external require() calls are declared in dependencies or peerDependencies', () => {
    const distDir = createTempDist();
    writeFile(
      distDir,
      'package.json',
      JSON.stringify({
        name: '@angular-helpers/schematics',
        peerDependencies: {
          '@angular-devkit/schematics': '^20.0.0 || ^21.0.0 || ^22.0.0',
          typescript: '^5.8.0 || ^6.0.0',
        },
      }),
    );
    writeFile(
      distDir,
      'utils/workspace.cjs',
      [
        'const fs = require("node:fs");',
        'const path = require("path");',
        'const schematics = require("@angular-devkit/schematics");',
        'const ts = require("typescript");',
        'const local = require("./versions.cjs");',
        'module.exports = { fs, path, schematics, ts, local };',
      ].join('\n'),
    );

    assert.equal(validateSchematicsDependencies(distDir), true);
  });

  it('fails when a compiled schematic file requires an undeclared external package', () => {
    const distDir = createTempDist();
    writeFile(
      distDir,
      'package.json',
      JSON.stringify({
        name: '@angular-helpers/schematics',
        peerDependencies: {
          '@angular-devkit/schematics': '^20.0.0 || ^21.0.0 || ^22.0.0',
        },
      }),
    );
    writeFile(
      distDir,
      'utils/workspace.cjs',
      [
        'const schematics = require("@angular-devkit/schematics");',
        'const ts = require("typescript");',
        'module.exports = { schematics, ts };',
      ].join('\n'),
    );

    assert.equal(validateSchematicsDependencies(distDir), false);
  });
});

describe('validatePackageSchematics APF collection validation', () => {
  it('passes for a valid APF collection with schemas and entries omitting optional schema', () => {
    const distDir = createTempDist();
    writeFile(
      distDir,
      'package.json',
      JSON.stringify({
        name: '@angular-helpers/ai',
        schematics: './schematics/collection.json',
      }),
    );
    writeFile(
      distDir,
      'schematics/collection.json',
      JSON.stringify({
        schematics: {
          'ng-add': {
            description: 'Add @angular-helpers/ai',
            factory: './ng-add/index.cjs#ngAdd',
            schema: './ng-add/schema.json',
          },
          'ai-tool': {
            description: 'Generate AI tool without optional schema',
            factory: './ai-tool/index.cjs#aiTool',
          },
        },
      }),
    );
    writeFile(distDir, 'schematics/ng-add/index.cjs', 'exports.ngAdd = () => {};\n');
    writeFile(distDir, 'schematics/ng-add/schema.json', JSON.stringify({ type: 'object' }));
    writeFile(distDir, 'schematics/ai-tool/index.cjs', 'exports.aiTool = () => {};\n');

    assert.equal(validatePackageSchematics('ai', distDir), true);
  });

  it('fails when package.json schematics field is missing, empty, or non-string', () => {
    for (const schematicsValue of [undefined, '', '   ', 123, {}]) {
      const distDir = createTempDist();
      const pkg = { name: '@angular-helpers/core' };
      if (schematicsValue !== undefined) {
        pkg.schematics = schematicsValue;
      }
      writeFile(distDir, 'package.json', JSON.stringify(pkg));

      assert.equal(validatePackageSchematics('core', distDir), false);
    }
  });

  it('fails when referenced collection.json does not exist', () => {
    const distDir = createTempDist();
    writeFile(
      distDir,
      'package.json',
      JSON.stringify({
        name: '@angular-helpers/core',
        schematics: './schematics/collection.json',
      }),
    );

    assert.equal(validatePackageSchematics('core', distDir), false);
  });

  it('fails when schematics, factory, or schema paths escape distDir via path traversal', () => {
    const outerDir = createTempDist();
    const distDir = path.join(outerDir, 'dist-pkg');
    fs.mkdirSync(distDir, { recursive: true });
    writeFile(outerDir, 'escape-collection.json', JSON.stringify({ schematics: {} }));
    writeFile(outerDir, 'escape-factory.cjs', 'exports.ngAdd = () => {};\n');
    writeFile(outerDir, 'escape-schema.json', JSON.stringify({ type: 'object' }));

    // 1. collection.json path traversal
    writeFile(
      distDir,
      'package.json',
      JSON.stringify({
        name: '@angular-helpers/core',
        schematics: '../escape-collection.json',
      }),
    );
    assert.equal(validatePackageSchematics('core', distDir), false);

    // 2. factory path traversal
    writeFile(
      distDir,
      'package.json',
      JSON.stringify({
        name: '@angular-helpers/core',
        schematics: './schematics/collection.json',
      }),
    );
    writeFile(
      distDir,
      'schematics/collection.json',
      JSON.stringify({
        schematics: {
          'ng-add': {
            factory: '../../escape-factory.cjs#ngAdd',
          },
        },
      }),
    );
    assert.equal(validatePackageSchematics('core', distDir), false);

    // 3. schema path traversal
    writeFile(distDir, 'schematics/ng-add/index.cjs', 'exports.ngAdd = () => {};\n');
    writeFile(
      distDir,
      'schematics/collection.json',
      JSON.stringify({
        schematics: {
          'ng-add': {
            factory: './ng-add/index.cjs#ngAdd',
            schema: '../../escape-schema.json',
          },
        },
      }),
    );
    assert.equal(validatePackageSchematics('core', distDir), false);
  });

  it('fails when compiled factory is missing or factory field is empty/non-string', () => {
    const distDir = createTempDist();
    writeFile(
      distDir,
      'package.json',
      JSON.stringify({
        name: '@angular-helpers/core',
        schematics: './schematics/collection.json',
      }),
    );

    for (const factory of ['./ng-add/index.cjs#ngAdd', '', '   ', '#ngAdd', null, 42]) {
      writeFile(
        distDir,
        'schematics/collection.json',
        JSON.stringify({
          schematics: {
            'ng-add': {
              factory,
            },
          },
        }),
      );
      assert.equal(validatePackageSchematics('core', distDir), false);
    }
  });

  it('fails when declared schema file is missing or contains invalid JSON', () => {
    const distDir = createTempDist();
    writeFile(
      distDir,
      'package.json',
      JSON.stringify({
        name: '@angular-helpers/core',
        schematics: './schematics/collection.json',
      }),
    );
    writeFile(distDir, 'schematics/ng-add/index.cjs', 'exports.ngAdd = () => {};\n');
    writeFile(
      distDir,
      'schematics/collection.json',
      JSON.stringify({
        schematics: {
          'ng-add': {
            factory: './ng-add/index.cjs#ngAdd',
            schema: './ng-add/schema.json',
          },
        },
      }),
    );

    // Missing schema file
    assert.equal(validatePackageSchematics('core', distDir), false);

    // Invalid JSON schema file
    writeFile(distDir, 'schematics/ng-add/schema.json', '{ invalid json');
    assert.equal(validatePackageSchematics('core', distDir), false);
  });
});

describe('validateNgUpdate optional schema validation', () => {
  it('passes for migrations with valid schema or omitted schema', () => {
    const distDir = createTempDist();
    writeFile(
      distDir,
      'package.json',
      JSON.stringify({
        name: '@angular-helpers/core',
        'ng-update': {
          migrations: './schematics/migrations.json',
        },
      }),
    );
    writeFile(
      distDir,
      'schematics/migrations.json',
      JSON.stringify({
        schematics: {
          'migration-v21': {
            version: '21.0.0',
            factory: './migrations/v21/index.cjs#migrate',
          },
          'migration-v22': {
            version: '22.0.0',
            factory: './migrations/v22/index.cjs#migrate',
            schema: './migrations/v22/schema.json',
          },
        },
      }),
    );
    writeFile(distDir, 'schematics/migrations/v21/index.cjs', 'exports.migrate = () => {};\n');
    writeFile(distDir, 'schematics/migrations/v22/index.cjs', 'exports.migrate = () => {};\n');
    writeFile(distDir, 'schematics/migrations/v22/schema.json', JSON.stringify({ type: 'object' }));

    assert.equal(validateNgUpdate('core', distDir), true);
  });

  it('fails when migration schema is missing, invalid JSON, or escapes distDir', () => {
    const outerDir = createTempDist();
    const distDir = path.join(outerDir, 'dist-pkg');
    fs.mkdirSync(distDir, { recursive: true });
    writeFile(outerDir, 'escape-schema.json', JSON.stringify({ type: 'object' }));
    writeFile(
      distDir,
      'package.json',
      JSON.stringify({
        name: '@angular-helpers/core',
        'ng-update': {
          migrations: './schematics/migrations.json',
        },
      }),
    );
    writeFile(distDir, 'schematics/migrations/v22/index.cjs', 'exports.migrate = () => {};\n');
    writeFile(
      distDir,
      'schematics/migrations.json',
      JSON.stringify({
        schematics: {
          'migration-v22': {
            version: '22.0.0',
            factory: './migrations/v22/index.cjs#migrate',
            schema: './migrations/v22/schema.json',
          },
        },
      }),
    );

    // Missing schema
    assert.equal(validateNgUpdate('core', distDir), false);

    // Invalid JSON schema
    writeFile(distDir, 'schematics/migrations/v22/schema.json', '{ bad json');
    assert.equal(validateNgUpdate('core', distDir), false);

    // Path traversal schema
    writeFile(
      distDir,
      'schematics/migrations.json',
      JSON.stringify({
        schematics: {
          'migration-v22': {
            version: '22.0.0',
            factory: './migrations/v22/index.cjs#migrate',
            schema: '../../escape-schema.json',
          },
        },
      }),
    );
    assert.equal(validateNgUpdate('core', distDir), false);
  });
});
