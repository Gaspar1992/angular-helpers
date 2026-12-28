import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  EXCLUDED_SECONDARY_ENTRY_POINTS,
  EXCLUDED_SECONDARY_SUBPATHS,
  PUBLISHED_PACKAGES,
  discoverSecondaryEntryPoints,
  validateContentBank,
  validateNpmRegistryParity,
  validatePackageReadmes,
} from './validate-linkedin-content.mjs';
import {
  collectPackageReadmeSnippets,
  collectRootReadmeSnippets,
  typeCheckSnippets,
} from './validate-social-snippets.mjs';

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
  status = 'ready',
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
    `status: ${status}`,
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
  it('passes on the repository docs/social/linkedin content bank covering all 9 packages, latest minor versions, spotlight cards, Dec 2026 blogs, and package READMEs', () => {
    const result = validateContentBank({
      rootDir: path.resolve('docs/social/linkedin'),
      requireAllPackages: true,
      requireLatestMinor: true,
      includeCards: true,
      includeBlogs: true,
      includePackageReadmes: true,
    });

    assert.equal(result.valid, true, `Unexpected validation errors:\n${result.errors.join('\n')}`);
    assert.deepEqual(
      result.warnings,
      [],
      `Expected zero freshness warnings, got:\n${result.warnings.join('\n')}`,
    );
    assert.ok(result.checkedPairs >= 9);
    assert.equal(result.coveredPackages.length, PUBLISHED_PACKAGES.length);
    assert.ok(result.coveredPackages.includes('schematics'));
    assert.ok(result.coveredSecondaryEntryPoints.includes('core/forms'));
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

  it('accepts valid package docs routes and demo routes from packages.data.ts', () => {
    const dir = createTempDir();
    const demoUrlEn =
      'https://gaspar1992.github.io/angular-helpers/demo/browser-apis?utm_source=linkedin&utm_medium=social&utm_campaign=browser-web-apis-v22.11.0&utm_content=en';
    const demoUrlEs =
      'https://gaspar1992.github.io/angular-helpers/demo/browser-apis?utm_source=linkedin&utm_medium=social&utm_campaign=browser-web-apis-v22.11.0&utm_content=es';

    writeDraft(
      dir,
      'browser-web-apis',
      'v22.11.0',
      'en',
      `${makeValidDraft({
        pkg: 'browser-web-apis',
        release: 'v22.11.0',
        lang: 'en',
        targetUrl: demoUrlEn,
      })}\nDemo: ${demoUrlEn}\n`,
    );
    writeDraft(
      dir,
      'browser-web-apis',
      'v22.11.0',
      'es',
      `${makeValidDraft({
        pkg: 'browser-web-apis',
        release: 'v22.11.0',
        lang: 'es',
        targetUrl: demoUrlEs,
      })}\nDemo: ${demoUrlEs}\n`,
    );

    const result = validateContentBank({ rootDir: dir, checkTypeScript: false });
    assert.equal(result.valid, true, `Unexpected errors: ${result.errors.join('; ')}`);
  });

  it('accepts valid single-package blog routes whose frontmatter package matches the draft', () => {
    const dir = createTempDir();
    const blogDir = createTempDir();
    fs.writeFileSync(
      path.join(blogDir, 'security-deep-dive.md'),
      "---\ntitle: 'Security Deep Dive'\npackage: 'security'\ntags: ['security', 'angular']\n---\n\n# Security\n",
      'utf8',
    );
    const blogUrlEn =
      'https://gaspar1992.github.io/angular-helpers/blog/security-deep-dive?utm_source=linkedin&utm_medium=social&utm_campaign=security-v22.12.0&utm_content=en';
    const blogUrlEs =
      'https://gaspar1992.github.io/angular-helpers/blog/security-deep-dive?utm_source=linkedin&utm_medium=social&utm_campaign=security-v22.12.0&utm_content=es';

    writeDraft(
      dir,
      'security',
      'v22.12.0',
      'en',
      makeValidDraft({ pkg: 'security', release: 'v22.12.0', lang: 'en', targetUrl: blogUrlEn }),
    );
    writeDraft(
      dir,
      'security',
      'v22.12.0',
      'es',
      makeValidDraft({ pkg: 'security', release: 'v22.12.0', lang: 'es', targetUrl: blogUrlEs }),
    );

    const result = validateContentBank({ rootDir: dir, blogDir, checkTypeScript: false });
    assert.equal(result.valid, true, `Unexpected errors: ${result.errors.join('; ')}`);
  });

  it('rejects drafts targeting a wrong-package docs route or inline site URL', () => {
    const dir = createTempDir();
    const wrongDocsUrlEn =
      'https://gaspar1992.github.io/angular-helpers/docs/storage?utm_source=linkedin&utm_medium=social&utm_campaign=security-v22.12.0&utm_content=en';
    const wrongDocsUrlEs =
      'https://gaspar1992.github.io/angular-helpers/docs/storage?utm_source=linkedin&utm_medium=social&utm_campaign=security-v22.12.0&utm_content=es';
    const validSecurityUrlEs =
      'https://gaspar1992.github.io/angular-helpers/docs/security?utm_source=linkedin&utm_medium=social&utm_campaign=security-v22.12.0&utm_content=es';

    writeDraft(
      dir,
      'security',
      'v22.12.0',
      'en',
      makeValidDraft({
        pkg: 'security',
        release: 'v22.12.0',
        lang: 'en',
        targetUrl: wrongDocsUrlEn,
      }),
    );
    writeDraft(
      dir,
      'security',
      'v22.12.0',
      'es',
      `${makeValidDraft({
        pkg: 'security',
        release: 'v22.12.0',
        lang: 'es',
        targetUrl: validSecurityUrlEs,
      })}\nDocs: ${wrongDocsUrlEs}\n`,
    );

    const result = validateContentBank({ rootDir: dir, checkTypeScript: false });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some((e) => e.includes('target_url') && e.includes('/docs/storage')),
      `Expected wrong-package target_url error, got: ${result.errors.join('; ')}`,
    );
    assert.ok(
      result.errors.some((e) => e.includes('inline URL') && e.includes('/docs/storage')),
      `Expected wrong-package inline URL error, got: ${result.errors.join('; ')}`,
    );
  });

  it('rejects drafts targeting a blog post bound to a different package', () => {
    const dir = createTempDir();
    const blogDir = createTempDir();
    fs.writeFileSync(
      path.join(blogDir, 'browser-apis-post.md'),
      "---\ntitle: 'Browser APIs'\npackage: 'browser-web-apis'\ntags: ['browser-web-apis']\n---\n\n# Post\n",
      'utf8',
    );
    const mismatchedBlogUrlEn =
      'https://gaspar1992.github.io/angular-helpers/blog/browser-apis-post?utm_source=linkedin&utm_medium=social&utm_campaign=storage-v22.8.0&utm_content=en';
    const mismatchedBlogUrlEs =
      'https://gaspar1992.github.io/angular-helpers/blog/browser-apis-post?utm_source=linkedin&utm_medium=social&utm_campaign=storage-v22.8.0&utm_content=es';

    writeDraft(
      dir,
      'storage',
      'v22.8.0',
      'en',
      makeValidDraft({
        pkg: 'storage',
        release: 'v22.8.0',
        lang: 'en',
        targetUrl: mismatchedBlogUrlEn,
      }),
    );
    writeDraft(
      dir,
      'storage',
      'v22.8.0',
      'es',
      makeValidDraft({
        pkg: 'storage',
        release: 'v22.8.0',
        lang: 'es',
        targetUrl: mismatchedBlogUrlEs,
      }),
    );

    const result = validateContentBank({ rootDir: dir, blogDir, checkTypeScript: false });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some(
        (e) =>
          e.includes('/blog/browser-apis-post') &&
          e.includes('bound to package "browser-web-apis"') &&
          e.includes('expected "storage"'),
      ),
      `Expected mismatched blog package error, got: ${result.errors.join('; ')}`,
    );
  });

  it('rejects drafts targeting an opted-out umbrella blog post (package: none)', () => {
    const dir = createTempDir();
    const blogDir = createTempDir();
    fs.writeFileSync(
      path.join(blogDir, 'umbrella-release.md'),
      "---\ntitle: 'Umbrella Release'\npackage: 'none'\ntags:\n  [\n    'release',\n    'browser-web-apis',\n    'security',\n  ]\n---\n\n# Release\n",
      'utf8',
    );
    const umbrellaUrlEn =
      'https://gaspar1992.github.io/angular-helpers/blog/umbrella-release?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.11.0&utm_content=en';
    const umbrellaUrlEs =
      'https://gaspar1992.github.io/angular-helpers/blog/umbrella-release?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.11.0&utm_content=es';

    writeDraft(
      dir,
      'openlayers',
      'v22.11.0',
      'en',
      makeValidDraft({
        pkg: 'openlayers',
        release: 'v22.11.0',
        lang: 'en',
        targetUrl: umbrellaUrlEn,
      }),
    );
    writeDraft(
      dir,
      'openlayers',
      'v22.11.0',
      'es',
      makeValidDraft({
        pkg: 'openlayers',
        release: 'v22.11.0',
        lang: 'es',
        targetUrl: umbrellaUrlEs,
      }),
    );

    const result = validateContentBank({ rootDir: dir, blogDir, checkTypeScript: false });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some(
        (e) => e.includes('/blog/umbrella-release') && e.includes('package: none'),
      ),
      `Expected opted-out umbrella blog error, got: ${result.errors.join('; ')}`,
    );
  });

  it('rejects bilingual pairs when en.md and es.md target different normalized paths', () => {
    const dir = createTempDir();
    const docsUrl =
      'https://gaspar1992.github.io/angular-helpers/docs/worker-http?utm_source=linkedin&utm_medium=social&utm_campaign=worker-http-v22.8.0&utm_content=en';
    const demoUrl =
      'https://gaspar1992.github.io/angular-helpers/demo/worker-http?utm_source=linkedin&utm_medium=social&utm_campaign=worker-http-v22.8.0&utm_content=es';

    writeDraft(
      dir,
      'worker-http',
      'v22.8.0',
      'en',
      makeValidDraft({ pkg: 'worker-http', release: 'v22.8.0', lang: 'en', targetUrl: docsUrl }),
    );
    writeDraft(
      dir,
      'worker-http',
      'v22.8.0',
      'es',
      makeValidDraft({ pkg: 'worker-http', release: 'v22.8.0', lang: 'es', targetUrl: demoUrl }),
    );

    const result = validateContentBank({ rootDir: dir, checkTypeScript: false });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some(
        (e) =>
          e.includes('Target URL path mismatch') &&
          e.includes('/docs/worker-http') &&
          e.includes('/demo/worker-http'),
      ),
      `Expected target URL path mismatch error, got: ${result.errors.join('; ')}`,
    );
  });

  it('rejects bilingual pairs when en.md and es.md reference different spotlight images', () => {
    const dir = createTempDir();
    writeDraft(
      dir,
      'core',
      'v22.8.0-router',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.8.0-router',
        lang: 'en',
        image: 'apps/web/public/assets/social/spotlights/core-router.png',
      }),
    );
    writeDraft(
      dir,
      'core',
      'v22.8.0-router',
      'es',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.8.0-router',
        lang: 'es',
        image: 'apps/web/public/assets/social/spotlights/core.png',
      }),
    );

    const result = validateContentBank({ rootDir: dir, checkTypeScript: false });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some(
        (e) =>
          e.includes('Image mismatch between en.md') &&
          e.includes('core-router.png') &&
          e.includes('core.png'),
      ),
      `Expected image mismatch error, got: ${result.errors.join('; ')}`,
    );
  });

  it('rejects drafts targeting a blog post with spotlightImage when draft image does not match', () => {
    const dir = createTempDir();
    const blogDir = createTempDir();
    fs.writeFileSync(
      path.join(blogDir, 'core-router-guide.md'),
      "---\ntitle: 'Core Router'\npackage: 'core'\nspotlightImage: 'core-router'\ntags: ['core', 'router']\n---\n\n# Core Router\n",
      'utf8',
    );
    const blogUrlEn =
      'https://gaspar1992.github.io/angular-helpers/blog/core-router-guide?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0-router&utm_content=en';
    const blogUrlEs =
      'https://gaspar1992.github.io/angular-helpers/blog/core-router-guide?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0-router&utm_content=es';

    writeDraft(
      dir,
      'core',
      'v22.8.0-router',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.8.0-router',
        lang: 'en',
        targetUrl: blogUrlEn,
        image: 'apps/web/public/assets/social/spotlights/core.png',
      }),
    );
    writeDraft(
      dir,
      'core',
      'v22.8.0-router',
      'es',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.8.0-router',
        lang: 'es',
        targetUrl: blogUrlEs,
        image: 'apps/web/public/assets/social/spotlights/core.png',
      }),
    );

    const result = validateContentBank({ rootDir: dir, blogDir, checkTypeScript: false });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some(
        (e) =>
          e.includes('does not match target blog post "/blog/core-router-guide"') &&
          e.includes('core-router.png'),
      ),
      `Expected blog spotlightImage mismatch error, got: ${result.errors.join('; ')}`,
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

  it('rejects ready and published drafts importing a subpath absent from libs/<pkg>/package.json exports', () => {
    const dir = createTempDir();
    writeDraft(
      dir,
      'core',
      'v22.9.0-missing',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.9.0-missing',
        lang: 'en',
        status: 'ready',
        customCode: "import { foo } from '@angular-helpers/core/nonexistent-entry';",
      }),
    );
    writeDraft(
      dir,
      'core',
      'v22.9.0-missing',
      'es',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.9.0-missing',
        lang: 'es',
        status: 'published',
        customCode: "import { foo } from '@angular-helpers/core/nonexistent-entry';",
      }),
    );

    const result = validateContentBank({ rootDir: dir, checkTypeScript: false });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some(
        (e) =>
          e.includes('en.md') &&
          e.includes('./nonexistent-entry') &&
          e.includes('libs/core/package.json exports'),
      ),
      `Expected missing local export error for en.md, got: ${result.errors.join('; ')}`,
    );
    assert.ok(
      result.errors.some(
        (e) =>
          e.includes('es.md') &&
          e.includes('./nonexistent-entry') &&
          e.includes('libs/core/package.json exports'),
      ),
      `Expected missing local export error for es.md, got: ${result.errors.join('; ')}`,
    );
  });

  it('rejects ready drafts whose release version is invalid or exceeds local libs/<pkg>/package.json version', () => {
    const dir = createTempDir();
    writeDraft(
      dir,
      'core',
      'v99.0.0-future',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v99.0.0-future',
        lang: 'en',
        status: 'ready',
      }),
    );
    writeDraft(
      dir,
      'core',
      'v99.0.0-future',
      'es',
      makeValidDraft({
        pkg: 'core',
        release: 'v99.0.0-future',
        lang: 'es',
        status: 'ready',
      }),
    );
    writeDraft(
      dir,
      'storage',
      'vnext',
      'en',
      makeValidDraft({
        pkg: 'storage',
        release: 'vnext',
        lang: 'en',
        status: 'ready',
      }),
    );
    writeDraft(
      dir,
      'storage',
      'vnext',
      'es',
      makeValidDraft({
        pkg: 'storage',
        release: 'vnext',
        lang: 'es',
        status: 'ready',
      }),
    );

    const result = validateContentBank({ rootDir: dir, checkTypeScript: false });
    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some(
        (e) => e.includes('99.0.0') && e.includes('exceeds local libs/core/package.json version'),
      ),
      `Expected version exceeds error, got: ${result.errors.join('; ')}`,
    );
    assert.ok(
      result.errors.some((e) => e.includes('must start with a valid semver version')),
      `Expected invalid semver error, got: ${result.errors.join('; ')}`,
    );
  });

  it('allows status: draft posts to reference future versions or upcoming subpaths offline', () => {
    const dir = createTempDir();
    writeDraft(
      dir,
      'core',
      'v99.0.0-preview',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v99.0.0-preview',
        lang: 'en',
        status: 'draft',
        customCode: "import { preview } from '@angular-helpers/core/upcoming-entry';",
      }),
    );
    writeDraft(
      dir,
      'core',
      'v99.0.0-preview',
      'es',
      makeValidDraft({
        pkg: 'core',
        release: 'v99.0.0-preview',
        lang: 'es',
        status: 'draft',
        customCode: "import { preview } from '@angular-helpers/core/upcoming-entry';",
      }),
    );

    const result = validateContentBank({ rootDir: dir, checkTypeScript: false });
    assert.equal(result.valid, true, `Unexpected errors: ${result.errors.join('; ')}`);
  });

  it('validateNpmRegistryParity passes when mocked npm manifests contain promoted versions and imported subpaths', async () => {
    const dir = createTempDir();
    writeDraft(
      dir,
      'core',
      'v22.9.0-router',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.9.0-router',
        lang: 'en',
        status: 'ready',
        customCode: "import { injectParams } from '@angular-helpers/core/router';",
      }),
    );
    writeDraft(
      dir,
      'core',
      'v22.9.0-router',
      'es',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.9.0-router',
        lang: 'es',
        status: 'ready',
        customCode: "import { injectParams } from '@angular-helpers/core/router';",
      }),
    );
    writeDraft(
      dir,
      'schematics',
      'v1.0.0',
      'en',
      makeValidDraft({
        pkg: 'schematics',
        release: 'v1.0.0',
        lang: 'en',
        status: 'ready',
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
        status: 'ready',
      }),
    );

    const fetchedUrls = [];
    const mockFetch = async (url) => {
      fetchedUrls.push(url);
      if (url.endsWith('/@angular-helpers/core/22.9.0')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            name: '@angular-helpers/core',
            version: '22.9.0',
            exports: {
              '.': {},
              './forms': {},
              './router': {},
              './rxjs-interop': {},
              './state': {},
              './utils': {},
            },
          }),
        };
      }
      if (url.endsWith('/@angular-helpers/schematics/1.0.0')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            name: '@angular-helpers/schematics',
            version: '1.0.0',
            schematics: './collection.json',
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const result = await validateNpmRegistryParity({
      rootDir: dir,
      fetchImpl: mockFetch,
    });

    assert.equal(result.valid, true, `Unexpected npm parity errors: ${result.errors.join('; ')}`);
    assert.equal(result.checkedManifests, 2);
    assert.equal(fetchedUrls.length, 2, 'Expected manifest responses to be cached across en/es');
  });

  it('validateNpmRegistryParity fails when a ready draft imports an unpublished subpath or unpublished version', async () => {
    const dir = createTempDir();
    writeDraft(
      dir,
      'core',
      'v22.8.0-router',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.8.0-router',
        lang: 'en',
        status: 'ready',
        customCode: "import { injectParams } from '@angular-helpers/core/router';",
      }),
    );
    writeDraft(
      dir,
      'core',
      'v22.8.0-router',
      'es',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.8.0-router',
        lang: 'es',
        status: 'ready',
        customCode: "import { injectParams } from '@angular-helpers/core/router';",
      }),
    );
    writeDraft(
      dir,
      'openlayers',
      'v22.12.0-webgl',
      'en',
      makeValidDraft({
        pkg: 'openlayers',
        release: 'v22.12.0-webgl',
        lang: 'en',
        status: 'ready',
        customCode:
          "import { OlWebGLVectorLayerComponent } from '@angular-helpers/openlayers/webgl';",
      }),
    );
    writeDraft(
      dir,
      'openlayers',
      'v22.12.0-webgl',
      'es',
      makeValidDraft({
        pkg: 'openlayers',
        release: 'v22.12.0-webgl',
        lang: 'es',
        status: 'ready',
        customCode:
          "import { OlWebGLVectorLayerComponent } from '@angular-helpers/openlayers/webgl';",
      }),
    );
    writeDraft(
      dir,
      'storage',
      'v99.0.0-draft',
      'en',
      makeValidDraft({
        pkg: 'storage',
        release: 'v99.0.0-draft',
        lang: 'en',
        status: 'draft',
        customCode: "import { future } from '@angular-helpers/storage/future';",
      }),
    );

    const mockFetch = async (url) => {
      if (url.endsWith('/@angular-helpers/core/22.8.0')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            name: '@angular-helpers/core',
            version: '22.8.0',
            exports: {
              '.': {},
              './state': {},
              './utils': {},
              './package.json': {},
            },
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const result = await validateNpmRegistryParity({
      rootDir: dir,
      fetchImpl: mockFetch,
    });

    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some(
        (e) =>
          e.includes('./router') &&
          e.includes('missing from published npm manifest "@angular-helpers/core@22.8.0"'),
      ),
      `Expected missing ./router npm export error, got: ${result.errors.join('; ')}`,
    );
    assert.ok(
      result.errors.some(
        (e) =>
          e.includes('@angular-helpers/openlayers@22.12.0') &&
          e.includes('is not published on npm (HTTP 404)'),
      ),
      `Expected unpublished openlayers@22.12.0 error, got: ${result.errors.join('; ')}`,
    );
    assert.ok(
      !result.errors.some((e) => e.includes('99.0.0-draft')),
      `Expected status: draft to be skipped, got: ${result.errors.join('; ')}`,
    );
  });

  it('validateNpmRegistryParity with publishedOnly skips unpublished local version while verifying published versions', async () => {
    const dir = createTempDir();
    const libsDir = createTempDir();

    fs.mkdirSync(path.join(libsDir, 'core'), { recursive: true });
    fs.writeFileSync(
      path.join(libsDir, 'core', 'package.json'),
      JSON.stringify({
        name: '@angular-helpers/core',
        version: '22.11.0',
        exports: { '.': './src/public-api.ts', './forms': './forms/src/index.ts' },
      }),
      'utf8',
    );
    fs.mkdirSync(path.join(libsDir, 'storage'), { recursive: true });
    fs.writeFileSync(
      path.join(libsDir, 'storage', 'package.json'),
      JSON.stringify({
        name: '@angular-helpers/storage',
        version: '22.10.0',
        exports: { '.': './src/public-api.ts' },
      }),
      'utf8',
    );

    // Unpublished local version (22.11.0) in the same PR
    writeDraft(
      dir,
      'core',
      'v22.11.0-new-feature',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.11.0-new-feature',
        lang: 'en',
        status: 'ready',
        customCode: "import { controlValueSignal } from '@angular-helpers/core/forms';",
      }),
    );
    writeDraft(
      dir,
      'core',
      'v22.11.0-new-feature',
      'es',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.11.0-new-feature',
        lang: 'es',
        status: 'ready',
        customCode: "import { controlValueSignal } from '@angular-helpers/core/forms';",
      }),
    );

    // Already-published historical version (22.9.0) with cross-package import to unpublished local storage@22.10.0
    writeDraft(
      dir,
      'core',
      'v22.9.0-forms',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.9.0-forms',
        lang: 'en',
        status: 'ready',
        customCode: [
          "import { controlValueSignal } from '@angular-helpers/core/forms';",
          "import { provideStorage } from '@angular-helpers/storage';",
        ].join('\n'),
      }),
    );
    writeDraft(
      dir,
      'core',
      'v22.9.0-forms',
      'es',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.9.0-forms',
        lang: 'es',
        status: 'published',
        customCode: "import { controlValueSignal } from '@angular-helpers/core/forms';",
      }),
    );

    const mockFetch = async (url) => {
      if (url.endsWith('/@angular-helpers/core/22.9.0')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            name: '@angular-helpers/core',
            version: '22.9.0',
            exports: { '.': {}, './forms': {} },
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const result = await validateNpmRegistryParity({
      rootDir: dir,
      libsDir,
      fetchImpl: mockFetch,
      publishedOnly: true,
    });

    assert.equal(
      result.valid,
      true,
      `Unexpected publishedOnly npm parity errors: ${result.errors.join('; ')}`,
    );
    assert.equal(result.skippedUnpublishedDrafts, 2);
  });

  it('validateNpmRegistryParity with publishedOnly fails on mismatched historical exports, unpublished non-local versions, and registry errors', async () => {
    const dir = createTempDir();
    const libsDir = createTempDir();

    fs.mkdirSync(path.join(libsDir, 'core'), { recursive: true });
    fs.writeFileSync(
      path.join(libsDir, 'core', 'package.json'),
      JSON.stringify({
        name: '@angular-helpers/core',
        version: '22.10.0',
        exports: { '.': './src/public-api.ts', './forms': './forms/src/index.ts' },
      }),
      'utf8',
    );
    fs.mkdirSync(path.join(libsDir, 'storage'), { recursive: true });
    fs.writeFileSync(
      path.join(libsDir, 'storage', 'package.json'),
      JSON.stringify({
        name: '@angular-helpers/storage',
        version: '22.9.0',
        exports: { '.': './src/public-api.ts' },
      }),
      'utf8',
    );

    // Historical published version missing ./forms export
    writeDraft(
      dir,
      'core',
      'v22.8.0-forms',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.8.0-forms',
        lang: 'en',
        status: 'ready',
        customCode: "import { controlValueSignal } from '@angular-helpers/core/forms';",
      }),
    );
    // Older non-local version that was never published (404)
    writeDraft(
      dir,
      'core',
      'v22.7.5-missing',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.7.5-missing',
        lang: 'en',
        status: 'ready',
      }),
    );
    // Local version where npm returns HTTP 500 (not 404)
    writeDraft(
      dir,
      'storage',
      'v22.9.0',
      'en',
      makeValidDraft({
        pkg: 'storage',
        release: 'v22.9.0',
        lang: 'en',
        status: 'ready',
      }),
    );

    const mockFetch = async (url) => {
      if (url.endsWith('/@angular-helpers/core/22.8.0')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            name: '@angular-helpers/core',
            version: '22.8.0',
            exports: { '.': {}, './state': {}, './utils': {} },
          }),
        };
      }
      if (url.endsWith('/@angular-helpers/storage/22.9.0')) {
        return { ok: false, status: 500, json: async () => ({}) };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const result = await validateNpmRegistryParity({
      rootDir: dir,
      libsDir,
      fetchImpl: mockFetch,
      publishedOnly: true,
    });

    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some(
        (e) =>
          e.includes('./forms') &&
          e.includes('missing from published npm manifest "@angular-helpers/core@22.8.0"'),
      ),
      `Expected missing ./forms error on core@22.8.0, got: ${result.errors.join('; ')}`,
    );
    assert.ok(
      result.errors.some(
        (e) =>
          e.includes('@angular-helpers/core@22.7.5') &&
          e.includes('is not published on npm (HTTP 404)'),
      ),
      `Expected unpublished historical version error for core@22.7.5, got: ${result.errors.join('; ')}`,
    );
    assert.ok(
      result.errors.some(
        (e) =>
          e.includes('@angular-helpers/storage@22.9.0') &&
          e.includes('is not published on npm (HTTP 500)'),
      ),
      `Expected HTTP 500 error for storage@22.9.0, got: ${result.errors.join('; ')}`,
    );
  });

  it('validateNpmRegistryParity supports comma-separated targetPackage lists', async () => {
    const dir = createTempDir();
    writeDraft(
      dir,
      'core',
      'v22.9.0-forms',
      'en',
      makeValidDraft({
        pkg: 'core',
        release: 'v22.9.0-forms',
        lang: 'en',
        status: 'ready',
        customCode: "import { controlValueSignal } from '@angular-helpers/core/forms';",
      }),
    );
    writeDraft(
      dir,
      'schematics',
      'v1.0.0',
      'en',
      makeValidDraft({
        pkg: 'schematics',
        release: 'v1.0.0',
        lang: 'en',
        status: 'ready',
      }),
    );
    writeDraft(
      dir,
      'storage',
      'v99.0.0',
      'en',
      makeValidDraft({
        pkg: 'storage',
        release: 'v99.0.0',
        lang: 'en',
        status: 'ready',
      }),
    );

    const fetchedUrls = [];
    const mockFetch = async (url) => {
      fetchedUrls.push(url);
      if (url.endsWith('/@angular-helpers/core/22.9.0')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            name: '@angular-helpers/core',
            version: '22.9.0',
            exports: { '.': {}, './forms': {} },
          }),
        };
      }
      if (url.endsWith('/@angular-helpers/schematics/1.0.0')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            name: '@angular-helpers/schematics',
            version: '1.0.0',
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const result = await validateNpmRegistryParity({
      rootDir: dir,
      targetPackage: 'core,schematics',
      fetchImpl: mockFetch,
    });

    assert.equal(result.valid, true, `Unexpected errors: ${result.errors.join('; ')}`);
    assert.equal(fetchedUrls.length, 2);
    assert.ok(!fetchedUrls.some((url) => url.includes('storage')));
  });

  it('collects TypeScript snippets from root README.md and README.es.md', () => {
    const repoRoot = createTempDir();
    fs.writeFileSync(
      path.join(repoRoot, 'README.md'),
      [
        '# Angular Helpers',
        '',
        '```typescript',
        "import type { ApplicationConfig } from '@angular/core';",
        "import { provideStorage } from '@angular-helpers/storage';",
        'export const appConfig: ApplicationConfig = { providers: [provideStorage()] };',
        '```',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(repoRoot, 'README.es.md'),
      [
        '# Angular Helpers',
        '',
        '```typescript',
        "import type { ApplicationConfig } from '@angular/core';",
        "import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';",
        'export const appConfig: ApplicationConfig = { providers: [provideBrowserWebApis()] };',
        '```',
      ].join('\n'),
      'utf8',
    );

    const snippets = collectRootReadmeSnippets({ repoRoot });
    assert.equal(snippets.length, 2);
    assert.ok(snippets.some((s) => s.sourcePath.endsWith('README.md')));
    assert.ok(snippets.some((s) => s.sourcePath.endsWith('README.es.md')));
  });

  it('rejects non-type-only ApplicationConfig imports with TS1484 under verbatimModuleSyntax', () => {
    const tsResult = typeCheckSnippets([
      {
        sourcePath: 'virtual/ts1484-readme.md',
        index: 1,
        code: [
          "import { ApplicationConfig } from '@angular/core';",
          "import { provideStorage } from '@angular-helpers/storage';",
          'export const appConfig: ApplicationConfig = { providers: [provideStorage()] };',
        ].join('\n'),
      },
    ]);

    assert.equal(tsResult.valid, false);
    assert.ok(
      tsResult.errors.some(
        (e) =>
          e.includes('virtual/ts1484-readme.md') &&
          e.includes('TS1484') &&
          e.includes('ApplicationConfig'),
      ),
      `Expected TS1484 for ApplicationConfig, got: ${tsResult.errors.join('; ')}`,
    );
  });

  it('detects Angular strict template errors via ngc with strictTemplates enabled', () => {
    const tsResult = typeCheckSnippets([
      {
        sourcePath: 'virtual/bad-template-prop.md',
        index: 1,
        code: [
          "import { Component } from '@angular/core';",
          "import { injectNetworkInformation } from '@angular-helpers/browser-web-apis';",
          '@Component({',
          "  selector: 'app-net-test',",
          '  template: `<span>{{ network.isOnline() }}</span>`,',
          '})',
          'export class NetTestComponent {',
          '  readonly network = injectNetworkInformation();',
          '}',
        ].join('\n'),
      },
      {
        sourcePath: 'virtual/missing-required-input.md',
        index: 1,
        code: [
          "import { Component } from '@angular/core';",
          "import { OlMapComponent } from '@angular-helpers/openlayers/core';",
          "import { OlVectorLayerComponent } from '@angular-helpers/openlayers/layers';",
          '@Component({',
          "  selector: 'app-map-test',",
          '  imports: [OlMapComponent, OlVectorLayerComponent],',
          '  template: `<ol-map><ol-vector-layer /></ol-map>`,',
          '})',
          'export class MapTestComponent {}',
        ].join('\n'),
      },
    ]);

    assert.equal(tsResult.valid, false);
    assert.ok(
      tsResult.errors.some(
        (e) =>
          e.includes('virtual/bad-template-prop.md') &&
          (e.includes('TS2551') || e.includes('TS2339')) &&
          e.includes('isOnline'),
      ),
      `Expected strict template property error for isOnline, got: ${tsResult.errors.join('; ')}`,
    );
    assert.ok(
      tsResult.errors.some(
        (e) =>
          e.includes('virtual/missing-required-input.md') &&
          e.includes('NG8008') &&
          e.includes("Required input 'id'"),
      ),
      `Expected NG8008 required input error for OlVectorLayerComponent, got: ${tsResult.errors.join('; ')}`,
    );
  });

  it('discovers public secondary entry points from libs/*/package.json exports and skips excluded subpaths', () => {
    const libsDir = createTempDir();
    fs.mkdirSync(path.join(libsDir, 'core'), { recursive: true });
    fs.writeFileSync(
      path.join(libsDir, 'core', 'package.json'),
      JSON.stringify({
        name: '@angular-helpers/core',
        exports: {
          '.': './src/public-api.ts',
          './forms': './forms/src/index.ts',
          './router': './router/src/index.ts',
          './utils': './utils/src/index.ts',
        },
      }),
      'utf8',
    );
    fs.mkdirSync(path.join(libsDir, 'browser-web-apis'), { recursive: true });
    fs.writeFileSync(
      path.join(libsDir, 'browser-web-apis', 'package.json'),
      JSON.stringify({
        name: '@angular-helpers/browser-web-apis',
        exports: {
          '.': './src/public-api.ts',
          './a11y': './a11y/src/index.ts',
          './experimental': './experimental/src/index.ts',
        },
      }),
      'utf8',
    );

    const discovered = discoverSecondaryEntryPoints({
      libsDir,
      packages: ['core', 'browser-web-apis'],
      excludedSubpaths: EXCLUDED_SECONDARY_SUBPATHS,
      excludedEntryPoints: EXCLUDED_SECONDARY_ENTRY_POINTS,
    });

    assert.deepEqual(discovered, ['browser-web-apis/a11y', 'core/forms', 'core/router']);

    const withCustomExclusion = discoverSecondaryEntryPoints({
      libsDir,
      packages: ['core', 'browser-web-apis'],
      excludedSubpaths: ['./utils', './experimental'],
      excludedEntryPoints: ['@angular-helpers/core/router'],
    });

    assert.deepEqual(withCustomExclusion, ['browser-web-apis/a11y', 'core/forms']);
  });

  it('reports uncovered public secondary entry points when requireAllPackages is enabled', () => {
    const dir = createTempDir();
    const libsDir = createTempDir();

    for (const pkg of PUBLISHED_PACKAGES) {
      writeDraft(
        dir,
        pkg,
        'v22.8.0',
        'en',
        makeValidDraft({
          pkg,
          release: 'v22.8.0',
          lang: 'en',
          extraBody: pkg === 'core' ? 'Covers `@angular-helpers/core/forms`.' : '',
        }),
      );
      writeDraft(
        dir,
        pkg,
        'v22.8.0',
        'es',
        makeValidDraft({
          pkg,
          release: 'v22.8.0',
          lang: 'es',
        }),
      );
    }

    fs.mkdirSync(path.join(libsDir, 'core'), { recursive: true });
    fs.writeFileSync(
      path.join(libsDir, 'core', 'package.json'),
      JSON.stringify({
        name: '@angular-helpers/core',
        exports: {
          '.': './src/public-api.ts',
          './forms': './forms/src/index.ts',
          './signals-extra': './signals-extra/src/index.ts',
          './utils': './utils/src/index.ts',
        },
      }),
      'utf8',
    );

    const result = validateContentBank({
      rootDir: dir,
      libsDir,
      requireAllPackages: true,
      checkTypeScript: false,
      excludedSecondaryEntryPoints: [],
    });

    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some((e) => e.includes('@angular-helpers/core/forms')),
      `Expected bilingual coverage error for core/forms (only in en.md), got: ${result.errors.join('; ')}`,
    );
    assert.ok(
      result.errors.some((e) => e.includes('@angular-helpers/core/signals-extra')),
      `Expected missing coverage error for core/signals-extra, got: ${result.errors.join('; ')}`,
    );
    assert.equal(
      result.errors.some((e) => e.includes('@angular-helpers/core/utils')),
      false,
      `Expected excluded ./utils subpath not to be reported, got: ${result.errors.join('; ')}`,
    );
  });

  it('passes when all non-excluded secondary entry points have bilingual draft coverage', () => {
    const dir = createTempDir();
    const libsDir = createTempDir();

    for (const pkg of PUBLISHED_PACKAGES) {
      const extraBody = pkg === 'core' ? 'Showcases `@angular-helpers/core/forms`.' : '';
      writeDraft(
        dir,
        pkg,
        'v22.8.0',
        'en',
        makeValidDraft({ pkg, release: 'v22.8.0', lang: 'en', extraBody }),
      );
      writeDraft(
        dir,
        pkg,
        'v22.8.0',
        'es',
        makeValidDraft({ pkg, release: 'v22.8.0', lang: 'es', extraBody }),
      );
    }

    fs.mkdirSync(path.join(libsDir, 'core'), { recursive: true });
    fs.writeFileSync(
      path.join(libsDir, 'core', 'package.json'),
      JSON.stringify({
        name: '@angular-helpers/core',
        exports: {
          '.': './src/public-api.ts',
          './forms': './forms/src/index.ts',
          './utils': './utils/src/index.ts',
        },
      }),
      'utf8',
    );
    fs.mkdirSync(path.join(libsDir, 'browser-web-apis'), { recursive: true });
    fs.writeFileSync(
      path.join(libsDir, 'browser-web-apis', 'package.json'),
      JSON.stringify({
        name: '@angular-helpers/browser-web-apis',
        exports: {
          '.': './src/public-api.ts',
          './experimental': './experimental/src/index.ts',
        },
      }),
      'utf8',
    );

    const result = validateContentBank({
      rootDir: dir,
      libsDir,
      requireAllPackages: true,
      checkTypeScript: false,
      excludedSecondaryEntryPoints: [],
    });

    assert.equal(result.valid, true, `Unexpected errors: ${result.errors.join('; ')}`);
    assert.ok(result.coveredSecondaryEntryPoints.includes('core/forms'));
  });

  it('passes requireLatestMinor when bilingual drafts match package major.minor versions', () => {
    const dir = createTempDir();
    const libsDir = createTempDir();

    writeDraft(
      dir,
      'core',
      'v22.10.0',
      'en',
      makeValidDraft({ pkg: 'core', release: 'v22.10.0', lang: 'en' }),
    );
    writeDraft(
      dir,
      'core',
      'v22.10.0',
      'es',
      makeValidDraft({ pkg: 'core', release: 'v22.10.0', lang: 'es' }),
    );

    fs.mkdirSync(path.join(libsDir, 'core'), { recursive: true });
    fs.writeFileSync(
      path.join(libsDir, 'core', 'package.json'),
      JSON.stringify({
        name: '@angular-helpers/core',
        version: '22.10.0',
        exports: { '.': './src/public-api.ts' },
      }),
      'utf8',
    );

    const result = validateContentBank({
      rootDir: dir,
      libsDir,
      targetPackage: 'core',
      requireLatestMinor: true,
      checkTypeScript: false,
    });

    assert.equal(result.valid, true, `Unexpected errors: ${result.errors.join('; ')}`);
    assert.deepEqual(result.warnings, []);
    assert.equal(result.latestDraftVersions.core, '22.10.0');
  });

  it('fails requireLatestMinor when a package minor version advances beyond its newest draft', () => {
    const dir = createTempDir();
    const libsDir = createTempDir();

    writeDraft(
      dir,
      'storage',
      'v22.8.0',
      'en',
      makeValidDraft({ pkg: 'storage', release: 'v22.8.0', lang: 'en' }),
    );
    writeDraft(
      dir,
      'storage',
      'v22.8.0',
      'es',
      makeValidDraft({ pkg: 'storage', release: 'v22.8.0', lang: 'es' }),
    );

    fs.mkdirSync(path.join(libsDir, 'storage'), { recursive: true });
    fs.writeFileSync(
      path.join(libsDir, 'storage', 'package.json'),
      JSON.stringify({
        name: '@angular-helpers/storage',
        version: '22.9.0',
        exports: { '.': './src/public-api.ts' },
      }),
      'utf8',
    );

    const result = validateContentBank({
      rootDir: dir,
      libsDir,
      targetPackage: 'storage',
      requireLatestMinor: true,
      checkTypeScript: false,
    });

    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some(
        (e) =>
          e.includes('Published package "storage"') &&
          e.includes('22.9.0') &&
          e.includes('22.8.0') &&
          e.includes('major.minor lags behind'),
      ),
      `Expected stale minor error, got: ${result.errors.join('; ')}`,
    );
    assert.deepEqual(result.warnings, []);
  });

  it('fails requireLatestMinor when a package major version advances beyond its newest draft', () => {
    const dir = createTempDir();
    const libsDir = createTempDir();

    writeDraft(
      dir,
      'core',
      'v22.10.0',
      'en',
      makeValidDraft({ pkg: 'core', release: 'v22.10.0', lang: 'en' }),
    );
    writeDraft(
      dir,
      'core',
      'v22.10.0',
      'es',
      makeValidDraft({ pkg: 'core', release: 'v22.10.0', lang: 'es' }),
    );

    fs.mkdirSync(path.join(libsDir, 'core'), { recursive: true });
    fs.writeFileSync(
      path.join(libsDir, 'core', 'package.json'),
      JSON.stringify({
        name: '@angular-helpers/core',
        version: '23.0.0',
        exports: { '.': './src/public-api.ts' },
      }),
      'utf8',
    );

    const result = validateContentBank({
      rootDir: dir,
      libsDir,
      targetPackage: 'core',
      requireLatestMinor: true,
      checkTypeScript: false,
    });

    assert.equal(result.valid, false);
    assert.ok(
      result.errors.some(
        (e) =>
          e.includes('Published package "core"') &&
          e.includes('23.0.0') &&
          e.includes('22.10.0') &&
          e.includes('major.minor lags behind'),
      ),
      `Expected stale major error, got: ${result.errors.join('; ')}`,
    );
  });

  it('passes requireLatestMinor with a non-blocking warning on patch-only version bumps', () => {
    const dir = createTempDir();
    const libsDir = createTempDir();

    writeDraft(
      dir,
      'schematics',
      'v1.0.0',
      'en',
      makeValidDraft({ pkg: 'schematics', release: 'v1.0.0', lang: 'en' }),
    );
    writeDraft(
      dir,
      'schematics',
      'v1.0.0',
      'es',
      makeValidDraft({ pkg: 'schematics', release: 'v1.0.0', lang: 'es' }),
    );

    fs.mkdirSync(path.join(libsDir, 'schematics'), { recursive: true });
    fs.writeFileSync(
      path.join(libsDir, 'schematics', 'package.json'),
      JSON.stringify({
        name: '@angular-helpers/schematics',
        version: '1.0.2',
      }),
      'utf8',
    );

    const result = validateContentBank({
      rootDir: dir,
      libsDir,
      targetPackage: 'schematics',
      requireLatestMinor: true,
      checkTypeScript: false,
    });

    assert.equal(result.valid, true, `Unexpected errors: ${result.errors.join('; ')}`);
    assert.equal(result.warnings.length, 1);
    assert.ok(
      result.warnings[0].includes('schematics') &&
        result.warnings[0].includes('1.0.2') &&
        result.warnings[0].includes('1.0.0') &&
        result.warnings[0].includes('patch-only bump'),
      `Expected patch-only warning, got: ${result.warnings.join('; ')}`,
    );
  });

  it('validateNpmRegistryParity enforces requireLatestMinor against npm latest with patch warnings', async () => {
    const dir = createTempDir();

    writeDraft(
      dir,
      'core',
      'v22.9.0',
      'en',
      makeValidDraft({ pkg: 'core', release: 'v22.9.0', lang: 'en', status: 'ready' }),
    );
    writeDraft(
      dir,
      'core',
      'v22.9.0',
      'es',
      makeValidDraft({ pkg: 'core', release: 'v22.9.0', lang: 'es', status: 'ready' }),
    );
    writeDraft(
      dir,
      'schematics',
      'v1.0.0',
      'en',
      makeValidDraft({ pkg: 'schematics', release: 'v1.0.0', lang: 'en', status: 'ready' }),
    );
    writeDraft(
      dir,
      'schematics',
      'v1.0.0',
      'es',
      makeValidDraft({ pkg: 'schematics', release: 'v1.0.0', lang: 'es', status: 'ready' }),
    );

    const mockFetch = async (url) => {
      if (url.endsWith('/@angular-helpers/core/22.9.0')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            name: '@angular-helpers/core',
            version: '22.9.0',
            exports: { '.': {} },
          }),
        };
      }
      if (url.endsWith('/@angular-helpers/core/latest')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            name: '@angular-helpers/core',
            version: '22.10.0',
            exports: { '.': {} },
          }),
        };
      }
      if (url.endsWith('/@angular-helpers/schematics/1.0.0')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            name: '@angular-helpers/schematics',
            version: '1.0.0',
          }),
        };
      }
      if (url.endsWith('/@angular-helpers/schematics/latest')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            name: '@angular-helpers/schematics',
            version: '1.0.2',
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const staleCore = await validateNpmRegistryParity({
      rootDir: dir,
      targetPackage: 'core',
      requireLatestMinor: true,
      fetchImpl: mockFetch,
    });
    assert.equal(staleCore.valid, false);
    assert.ok(
      staleCore.errors.some(
        (e) =>
          e.includes('core') &&
          e.includes('npm dist-tags.latest') &&
          e.includes('22.10.0') &&
          e.includes('22.9.0'),
      ),
      `Expected npm stale minor error, got: ${staleCore.errors.join('; ')}`,
    );

    const patchSchematics = await validateNpmRegistryParity({
      rootDir: dir,
      targetPackage: 'schematics',
      requireLatestMinor: true,
      fetchImpl: mockFetch,
    });
    assert.equal(
      patchSchematics.valid,
      true,
      `Unexpected errors: ${patchSchematics.errors.join('; ')}`,
    );
    assert.equal(patchSchematics.warnings.length, 1);
    assert.ok(
      patchSchematics.warnings[0].includes('schematics') &&
        patchSchematics.warnings[0].includes('1.0.2') &&
        patchSchematics.warnings[0].includes('patch-only bump'),
      `Expected npm patch-only warning, got: ${patchSchematics.warnings.join('; ')}`,
    );
  });
});
