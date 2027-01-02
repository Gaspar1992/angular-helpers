import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ROOT_BARREL_IMPORT_PATH_ALLOWLIST,
  checkBilingualBlogCoverage,
  checkBlogFrontmatterParity,
  checkDomainImportPathUsage,
  checkLibraryExportCoverage,
  checkTypeMemberCoverage,
} from './lib/docs-consistency-coverage.ts';
import {
  DOCS_ALLOWLIST_FILENAME,
  discoverWorkspacePackageNames,
  loadDocsExportAllowlists,
  parsePackageDocsAllowlist,
} from './lib/docs-export-allowlists.ts';

describe('checkLibraryExportCoverage', () => {
  it('fails with a clear deduplicated error when a discovered library is missing from DOCS_BY_LIBRARY', () => {
    const result = checkLibraryExportCoverage({
      entryPoints: [
        { pkg: 'core', entryPoint: 'core', file: '/repo/libs/core/src/index.ts' },
        { pkg: 'ai', entryPoint: 'ai', file: '/repo/libs/ai/src/index.ts' },
        { pkg: 'ai', entryPoint: 'ai/webmcp', file: '/repo/libs/ai/webmcp/src/index.ts' },
      ],
      docsByLibrary: {
        core: {
          file: 'apps/web/src/app/docs/data/core.data.ts',
          corpus: 'injectSignalState',
        },
      },
      getEntryPointExports: (ep) => {
        if (ep.entryPoint === 'core') {
          return ['injectSignalState'];
        }
        return ['injectLanguageModel'];
      },
    });

    assert.equal(result.verifiedEntryPoints, 1);
    assert.equal(result.checkedRuntimeExports, 1);
    assert.equal(result.skippedAllowlistedEntryPoints, 0);
    assert.deepEqual(result.skippedAllowlistedLibraries, []);
    assert.deepEqual(result.unregisteredLibraries, ['ai']);
    assert.equal(result.issues.length, 1);
    assert.match(result.issues[0].message, /"ai"/);
    assert.match(result.issues[0].message, /DOCS_BY_LIBRARY/);
    assert.equal(result.issues[0].file, 'scripts/verify-docs-consistency.ts');
  });

  it('skips libraries explicitly allowlisted in UNDOCUMENTED_LIBRARIES without inflating verifiedEntryPoints', () => {
    const result = checkLibraryExportCoverage({
      entryPoints: [
        { pkg: 'core', entryPoint: 'core', file: '/repo/libs/core/src/index.ts' },
        { pkg: 'internal', entryPoint: 'internal', file: '/repo/libs/internal/src/index.ts' },
        {
          pkg: 'internal',
          entryPoint: 'internal/sub',
          file: '/repo/libs/internal/sub/src/index.ts',
        },
      ],
      docsByLibrary: {
        core: {
          file: 'apps/web/src/app/docs/data/core.data.ts',
          corpus: 'injectSignalState',
        },
      },
      undocumentedLibraries: new Set(['internal']),
      getEntryPointExports: (ep) => {
        if (ep.entryPoint === 'core') {
          return ['injectSignalState'];
        }
        throw new Error(`Should not inspect allowlisted entry point: ${ep.entryPoint}`);
      },
    });

    assert.equal(result.issues.length, 0);
    assert.equal(result.verifiedEntryPoints, 1);
    assert.equal(result.checkedRuntimeExports, 1);
    assert.equal(result.skippedAllowlistedEntryPoints, 2);
    assert.deepEqual(result.skippedAllowlistedLibraries, ['internal']);
    assert.deepEqual(result.unregisteredLibraries, []);
  });

  it('reports missing documented exports, respects symbol exclusions, and excludes unreadable entry points from verifiedEntryPoints', () => {
    const result = checkLibraryExportCoverage({
      entryPoints: [
        { pkg: 'ai', entryPoint: 'ai', file: '/repo/libs/ai/src/index.ts' },
        { pkg: 'ai', entryPoint: 'ai/webmcp', file: '/repo/libs/ai/webmcp/src/index.ts' },
        { pkg: 'ai', entryPoint: 'ai/broken', file: '/repo/libs/ai/broken/src/index.ts' },
      ],
      docsByLibrary: {
        ai: {
          file: 'apps/web/src/app/docs/data/ai.data.ts',
          corpus: 'injectLanguageModel\nexposeSignalAsTool',
        },
      },
      getEntryPointExports: (ep) => {
        if (ep.entryPoint === 'ai') {
          return ['injectLanguageModel', 'INTERNAL_TOKEN', 'undocumentedHelper'];
        }
        if (ep.entryPoint === 'ai/webmcp') {
          return ['exposeSignalAsTool'];
        }
        return null;
      },
      isExcludedSymbol: (_entryPoint, symbolName) => symbolName === 'INTERNAL_TOKEN',
    });

    assert.equal(result.verifiedEntryPoints, 2);
    assert.equal(result.checkedRuntimeExports, 3);
    assert.equal(result.skippedAllowlistedEntryPoints, 0);
    assert.deepEqual(result.unregisteredLibraries, []);
    assert.equal(result.issues.length, 2);
    assert.match(
      result.issues[0].message,
      /Public runtime export "undocumentedHelper" from "@angular-helpers\/ai" is not documented/,
    );
    assert.equal(result.issues[0].file, 'apps/web/src/app/docs/data/ai.data.ts');
    assert.match(result.issues[1].message, /Could not load entry point source file/);
    assert.equal(result.issues[1].file, '/repo/libs/ai/broken/src/index.ts');
  });
});

