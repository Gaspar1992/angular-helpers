import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  TransientRegistryError,
  extractCodeBlockImports,
  extractDtsExports,
  extractSchematicCommands,
  inspectExtractedPackage,
  validateMarkdownAgainstPackages,
  verifyNpmParity,
} from './verify-npm-parity.mjs';

function makePublishedPackages() {
  return new Map([
    [
      '@angular-helpers/core',
      {
        name: '@angular-helpers/core',
        version: '22.10.0',
        subpaths: new Map([
          ['.', new Set(['signalDebounced', 'injectWindowSize'])],
          ['./state', new Set(['signalState', 'patchState', 'withStorageSync'])],
        ]),
        schematics: new Set(['ng-add']),
      },
    ],
    [
      '@angular-helpers/ai',
      {
        name: '@angular-helpers/ai',
        version: '0.1.0',
        subpaths: new Map([
          ['.', new Set(['injectChat', 'injectLanguageModel'])],
          ['./webmcp', new Set(['exposeSignalAsTool'])],
        ]),
        schematics: new Set(['ng-add']),
      },
    ],
  ]);
}

describe('verify-npm-parity helpers', () => {
  it('extracts @angular-helpers imports and respects @next sections when requested', () => {
    const md = [
      '## Stable Usage',
      '',
      '```ts',
      "import { signalState, patchState } from '@angular-helpers/core/state';",
      '```',
      '',
      '### Preview (`@next`)',
      '',
      '```ts',
      "import { withAsyncStorageSync } from '@angular-helpers/core/state';",
      '```',
    ].join('\n');

    const allImports = extractCodeBlockImports(md, { respectNextSections: false });
    assert.equal(allImports.length, 2);
    assert.deepEqual(allImports[0].symbols, ['signalState', 'patchState']);
    assert.deepEqual(allImports[1].symbols, ['withAsyncStorageSync']);

    const latestOnly = extractCodeBlockImports(md, { respectNextSections: true });
    assert.equal(latestOnly.length, 1);
    assert.deepEqual(latestOnly[0].symbols, ['signalState', 'patchState']);
  });

  it('extracts ng generate schematic commands and skips @next sections when requested', () => {
    const md = [
      '```bash',
      'ng generate @angular-helpers/ai:ai-tool --name=weather',
      '```',
      '',
      '### Code Generators (`@next`)',
      '',
      '```bash',
      'ng generate @angular-helpers/ai:ai-provider --name=custom',
      '```',
    ].join('\n');

    const allCmds = extractSchematicCommands(md, { respectNextSections: false });
    assert.equal(allCmds.length, 2);
    assert.equal(allCmds[0].schematic, 'ai-tool');
    assert.equal(allCmds[1].schematic, 'ai-provider');

    const latestOnly = extractSchematicCommands(md, { respectNextSections: true });
    assert.equal(latestOnly.length, 1);
    assert.equal(latestOnly[0].schematic, 'ai-tool');
  });

  it('extracts exports from .d.ts files including relative and self-package re-exports', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'npm-parity-dts-'));
    try {
      const typesDir = path.join(tmpDir, 'types');
      fs.mkdirSync(typesDir, { recursive: true });
      fs.writeFileSync(
        path.join(typesDir, 'sub.d.ts'),
        'export declare function subHelper(): void;\nexport interface SubOptions { enabled: boolean; }\n',
      );
      fs.writeFileSync(
        path.join(typesDir, 'index.d.ts'),
        [
          "export * from '@angular-helpers/demo/sub';",
          'export declare function rootHelper(): string;',
          'export { rootHelper as aliasedHelper };',
        ].join('\n'),
      );
      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({
          name: '@angular-helpers/demo',
          version: '1.0.0',
          exports: {
            '.': { types: './types/index.d.ts' },
            './sub': { types: './types/sub.d.ts' },
          },
          schematics: './schematics/collection.json',
        }),
      );
      fs.mkdirSync(path.join(tmpDir, 'schematics'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpDir, 'schematics', 'collection.json'),
        JSON.stringify({ schematics: { 'ng-add': {}, 'my-gen': {} } }),
      );

      const inspected = inspectExtractedPackage(tmpDir);
      assert.equal(inspected.name, '@angular-helpers/demo');
      assert.equal(inspected.version, '1.0.0');
      assert.ok(inspected.subpaths.get('.')?.has('rootHelper'));
      assert.ok(inspected.subpaths.get('.')?.has('aliasedHelper'));
      assert.ok(inspected.subpaths.get('.')?.has('subHelper'));
      assert.ok(inspected.subpaths.get('.')?.has('SubOptions'));
      assert.ok(inspected.subpaths.get('./sub')?.has('subHelper'));
      assert.ok(inspected.schematics.has('ng-add'));
      assert.ok(inspected.schematics.has('my-gen'));

      const directExports = extractDtsExports(path.join(typesDir, 'sub.d.ts'));
      assert.ok(directExports.has('subHelper'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('fails when a stable blog post imports a missing export, subpath, or schematic', () => {
    const publishedPackages = makePublishedPackages();
    const md = [
      '---',
      'title: Broken Stable Post',
      'tags: [ai, core]',
      '---',
      '',
      '```ts',
      "import { withAsyncStorageSync } from '@angular-helpers/core/state';",
      "import { injectSummarizer } from '@angular-helpers/ai/tasks';",
      '```',
      '',
      '```bash',
      'ng generate @angular-helpers/ai:ai-tool --name=search',
      '```',
    ].join('\n');

    const issues = validateMarkdownAgainstPackages({
      filePath: 'apps/web/public/content/blog/broken.md',
      markdown: md,
      respectNextSections: false,
      publishedPackages,
    });

    assert.equal(issues.length, 3);
    assert.match(issues[0].message, /Export "withAsyncStorageSync"/);
    assert.match(issues[1].message, /Subpath "@angular-helpers\/ai\/tasks"/);
    assert.match(issues[2].message, /Schematic "@angular-helpers\/ai:ai-tool"/);
  });

  it('skips next and experimental blog posts while failing on broken stable posts', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'npm-parity-repo-'));
    try {
      const blogDir = path.join(tmpRoot, 'apps', 'web', 'public', 'content', 'blog');
      fs.mkdirSync(blogDir, { recursive: true });
      fs.mkdirSync(path.join(tmpRoot, 'libs', 'core'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpRoot, 'libs', 'core', 'package.json'),
        JSON.stringify({ name: '@angular-helpers/core', version: '22.10.0' }),
      );

      // Next post importing @next-only export -> should be skipped
      fs.writeFileSync(
        path.join(blogDir, 'next-post.md'),
        [
          '---',
          'title: Next Post',
          "channel: 'next'",
          'tags: [core]',
          '---',
          '',
          '```ts',
          "import { withAsyncStorageSync } from '@angular-helpers/core/state';",
          '```',
        ].join('\n'),
      );

      // Stable post importing valid export -> should pass
      fs.writeFileSync(
        path.join(blogDir, 'stable-post.md'),
        [
          '---',
          'title: Stable Post',
          'tags: [core]',
          '---',
          '',
          '```ts',
          "import { signalState } from '@angular-helpers/core/state';",
          '```',
        ].join('\n'),
      );

      const passResult = await verifyNpmParity({
        rootDir: tmpRoot,
        publishedPackages: makePublishedPackages(),
      });
      assert.equal(passResult.status, 'passed');
      assert.equal(passResult.checkedBlogPosts, 1);
      assert.equal(passResult.skippedNonStableBlogPosts, 1);
      assert.equal(passResult.issues.length, 0);

      // Add a broken stable post -> should fail
      fs.writeFileSync(
        path.join(blogDir, 'broken-stable.md'),
        [
          '---',
          'title: Broken Stable',
          'tags: [core]',
          '---',
          '',
          '```ts',
          "import { withAsyncStorageSync } from '@angular-helpers/core/state';",
          '```',
        ].join('\n'),
      );

      const failResult = await verifyNpmParity({
        rootDir: tmpRoot,
        publishedPackages: makePublishedPackages(),
      });
      assert.equal(failResult.status, 'failed');
      assert.equal(failResult.issues.length, 1);
      assert.match(failResult.issues[0].message, /withAsyncStorageSync/);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('degrades cleanly on transient npm registry outages unless strictNetwork is enabled', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'npm-parity-outage-'));
    try {
      fs.mkdirSync(path.join(tmpRoot, 'libs', 'core'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpRoot, 'libs', 'core', 'package.json'),
        JSON.stringify({ name: '@angular-helpers/core', version: '22.10.0' }),
      );

      const failingFetch = async () => {
        throw new TransientRegistryError('Registry responded with HTTP 503');
      };

      const degraded = await verifyNpmParity({
        rootDir: tmpRoot,
        fetchPackages: failingFetch,
      });
      assert.equal(degraded.status, 'skipped-network');
      assert.match(degraded.warning, /HTTP 503/);

      await assert.rejects(
        () =>
          verifyNpmParity({
            rootDir: tmpRoot,
            strictNetwork: true,
            fetchPackages: failingFetch,
          }),
        TransientRegistryError,
      );
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
