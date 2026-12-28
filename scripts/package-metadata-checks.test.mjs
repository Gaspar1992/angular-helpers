import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  parseAngularMajorRange,
  validatePackageManifestMetadata,
  validatePackageReadmeExports,
  validatePackageReadmeVersion,
  validatePublishableLibraryDocsParity,
  validateReadmeLocaleParity,
} from './package-metadata-checks.mjs';

const tempDirs = [];

function createTempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-pkg-metadata-'));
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

describe('parseAngularMajorRange', () => {
  it('parses multi-major peerDependencies ranges', () => {
    assert.deepEqual(parseAngularMajorRange('^20.0.0 || ^21.0.0 || ^22.0.0'), {
      majors: [20, 21, 22],
      minMajor: 20,
      maxMajor: 22,
    });
  });

  it('parses single-major peerDependencies ranges', () => {
    assert.deepEqual(parseAngularMajorRange('^22.0.0'), {
      majors: [22],
      minMajor: 22,
      maxMajor: 22,
    });
  });
});

describe('validatePackageReadmeVersion', () => {
  it('passes when README matches peerDependencies Angular range', () => {
    const root = createTempRepo();
    writeFile(
      root,
      'libs/core/package.json',
      JSON.stringify({
        name: '@angular-helpers/core',
        peerDependencies: { '@angular/core': '^20.0.0 || ^21.0.0 || ^22.0.0' },
      }),
    );
    writeFile(
      root,
      'libs/core/README.md',
      '# @angular-helpers/core\n\nUtilities for zoneless Angular 20–22 apps.\n\n## Usage\n',
    );

    const result = validatePackageReadmeVersion('core', root);
    assert.equal(result.ok, true);
    assert.deepEqual(result.errors, []);
  });

  it('fails with clear message when README claims outdated Angular 22+', () => {
    const root = createTempRepo();
    writeFile(
      root,
      'libs/core/package.json',
      JSON.stringify({
        name: '@angular-helpers/core',
        peerDependencies: { '@angular/core': '^20.0.0 || ^21.0.0 || ^22.0.0' },
      }),
    );
    writeFile(
      root,
      'libs/core/README.md',
      '# @angular-helpers/core\n\nUtilities for zoneless Angular 22+ apps.\n\n## Usage\n',
    );

    const result = validatePackageReadmeVersion('core', root);
    assert.equal(result.ok, false);
    assert.match(result.errors.join('\n'), /Angular 22\+/);
    assert.match(result.errors.join('\n'), /Angular 20–22/);
  });
});

describe('validatePackageManifestMetadata', () => {
  it('fails when package.json uses internal-only wording in description', () => {
    const root = createTempRepo();
    writeFile(
      root,
      'libs/core/package.json',
      JSON.stringify({
        name: '@angular-helpers/core',
        description: 'Shared internal utilities and core logic for Angular Helpers packages',
        homepage: 'https://gaspar1992.github.io/angular-helpers/docs/core',
        keywords: ['angular', 'signal-state', 'router', 'rxjs-interop'],
        exports: {
          '.': './src/public-api.ts',
          './state': './state/src/index.ts',
          './router': './router/src/index.ts',
          './rxjs-interop': './rxjs-interop/src/index.ts',
          './utils': './utils/src/index.ts',
        },
      }),
    );

    const result = validatePackageManifestMetadata('core', root);
    assert.equal(result.ok, false);
    assert.match(result.errors.join('\n'), /internal-only wording/i);
  });

  it('fails when a declared public sub-entry lacks keyword coverage', () => {
    const root = createTempRepo();
    writeFile(
      root,
      'libs/core/package.json',
      JSON.stringify({
        name: '@angular-helpers/core',
        description: 'Public Angular core utilities',
        homepage: 'https://gaspar1992.github.io/angular-helpers/docs/core',
        keywords: ['angular', 'signals'],
        exports: {
          '.': './src/public-api.ts',
          './state': './state/src/index.ts',
          './router': './router/src/index.ts',
        },
      }),
    );

    const result = validatePackageManifestMetadata('core', root);
    assert.equal(result.ok, false);
    assert.match(result.errors.join('\n'), /\.\/state/);
    assert.match(result.errors.join('\n'), /\.\/router/);
  });

  it('passes when a package intentionally lacks sub-entries', () => {
    const root = createTempRepo();
    writeFile(
      root,
      'libs/testing/package.json',
      JSON.stringify({
        name: '@angular-helpers/testing',
        description: 'Streamlined testing utilities for modern Angular applications',
        homepage: 'https://gaspar1992.github.io/angular-helpers/docs/testing',
        keywords: ['angular', 'testing', 'vitest'],
        exports: {
          '.': './src/public-api.ts',
        },
      }),
    );

    const result = validatePackageManifestMetadata('testing', root);
    assert.equal(result.ok, true);
    assert.deepEqual(result.errors, []);
  });

  it('fails when keywords contains duplicate entries', () => {
    const root = createTempRepo();
    writeFile(
      root,
      'libs/core/package.json',
      JSON.stringify({
        name: '@angular-helpers/core',
        description: 'Public Angular core utilities',
        homepage: 'https://gaspar1992.github.io/angular-helpers/docs/core',
        keywords: ['angular', 'forms', 'signals', 'Forms'],
        exports: {
          '.': './src/public-api.ts',
          './forms': './forms/src/index.ts',
        },
      }),
    );

    const result = validatePackageManifestMetadata('core', root);
    assert.equal(result.ok, false);
    assert.match(result.errors.join('\n'), /duplicate keyword/i);
    assert.match(result.errors.join('\n'), /forms/i);
  });
});