describe('checkBilingualBlogCoverage', () => {
  const resolveByPackageOrFirstTag = (post) => post.package ?? post.tags[0] ?? null;

  it('passes when every stable package has EN and ES stable posts and reciprocal alternateSlug pairs', () => {
    const result = checkBilingualBlogCoverage({
      stablePackages: ['core', 'security'],
      resolvePackage: resolveByPackageOrFirstTag,
      posts: [
        {
          slug: 'core-guide',
          alternateSlug: 'core-guide-es',
          tags: ['core'],
          package: 'core',
        },
        {
          slug: 'core-guide-es',
          lang: 'es',
          alternateSlug: 'core-guide',
          tags: ['core'],
          package: 'core',
        },
        {
          slug: 'security-guide',
          alternateSlug: 'security-guide-es',
          tags: ['security'],
          package: 'security',
        },
        {
          slug: 'security-guide-es',
          lang: 'es',
          alternateSlug: 'security-guide',
          tags: ['security'],
          package: 'security',
        },
        {
          slug: 'ai-experimental',
          channel: 'experimental',
          alternateSlug: 'ai-experimental-es',
          tags: ['ai'],
          package: 'ai',
        },
        {
          slug: 'ai-experimental-es',
          lang: 'es',
          channel: 'experimental',
          alternateSlug: 'ai-experimental',
          tags: ['ai'],
          package: 'ai',
        },
      ],
    });

    assert.equal(result.issues.length, 0);
    assert.equal(result.checkedStablePackages, 2);
    assert.equal(result.checkedAlternateLinks, 6);
    assert.deepEqual(result.coveredPackagesByLang, {
      en: ['core', 'security'],
      es: ['core', 'security'],
    });
  });

  it('fails when a stable package lacks a Spanish post or only has a non-stable Spanish post', () => {
    const result = checkBilingualBlogCoverage({
      stablePackages: ['core', 'storage'],
      resolvePackage: resolveByPackageOrFirstTag,
      posts: [
        {
          slug: 'core-guide',
          tags: ['core'],
          package: 'core',
        },
        {
          slug: 'core-guide-es',
          lang: 'es',
          tags: ['core'],
          package: 'core',
        },
        {
          slug: 'storage-guide',
          tags: ['storage'],
          package: 'storage',
        },
        {
          slug: 'storage-next-es',
          lang: 'es',
          channel: 'next',
          tags: ['storage'],
          package: 'storage',
        },
      ],
    });

    assert.equal(result.issues.length, 1);
    assert.match(result.issues[0].message, /@angular-helpers\/storage/);
    assert.match(result.issues[0].message, /Spanish/);
    assert.equal(result.issues[0].file, 'apps/web/src/app/blog/config/posts.data.ts');
  });

  it('fails when alternateSlug is missing, self-referential, same-language, or non-reciprocal', () => {
    const result = checkBilingualBlogCoverage({
      stablePackages: ['core'],
      resolvePackage: resolveByPackageOrFirstTag,
      posts: [
        {
          slug: 'core-en',
          alternateSlug: 'does-not-exist',
          tags: ['core'],
          package: 'core',
        },
        {
          slug: 'core-es',
          lang: 'es',
          alternateSlug: 'core-es',
          tags: ['core'],
          package: 'core',
        },
        {
          slug: 'same-lang-a',
          alternateSlug: 'same-lang-b',
          tags: ['core'],
          package: 'core',
        },
        {
          slug: 'same-lang-b',
          tags: ['core'],
          package: 'core',
        },
      ],
    });

    assert.equal(result.issues.length, 4);
    assert.match(result.issues[0].message, /does not exist/);
    assert.match(result.issues[1].message, /cannot reference itself/);
    assert.match(result.issues[2].message, /same language/);
    assert.match(result.issues[3].message, /does not reciprocate/);
  });
});

