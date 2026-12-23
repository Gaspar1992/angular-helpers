import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { PUBLISHED_PACKAGES, validateContentBank } from './validate-linkedin-content.mjs';
import { typeCheckSnippets } from './validate-social-snippets.mjs';

const VALID_IMPORT_BY_PKG = {
  core: "import { injectPlatform } from '@angular-helpers/core';",
  'browser-web-apis': "import { injectGeolocation } from '@angular-helpers/browser-web-apis';",
  security: "import { provideSecurity } from '@angular-helpers/security';",
  storage: "import { provideStorage } from '@angular-helpers/storage';",
  'worker-http': "import { provideWorkerHttpClient } from '@angular-helpers/worker-http/backend';",
  openlayers: "import { provideLayerFactories } from '@angular-helpers/openlayers/layers';",
  yjs: "import { provideYjsDoc } from '@angular-helpers/yjs';",
  testing: "import { render } from '@angular-helpers/testing';",
};

const tempDirs = [];

function createTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-linkedin-validator-'));
  tempDirs.push(dir);
  return dir;
}

function writeDraft(rootDir, pkg, release, lang, content) {
  const dir = path.join(rootDir, pkg, release);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${lang}.md`), content, 'utf8');
}

function makeValidDraft({ pkg, release, lang, extraImport = '', customCode = null }) {
  const codeBlock = customCode
    ? ['```typescript', customCode, '```'].join('\n')
    : ['```typescript', VALID_IMPORT_BY_PKG[pkg] ?? '', extraImport, '```']
        .filter(Boolean)
        .join('\n');

  return [
    '---',
    `package: ${pkg}`,
    `release: ${release.replace(/^v/, '')}`,
    `lang: ${lang}`,
    `title: 'Example technical post for ${pkg} (${lang})'`,
    'status: ready',
    `target_url: 'https://gaspar1992.github.io/angular-helpers/docs/${pkg}'`,
    `tags: ['Angular', '${pkg}']`,
    '---',
    '',
    `Educational example for ${pkg}.`,
    '',
    codeBlock,
    '',
  ].join('\n');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('validate-linkedin-content', () => {
  it('passes on the repository docs/social/linkedin content bank covering all 8 packages, spotlight cards, and Dec 2026 blogs', () => {
    const result = validateContentBank({
      rootDir: path.resolve('docs/social/linkedin'),
      requireAllPackages: true,
      includeCards: true,
      includeBlogs: true,
    });

    assert.equal(result.valid, true, `Unexpected validation errors:\n${result.errors.join('\n')}`);
    assert.ok(result.checkedPairs >= 8);
    assert.equal(result.coveredPackages.length, PUBLISHED_PACKAGES.length);
    assert.ok(
      result.checkedSnippets >= 24,
      `Expected >= 24 snippets, got ${result.checkedSnippets}`,
    );
  });

  it('rejects drafts importing @angular-helpers/browser-web-apis/experimental', () => {
    const dir = createTempDir();
    writeDraft(
      dir,
      'browser-web-apis',
      'v22.10.0',
      'en',
      makeValidDraft({
        pkg: 'browser-web-apis',
        release: 'v22.10.0',
        lang: 'en',
        extraImport:
          "import { provideWebUsb } from '@angular-helpers/browser-web-apis/experimental';",
      }),
    );
    writeDraft(
      dir,
      'browser-web-apis',
      'v22.10.0',
      'es',
      makeValidDraft({
        pkg: 'browser-web-apis',
        release: 'v22.10.0',
        lang: 'es',
      }),
    );

    const result = validateContentBank({ rootDir: dir });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some((e) => e.includes('@angular-helpers/browser-web-apis/experimental')),
      `Expected experimental import error, got: ${result.errors.join('; ')}`,
    );
  });

  it('rejects drafts importing unpublished @angular-helpers/schematics', () => {
    const dir = createTempDir();
    writeDraft(
      dir,
      'core',
      'v22.7.0',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.7.0',
        lang: 'en',
      }),
    );
    writeDraft(
      dir,
      'core',
      'v22.7.0',
      'es',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.7.0',
        lang: 'es',
        extraImport: "import { createPackage } from '@angular-helpers/schematics';",
      }),
    );

    const result = validateContentBank({ rootDir: dir });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some((e) => e.includes('@angular-helpers/schematics')),
      `Expected schematics import error, got: ${result.errors.join('; ')}`,
    );
  });

  it('rejects incomplete bilingual pairs when es.md is missing', () => {
    const dir = createTempDir();
    writeDraft(
      dir,
      'testing',
      'v22.3.0',
      'en',
      makeValidDraft({
        pkg: 'testing',
        release: 'v22.3.0',
        lang: 'en',
      }),
    );

    const result = validateContentBank({ rootDir: dir });
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes('Missing Spanish draft (es.md)')));
  });

  it('rejects missing frontmatter metadata', () => {
    const dir = createTempDir();
    writeDraft(dir, 'yjs', 'v22.3.0', 'en', '# No frontmatter\n\n```ts\nconst x = 1;\n```\n');
    writeDraft(
      dir,
      'yjs',
      'v22.3.0',
      'es',
      makeValidDraft({ pkg: 'yjs', release: 'v22.3.0', lang: 'es' }),
    );

    const result = validateContentBank({ rootDir: dir });
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes('Missing YAML frontmatter block')));
  });

  it('rejects snippets importing nonexistent exports such as yjsMapSignal', () => {
    const dir = createTempDir();
    const brokenYjsCode = [
      "import { yjsMapSignal } from '@angular-helpers/yjs';",
      'const notes = yjsMapSignal(yMap);',
    ].join('\n');

    writeDraft(
      dir,
      'yjs',
      'v22.3.0',
      'en',
      makeValidDraft({ pkg: 'yjs', release: 'v22.3.0', lang: 'en', customCode: brokenYjsCode }),
    );
    writeDraft(
      dir,
      'yjs',
      'v22.3.0',
      'es',
      makeValidDraft({ pkg: 'yjs', release: 'v22.3.0', lang: 'es' }),
    );

    const result = validateContentBank({ rootDir: dir });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some(
        (e) => (e.includes('TS2305') || e.includes('TS2724')) && e.includes('yjsMapSignal'),
      ),
      `Expected TS2305/TS2724 for yjsMapSignal, got: ${result.errors.join('; ')}`,
    );
  });

  it('rejects snippets importing moved root export EntityStore from @angular-helpers/storage', () => {
    const dir = createTempDir();
    const brokenStorageCode = [
      "import { EntityStore } from '@angular-helpers/storage';",
      "const users = new EntityStore<string, { id: string }>({ idKey: 'id' });",
    ].join('\n');

    writeDraft(
      dir,
      'storage',
      'v22.7.0',
      'en',
      makeValidDraft({
        pkg: 'storage',
        release: 'v22.7.0',
        lang: 'en',
        customCode: brokenStorageCode,
      }),
    );
    writeDraft(
      dir,
      'storage',
      'v22.7.0',
      'es',
      makeValidDraft({ pkg: 'storage', release: 'v22.7.0', lang: 'es' }),
    );

    const result = validateContentBank({ rootDir: dir });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some((e) => e.includes('TS2305') && e.includes('EntityStore')),
      `Expected TS2305 for EntityStore, got: ${result.errors.join('; ')}`,
    );
  });

  it('rejects snippets with mismatched parameter types for provideYjsDoc and injectWorkerPool', () => {
    const tsResult = typeCheckSnippets([
      {
        sourcePath: 'virtual/yjs-wrong-arg.md',
        index: 1,
        code: [
          "import { provideYjsDoc } from '@angular-helpers/yjs';",
          "export const p = provideYjsDoc({ room: 'shared-notes' });",
        ].join('\n'),
      },
      {
        sourcePath: 'virtual/core-wrong-arg.md',
        index: 1,
        code: [
          "import { injectWorkerPool } from '@angular-helpers/core';",
          "export const pool = injectWorkerPool(() => new Worker(new URL('./calc.worker', import.meta.url)));",
        ].join('\n'),
      },
    ]);

    assert.equal(tsResult.valid, false);
    assert.ok(
      tsResult.errors.some((e) => e.includes('virtual/yjs-wrong-arg.md') && e.includes('TS2345')),
      `Expected TS2345 for provideYjsDoc({ room }), got: ${tsResult.errors.join('; ')}`,
    );
    assert.ok(
      tsResult.errors.some((e) => e.includes('virtual/core-wrong-arg.md') && e.includes('TS2345')),
      `Expected TS2345 for injectWorkerPool(() => ...), got: ${tsResult.errors.join('; ')}`,
    );
  });
});