describe('validatePackageReadmeExports', () => {
  it('passes when all public secondary entry points are documented and ignores excluded entries', () => {
    const root = createTempRepo();
    writeFile(
      root,
      'libs/openlayers/package.json',
      JSON.stringify({
        name: '@angular-helpers/openlayers',
        exports: {
          '.': './src/public-api.ts',
          './core': './core/src/index.ts',
          './layers': './layers/src/index.ts',
          './webgl': './webgl/src/index.ts',
          './testing': './testing/src/public-api.ts',
        },
      }),
    );
    writeFile(
      root,
      'libs/openlayers/README.md',
      [
        '# @angular-helpers/openlayers',
        '',
        '| Entry Point | Description |',
        '| `@angular-helpers/openlayers/layers` | Vector layers |',
        '| `@angular-helpers/openlayers/webgl` | WebGL vector layer |',
      ].join('\n'),
    );

    const result = validatePackageReadmeExports('openlayers', root);
    assert.equal(result.ok, true);
    assert.deepEqual(result.errors, []);
  });

  it('fails when an exported public secondary entry point is missing from README.md', () => {
    const root = createTempRepo();
    writeFile(
      root,
      'libs/browser-web-apis/package.json',
      JSON.stringify({
        name: '@angular-helpers/browser-web-apis',
        exports: {
          '.': './src/public-api.ts',
          './a11y': './a11y/src/index.ts',
          './experimental': './experimental/src/index.ts',
        },
      }),
    );
    writeFile(
      root,
      'libs/browser-web-apis/README.md',
      '# @angular-helpers/browser-web-apis\n\nNo secondary entry points listed yet.\n',
    );

    const result = validatePackageReadmeExports('browser-web-apis', root);
    assert.equal(result.ok, false);
    assert.match(result.errors.join('\n'), /@angular-helpers\/browser-web-apis\/a11y/);
    assert.doesNotMatch(result.errors.join('\n'), /experimental/);
  });
});