describe('checkBlogFrontmatterParity', () => {
  it('passes when frontmatter title, channel, and lang match BLOG_POSTS metadata', () => {
    const issues = checkBlogFrontmatterParity({
      fileName: 'worker-http-cancellation.md',
      relPath: 'apps/web/public/content/blog/worker-http-cancellation.md',
      frontmatter: {
        title: 'worker-http v21.1: per-request cancellation with AbortSignal and typed timeouts',
        channel: 'stable',
        lang: undefined,
      },
      postMeta: {
        title: 'worker-http v21.1: per-request cancellation with AbortSignal and typed timeouts',
      },
    });

    assert.deepEqual(issues, []);
  });

  it('fails when frontmatter title is missing or differs from BLOG_POSTS title', () => {
    const missingIssues = checkBlogFrontmatterParity({
      fileName: 'missing-title.md',
      relPath: 'apps/web/public/content/blog/missing-title.md',
      frontmatter: {
        title: undefined,
        channel: 'stable',
        lang: 'en',
      },
      postMeta: {
        title: 'Expected Title',
      },
    });

    assert.equal(missingIssues.length, 1);
    assert.match(missingIssues[0].message, /missing a frontmatter title/);
    assert.equal(missingIssues[0].file, 'apps/web/public/content/blog/missing-title.md');

    const mismatchIssues = checkBlogFrontmatterParity({
      fileName: 'drifted-title.md',
      relPath: 'apps/web/public/content/blog/drifted-title.md',
      frontmatter: {
        title: 'Frontmatter Title',
        channel: 'experimental',
        lang: 'es',
      },
      postMeta: {
        title: 'Posts Data Title',
        channel: 'stable',
        lang: 'en',
      },
    });

    assert.equal(mismatchIssues.length, 3);
    assert.match(mismatchIssues[0].message, /frontmatter title "Frontmatter Title"/);
    assert.match(mismatchIssues[0].message, /BLOG_POSTS title "Posts Data Title"/);
    assert.match(mismatchIssues[1].message, /frontmatter channel "experimental"/);
    assert.match(mismatchIssues[2].message, /frontmatter lang "es"/);
  });
});

