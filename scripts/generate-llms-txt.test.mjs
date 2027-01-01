import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  discoverDocumentedLlmPackages,
  generateLlmsFullTxt,
  generateLlmsTxt,
} from './generate-llms-txt.mjs';
import { PUBLISHED_PACKAGES } from './lib/published-packages.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDirs = [];

function createTempWorkspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-llms-txt-test-'));
  tempDirs.push(dir);
  return dir;
}

function writeDocsNav(rootDir, overviewRoutes) {
  const navPath = path.join(rootDir, 'apps/web/src/app/docs/config/docs-nav.data.ts');
  fs.mkdirSync(path.dirname(navPath), { recursive: true });
  const entries = overviewRoutes
    .map((route) => `  { overviewRoute: '${route}', sections: [] },`)
    .join('\n');
  const content = `export const DOCS_NAV_LIBRARIES = [\n${entries}\n];\n`;
  fs.writeFileSync(navPath, content, 'utf8');
}

function writePackage(rootDir, id, pkgJson, { secondary = [], readme = '' } = {}) {
  const pkgDir = path.join(rootDir, 'libs', id);
  fs.mkdirSync(pkgDir, { recursive: true });
  fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify(pkgJson, null, 2), 'utf8');
  if (readme) {
    fs.writeFileSync(path.join(pkgDir, 'README.md'), readme, 'utf8');
  }
  for (const sub of secondary) {
    const subDir = path.join(pkgDir, sub);
    fs.mkdirSync(subDir, { recursive: true });
    fs.writeFileSync(
      path.join(subDir, 'ng-package.json'),
      JSON.stringify({ lib: { entryFile: 'src/index.ts' } }, null, 2),
      'utf8',
    );
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('generate-llms-txt', () => {
  it('discoverDocumentedLlmPackages resolves PACKAGE_METADATA titles/summaries, CANONICAL_CODE snippets, and preserves PUBLISHED_PACKAGES order', () => {
    const packages = discoverDocumentedLlmPackages(REPO_ROOT);

    assert.deepEqual(
      packages.map((pkg) => pkg.id),
      [...PUBLISHED_PACKAGES],
    );

    const byId = new Map(packages.map((pkg) => [pkg.id, pkg]));

    const core = byId.get('core');
    assert.ok(core);
    assert.equal(core.name, '@angular-helpers/core');
    assert.equal(core.title, 'Core');
    assert.match(core.summary, /Pausable\/createPausable/);
    assert.match(core.summary, /@angular-helpers\/core\/router/);
    assert.match(core.summary, /@angular-helpers\/core\/rxjs-interop/);
    assert.equal(core.docsUrl, 'https://gaspar1992.github.io/angular-helpers/docs/core');
    assert.equal(core.readmePath, 'libs/core/README.md');
    assert.match(core.canonicalCode, /export class SearchBoxComponent/);

    const storage = byId.get('storage');
    assert.ok(storage);
    assert.equal(storage.title, 'Storage');
    assert.match(storage.summary, /Cache API/);
    assert.match(storage.summary, /AES-GCM encryption/);
    assert.match(storage.summary, /\/entity-store/);
    assert.match(storage.canonicalCode, /export class UserPreferencesComponent/);

    const expectedWithSnippet = [
      'core',
      'browser-web-apis',
      'storage',
      'security',
      'worker-http',
      'openlayers',
      'testing',
      'yjs',
      'schematics',
    ];
    for (const id of expectedWithSnippet) {
      const pkg = byId.get(id);
      assert.ok(pkg, `Expected package ${id} to be discovered`);
      assert.ok(pkg.canonicalCode.length > 0, `Expected non-empty canonicalCode for ${id}`);
    }

    const ai = byId.get('ai');
    assert.ok(ai);
    assert.equal(ai.title, 'AI');
    assert.match(ai.summary, /Chrome Prompt API/);
    assert.equal(ai.canonicalCode, '');
  });

  it('generateLlmsTxt renders PACKAGE_METADATA titles and summaries in canonical PUBLISHED_PACKAGES order', () => {
    const packages = discoverDocumentedLlmPackages(REPO_ROOT);
    const llmsTxt = generateLlmsTxt(REPO_ROOT);

    let lastIndex = -1;
    for (const pkg of packages) {
      const line = `- [${pkg.title} (\`${pkg.name}\`)](${pkg.docsUrl}): ${pkg.summary}`;
      const idx = llmsTxt.indexOf(line);
      assert.notEqual(idx, -1, `Expected llms.txt to contain entry for ${pkg.id}`);
      assert.ok(idx > lastIndex, `Expected ${pkg.id} to appear after previous package in llms.txt`);
      lastIndex = idx;
    }
  });

  it('generateLlmsFullTxt attaches CANONICAL_CODE snippets, skips empty snippets cleanly, and preserves package ordering', () => {
    const packages = discoverDocumentedLlmPackages(REPO_ROOT);
    const llmsFullTxt = generateLlmsFullTxt(REPO_ROOT);

    let lastHeadingIndex = -1;
    for (const pkg of packages) {
      const heading = `## ${pkg.name} (\`${pkg.id}\` · v${pkg.version})`;
      const headingIdx = llmsFullTxt.indexOf(heading);
      assert.notEqual(headingIdx, -1, `Expected llms-full.txt to contain heading for ${pkg.id}`);
      assert.ok(
        headingIdx > lastHeadingIndex,
        `Expected ${pkg.id} to appear after previous package in llms-full.txt`,
      );
      lastHeadingIndex = headingIdx;

      const nextSeparatorIdx = llmsFullTxt.indexOf('\n---\n', headingIdx);
      const section = llmsFullTxt.slice(
        headingIdx,
        nextSeparatorIdx === -1 ? undefined : nextSeparatorIdx,
      );

      assert.ok(
        section.includes(`**Summary:** ${pkg.summary}`),
        `Expected ${pkg.id} section to include PACKAGE_METADATA summary`,
      );

      if (pkg.canonicalCode) {
        assert.ok(
          section.includes('### Canonical Usage Example (Angular 22)'),
          `Expected ${pkg.id} section to include canonical usage example heading`,
        );
        assert.ok(
          section.includes(pkg.canonicalCode),
          `Expected ${pkg.id} section to include its CANONICAL_CODE snippet`,
        );
      } else {
        assert.ok(
          !section.includes('### Canonical Usage Example (Angular 22)'),
          `Expected ${pkg.id} section without canonicalCode to omit example heading`,
        );
      }
    }
  });

  it('handles synthetic workspaces with subsets of published packages and secondary entry points', () => {
    const workspaceDir = createTempWorkspace();
    writeDocsNav(workspaceDir, ['/docs/ai', '/docs/core', '/docs/undocumented-private']);
    writePackage(
      workspaceDir,
      'ai',
      { name: '@angular-helpers/ai', version: '1.0.0', description: 'Fallback AI description' },
      { secondary: ['webmcp'] },
    );
    writePackage(
      workspaceDir,
      'core',
      { name: '@angular-helpers/core', version: '2.0.0', description: 'Fallback core description' },
      { secondary: ['state'] },
    );
    writePackage(workspaceDir, 'undocumented-private', {
      name: '@angular-helpers/undocumented-private',
      version: '1.0.0',
      private: true,
    });

    const packages = discoverDocumentedLlmPackages(workspaceDir);
    assert.deepEqual(
      packages.map((pkg) => pkg.id),
      ['core', 'ai'],
    );
    assert.equal(packages[0].title, 'Core');
    assert.ok(packages[0].canonicalCode.includes('SearchBoxComponent'));
    assert.deepEqual(
      packages[0].secondaryEntryPoints.map((ep) => ep.importPath),
      ['@angular-helpers/core/state'],
    );

    assert.equal(packages[1].title, 'AI');
    assert.equal(packages[1].canonicalCode, '');
    assert.deepEqual(
      packages[1].secondaryEntryPoints.map((ep) => ep.importPath),
      ['@angular-helpers/ai/webmcp'],
    );

    const fullTxt = generateLlmsFullTxt(workspaceDir);
    const aiSectionStart = fullTxt.indexOf('## @angular-helpers/ai (`ai` · v1.0.0)');
    assert.notEqual(aiSectionStart, -1);
    const aiSection = fullTxt.slice(aiSectionStart);
    assert.equal(aiSection.includes('### Canonical Usage Example (Angular 22)'), false);
  });

  it('includes Spanish hub (/es), bilingual RSS feeds, and JSON feeds in both llms.txt and llms-full.txt', () => {
    const llmsTxt = generateLlmsTxt(REPO_ROOT);
    const llmsFullTxt = generateLlmsFullTxt(REPO_ROOT);

    const expectedDiscoveryUrls = [
      'https://gaspar1992.github.io/angular-helpers/es',
      'https://gaspar1992.github.io/angular-helpers/rss.xml',
      'https://gaspar1992.github.io/angular-helpers/rss-es.xml',
      'https://gaspar1992.github.io/angular-helpers/feed.json',
      'https://gaspar1992.github.io/angular-helpers/feed-es.json',
    ];

    for (const url of expectedDiscoveryUrls) {
      assert.ok(llmsTxt.includes(url), `Expected llms.txt to include ${url}`);
      assert.ok(llmsFullTxt.includes(url), `Expected llms-full.txt to include ${url}`);
    }
  });
});