describe('validateReadmeLocaleParity', () => {
  it('passes when README.es.md matches README.md packages and Angular version range', () => {
    const root = createTempRepo();
    writeFile(
      root,
      'README.md',
      [
        '# Angular Helpers',
        '',
        '> Production-ready **Angular 20–22** utility suite.',
        '',
        '## Packages',
        '| Package | Purpose |',
        '| :-- | :-- |',
        '| [`@angular-helpers/core`](libs/core/README.md) | Core |',
        '| [`@angular-helpers/core/state`](libs/core/README.md) | State |',
        '| [`@angular-helpers/schematics`](libs/schematics/README.md) | Schematics |',
        '',
        '## Quick Start (Angular 20–22)',
        '```bash',
        'ng add @angular-helpers/core',
        'ng add @angular-helpers/schematics',
        '```',
      ].join('\n'),
    );
    writeFile(
      root,
      'README.es.md',
      [
        '# Angular Helpers',
        '',
        '> Suite de utilidades **Angular 20–22**.',
        '',
        '## Paquetes publicados',
        '| Paquete | Propósito |',
        '| :-- | :-- |',
        '| [`@angular-helpers/core`](libs/core/README.md) | Core |',
        '| [`@angular-helpers/core/state`](libs/core/README.md) | Estado |',
        '| [`@angular-helpers/schematics`](libs/schematics/README.md) | Schematics |',
        '',
        '## Inicio rápido (Angular 20–22)',
        '```bash',
        'ng add @angular-helpers/core',
        'ng add @angular-helpers/schematics',
        '```',
      ].join('\n'),
    );

    const result = validateReadmeLocaleParity(root);
    assert.equal(result.ok, true);
    assert.deepEqual(result.errors, []);
  });

  it('fails when README.es.md drifts on packages or Angular version', () => {
    const root = createTempRepo();
    writeFile(
      root,
      'README.md',
      [
        '# Angular Helpers',
        '',
        '> Production-ready **Angular 20–22** utility suite.',
        '',
        '## Packages',
        '| Package | Purpose |',
        '| :-- | :-- |',
        '| [`@angular-helpers/core`](libs/core/README.md) | Core |',
        '| [`@angular-helpers/schematics`](libs/schematics/README.md) | Schematics |',
      ].join('\n'),
    );
    writeFile(
      root,
      'README.es.md',
      [
        '# Angular Helpers',
        '',
        '> Suite de utilidades **Angular 22+**.',
        '',
        '## Paquetes publicados',
        '| Paquete | Propósito |',
        '| :-- | :-- |',
        '| [`@angular-helpers/core`](libs/core/README.md) | Core |',
      ].join('\n'),
    );

    const result = validateReadmeLocaleParity(root);
    assert.equal(result.ok, false);
    assert.match(result.errors.join('\n'), /Angular 22\+/);
    assert.match(result.errors.join('\n'), /@angular-helpers\/schematics/);
  });
});

describe('validatePublishableLibraryDocsParity', () => {
  it('passes when every publishable library has a docs route, nav entry, and README row', () => {
    const root = createTempRepo();
    writeFile(
      root,
      'libs/ai/package.json',
      JSON.stringify({ name: '@angular-helpers/ai', version: '0.1.0' }),
    );
    writeFile(
      root,
      'libs/internal-only/package.json',
      JSON.stringify({ name: '@angular-helpers/internal', private: true }),
    );
    writeFile(
      root,
      'apps/web/src/app/docs/docs.routes.ts',
      `export const DOCS_ROUTES = [{ path: 'ai' }];`,
    );
    writeFile(
      root,
      'apps/web/src/app/docs/config/docs-nav.data.ts',
      `export const DOCS_NAV_LIBRARIES = [{ id: 'ai', overviewRoute: '/docs/ai' }];`,
    );
    writeFile(
      root,
      'README.md',
      '| Package | Purpose |\n| :-- | :-- |\n| [`@angular-helpers/ai`](libs/ai/README.md) | AI |\n',
    );

    const result = validatePublishableLibraryDocsParity(root);
    assert.equal(result.ok, true);
    assert.equal(result.discoveredCount, 1);
    assert.deepEqual(result.errors, []);
  });

  it('fails when a publishable library lacks a docs route, nav entry, or README row', () => {
    const root = createTempRepo();
    writeFile(
      root,
      'libs/ai/package.json',
      JSON.stringify({ name: '@angular-helpers/ai', version: '0.1.0' }),
    );
    writeFile(root, 'apps/web/src/app/docs/docs.routes.ts', `export const DOCS_ROUTES = [];`);
    writeFile(
      root,
      'apps/web/src/app/docs/config/docs-nav.data.ts',
      `export const DOCS_NAV_LIBRARIES = [];`,
    );
    writeFile(root, 'README.md', '| Package | Purpose |\n| :-- | :-- |\n');

    const result = validatePublishableLibraryDocsParity(root);
    assert.equal(result.ok, false);
    assert.equal(result.errors.length, 3);
    assert.match(result.errors.join('\n'), /docs\.routes\.ts/);
    assert.match(result.errors.join('\n'), /docs-nav\.data\.ts/);
    assert.match(result.errors.join('\n'), /README\.md/);
  });
});