describe('checkTypeMemberCoverage', () => {
  const docsByLibrary = {
    storage: {
      file: 'apps/web/src/app/docs/data/storage.data.ts',
      corpus:
        'read\nwrite\ndelete\nreadMany\nwriteMany\ndeleteMany\nclear\nkeys\nvalues\nentries\nonChange',
    },
    yjs: {
      file: 'apps/web/src/app/docs/data/yjs.data.ts',
      corpus:
        'canUndo\ncanRedo\nisPaused\nundoManagerSignal\nundoManager\nundo\nredo\nclear\nstopCapturing\npause\nresume',
    },
    security: {
      file: 'apps/web/src/app/docs/data/security.data.ts',
      corpus:
        'timeoutMs\nwarningThresholdMs?\nautoClearStorage?\nautoClearClipboard?\nevents?\ncrossTab?',
    },
  };

  it('passes when all public members on StorageTransport, YjsUndoRef, and SessionIdleConfig are documented', () => {
    const result = checkTypeMemberCoverage({
      trackedTypes: [
        { pkg: 'storage', typeName: 'StorageTransport', docId: 'storage-transport' },
        { pkg: 'yjs', typeName: 'YjsUndoRef', docId: 'inject-yjs-undo-manager' },
        { pkg: 'security', typeName: 'SessionIdleConfig', docId: 'session-idle' },
      ],
      docsByLibrary,
      getTypeMembers: (spec) => {
        if (spec.typeName === 'StorageTransport') {
          return [
            'read',
            'write',
            'delete',
            'readMany',
            'writeMany',
            'deleteMany',
            'clear',
            'keys',
            'values',
            'entries',
            'onChange',
          ];
        }
        if (spec.typeName === 'YjsUndoRef') {
          return [
            'canUndo',
            'canRedo',
            'isPaused',
            'undoManagerSignal',
            'undoManager',
            'undo',
            'redo',
            'clear',
            'stopCapturing',
            'pause',
            'resume',
          ];
        }
        return [
          'timeoutMs',
          'warningThresholdMs',
          'autoClearStorage',
          'autoClearClipboard',
          'events',
          'crossTab',
        ];
      },
    });

    assert.equal(result.issues.length, 0);
    assert.equal(result.checkedTypes, 3);
    assert.equal(result.checkedMembers, 28);
  });

  it('fails when omitting a tracked member on StorageTransport, YjsUndoRef, or SessionIdleConfig', () => {
    const result = checkTypeMemberCoverage({
      trackedTypes: [
        { pkg: 'storage', typeName: 'StorageTransport', docId: 'storage-transport' },
        { pkg: 'yjs', typeName: 'YjsUndoRef', docId: 'inject-yjs-undo-manager' },
        { pkg: 'security', typeName: 'SessionIdleConfig', docId: 'session-idle' },
      ],
      docsByLibrary,
      getTypeMembers: (spec) => {
        if (spec.typeName === 'StorageTransport') {
          return ['read', 'write', 'delete', 'readMany', 'writeMany'];
        }
        if (spec.typeName === 'YjsUndoRef') {
          return ['canUndo', 'isPaused', 'pause', 'resume'];
        }
        return ['timeoutMs', 'crossTab'];
      },
      getDocCorpus: (spec) => {
        if (spec.typeName === 'StorageTransport') {
          return 'read\nwrite\ndelete\nreadMany';
        }
        if (spec.typeName === 'YjsUndoRef') {
          return 'canUndo\npause\nresume';
        }
        return 'timeoutMs';
      },
    });

    assert.equal(result.checkedTypes, 3);
    assert.equal(result.issues.length, 3);
    assert.match(result.issues[0].message, /StorageTransport\.writeMany/);
    assert.equal(result.issues[0].file, 'apps/web/src/app/docs/data/storage.data.ts');
    assert.match(result.issues[1].message, /YjsUndoRef\.isPaused/);
    assert.equal(result.issues[1].file, 'apps/web/src/app/docs/data/yjs.data.ts');
    assert.match(result.issues[2].message, /SessionIdleConfig\.crossTab/);
    assert.equal(result.issues[2].file, 'apps/web/src/app/docs/data/security.data.ts');
  });

  it('respects excludedMembers and reports unresolved types or missing doc entries', () => {
    const result = checkTypeMemberCoverage({
      trackedTypes: [
        {
          pkg: 'storage',
          typeName: 'StorageTransport',
          excludedMembers: new Set(['internalOnly']),
        },
        { pkg: 'yjs', typeName: 'MissingType' },
        { pkg: 'security', typeName: 'SessionIdleConfig', docId: 'missing-doc' },
      ],
      docsByLibrary,
      getTypeMembers: (spec) => {
        if (spec.typeName === 'StorageTransport') {
          return ['read', 'internalOnly'];
        }
        if (spec.typeName === 'MissingType') {
          return null;
        }
        return ['timeoutMs'];
      },
      getDocCorpus: (spec) =>
        spec.docId === 'missing-doc' ? null : docsByLibrary[spec.pkg].corpus,
    });

    assert.equal(result.checkedTypes, 1);
    assert.equal(result.checkedMembers, 1);
    assert.equal(result.issues.length, 2);
    assert.match(result.issues[0].message, /Could not resolve tracked type "MissingType"/);
    assert.match(result.issues[1].message, /Could not find documentation entry "missing-doc"/);
  });
});

