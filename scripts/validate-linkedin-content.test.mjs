import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  PUBLISHED_PACKAGES,
  validateContentBank,
  validatePackageReadmes,
} from './validate-linkedin-content.mjs';
import { collectPackageReadmeSnippets, typeCheckSnippets } from './validate-social-snippets.mjs';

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

function makeValidDraft({
  pkg,
  release,
  lang,
  extraImport = '',
  customCode = null,
  extraBody = '',
  image = `apps/web/public/assets/social/spotlights/${pkg}.png`,
  targetUrl = `https://gaspar1992.github.io/angular-helpers/docs/${pkg}?utm_source=linkedin&utm_medium=social&utm_campaign=${pkg}-${release}&utm_content=${lang}`,
}) {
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
    `target_url: '${targetUrl}'`,
    ...(image !== null ? [`image: '${image}'`] : []),
    `tags: ['Angular', '${pkg}']`,
    '---',
    '',
    `Educational example for ${pkg}.`,
    ...(extraBody ? ['', extraBody] : []),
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
  it('passes on the repository docs/social/linkedin content bank covering all 9 packages, spotlight cards, Dec 2026 blogs, and package READMEs', () => {
    const result = validateContentBank({
      rootDir: path.resolve('docs/social/linkedin'),
      requireAllPackages: true,
      includeCards: true,
      includeBlogs: true,
      includePackageReadmes: true,
    });

    assert.equal(result.valid, true, `Unexpected validation errors:\n${result.errors.join('\n')}`);
    assert.ok(result.checkedPairs >= 9);
    assert.equal(result.coveredPackages.length, PUBLISHED_PACKAGES.length);
    assert.ok(result.coveredPackages.includes('schematics'));
    assert.ok(
      result.checkedSnippets >= 35,
      `Expected >= 35 snippets (including package READMEs), got ${result.checkedSnippets}`,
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

  it('accepts drafts for public @angular-helpers/schematics', () => {
    const dir = createTempDir();
    writeDraft(
      dir,
      'schematics',
      'v1.0.0',
      'en',
      makeValidDraft({
        pkg: 'schematics',
        release: 'v1.0.0',
        lang: 'en',
      }),
    );
    writeDraft(
      dir,
      'schematics',
      'v1.0.0',
      'es',
      makeValidDraft({
        pkg: 'schematics',
        release: 'v1.0.0',
        lang: 'es',
      }),
    );

    const result = validateContentBank({ rootDir: dir });
    assert.equal(result.valid, true, `Unexpected errors: ${result.errors.join('; ')}`);
    assert.deepEqual(result.coveredPackages, ['schematics']);
  });

  it('rejects drafts with missing or nonexistent spotlight image assets', () => {
    const dir = createTempDir();
    writeDraft(
      dir,
      'core',
      'v22.8.0',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.8.0',
        lang: 'en',
        image: 'apps/web/public/assets/social/spotlights/does-not-exist.png',
      }),
    );
    writeDraft(
      dir,
      'core',
      'v22.8.0',
      'es',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.8.0',
        lang: 'es',
        image: null,
      }),
    );

    const result = validateContentBank({ rootDir: dir });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some((e) => e.includes('image asset not found')),
      `Expected missing asset error, got: ${result.errors.join('; ')}`,
    );
    assert.ok(
      result.errors.some((e) => e.includes('Missing required frontmatter field "image"')),
      `Expected missing image field error, got: ${result.errors.join('; ')}`,
    );
  });

  it('rejects drafts whose target_url omits required LinkedIn UTM parameters', () => {
    const dir = createTempDir();
    writeDraft(
      dir,
      'core',
      'v22.8.0',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.8.0',
        lang: 'en',
        targetUrl: 'https://gaspar1992.github.io/angular-helpers/docs/core',
      }),
    );
    writeDraft(
      dir,
      'core',
      'v22.8.0',
      'es',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.8.0',
        lang: 'es',
      }),
    );

    const result = validateContentBank({ rootDir: dir });
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.includes('utm_source=linkedin')));
    assert.ok(result.errors.some((e) => e.includes('utm_medium=social')));
    assert.ok(result.errors.some((e) => e.includes('utm_campaign')));
    assert.ok(result.errors.some((e) => e.includes('utm_content=en')));
  });

  it('rejects drafts when target_url omits or mismatches utm_content for draft lang', () => {
    const dir = createTempDir();
    writeDraft(
      dir,
      'core',
      'v22.8.0',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.8.0',
        lang: 'en',
        targetUrl:
          'https://gaspar1992.github.io/angular-helpers/docs/core?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0',
      }),
    );
    writeDraft(
      dir,
      'core',
      'v22.8.0',
      'es',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.8.0',
        lang: 'es',
        targetUrl:
          'https://gaspar1992.github.io/angular-helpers/docs/core?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0&utm_content=en',
      }),
    );

    const result = validateContentBank({ rootDir: dir });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some((e) => e.includes('en.md') && e.includes('utm_content=en')),
      `Expected missing utm_content=en error, got: ${result.errors.join('; ')}`,
    );
    assert.ok(
      result.errors.some((e) => e.includes('es.md') && e.includes('utm_content=es')),
      `Expected mismatched utm_content=es error, got: ${result.errors.join('; ')}`,
    );
  });

  it('rejects drafts when inline site URLs omit or mismatch utm_content for draft lang', () => {
    const dir = createTempDir();
    writeDraft(
      dir,
      'core',
      'v22.8.0',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.8.0',
        lang: 'en',
        extraBody:
          'Read more: https://gaspar1992.github.io/angular-helpers/docs/core?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0&utm_content=es',
      }),
    );
    writeDraft(
      dir,
      'core',
      'v22.8.0',
      'es',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.8.0',
        lang: 'es',
        extraBody:
          'Leer más: https://gaspar1992.github.io/angular-helpers/docs/core?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0',
      }),
    );

    const result = validateContentBank({ rootDir: dir });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some(
        (e) => e.includes('en.md') && e.includes('inline URL') && e.includes('utm_content=en'),
      ),
      `Expected inline URL utm_content=en error, got: ${result.errors.join('; ')}`,
    );
    assert.ok(
      result.errors.some(
        (e) => e.includes('es.md') && e.includes('inline URL') && e.includes('utm_content=es'),
      ),
      `Expected inline URL utm_content=es error, got: ${result.errors.join('; ')}`,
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

  it('rejects package READMEs with nonexistent symbol imports', () => {
    const libsDir = createTempDir();
    const pkgDir = path.join(libsDir, 'worker-http');
    fs.mkdirSync(pkgDir, { recursive: true });
    fs.writeFileSync(
      path.join(pkgDir, 'README.md'),
      [
        '# @angular-helpers/worker-http',
        '',
        '```bash',
        'ng add @angular-helpers/worker-http',
        '```',
        '',
        '```typescript',
        "import { createWorkerMessageLoop } from '@angular-helpers/worker-http/backend';",
        'createWorkerMessageLoop({});',
        '```',
        '',
        'https://gaspar1992.github.io/angular-helpers/docs/worker-http',
        'https://gaspar1992.github.io/angular-helpers/demo/worker-http-benchmark',
      ].join('\n'),
      'utf8',
    );

    const snippets = collectPackageReadmeSnippets({ libsDir, packages: ['worker-http'] });
    assert.equal(snippets.length, 1);

    const result = validatePackageReadmes({
      libsDir,
      packages: ['worker-http'],
      checkTypeScript: true,
    });

    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some(
        (e) =>
          (e.includes('TS2305') || e.includes('TS2724')) && e.includes('createWorkerMessageLoop'),
      ),
      `Expected TS2305/TS2724 for createWorkerMessageLoop, got: ${result.errors.join('; ')}`,
    );
  });

  it('rejects package READMEs with misspelled gasparrv92.github.io demo domains', () => {
    const libsDir = createTempDir();
    const pkgDir = path.join(libsDir, 'browser-web-apis');
    fs.mkdirSync(pkgDir, { recursive: true });
    fs.writeFileSync(
      path.join(pkgDir, 'README.md'),
      [
        '# @angular-helpers/browser-web-apis',
        '',
        '```bash',
        'ng add @angular-helpers/browser-web-apis',
        '```',
        '',
        'https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis',
        'https://gasparrv92.github.io/angular-helpers/demo/browser-apis',
      ].join('\n'),
      'utf8',
    );

    const result = validatePackageReadmes({
      libsDir,
      packages: ['browser-web-apis'],
      checkTypeScript: false,
    });

    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some((e) => e.includes('Contains misspelled host')),
      `Expected misspelled host error, got: ${result.errors.join('; ')}`,
    );
    assert.ok(
      result.errors.some((e) => e.includes('must use exact canonical host')),
      `Expected canonical host error, got: ${result.errors.join('; ')}`,
    );
    assert.ok(
      result.errors.some((e) => e.includes('Missing live demo URL')),
      `Expected missing canonical live demo URL error, got: ${result.errors.join('; ')}`,
    );
  });

  it('rejects package READMEs missing ng add command or live demo URL', () => {
    const libsDir = createTempDir();
    const pkgDir = path.join(libsDir, 'core');
    fs.mkdirSync(pkgDir, { recursive: true });
    fs.writeFileSync(
      path.join(pkgDir, 'README.md'),
      [
        '# @angular-helpers/core',
        '',
        '```bash',
        'pnpm add @angular-helpers/core',
        '```',
        '',
        'https://gaspar1992.github.io/angular-helpers/docs/core',
      ].join('\n'),
      'utf8',
    );

    const result = validatePackageReadmes({
      libsDir,
      packages: ['core'],
      checkTypeScript: false,
    });

    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some((e) => e.includes('ng add @angular-helpers/core')),
      `Expected missing ng add error, got: ${result.errors.join('; ')}`,
    );
    assert.ok(
      result.errors.some((e) => e.includes('Missing live demo URL')),
      `Expected missing live demo URL error, got: ${result.errors.join('; ')}`,
    );
  });
});
