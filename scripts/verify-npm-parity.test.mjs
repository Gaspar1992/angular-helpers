import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  DEFAULT_CACHE_DIR,
  TransientRegistryError,
  extractCodeBlockImports,
  extractDtsExports,
  extractSchematicCommands,
  fetchPublishedLatestPackages,
  fetchWithRetry,
  formatSkippedNetworkWarningAnnotation,
  inspectExtractedPackage,
  parseRetryAfterMs,
  resolveCacheDir,
  validateMarkdownAgainstPackages,
  verifyNpmParity,
} from './verify-npm-parity.mjs';
import { REQUIRED_README_DISCOVERY_URLS } from './package-metadata-checks.mjs';

const VALID_PACKUMENT_README = [
  '# @angular-helpers',
  '',
  ...REQUIRED_README_DISCOVERY_URLS.map((url, idx) => `- [Link ${idx}](${url})`),
].join('\n');

function makePublishedPackages() {
  return new Map([
    [
      '@angular-helpers/core',
      {
        name: '@angular-helpers/core',
        version: '22.10.0',
        readme: VALID_PACKUMENT_README,
        readmeFilename: 'README.md',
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
        readme: VALID_PACKUMENT_README,
        readmeFilename: 'README.md',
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

  it('uses exponential backoff on repeated transient failures and throws TransientRegistryError', async () => {
    const delays = [];
    let attempts = 0;

    await assert.rejects(
      () =>
        fetchWithRetry('https://registry.npmjs.org/@angular-helpers%2Fcore', {
          retries: 4,
          baseDelayMs: 500,
          maxRetryDelayMs: 10_000,
          sleep: async (ms) => {
            delays.push(ms);
          },
          fetchImpl: async () => {
            attempts++;
            return new Response('service unavailable', { status: 503 });
          },
        }),
      TransientRegistryError,
    );

    assert.equal(attempts, 5);
    assert.deepEqual(delays, [500, 1000, 2000, 4000]);
  });

  it('honors Retry-After delta-seconds and HTTP-date headers and caps delays at maxRetryDelayMs', async () => {
    const fixedNow = Date.parse('2026-06-01T00:00:00.000Z');
    const delays = [];
    const responses = [
      new Response('rate limited', { status: 429, headers: { 'retry-after': '3' } }),
      new Response('rate limited', {
        status: 429,
        headers: { 'retry-after': 'Mon, 01 Jun 2026 00:00:07 GMT' },
      }),
      new Response('rate limited', { status: 429, headers: { 'retry-after': '120' } }),
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    ];

    let idx = 0;
    const res = await fetchWithRetry('https://registry.npmjs.org/@angular-helpers%2Fcore', {
      retries: 4,
      baseDelayMs: 500,
      maxRetryDelayMs: 10_000,
      now: () => fixedNow,
      sleep: async (ms) => {
        delays.push(ms);
      },
      fetchImpl: async () => responses[idx++],
    });

    assert.equal(res.status, 200);
    assert.deepEqual(delays, [3000, 7000, 10_000]);
  });

  it('parses Retry-After headers across numeric, HTTP-date, past-date, and invalid inputs', () => {
    const now = Date.parse('2026-06-01T00:00:10.000Z');
    assert.equal(parseRetryAfterMs('0', now), 0);
    assert.equal(parseRetryAfterMs('5', now), 5000);
    assert.equal(parseRetryAfterMs('Mon, 01 Jun 2026 00:00:14 GMT', now), 4000);
    assert.equal(parseRetryAfterMs('Mon, 01 Jun 2026 00:00:05 GMT', now), 0);
    assert.equal(parseRetryAfterMs('not-a-date', now), null);
    assert.equal(parseRetryAfterMs('', now), null);
    assert.equal(parseRetryAfterMs(null, now), null);
  });

  it('resolves custom cache directory with CLI flag precedence over env var and default fallback', () => {
    const customCliDir = path.join(os.tmpdir(), 'custom-cli-cache');
    const customEnvDir = path.join(os.tmpdir(), 'custom-env-cache');

    assert.equal(
      resolveCacheDir({
        argv: ['--strict-network', `--cache-dir=${customCliDir}`],
        env: { NPM_PARITY_CACHE_DIR: customEnvDir },
      }),
      path.resolve(customCliDir),
    );
    assert.equal(
      resolveCacheDir({
        argv: ['--cache-dir', customCliDir],
        env: { NPM_PARITY_CACHE_DIR: customEnvDir },
      }),
      path.resolve(customCliDir),
    );
    assert.equal(
      resolveCacheDir({
        argv: ['--strict-network'],
        env: { NPM_PARITY_CACHE_DIR: customEnvDir },
      }),
      path.resolve(customEnvDir),
    );
    assert.equal(resolveCacheDir({ argv: [], env: {} }), DEFAULT_CACHE_DIR);
  });

  it('caches extracted tarballs in custom cacheDir and forwards cacheDir from verifyNpmParity', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'npm-parity-cache-test-'));
    try {
      const pkgStageDir = path.join(tmpDir, 'stage', 'package');
      fs.mkdirSync(path.join(pkgStageDir, 'types'), { recursive: true });
      fs.writeFileSync(
        path.join(pkgStageDir, 'package.json'),
        JSON.stringify({
          name: '@angular-helpers/demo',
          version: '1.2.3',
          exports: { '.': { types: './types/index.d.ts' } },
        }),
      );
      fs.writeFileSync(
        path.join(pkgStageDir, 'types', 'index.d.ts'),
        'export declare function demoHelper(): void;\n',
      );
      const tgzPath = path.join(tmpDir, 'demo-1.2.3.tgz');
      execFileSync('tar', ['-czf', tgzPath, '-C', path.join(tmpDir, 'stage'), 'package']);
      const tgzBuffer = fs.readFileSync(tgzPath);

      const customCacheDir = path.join(tmpDir, 'custom-cache');
      const tarballUrl = 'https://registry.npmjs.org/@angular-helpers/demo/-/demo-1.2.3.tgz';
      let tarballDownloads = 0;

      const fetchImpl = async (url) => {
        if (url === tarballUrl) {
          tarballDownloads++;
          return new Response(tgzBuffer, { status: 200 });
        }
        return new Response(
          JSON.stringify({
            'dist-tags': { latest: '1.2.3' },
            readme: VALID_PACKUMENT_README,
            readmeFilename: 'README.md',
            versions: { '1.2.3': { dist: { tarball: tarballUrl } } },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      };

      const packages = [{ slug: 'demo', name: '@angular-helpers/demo' }];
      const firstRun = await fetchPublishedLatestPackages(packages, {
        cacheDir: customCacheDir,
        fetchImpl,
      });
      assert.equal(tarballDownloads, 1);
      assert.ok(firstRun.get('@angular-helpers/demo')?.subpaths.get('.')?.has('demoHelper'));
      assert.ok(fs.existsSync(path.join(customCacheDir, 'demo@1.2.3', '.ready')));

      // Second run should reuse the cached tarball without downloading it again
      const secondRun = await fetchPublishedLatestPackages(packages, {
        cacheDir: customCacheDir,
        fetchImpl,
      });
      assert.equal(tarballDownloads, 1);
      assert.ok(secondRun.get('@angular-helpers/demo')?.subpaths.get('.')?.has('demoHelper'));

      // Verify verifyNpmParity forwards cacheDir to fetchPackages
      const repoRoot = path.join(tmpDir, 'repo');
      fs.mkdirSync(path.join(repoRoot, 'libs', 'demo'), { recursive: true });
      fs.writeFileSync(
        path.join(repoRoot, 'libs', 'demo', 'package.json'),
        JSON.stringify({ name: '@angular-helpers/demo', version: '1.2.3' }),
      );
      let receivedCacheDir;
      const verified = await verifyNpmParity({
        rootDir: repoRoot,
        cacheDir: customCacheDir,
        fetchPackages: async (pkgs, opts) => {
          receivedCacheDir = opts?.cacheDir;
          return fetchPublishedLatestPackages(pkgs, { cacheDir: opts?.cacheDir, fetchImpl });
        },
      });
      assert.equal(receivedCacheDir, customCacheDir);
      assert.equal(verified.status, 'passed');
      assert.equal(tarballDownloads, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('formats GitHub Actions warning annotations with escaped newlines', () => {
    const annotation = formatSkippedNetworkWarningAnnotation('HTTP 503\n100% failed');
    assert.equal(
      annotation,
      '::warning title=npm latest parity check skipped::Skipping npm latest parity check due to transient registry outage: HTTP 503%0A100%25 failed',
    );
  });

  it('fails when a published npm latest packument matching the workspace version has an empty readme or missing discovery URLs', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'npm-parity-readme-'));
    try {
      fs.mkdirSync(path.join(tmpRoot, 'libs', 'core'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpRoot, 'libs', 'core', 'package.json'),
        JSON.stringify({ name: '@angular-helpers/core', version: '22.10.0' }),
      );

      const emptyReadmePackages = new Map([
        [
          '@angular-helpers/core',
          {
            name: '@angular-helpers/core',
            version: '22.10.0',
            readme: '',
            readmeFilename: '',
            subpaths: new Map([['.', new Set(['signalDebounced'])]]),
            schematics: new Set(),
          },
        ],
      ]);

      const emptyResult = await verifyNpmParity({
        rootDir: tmpRoot,
        publishedPackages: emptyReadmePackages,
      });
      assert.equal(emptyResult.status, 'failed');
      assert.equal(emptyResult.issues.length, 1);
      assert.equal(emptyResult.warnings.length, 0);
      assert.match(emptyResult.issues[0].message, /empty "readme" field/);

      const [presentDiscoveryUrl, ...expectedMissingUrls] = REQUIRED_README_DISCOVERY_URLS;
      const missingLinksPackages = new Map([
        [
          '@angular-helpers/core',
          {
            name: '@angular-helpers/core',
            version: '22.10.0',
            readme: `# @angular-helpers/core\n\n[Blog](${presentDiscoveryUrl})`,
            readmeFilename: 'README.md',
            subpaths: new Map([['.', new Set(['signalDebounced'])]]),
            schematics: new Set(),
          },
        ],
      ]);

      const missingLinksResult = await verifyNpmParity({
        rootDir: tmpRoot,
        publishedPackages: missingLinksPackages,
      });
      assert.equal(missingLinksResult.status, 'failed');
      assert.equal(missingLinksResult.warnings.length, 0);
      assert.deepEqual(
        missingLinksResult.issues.map((issue) => issue.message),
        expectedMissingUrls.map(
          (url) =>
            `Published npm packument README for @angular-helpers/core@22.10.0 is missing required discovery link "${url}".`,
        ),
      );
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('warns without failing when an older published latest packument has an empty readme and the workspace version is pending release', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'npm-parity-readme-pending-'));
    try {
      fs.mkdirSync(path.join(tmpRoot, 'libs', 'core'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpRoot, 'libs', 'core', 'package.json'),
        JSON.stringify({ name: '@angular-helpers/core', version: '22.11.0' }),
      );
      fs.mkdirSync(path.join(tmpRoot, 'libs', 'ai'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpRoot, 'libs', 'ai', 'package.json'),
        JSON.stringify({ name: '@angular-helpers/ai', version: '22.0.0-next.2' }),
      );

      const staleLatestPackages = new Map([
        [
          '@angular-helpers/core',
          {
            name: '@angular-helpers/core',
            version: '22.10.0',
            readme: '',
            readmeFilename: '',
            subpaths: new Map([['.', new Set(['signalDebounced'])]]),
            schematics: new Set(),
          },
        ],
        [
          '@angular-helpers/ai',
          {
            name: '@angular-helpers/ai',
            version: '0.1.0',
            readme: '',
            readmeFilename: '',
            subpaths: new Map([['.', new Set(['injectChat'])]]),
            schematics: new Set(),
          },
        ],
      ]);

      const result = await verifyNpmParity({
        rootDir: tmpRoot,
        publishedPackages: staleLatestPackages,
      });
      assert.equal(result.status, 'passed');
      assert.equal(result.issues.length, 0);
      assert.equal(result.warnings.length, 2);
      assert.match(
        result.warnings[0].message,
        /pending release: workspace version is 22\.0\.0-next\.2/,
      );
      assert.match(result.warnings[1].message, /pending release: workspace version is 22\.11\.0/);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('flags channel: next blog posts whose referenced exports are already published on npm latest while allowing unreleased next and experimental posts', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'npm-parity-stale-next-'));
    try {
      const blogDir = path.join(tmpRoot, 'apps', 'web', 'public', 'content', 'blog');
      fs.mkdirSync(blogDir, { recursive: true });
      fs.mkdirSync(path.join(tmpRoot, 'libs', 'core'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpRoot, 'libs', 'core', 'package.json'),
        JSON.stringify({ name: '@angular-helpers/core', version: '22.10.0' }),
      );

      // 1. channel: 'next' post referencing an unreleased symbol -> should pass
      fs.writeFileSync(
        path.join(blogDir, 'unreleased-next.md'),
        [
          '---',
          'title: Unreleased Next Feature',
          "channel: 'next'",
          'tags: [core]',
          '---',
          '',
          '```ts',
          "import { signalState, withAsyncStorageSync } from '@angular-helpers/core/state';",
          '```',
        ].join('\n'),
      );

      // 2. channel: 'experimental' post referencing already-published exports -> should remain excluded
      fs.writeFileSync(
        path.join(blogDir, 'experimental-post.md'),
        [
          '---',
          'title: Experimental AI Preview',
          "channel: 'experimental'",
          'tags: [ai]',
          '---',
          '',
          '```ts',
          "import { injectChat } from '@angular-helpers/ai';",
          '```',
        ].join('\n'),
      );

      // 3. channel: 'next' post with no @angular-helpers/* imports or schematics -> should pass
      fs.writeFileSync(
        path.join(blogDir, 'prose-only-next.md'),
        [
          '---',
          'title: Roadmap Preview',
          "channel: 'next'",
          'tags: [angular]',
          '---',
          '',
          'Soon.',
        ].join('\n'),
      );

      const cleanResult = await verifyNpmParity({
        rootDir: tmpRoot,
        publishedPackages: makePublishedPackages(),
      });
      assert.equal(cleanResult.status, 'passed');
      assert.equal(cleanResult.issues.length, 0);
      assert.equal(cleanResult.skippedNonStableBlogPosts, 3);

      // 4. channel: 'next' post whose referenced exports are all on npm latest -> should fail
      fs.writeFileSync(
        path.join(blogDir, 'stale-next-post.md'),
        [
          '---',
          'title: Ready For Promotion',
          "channel: 'next'",
          'tags: [core]',
          '---',
          '',
          '```ts',
          "import { signalState, patchState } from '@angular-helpers/core/state';",
          '```',
        ].join('\n'),
      );

      const staleResult = await verifyNpmParity({
        rootDir: tmpRoot,
        publishedPackages: makePublishedPackages(),
      });
      assert.equal(staleResult.status, 'failed');
      assert.equal(staleResult.issues.length, 1);
      assert.equal(staleResult.issues[0].file, 'apps/web/public/content/blog/stale-next-post.md');
      assert.equal(staleResult.issues[0].line, 3);
      assert.match(staleResult.issues[0].message, /channel: 'next'/);
      assert.match(staleResult.issues[0].message, /@angular-helpers\/core@22\.10\.0/);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