function createTempLibsWorkspace(callback) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-allowlists-'));
  const libsDir = path.join(tmpRoot, 'libs');
  fs.mkdirSync(libsDir, { recursive: true });
  try {
    return callback(libsDir, tmpRoot);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

function writeJsonFile(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf-8');
}

describe('loadDocsExportAllowlists', () => {
  it('discovers per-package shards via findNgPackages, treats missing files as empty, and preserves per-entry-point granularity', () => {
    createTempLibsWorkspace((libsDir) => {
      writeJsonFile(path.join(libsDir, 'alpha', 'ng-package.json'), {
        lib: { entryFile: 'src/index.ts' },
      });
      writeJsonFile(path.join(libsDir, 'alpha', 'sub', 'ng-package.json'), {
        lib: { entryFile: 'src/index.ts' },
      });
      writeJsonFile(path.join(libsDir, 'alpha', DOCS_ALLOWLIST_FILENAME), {
        'alpha/sub': ['SubOnlyHelper'],
      });

      // Package with ng-package.json and no docs-allowlist.json (treated as empty)
      writeJsonFile(path.join(libsDir, 'beta', 'ng-package.json'), {
        lib: { entryFile: 'src/index.ts' },
      });

      assert.deepEqual(discoverWorkspacePackageNames(libsDir), ['alpha', 'beta']);

      const loaded = loadDocsExportAllowlists({ libsDir });
      assert.deepEqual(loaded.issues, []);
      assert.deepEqual(loaded.loadedFiles, ['libs/alpha/docs-allowlist.json']);
      assert.equal(loaded.allowlists['alpha/sub']?.has('SubOnlyHelper'), true);
      assert.equal(loaded.allowlists.alpha?.has('SubOnlyHelper') ?? false, false);
      assert.equal(loaded.allowlists.beta, undefined);

      // Verify per-entry-point granularity with checkLibraryExportCoverage:
      // SubOnlyHelper is allowlisted on alpha/sub but still enforced on primary alpha entry point
      const coverage = checkLibraryExportCoverage({
        entryPoints: [
          { pkg: 'alpha', entryPoint: 'alpha', file: '/repo/libs/alpha/src/index.ts' },
          { pkg: 'alpha', entryPoint: 'alpha/sub', file: '/repo/libs/alpha/sub/src/index.ts' },
          { pkg: 'beta', entryPoint: 'beta', file: '/repo/libs/beta/src/index.ts' },
        ],
        docsByLibrary: {
          alpha: { file: 'apps/web/src/app/docs/data/alpha.data.ts', corpus: 'PrimaryApi' },
          beta: { file: 'apps/web/src/app/docs/data/beta.data.ts', corpus: 'BetaApi' },
        },
        getEntryPointExports: (ep) => {
          if (ep.entryPoint === 'alpha') return ['PrimaryApi', 'SubOnlyHelper'];
          if (ep.entryPoint === 'alpha/sub') return ['SubOnlyHelper'];
          return ['BetaApi'];
        },
        isExcludedSymbol: (entryPoint, symbolName) =>
          loaded.allowlists[entryPoint]?.has(symbolName) ?? false,
      });

      assert.equal(coverage.issues.length, 1);
      assert.match(
        coverage.issues[0].message,
        /Public runtime export "SubOnlyHelper" from "@angular-helpers\/alpha" is not documented/,
      );
    });
  });

  it('rejects entry points belonging to another package or prefix collisions with a file-scoped error', () => {
    createTempLibsWorkspace((libsDir) => {
      writeJsonFile(path.join(libsDir, 'core', 'ng-package.json'), {
        lib: { entryFile: 'src/index.ts' },
      });
      writeJsonFile(path.join(libsDir, 'core', DOCS_ALLOWLIST_FILENAME), {
        core: ['validHelper'],
        'ai/adk': ['misplacedSymbol'],
        'core-extra': ['prefixCollision'],
        'core/': ['trailingSlash'],
      });

      const loaded = loadDocsExportAllowlists({ libsDir });
      assert.equal(loaded.issues.length, 3);
      for (const issue of loaded.issues) {
        assert.equal(issue.file, 'libs/core/docs-allowlist.json');
        assert.match(issue.message, /libs\/core\/docs-allowlist\.json/);
        assert.match(issue.message, /does not belong to package "core"/);
      }
      assert.equal(loaded.allowlists.core?.has('validHelper'), true);
      assert.equal(loaded.allowlists['ai/adk'], undefined);
    });
  });

  it('rejects duplicate symbols within an entry point array', () => {
    const result = parsePackageDocsAllowlist(
      'worker-http',
      JSON.stringify({
        'worker-http/backend': ['WorkerHttpBackend', 'matchWorkerRoute', 'WorkerHttpBackend'],
      }),
      'libs/worker-http/docs-allowlist.json',
    );

    assert.equal(result.issues.length, 1);
    assert.equal(result.issues[0].file, 'libs/worker-http/docs-allowlist.json');
    assert.match(result.issues[0].message, /Duplicate allowlisted symbol "WorkerHttpBackend"/);
    assert.match(result.issues[0].message, /worker-http\/backend/);
  });

  it('reports clear errors for invalid JSON syntax, non-object roots, non-array values, and invalid symbol entries', () => {
    const invalidJson = parsePackageDocsAllowlist(
      'core',
      '{ invalid json',
      'libs/core/docs-allowlist.json',
    );
    assert.equal(invalidJson.issues.length, 1);
    assert.equal(invalidJson.issues[0].file, 'libs/core/docs-allowlist.json');
    assert.match(invalidJson.issues[0].message, /Invalid JSON/);

    const arrayRoot = parsePackageDocsAllowlist(
      'core',
      JSON.stringify(['notAnObject']),
      'libs/core/docs-allowlist.json',
    );
    assert.equal(arrayRoot.issues.length, 1);
    assert.match(arrayRoot.issues[0].message, /top-level JSON object/);

    const invalidEntries = parsePackageDocsAllowlist(
      'core',
      JSON.stringify({
        core: 'not-an-array',
        'core/utils': ['validSymbol', '', '  padded  ', 42],
      }),
      'libs/core/docs-allowlist.json',
    );
    assert.equal(invalidEntries.issues.length, 4);
    assert.match(invalidEntries.issues[0].message, /must map to an array/);
    assert.match(invalidEntries.issues[1].message, /invalid symbol entry/);
    assert.match(invalidEntries.issues[2].message, /invalid symbol entry/);
    assert.match(invalidEntries.issues[3].message, /invalid symbol entry/);
  });

  it('loads all workspace allowlist shards under libs/ cleanly with zero validation issues', () => {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const loaded = loadDocsExportAllowlists({ libsDir: path.join(repoRoot, 'libs') });

    assert.deepEqual(loaded.issues, []);
    assert.equal(loaded.loadedFiles.length, 9);
    assert.equal(Object.keys(loaded.allowlists).length, 44);
    const totalEntries = Object.values(loaded.allowlists).reduce((sum, set) => sum + set.size, 0);
    assert.ok(
      totalEntries > 0,
      'expected workspace allowlist shards to contain allowlisted symbols',
    );
  });
});

describe('checkDomainImportPathUsage', () => {
  it('passes when domain symbols use secondary entry points and allowlisted root composition APIs stay on the root barrel', () => {
    const result = checkDomainImportPathUsage({
      packages: [
        {
          packageId: 'browser-web-apis',
          npmPackage: '@angular-helpers/browser-web-apis',
          dataFile: 'apps/web/src/app/docs/data/browser-web-apis.data.ts',
          symbolToDomainEntryPoint: new Map([
            ['CopyButtonDirective', '@angular-helpers/browser-web-apis/clipboard'],
            ['ClipboardService', '@angular-helpers/browser-web-apis/clipboard'],
            ['injectClipboard', '@angular-helpers/browser-web-apis/clipboard'],
          ]),
          docs: [
            {
              id: 'clipboard',
              name: 'ClipboardService',
              importPath: '@angular-helpers/browser-web-apis/clipboard',
              fnVersion: {
                name: 'injectClipboard',
                importPath: '@angular-helpers/browser-web-apis/clipboard',
              },
            },
            {
              id: 'provide-browser-web-apis',
              name: 'provideBrowserWebApis',
              importPath: '@angular-helpers/browser-web-apis',
            },
          ],
        },
        {
          packageId: 'security',
          npmPackage: '@angular-helpers/security',
          dataFile: 'apps/web/src/app/docs/data/security.data.ts',
          symbolToDomainEntryPoint: new Map([
            ['RegexSecurityService', '@angular-helpers/security/regex'],
          ]),
          docs: [
            {
              id: 'regex-security',
              name: 'RegexSecurityService',
              importPath: '@angular-helpers/security/regex',
            },
            {
              id: 'provide-security',
              name: 'provideSecurity',
              importPath: '@angular-helpers/security',
            },
          ],
        },
      ],
      rootBarrelAllowlist: ROOT_BARREL_IMPORT_PATH_ALLOWLIST,
    });

    assert.equal(result.issues.length, 0);
    assert.equal(result.checkedEntries, 5);
  });

  it('fails with exact symbol and expected domain entry point when a domain symbol or fnVersion uses the root barrel', () => {
    const result = checkDomainImportPathUsage({
      packages: [
        {
          packageId: 'browser-web-apis',
          npmPackage: '@angular-helpers/browser-web-apis',
          dataFile: 'apps/web/src/app/docs/data/browser-web-apis.data.ts',
          symbolToDomainEntryPoint: new Map([
            ['CopyButtonDirective', '@angular-helpers/browser-web-apis/clipboard'],
            ['ClipboardService', '@angular-helpers/browser-web-apis/clipboard'],
            ['injectClipboard', '@angular-helpers/browser-web-apis/clipboard'],
          ]),
          docs: [
            {
              id: 'copy-button-directive',
              name: 'CopyButtonDirective',
              importPath: '@angular-helpers/browser-web-apis',
            },
            {
              id: 'clipboard',
              name: 'ClipboardService',
              importPath: '@angular-helpers/browser-web-apis/clipboard',
              fnVersion: {
                name: 'injectClipboard',
                importPath: '@angular-helpers/browser-web-apis',
              },
            },
          ],
        },
        {
          packageId: 'security',
          npmPackage: '@angular-helpers/security',
          dataFile: 'apps/web/src/app/docs/data/security.data.ts',
          symbolToDomainEntryPoint: new Map([
            ['RegexSecurityService', '@angular-helpers/security/regex'],
          ]),
          docs: [
            {
              id: 'regex-security',
              name: 'RegexSecurityService',
              importPath: '@angular-helpers/security',
            },
          ],
        },
      ],
      rootBarrelAllowlist: ROOT_BARREL_IMPORT_PATH_ALLOWLIST,
    });

    assert.equal(result.issues.length, 3);
    assert.match(
      result.issues[0].message,
      /CopyButtonDirective.*@angular-helpers\/browser-web-apis\/clipboard/,
    );
    assert.match(
      result.issues[1].message,
      /injectClipboard.*@angular-helpers\/browser-web-apis\/clipboard/,
    );
    assert.match(
      result.issues[2].message,
      /RegexSecurityService.*@angular-helpers\/security\/regex/,
    );
  });
});
