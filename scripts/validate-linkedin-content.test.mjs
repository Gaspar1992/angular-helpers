import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { PUBLISHED_PACKAGES, validateContentBank } from './validate-linkedin-content.mjs';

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

function makeValidDraft({ pkg, release, lang, extraImport = '' }) {
  const codeBlock = [
    '```typescript',
    `import { something } from '@angular-helpers/${pkg}';`,
    extraImport,
    '```',
  ]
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
  it('passes on the repository docs/social/linkedin content bank covering all 8 packages', () => {
    const result = validateContentBank({
      rootDir: path.resolve('docs/social/linkedin'),
      requireAllPackages: true,
    });

    assert.equal(result.valid, true, `Unexpected validation errors:\n${result.errors.join('\n')}`);
    assert.ok(result.checkedPairs >= 8);
    assert.equal(result.coveredPackages.length, PUBLISHED_PACKAGES.length);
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
});
