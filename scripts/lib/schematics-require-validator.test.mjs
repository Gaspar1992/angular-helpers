import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  collectCompiledJsFiles,
  collectStaticRequireSpecifiers,
  findUndeclaredRequires,
  getPackageName,
  getSchematicsVersionManifestSources,
} from './schematics-require-validator.mjs';

const tempDirs = [];

function createTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-schematics-validator-'));
  tempDirs.push(dir);
  return dir;
}

function writeFile(root, relPath, content) {
  const fullPath = path.join(root, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, 'utf8');
  return fullPath;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('getPackageName', () => {
  it('parses scoped package names with and without subpaths', () => {
    assert.equal(getPackageName('@angular-devkit/schematics'), '@angular-devkit/schematics');
    assert.equal(getPackageName('@angular-devkit/schematics/tasks'), '@angular-devkit/schematics');
    assert.equal(getPackageName('@schematics/angular/utility/workspace'), '@schematics/angular');
  });

  it('parses unscoped package names with and without subpaths', () => {
    assert.equal(getPackageName('typescript'), 'typescript');
    assert.equal(getPackageName('lodash/fp/map'), 'lodash');
  });
});

describe('collectCompiledJsFiles', () => {
  it('recursively collects .cjs and .js files and ignores other extensions', () => {
    const dir = createTempDir();
    const cjsFile = writeFile(dir, 'ng-add/index.cjs', 'module.exports = {};');
    const jsFile = writeFile(dir, 'utils/helper.js', 'module.exports = {};');
    writeFile(dir, 'collection.json', '{}');
    writeFile(dir, 'README.md', '# Schematics');

    const files = collectCompiledJsFiles(dir).sort();
    assert.deepEqual(files, [cjsFile, jsFile].sort());
  });

  it('returns an empty array when directory does not exist', () => {
    const missingDir = path.join(os.tmpdir(), 'ah-does-not-exist-schematics-validator');
    assert.deepEqual(collectCompiledJsFiles(missingDir), []);
  });
});

describe('collectStaticRequireSpecifiers', () => {
  it('collects static string-literal-like require() specifiers and ignores dynamic calls', () => {
    const dir = createTempDir();
    const filePath = writeFile(
      dir,
      'index.cjs',
      [
        'const fs = require("node:fs");',
        "const ts = require('typescript');",
        'const tpl = require(`@angular-devkit/core/json`);',
        'function load(name) {',
        '  const nested = require("./local.cjs");',
        '  return [nested, require(name), require("./" + name), other("ignored")];',
        '}',
        'module.exports = { fs, ts, tpl, load };',
      ].join('\n'),
    );

    const specifiers = [...collectStaticRequireSpecifiers(filePath)].sort();
    assert.deepEqual(specifiers, [
      './local.cjs',
      '@angular-devkit/core/json',
      'node:fs',
      'typescript',
    ]);
  });
});

describe('findUndeclaredRequires', () => {
  it('allows declared dependencies, peerDependencies, scoped subpaths, Node built-ins, relative paths, and self-imports', () => {
    const dir = createTempDir();
    writeFile(
      dir,
      'ng-add/index.cjs',
      [
        'const fs = require("node:fs");',
        'const path = require("path");',
        'const core = require("@angular-devkit/core/src/utils");',
        'const schematics = require("@angular-devkit/schematics");',
        'const ts = require("typescript");',
        'const dep = require("declared-runtime-dep/subpath");',
        'const rel = require("../utils/versions.cjs");',
        'const abs = require("/tmp/local-file.cjs");',
        'const self = require("@angular-helpers/schematics/utils/workspace");',
        'module.exports = { fs, path, core, schematics, ts, dep, rel, abs, self };',
      ].join('\n'),
    );

    const result = findUndeclaredRequires(dir, {
      name: '@angular-helpers/schematics',
      dependencies: {
        'declared-runtime-dep': '^1.0.0',
      },
      peerDependencies: {
        '@angular-devkit/core': '^22.0.0',
        '@angular-devkit/schematics': '^22.0.0',
        typescript: '^6.0.0',
      },
    });

    assert.equal(result.compiledFiles.length, 1);
    assert.deepEqual(result.undeclared, []);
  });

  it('reports undeclared external require() calls sorted by dependency and relative file path', () => {
    const dir = createTempDir();
    writeFile(
      dir,
      'z-feature/index.cjs',
      [
        'const yaml = require("yaml");',
        'const scoped = require("@scope/missing/sub");',
        'module.exports = { yaml, scoped };',
      ].join('\n'),
    );
    writeFile(
      dir,
      'a-feature/index.js',
      [
        'const yaml = require("yaml/browser");',
        'const ok = require("typescript");',
        'module.exports = { yaml, ok };',
      ].join('\n'),
    );

    const result = findUndeclaredRequires(dir, {
      name: '@angular-helpers/schematics',
      peerDependencies: {
        typescript: '^6.0.0',
      },
    });

    assert.equal(result.compiledFiles.length, 2);
    assert.deepEqual(result.undeclared, [
      {
        dependency: '@scope/missing',
        files: [path.join('z-feature', 'index.cjs')],
      },
      {
        dependency: 'yaml',
        files: [path.join('a-feature', 'index.js'), path.join('z-feature', 'index.cjs')],
      },
    ]);
  });
});

describe('getSchematicsVersionManifestSources', () => {
  it('resolves expected workspace library package.json paths relative to rootDir', () => {
    const customRoot = path.resolve('/tmp/fake-workspace');
    assert.deepEqual(getSchematicsVersionManifestSources(customRoot), [
      [
        '@angular-helpers/browser-web-apis',
        path.resolve(customRoot, 'libs/browser-web-apis/package.json'),
      ],
      ['@angular-helpers/core', path.resolve(customRoot, 'libs/core/package.json')],
    ]);
  });

  it('defaults to the repository root where manifest files exist', () => {
    const sources = getSchematicsVersionManifestSources();
    assert.equal(sources.length, 2);
    for (const [, pkgJsonPath] of sources) {
      assert.equal(fs.existsSync(pkgJsonPath), true, `Expected ${pkgJsonPath} to exist`);
    }
  });
});
