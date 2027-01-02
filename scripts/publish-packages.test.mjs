import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  buildGhReleaseArgs,
  buildNpmPublishArgs,
  getTarballFilename,
  isPrereleaseVersion,
  main,
  resolveNpmDistTag,
  resolveReleaseAssetPaths,
  resolveTargetPackages,
  verifyPublishedPackument,
} from './publish-packages.mjs';
import { REQUIRED_README_DISCOVERY_URLS } from './package-metadata-checks.mjs';
import {
  extractPackageEntries,
  formatReleaseNotes,
  parseConventionalCommit,
  parseGitLogOutput,
  sortSemverTagsDesc,
} from './lib/release-notes.mjs';

describe('publish-packages prerelease helpers', () => {
  describe('isPrereleaseVersion', () => {
    it('returns false for stable semver versions', () => {
      assert.equal(isPrereleaseVersion('22.13.0'), false);
      assert.equal(isPrereleaseVersion('1.0.2'), false);
    });

    it('returns true for valid prerelease semver versions', () => {
      assert.equal(isPrereleaseVersion('22.13.0-next.0'), true);
      assert.equal(isPrereleaseVersion('22.13.0-next.1'), true);
      assert.equal(isPrereleaseVersion('22.13.0-rc.1'), true);
      assert.equal(isPrereleaseVersion('1.0.3-alpha.0'), true);
    });

    it('returns false for malformed or non-string values', () => {
      assert.equal(isPrereleaseVersion('22.13.0.next0'), false);
      assert.equal(isPrereleaseVersion(''), false);
      assert.equal(isPrereleaseVersion(undefined), false);
    });
  });

  describe('resolveNpmDistTag', () => {
    it('returns latest for stable versions', () => {
      assert.equal(resolveNpmDistTag('22.13.0'), 'latest');
    });

    it('returns matching known prerelease channel', () => {
      assert.equal(resolveNpmDistTag('22.13.0-next.0'), 'next');
      assert.equal(resolveNpmDistTag('22.13.0-next.1'), 'next');
      assert.equal(resolveNpmDistTag('22.13.0-rc.0'), 'rc');
      assert.equal(resolveNpmDistTag('22.13.0-beta.2'), 'beta');
      assert.equal(resolveNpmDistTag('22.13.0-alpha.0'), 'alpha');
    });

    it('falls back to next for unknown prerelease identifiers', () => {
      assert.equal(resolveNpmDistTag('22.13.0-canary.1'), 'next');
    });
  });

  describe('getTarballFilename and resolveReleaseAssetPaths', () => {
    it('normalizes scoped package names to npm pack tarball filenames', () => {
      assert.equal(
        getTarballFilename('@angular-helpers/core', '22.13.0'),
        'angular-helpers-core-22.13.0.tgz',
      );
      assert.equal(
        getTarballFilename('@angular-helpers/ai', '22.0.0-next.0'),
        'angular-helpers-ai-22.0.0-next.0.tgz',
      );
    });

    it('resolves stagingDir, tarballPath, and checksumsPath inside dist/release-tarballs/<pkg>', () => {
      const resolved = resolveReleaseAssetPaths('core', '@angular-helpers/core', '22.13.0', 'dist');
      const expectedDir = path.resolve('dist', 'release-tarballs', 'core');
      assert.equal(resolved.stagingDir, expectedDir);
      assert.equal(
        resolved.tarballPath,
        path.join(expectedDir, 'angular-helpers-core-22.13.0.tgz'),
      );
      assert.equal(resolved.checksumsPath, path.join(expectedDir, 'SHA256SUMS'));
    });
  });

  describe('buildNpmPublishArgs', () => {
    it('omits --tag for stable versions', () => {
      assert.deepEqual(buildNpmPublishArgs('22.13.0'), [
        'publish',
        '--provenance',
        '--access',
        'public',
      ]);
    });

    it('appends --tag for prerelease versions', () => {
      assert.deepEqual(buildNpmPublishArgs('22.13.0-next.0'), [
        'publish',
        '--provenance',
        '--access',
        'public',
        '--tag',
        'next',
      ]);
      assert.deepEqual(buildNpmPublishArgs('22.13.0-rc.1'), [
        'publish',
        '--provenance',
        '--access',
        'public',
        '--tag',
        'rc',
      ]);
    });

    it('omits --provenance and appends --dry-run when isDryRun is true', () => {
      assert.deepEqual(buildNpmPublishArgs('22.13.0', true), [
        'publish',
        '--access',
        'public',
        '--dry-run',
      ]);
      assert.deepEqual(buildNpmPublishArgs('22.13.0-next.0', true), [
        'publish',
        '--access',
        'public',
        '--tag',
        'next',
        '--dry-run',
      ]);
    });

    it('publishes from the verified dist directory without appending a tarball path', () => {
      const tarball = '/workspace/dist/release-tarballs/core/angular-helpers-core-22.13.0.tgz';
      assert.deepEqual(buildNpmPublishArgs('22.13.0', false), [
        'publish',
        '--provenance',
        '--access',
        'public',
      ]);
      assert.deepEqual(buildNpmPublishArgs('22.13.0-next.0', false), [
        'publish',
        '--provenance',
        '--access',
        'public',
        '--tag',
        'next',
      ]);
      assert.deepEqual(buildNpmPublishArgs('22.13.0', true, tarball), [
        'publish',
        tarball,
        '--access',
        'public',
        '--dry-run',
      ]);
      assert.deepEqual(buildNpmPublishArgs('22.13.0-next.0', true, tarball), [
        'publish',
        tarball,
        '--access',
        'public',
        '--tag',
        'next',
        '--dry-run',
      ]);
    });
  });

  describe('verifyPublishedPackument', () => {
    const validReadme = [
      '# @angular-helpers/core',
      '',
      ...REQUIRED_README_DISCOVERY_URLS.map((url, idx) => `- [Link ${idx}](${url})`),
    ].join('\n');

    it('succeeds when the published packument has non-empty readme, readmeFilename, and all discovery URLs', async () => {
      const requestedUrls = [];
      const result = await verifyPublishedPackument('@angular-helpers/core', '22.14.0', {
        retries: 2,
        retryDelayMs: 0,
        logger: { log() {}, warn() {}, error() {} },
        fetchImpl: async (url) => {
          requestedUrls.push(url);
          return new Response(
            JSON.stringify({
              name: '@angular-helpers/core',
              readme: validReadme,
              readmeFilename: 'README.md',
              versions: { '22.14.0': { name: '@angular-helpers/core', version: '22.14.0' } },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        },
      });

      assert.deepEqual(result, { ok: true, readmeFilename: 'README.md' });
      assert.deepEqual(requestedUrls, ['https://registry.npmjs.org/%40angular-helpers%2Fcore']);
    });

    it('retries across transient CDN propagation lag until version and README are populated', async () => {
      const delays = [];
      let attempts = 0;
      const responses = [
        new Response('service unavailable', { status: 503 }),
        new Response(
          JSON.stringify({
            name: '@angular-helpers/core',
            readme: '',
            readmeFilename: '',
            versions: {},
          }),
          { status: 200 },
        ),
        new Response(
          JSON.stringify({
            name: '@angular-helpers/core',
            readme: '',
            readmeFilename: '',
            versions: { '22.14.0': {} },
          }),
          { status: 200 },
        ),
        new Response(
          JSON.stringify({
            name: '@angular-helpers/core',
            readme: validReadme,
            readmeFilename: 'README.md',
            versions: { '22.14.0': {} },
          }),
          { status: 200 },
        ),
      ];

      const result = await verifyPublishedPackument('@angular-helpers/core', '22.14.0', {
        retries: 4,
        retryDelayMs: 100,
        sleep: async (ms) => {
          delays.push(ms);
        },
        logger: { log() {}, warn() {}, error() {} },
        fetchImpl: async () => responses[attempts++],
      });

      assert.equal(result.ok, true);
      assert.equal(attempts, 4);
      assert.deepEqual(delays, [100, 200, 400]);
    });

    it('fails after retries when readme or readmeFilename is empty or discovery URLs are missing', async () => {
      await assert.rejects(
        () =>
          verifyPublishedPackument('@angular-helpers/core', '22.14.0', {
            retries: 1,
            retryDelayMs: 0,
            logger: { log() {}, warn() {}, error() {} },
            fetchImpl: async () =>
              new Response(
                JSON.stringify({
                  name: '@angular-helpers/core',
                  readme: '',
                  readmeFilename: '',
                  versions: { '22.14.0': {} },
                }),
                { status: 200 },
              ),
          }),
        /Post-publish packument verification failed for @angular-helpers\/core@22\.14\.0.*empty "readmeFilename".*empty "readme"/,
      );

      await assert.rejects(
        () =>
          verifyPublishedPackument('@angular-helpers/core', '22.14.0', {
            retries: 1,
            retryDelayMs: 0,
            logger: { log() {}, warn() {}, error() {} },
            fetchImpl: async () =>
              new Response(
                JSON.stringify({
                  name: '@angular-helpers/core',
                  readme: '# @angular-helpers/core\n\nNo discovery links here.',
                  readmeFilename: 'README.md',
                  versions: { '22.14.0': {} },
                }),
                { status: 200 },
              ),
          }),
        /missing required discovery link "https:\/\/gaspar1992\.github\.io\/angular-helpers\/blog"/,
      );
    });

    it('succeeds with a warning on a prerelease publish when top-level packument readme is empty or stale', async () => {
      const warnings = [];
      const logs = [];
      const result = await verifyPublishedPackument('@angular-helpers/ai', '22.0.0-next.3', {
        retries: 1,
        retryDelayMs: 0,
        logger: {
          log(message) {
            logs.push(message);
          },
          warn(message) {
            warnings.push(message);
          },
          error() {},
        },
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              name: '@angular-helpers/ai',
              readme: '',
              readmeFilename: '',
              versions: {
                '22.0.0-next.3': { name: '@angular-helpers/ai', version: '22.0.0-next.3' },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      });

      assert.deepEqual(result, { ok: true, readmeFilename: '', warned: true });
      assert.equal(warnings.length, 1);
      assert.match(warnings[0], /@angular-helpers\/ai@22\.0\.0-next\.3/);
      assert.match(warnings[0], /dist-tag: next/);
      assert.match(warnings[0], /empty "readme"/);
      assert.equal(logs.length, 0);
    });

    it('validates versionDoc readme on a prerelease publish without warning when valid', async () => {
      const warnings = [];
      const logs = [];
      const result = await verifyPublishedPackument('@angular-helpers/ai', '22.0.0-next.3', {
        retries: 1,
        retryDelayMs: 0,
        logger: {
          log(message) {
            logs.push(message);
          },
          warn(message) {
            warnings.push(message);
          },
          error() {},
        },
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              name: '@angular-helpers/ai',
              readme: '',
              readmeFilename: '',
              versions: {
                '22.0.0-next.3': {
                  name: '@angular-helpers/ai',
                  version: '22.0.0-next.3',
                  readme: validReadme,
                  readmeFilename: 'README.md',
                },
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      });

      assert.deepEqual(result, { ok: true, readmeFilename: 'README.md' });
      assert.equal(warnings.length, 0);
      assert.equal(logs.length, 1);
      assert.match(logs[0], /Verified npm packument README and discovery links for prerelease/);
    });

    it('still fails on a prerelease publish if the published version is not visible in the packument', async () => {
      await assert.rejects(
        () =>
          verifyPublishedPackument('@angular-helpers/ai', '22.0.0-next.3', {
            retries: 1,
            retryDelayMs: 0,
            logger: { log() {}, warn() {}, error() {} },
            fetchImpl: async () =>
              new Response(
                JSON.stringify({
                  name: '@angular-helpers/ai',
                  readme: '',
                  readmeFilename: '',
                  versions: {},
                }),
                { status: 200 },
              ),
          }),
        /Post-publish packument verification failed for @angular-helpers\/ai@22\.0\.0-next\.3.*not yet visible in npm packument/,
      );
    });
  });

  describe('buildGhReleaseArgs', () => {
    it('omits --prerelease and never passes --generate-notes for stable releases', () => {
      const args = buildGhReleaseArgs({
        tag: '@angular-helpers/core@22.13.0',
        releaseNotes: 'notes',
        isPrerelease: false,
      });
      assert.deepEqual(args, [
        'release',
        'create',
        '@angular-helpers/core@22.13.0',
        '--title',
        '@angular-helpers/core@22.13.0',
        '--notes',
        'notes',
      ]);
      assert.equal(args.includes('--generate-notes'), false);
    });

    it('includes --prerelease and never passes --generate-notes for prereleases', () => {
      const args = buildGhReleaseArgs({
        tag: '@angular-helpers/core@22.13.0-next.0',
        releaseNotes: 'notes',
        isPrerelease: true,
      });
      assert.deepEqual(args, [
        'release',
        'create',
        '@angular-helpers/core@22.13.0-next.0',
        '--title',
        '@angular-helpers/core@22.13.0-next.0',
        '--notes',
        'notes',
        '--prerelease',
      ]);
      assert.equal(args.includes('--generate-notes'), false);
    });

    it('appends assetPaths for stable and prerelease releases when provided', () => {
      const assets = [
        '/tmp/dist/release-tarballs/core/angular-helpers-core-22.13.0.tgz',
        '/tmp/dist/release-tarballs/core/SHA256SUMS',
      ];
      assert.deepEqual(
        buildGhReleaseArgs({
          tag: '@angular-helpers/core@22.13.0',
          releaseNotes: 'notes',
          isPrerelease: false,
          assetPaths: assets,
        }),
        [
          'release',
          'create',
          '@angular-helpers/core@22.13.0',
          '--title',
          '@angular-helpers/core@22.13.0',
          '--notes',
          'notes',
          ...assets,
        ],
      );

      assert.deepEqual(
        buildGhReleaseArgs({
          tag: '@angular-helpers/core@22.13.0-next.0',
          releaseNotes: 'notes',
          isPrerelease: true,
          assetPaths: assets,
        }),
        [
          'release',
          'create',
          '@angular-helpers/core@22.13.0-next.0',
          '--title',
          '@angular-helpers/core@22.13.0-next.0',
          '--notes',
          'notes',
          '--prerelease',
          ...assets,
        ],
      );
    });

    it('ignores empty or falsy entries in assetPaths', () => {
      assert.deepEqual(
        buildGhReleaseArgs({
          tag: '@angular-helpers/core@22.13.0',
          releaseNotes: 'notes',
          isPrerelease: false,
          assetPaths: ['', null, undefined],
        }),
        [
          'release',
          'create',
          '@angular-helpers/core@22.13.0',
          '--title',
          '@angular-helpers/core@22.13.0',
          '--notes',
          'notes',
        ],
      );
    });
  });
});

describe('release-notes helpers', () => {
  describe('sortSemverTagsDesc', () => {
    it('sorts stable before prereleases and compares numeric identifiers numerically', () => {
      const sorted = sortSemverTagsDesc(
        [
          '@angular-helpers/core@22.10.0',
          '@angular-helpers/core@22.11.0-next.2',
          '@angular-helpers/core@22.11.0-next.10',
          '@angular-helpers/core@22.11.0-next.1',
          '@angular-helpers/core@22.11.0',
          '@angular-helpers/other@99.0.0',
        ],
        '@angular-helpers/core',
      );
      assert.deepEqual(sorted, [
        '@angular-helpers/core@22.11.0',
        '@angular-helpers/core@22.11.0-next.10',
        '@angular-helpers/core@22.11.0-next.2',
        '@angular-helpers/core@22.11.0-next.1',
        '@angular-helpers/core@22.10.0',
      ]);
    });
  });

  describe('parseConventionalCommit', () => {
    it('parses scoped, unscoped, breaking, and PR-numbered headers', () => {
      assert.deepEqual(parseConventionalCommit('feat(testing): add renderWithRouter (#659)'), {
        type: 'feat',
        scope: 'testing',
        breaking: false,
        description: 'add renderWithRouter',
        prNumber: 659,
      });
      assert.deepEqual(parseConventionalCommit('fix!: drop deprecated helper'), {
        type: 'fix',
        scope: null,
        breaking: true,
        description: 'drop deprecated helper',
        prNumber: null,
      });
      assert.equal(parseConventionalCommit('not a conventional commit'), null);
    });
  });

  describe('parseGitLogOutput', () => {
    it('parses multiple records with bodies and changed files', () => {
      const raw = [
        '\x1eabc1234567890\x1fabc1234\x1ffeat(testing): add helper (#10)\x1f* feat(testing): inner\x1flibs/testing/src/index.ts\nlibs/testing/package.json',
        '\x1edef9876543210\x1fdef9876\x1fchore(release): bump version\x1f\x1flibs/testing/package.json',
      ].join('\n');

      const commits = parseGitLogOutput(raw);
      assert.equal(commits.length, 2);
      assert.equal(commits[0].shortHash, 'abc1234');
      assert.deepEqual(commits[0].files, [
        'libs/testing/src/index.ts',
        'libs/testing/package.json',
      ]);
      assert.equal(commits[1].subject, 'chore(release): bump version');
    });
  });

  describe('extractPackageEntries', () => {
    it('filters multi-package squash bullets to target package and skips release-only commits', () => {
      const commits = [
        {
          hash: '1111111111111111',
          shortHash: '1111111',
          subject: 'feat(openlayers,testing): consolidate block 9D (#659)',
          body: [
            '* feat(openlayers): add timeline keyboard scrubbing',
            '* perf(testing): add per-query label index',
            '* fix(testing): bridge all template inputs',
            '* chore(release): bump openlayers and testing to next',
            '* chore(docs): sync api-explorer metadata',
          ].join('\n'),
          files: ['libs/openlayers/src/index.ts', 'libs/testing/src/render.ts'],
        },
        {
          hash: '2222222222222222',
          shortHash: '2222222',
          subject: 'chore(release): bump testing to next',
          body: '',
          files: ['libs/testing/package.json'],
        },
        {
          hash: '3333333333333333',
          shortHash: '3333333',
          subject: 'fix(testing): standalone fix (#700)',
          body: '',
          files: ['libs/testing/src/queries.ts'],
        },
      ];

      const entries = extractPackageEntries(commits, 'testing');
      assert.deepEqual(
        entries.map((e) => ({
          type: e.type,
          scope: e.scope,
          description: e.description,
          shortHash: e.shortHash,
          prNumber: e.prNumber,
        })),
        [
          {
            type: 'perf',
            scope: 'testing',
            description: 'add per-query label index',
            shortHash: '1111111',
            prNumber: 659,
          },
          {
            type: 'fix',
            scope: 'testing',
            description: 'bridge all template inputs',
            shortHash: '1111111',
            prNumber: 659,
          },
          {
            type: 'fix',
            scope: 'testing',
            description: 'standalone fix',
            shortHash: '3333333',
            prNumber: 700,
          },
        ],
      );
    });
  });

  describe('formatReleaseNotes', () => {
    it('renders Angular-style category banners with commit and PR links', () => {
      const notes = formatReleaseNotes({
        name: '@angular-helpers/testing',
        pkg: 'testing',
        version: '22.6.0-next.0',
        prevTag: '@angular-helpers/testing@22.5.0',
        isPrerelease: true,
        distTag: 'next',
        entries: [
          {
            type: 'feat',
            scope: 'testing',
            breaking: true,
            description: 'new render overrides',
            hash: 'aaaa111122223333',
            shortHash: 'aaaa111',
            prNumber: 659,
          },
          {
            type: 'fix',
            scope: null,
            breaking: false,
            description: 'stabilize async flush',
            hash: 'bbbb111122223333',
            shortHash: 'bbbb111',
            prNumber: null,
          },
        ],
      });

      assert.match(notes, /Prerelease published under the `next` npm dist-tag/);
      assert.match(notes, /### ⚠️ Breaking Changes/);
      assert.match(notes, /### 🚀 Features/);
      assert.match(notes, /### 🐛 Bug Fixes/);
      assert.match(
        notes,
        /- \*\*testing:\*\* new render overrides \(\[aaaa111\]\(https:\/\/github\.com\/Gaspar1992\/angular-helpers\/commit\/aaaa111122223333\)\) \(\[#659\]\(https:\/\/github\.com\/Gaspar1992\/angular-helpers\/pull\/659\)\)/,
      );
      assert.match(
        notes,
        /- stabilize async flush \(\[bbbb111\]\(https:\/\/github\.com\/Gaspar1992\/angular-helpers\/commit\/bbbb111122223333\)\)/,
      );
      assert.match(
        notes,
        /\*\*Full Changelog\*\*: https:\/\/github\.com\/Gaspar1992\/angular-helpers\/compare\/@angular-helpers\/testing@22\.5\.0\.\.\.@angular-helpers\/testing@22\.6\.0-next\.0/,
      );
    });

    it('renders maintenance fallback when there are no entries', () => {
      const notes = formatReleaseNotes({
        name: '@angular-helpers/testing',
        pkg: 'testing',
        version: '22.6.0',
        prevTag: '',
        isPrerelease: false,
        distTag: 'latest',
        entries: [],
      });

      assert.match(notes, /_Maintenance release with no package-scoped source changes\._/);
      assert.equal(notes.includes('Full Changelog'), false);
    });
  });
});

function createPublishHarness({
  packages,
  manifests,
  existingDist = [],
  existingAssets = [],
  onCommand,
  fetchImpl,
}) {
  const rootDir = '/workspace';
  const calls = [];
  const logs = [];
  const warnings = [];
  const errors = [];
  const outputs = [];
  const validReadme = [
    '# @angular-helpers',
    '',
    ...REQUIRED_README_DISCOVERY_URLS.map((url, idx) => `- [Link ${idx}](${url})`),
  ].join('\n');

  const manifestByName = new Map(
    Object.values(manifests).map((manifest) => [manifest.name, manifest]),
  );

  const defaultFetchImpl = async (url) => {
    const encodedName = url.slice(url.lastIndexOf('/') + 1);
    const decodedName = decodeURIComponent(encodedName);
    const manifest = manifestByName.get(decodedName);
    const version = manifest?.version ?? '0.0.0';
    return new Response(
      JSON.stringify({
        name: decodedName,
        readme: validReadme,
        readmeFilename: 'README.md',
        versions: { [version]: { name: decodedName, version } },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const manifestMap = new Map(
    Object.entries(manifests).map(([pkg, manifest]) => [
      path.resolve(rootDir, 'libs', pkg, 'package.json'),
      JSON.stringify(manifest),
    ]),
  );
  const distSet = new Set(existingDist.map((pkg) => path.resolve(rootDir, 'dist', pkg)));
  const assetSet = new Set(existingAssets.map((assetPath) => path.resolve(rootDir, assetPath)));

  const fsImpl = {
    existsSync(targetPath) {
      return manifestMap.has(targetPath) || distSet.has(targetPath) || assetSet.has(targetPath);
    },
    readFileSync(targetPath) {
      const content = manifestMap.get(targetPath);
      if (content === undefined) {
        throw new Error(`Unexpected readFileSync(${targetPath})`);
      }
      return content;
    },
  };

  const runCmd = async (command, args, options = {}) => {
    calls.push({ command, args, options });
    return onCommand(command, args, options);
  };

  const logger = {
    log(message) {
      logs.push(message);
    },
    warn(message) {
      warnings.push(message);
    },
    error(message) {
      errors.push(message);
    },
  };

  const writeOutput = (name, value) => {
    outputs.push({ name, value });
  };

  return {
    options: {
      rootDir,
      packages,
      runCmd,
      fsImpl,
      logger,
      writeOutput,
      fetchImpl: fetchImpl ?? defaultFetchImpl,
      packumentRetries: 1,
      packumentRetryDelayMs: 0,
    },
    calls,
    logs,
    warnings,
    errors,
    outputs,
  };
}

describe('main publish workflow', () => {
  it('skips already-published packages in dry-run without requiring dist/<pkg> and skips existing GitHub Releases', async () => {
    const harness = createPublishHarness({
      packages: ['core'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.13.0' },
      },
      existingDist: [],
      onCommand(command, args) {
        if (command === 'npm' && args[0] === 'view') {
          return { code: 0, stdout: '22.13.0', stderr: '' };
        }
        if (command === 'gh' && args[0] === 'release' && args[1] === 'view') {
          return { code: 0, stdout: 'release exists', stderr: '' };
        }
        throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
      },
    });

    const result = await main({ ...harness.options, targetPkg: 'all', isDryRun: true });

    assert.deepEqual(result.publishedPackages, []);
    assert.deepEqual(harness.outputs, [
      { name: 'published_packages', value: '' },
      { name: 'published_tarballs', value: '' },
    ]);
    assert.deepEqual(
      harness.calls.map((c) => [c.command, ...c.args]),
      [
        ['npm', 'view', '@angular-helpers/core@22.13.0', 'version'],
        ['gh', 'release', 'view', '@angular-helpers/core@22.13.0'],
      ],
    );
    assert.ok(
      harness.logs.some((line) =>
        line.includes('[SKIP] @angular-helpers/core@22.13.0 is already published on npm.'),
      ),
    );
    assert.ok(
      harness.logs.some((line) =>
        line.includes('[SKIP] GitHub Release @angular-helpers/core@22.13.0 already exists.'),
      ),
    );
    assert.equal(
      harness.logs.some((line) => line.includes('[DRY-RUN] Would create GitHub')),
      false,
    );
  });

  it('logs planned GitHub Release creation in dry-run when a published package has no release or gh is unavailable', async () => {
    const harness = createPublishHarness({
      packages: ['core', 'testing'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.13.0' },
        testing: { name: '@angular-helpers/testing', version: '22.13.0-next.0' },
      },
      existingDist: [],
      onCommand(command, args) {
        if (command === 'npm' && args[0] === 'view') {
          if (args[1] === '@angular-helpers/core@22.13.0') {
            return { code: 0, stdout: '22.13.0', stderr: '' };
          }
          return { code: 0, stdout: '22.13.0-next.0', stderr: '' };
        }
        if (command === 'gh' && args[0] === 'release' && args[1] === 'view') {
          if (args[2] === '@angular-helpers/core@22.13.0') {
            return { code: 1, stdout: '', stderr: 'release not found' };
          }
          throw new Error('spawn gh ENOENT');
        }
        throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
      },
    });

    const result = await main({ ...harness.options, targetPkg: 'all', isDryRun: true });

    assert.deepEqual(result.publishedPackages, []);
    assert.equal(
      harness.calls.some(
        (c) => c.command === 'gh' && c.args[0] === 'release' && c.args[1] === 'create',
      ),
      false,
    );
    assert.ok(
      harness.logs.some((line) =>
        line.includes('[DRY-RUN] Would create GitHub Release @angular-helpers/core@22.13.0'),
      ),
    );
    assert.ok(
      harness.logs.some((line) =>
        line.includes(
          '[DRY-RUN] Would create GitHub Prerelease @angular-helpers/testing@22.13.0-next.0',
        ),
      ),
    );
  });

  it('throws in dry-run when dist/<pkg> is missing for an unreleased package', async () => {
    const harness = createPublishHarness({
      packages: ['core'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.14.0' },
      },
      existingDist: [],
      onCommand(command, args) {
        if (command === 'npm' && args[0] === 'view') {
          return { code: 1, stdout: '', stderr: 'npm error code E404' };
        }
        throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
      },
    });

    await assert.rejects(
      () => main({ ...harness.options, targetPkg: 'all', isDryRun: true }),
      /Build output directory missing: .*dist\/core\. Run build:prod first\./,
    );
  });

  it('validates unreleased packages with npm publish --dry-run without --provenance and does not record publishedPackages', async () => {
    const harness = createPublishHarness({
      packages: ['core', 'testing'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.14.0' },
        testing: { name: '@angular-helpers/testing', version: '22.14.0-next.1' },
      },
      existingDist: ['core', 'testing'],
      onCommand(command, args) {
        if (command === 'npm' && args[0] === 'view') {
          return { code: 1, stdout: '', stderr: 'npm error code E404' };
        }
        if (command === 'npm' && args[0] === 'publish') {
          return { code: 0, stdout: 'dry-run ok', stderr: '' };
        }
        throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
      },
    });

    const result = await main({ ...harness.options, targetPkg: 'all', isDryRun: true });

    assert.deepEqual(result.publishedPackages, []);
    assert.deepEqual(harness.outputs, [
      { name: 'published_packages', value: '' },
      { name: 'published_tarballs', value: '' },
    ]);
    assert.deepEqual(
      harness.calls.map((c) => ({
        cmd: [c.command, ...c.args],
        cwd: c.options.cwd,
      })),
      [
        {
          cmd: ['npm', 'view', '@angular-helpers/core@22.14.0', 'version'],
          cwd: undefined,
        },
        {
          cmd: ['npm', 'publish', '--access', 'public', '--dry-run'],
          cwd: path.resolve('/workspace', 'dist', 'core'),
        },
        {
          cmd: ['npm', 'view', '@angular-helpers/testing@22.14.0-next.1', 'version'],
          cwd: undefined,
        },
        {
          cmd: ['npm', 'publish', '--access', 'public', '--tag', 'next', '--dry-run'],
          cwd: path.resolve('/workspace', 'dist', 'testing'),
        },
      ],
    );
    assert.ok(
      harness.logs.some((line) =>
        line.includes('[DRY-RUN] Would create GitHub Release @angular-helpers/core@22.14.0'),
      ),
    );
    assert.ok(
      harness.logs.some((line) =>
        line.includes(
          '[DRY-RUN] Would create GitHub Prerelease @angular-helpers/testing@22.14.0-next.1',
        ),
      ),
    );
  });

  it('throws in dry-run when npm publish --dry-run exits with a non-zero code', async () => {
    const harness = createPublishHarness({
      packages: ['core'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.14.0' },
      },
      existingDist: ['core'],
      onCommand(command, args) {
        if (command === 'npm' && args[0] === 'view') {
          return { code: 1, stdout: '', stderr: 'npm error code E404' };
        }
        if (command === 'npm' && args[0] === 'publish') {
          return { code: 1, stdout: '', stderr: 'invalid package.json exports' };
        }
        throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
      },
    });

    await assert.rejects(
      () => main({ ...harness.options, targetPkg: 'all', isDryRun: true }),
      /Dry-run publish validation failed for @angular-helpers\/core@22\.14\.0 \(exit 1\): invalid package\.json exports/,
    );
  });

  it('validates packed tarball and SHA256SUMS in dry-run and passes tarballPath to npm publish --dry-run', async () => {
    const coreTarballRel = 'dist/release-tarballs/core/angular-helpers-core-22.14.0.tgz';
    const coreChecksumsRel = 'dist/release-tarballs/core/SHA256SUMS';
    const testingTarballRel =
      'dist/release-tarballs/testing/angular-helpers-testing-22.14.0-next.1.tgz';
    const testingChecksumsRel = 'dist/release-tarballs/testing/SHA256SUMS';

    for (const requireTarballs of [false, true]) {
      const harness = createPublishHarness({
        packages: ['core', 'testing'],
        manifests: {
          core: { name: '@angular-helpers/core', version: '22.14.0' },
          testing: { name: '@angular-helpers/testing', version: '22.14.0-next.1' },
        },
        existingDist: ['core', 'testing'],
        existingAssets: [coreTarballRel, coreChecksumsRel, testingTarballRel, testingChecksumsRel],
        onCommand(command, args) {
          if (command === 'npm' && args[0] === 'view') {
            return { code: 1, stdout: '', stderr: 'npm error code E404' };
          }
          if (command === 'npm' && args[0] === 'publish') {
            return { code: 0, stdout: 'dry-run ok', stderr: '' };
          }
          throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
        },
      });

      const result = await main({
        ...harness.options,
        targetPkg: 'all',
        isDryRun: true,
        requireTarballs,
      });

      assert.deepEqual(result.publishedPackages, []);
      assert.deepEqual(harness.outputs, [
        { name: 'published_packages', value: '' },
        { name: 'published_tarballs', value: '' },
      ]);
      assert.deepEqual(
        harness.calls.map((c) => ({
          cmd: [c.command, ...c.args],
          cwd: c.options.cwd,
        })),
        [
          {
            cmd: ['npm', 'view', '@angular-helpers/core@22.14.0', 'version'],
            cwd: undefined,
          },
          {
            cmd: [
              'npm',
              'publish',
              path.resolve('/workspace', coreTarballRel),
              '--access',
              'public',
              '--dry-run',
            ],
            cwd: path.resolve('/workspace', 'dist', 'core'),
          },
          {
            cmd: ['npm', 'view', '@angular-helpers/testing@22.14.0-next.1', 'version'],
            cwd: undefined,
          },
          {
            cmd: [
              'npm',
              'publish',
              path.resolve('/workspace', testingTarballRel),
              '--access',
              'public',
              '--tag',
              'next',
              '--dry-run',
            ],
            cwd: path.resolve('/workspace', 'dist', 'testing'),
          },
        ],
      );
    }
  });

  it('throws in dry-run with requireTarballs when tarball or SHA256SUMS is missing', async () => {
    const tarballRel = 'dist/release-tarballs/core/angular-helpers-core-22.14.0.tgz';
    const checksumsRel = 'dist/release-tarballs/core/SHA256SUMS';

    const missingBothHarness = createPublishHarness({
      packages: ['core'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.14.0' },
      },
      existingDist: ['core'],
      existingAssets: [],
      onCommand(command, args) {
        if (command === 'npm' && args[0] === 'view') {
          return { code: 1, stdout: '', stderr: 'npm error code E404' };
        }
        throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
      },
    });

    await assert.rejects(
      () =>
        main({
          ...missingBothHarness.options,
          targetPkg: 'all',
          isDryRun: true,
          requireTarballs: true,
        }),
      /Packed release tarball missing for @angular-helpers\/core@22\.14\.0/,
    );

    const missingChecksumsHarness = createPublishHarness({
      packages: ['core'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.14.0' },
      },
      existingDist: ['core'],
      existingAssets: [tarballRel],
      onCommand(command, args) {
        if (command === 'npm' && args[0] === 'view') {
          return { code: 1, stdout: '', stderr: 'npm error code E404' };
        }
        throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
      },
    });

    await assert.rejects(
      () =>
        main({
          ...missingChecksumsHarness.options,
          targetPkg: 'all',
          isDryRun: true,
          requireTarballs: true,
        }),
      /Release SHA256SUMS missing for @angular-helpers\/core@22\.14\.0/,
    );

    const missingTarballHarness = createPublishHarness({
      packages: ['core'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.14.0' },
      },
      existingDist: ['core'],
      existingAssets: [checksumsRel],
      onCommand(command, args) {
        if (command === 'npm' && args[0] === 'view') {
          return { code: 1, stdout: '', stderr: 'npm error code E404' };
        }
        throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
      },
    });

    await assert.rejects(
      () =>
        main({
          ...missingTarballHarness.options,
          targetPkg: 'all',
          isDryRun: true,
          requireTarballs: true,
        }),
      /Packed release tarball missing for @angular-helpers\/core@22\.14\.0/,
    );
  });

  it('throws in dry-run without requireTarballs on partial asset mismatches instead of falling back to dist/<pkg>', async () => {
    const tarballRel = 'dist/release-tarballs/core/angular-helpers-core-22.14.0.tgz';
    const checksumsRel = 'dist/release-tarballs/core/SHA256SUMS';

    const tarballOnlyHarness = createPublishHarness({
      packages: ['core'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.14.0' },
      },
      existingDist: ['core'],
      existingAssets: [tarballRel],
      onCommand(command, args) {
        if (command === 'npm' && args[0] === 'view') {
          return { code: 1, stdout: '', stderr: 'npm error code E404' };
        }
        throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
      },
    });

    await assert.rejects(
      () =>
        main({
          ...tarballOnlyHarness.options,
          targetPkg: 'all',
          isDryRun: true,
          requireTarballs: false,
        }),
      /Release SHA256SUMS missing for @angular-helpers\/core@22\.14\.0/,
    );
    assert.equal(
      tarballOnlyHarness.calls.some((c) => c.command === 'npm' && c.args[0] === 'publish'),
      false,
    );

    const checksumsOnlyHarness = createPublishHarness({
      packages: ['core'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.14.0' },
      },
      existingDist: ['core'],
      existingAssets: [checksumsRel],
      onCommand(command, args) {
        if (command === 'npm' && args[0] === 'view') {
          return { code: 1, stdout: '', stderr: 'npm error code E404' };
        }
        throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
      },
    });

    await assert.rejects(
      () =>
        main({
          ...checksumsOnlyHarness.options,
          targetPkg: 'all',
          isDryRun: true,
          requireTarballs: false,
        }),
      /Packed release tarball missing for @angular-helpers\/core@22\.14\.0/,
    );
    assert.equal(
      checksumsOnlyHarness.calls.some((c) => c.command === 'npm' && c.args[0] === 'publish'),
      false,
    );
  });

  it('validates release assets in dry-run when an already-published package is missing a GitHub Release', async () => {
    const tarballRel = 'dist/release-tarballs/core/angular-helpers-core-22.13.0.tgz';
    const checksumsRel = 'dist/release-tarballs/core/SHA256SUMS';
    const onCommand = (command, args) => {
      if (command === 'npm' && args[0] === 'view') {
        return { code: 0, stdout: '22.13.0', stderr: '' };
      }
      if (command === 'gh' && args[0] === 'release' && args[1] === 'view') {
        return { code: 1, stdout: '', stderr: 'release not found' };
      }
      throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
    };

    const validHarness = createPublishHarness({
      packages: ['core'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.13.0' },
      },
      existingDist: [],
      existingAssets: [tarballRel, checksumsRel],
      onCommand,
    });

    await main({
      ...validHarness.options,
      targetPkg: 'all',
      isDryRun: true,
      requireTarballs: true,
    });
    assert.ok(
      validHarness.logs.some(
        (line) =>
          line.includes('[DRY-RUN] Would create GitHub Release @angular-helpers/core@22.13.0') &&
          line.includes(path.resolve('/workspace', tarballRel)) &&
          line.includes(path.resolve('/workspace', checksumsRel)),
      ),
    );

    const missingTarballHarness = createPublishHarness({
      packages: ['core'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.13.0' },
      },
      existingDist: [],
      existingAssets: [checksumsRel],
      onCommand,
    });

    await assert.rejects(
      () =>
        main({
          ...missingTarballHarness.options,
          targetPkg: 'all',
          isDryRun: true,
          requireTarballs: true,
        }),
      /Packed release tarball missing for @angular-helpers\/core@22\.13\.0/,
    );

    const missingChecksumsHarness = createPublishHarness({
      packages: ['core'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.13.0' },
      },
      existingDist: [],
      existingAssets: [tarballRel],
      onCommand,
    });

    await assert.rejects(
      () =>
        main({
          ...missingChecksumsHarness.options,
          targetPkg: 'all',
          isDryRun: true,
          requireTarballs: false,
        }),
      /Release SHA256SUMS missing for @angular-helpers\/core@22\.13\.0/,
    );
  });

  it('preserves live publish --provenance, GitHub Release creation, and published_packages output when isDryRun is false', async () => {
    const tarballRel = 'dist/release-tarballs/core/angular-helpers-core-22.14.0.tgz';
    const checksumsRel = 'dist/release-tarballs/core/SHA256SUMS';
    const harness = createPublishHarness({
      packages: ['core'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.14.0' },
      },
      existingDist: ['core'],
      existingAssets: [tarballRel, checksumsRel],
      onCommand(command, args) {
        if (command === 'npm' && args[0] === 'view') {
          return { code: 1, stdout: '', stderr: 'npm error code E404' };
        }
        if (command === 'npm' && args[0] === 'publish') {
          return { code: 0, stdout: 'published', stderr: '' };
        }
        if (command === 'gh' && args[0] === 'release' && args[1] === 'view') {
          return { code: 1, stdout: '', stderr: 'release not found' };
        }
        if (command === 'git' && args[0] === 'tag') {
          return { code: 0, stdout: '@angular-helpers/core@22.13.0', stderr: '' };
        }
        if (command === 'git' && args[0] === 'log') {
          return { code: 0, stdout: '', stderr: '' };
        }
        if (command === 'gh' && args[0] === 'release' && args[1] === 'create') {
          return { code: 0, stdout: 'created', stderr: '' };
        }
        throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
      },
    });

    const result = await main({ ...harness.options, targetPkg: 'all', isDryRun: false });

    assert.deepEqual(result.publishedPackages, ['core']);
    assert.deepEqual(result.publishedTarballs, [tarballRel]);
    assert.deepEqual(harness.outputs, [
      { name: 'published_packages', value: 'core' },
      { name: 'published_tarballs', value: tarballRel },
    ]);

    const npmPublishCall = harness.calls.find(
      (c) => c.command === 'npm' && c.args[0] === 'publish',
    );
    assert.deepEqual(npmPublishCall.args, ['publish', '--provenance', '--access', 'public']);
    assert.equal(npmPublishCall.options.cwd, path.resolve('/workspace', 'dist', 'core'));

    const ghCreateCall = harness.calls.find(
      (c) => c.command === 'gh' && c.args[0] === 'release' && c.args[1] === 'create',
    );
    assert.ok(ghCreateCall);
    assert.equal(ghCreateCall.args[2], '@angular-helpers/core@22.14.0');
    assert.ok(ghCreateCall.args.includes(path.resolve('/workspace', tarballRel)));
    assert.ok(ghCreateCall.args.includes(path.resolve('/workspace', checksumsRel)));
  });

  it('flushes published_packages and published_tarballs for earlier packages when a later package fails npm publish', async () => {
    const coreTarballRel = 'dist/release-tarballs/core/angular-helpers-core-22.14.0.tgz';
    const coreChecksumsRel = 'dist/release-tarballs/core/SHA256SUMS';
    const testingTarballRel = 'dist/release-tarballs/testing/angular-helpers-testing-22.14.0.tgz';
    const testingChecksumsRel = 'dist/release-tarballs/testing/SHA256SUMS';
    const aiTarballRel = 'dist/release-tarballs/ai/angular-helpers-ai-22.14.0.tgz';
    const aiChecksumsRel = 'dist/release-tarballs/ai/SHA256SUMS';

    const harness = createPublishHarness({
      packages: ['core', 'testing', 'ai'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.14.0' },
        testing: { name: '@angular-helpers/testing', version: '22.14.0' },
        ai: { name: '@angular-helpers/ai', version: '22.14.0' },
      },
      existingDist: ['core', 'testing', 'ai'],
      existingAssets: [
        coreTarballRel,
        coreChecksumsRel,
        testingTarballRel,
        testingChecksumsRel,
        aiTarballRel,
        aiChecksumsRel,
      ],
      onCommand(command, args, options) {
        if (command === 'npm' && args[0] === 'view') {
          return { code: 1, stdout: '', stderr: 'npm error code E404' };
        }
        if (command === 'npm' && args[0] === 'publish') {
          if (options?.cwd === path.resolve('/workspace', 'dist', 'core')) {
            return { code: 0, stdout: 'published core', stderr: '' };
          }
          return { code: 1, stdout: '', stderr: 'npm error code E503 Service Unavailable' };
        }
        if (command === 'gh' && args[0] === 'release' && args[1] === 'view') {
          return { code: 1, stdout: '', stderr: 'release not found' };
        }
        if (command === 'git' && args[0] === 'tag') {
          return { code: 0, stdout: '@angular-helpers/core@22.13.0', stderr: '' };
        }
        if (command === 'git' && args[0] === 'log') {
          return { code: 0, stdout: '', stderr: '' };
        }
        if (command === 'gh' && args[0] === 'release' && args[1] === 'create') {
          return { code: 0, stdout: 'created', stderr: '' };
        }
        throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
      },
    });

    await assert.rejects(
      () => main({ ...harness.options, targetPkg: 'all', isDryRun: false }),
      /Failed to publish @angular-helpers\/testing@22\.14\.0 \(exit 1\): npm error code E503 Service Unavailable/,
    );

    assert.deepEqual(harness.outputs, [
      { name: 'published_packages', value: 'core' },
      { name: 'published_tarballs', value: coreTarballRel },
    ]);
    assert.equal(
      harness.calls.some((c) => c.args.some((arg) => arg.includes('@angular-helpers/ai'))),
      false,
      'Expected fail-fast publish loop to stop before processing dependent packages.',
    );
  });

  it('flushes published_packages and published_tarballs when gh release create fails after npm publish succeeds', async () => {
    const coreTarballRel = 'dist/release-tarballs/core/angular-helpers-core-22.14.0.tgz';
    const coreChecksumsRel = 'dist/release-tarballs/core/SHA256SUMS';
    const testingTarballRel = 'dist/release-tarballs/testing/angular-helpers-testing-22.14.0.tgz';
    const testingChecksumsRel = 'dist/release-tarballs/testing/SHA256SUMS';

    const harness = createPublishHarness({
      packages: ['core', 'testing'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.14.0' },
        testing: { name: '@angular-helpers/testing', version: '22.14.0' },
      },
      existingDist: ['core', 'testing'],
      existingAssets: [coreTarballRel, coreChecksumsRel, testingTarballRel, testingChecksumsRel],
      onCommand(command, args) {
        if (command === 'npm' && args[0] === 'view') {
          return { code: 1, stdout: '', stderr: 'npm error code E404' };
        }
        if (command === 'npm' && args[0] === 'publish') {
          return { code: 0, stdout: 'published', stderr: '' };
        }
        if (command === 'gh' && args[0] === 'release' && args[1] === 'view') {
          return { code: 1, stdout: '', stderr: 'release not found' };
        }
        if (command === 'git' && args[0] === 'tag') {
          return { code: 0, stdout: '', stderr: '' };
        }
        if (command === 'git' && args[0] === 'log') {
          return { code: 0, stdout: '', stderr: '' };
        }
        if (command === 'gh' && args[0] === 'release' && args[1] === 'create') {
          if (args[2] === '@angular-helpers/core@22.14.0') {
            return { code: 0, stdout: 'created', stderr: '' };
          }
          return { code: 1, stdout: '', stderr: 'HTTP 502 Bad Gateway' };
        }
        throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
      },
    });

    await assert.rejects(
      () => main({ ...harness.options, targetPkg: 'all', isDryRun: false }),
      /Failed to create GitHub Release @angular-helpers\/testing@22\.14\.0 \(exit 1\): HTTP 502 Bad Gateway/,
    );

    assert.deepEqual(harness.outputs, [
      { name: 'published_packages', value: 'core,testing' },
      { name: 'published_tarballs', value: `${coreTarballRel},${testingTarballRel}` },
    ]);
  });

  it('aborts remaining packages and flushes published_tarballs when post-publish packument verification fails', async () => {
    const coreTarballRel = 'dist/release-tarballs/core/angular-helpers-core-22.14.0.tgz';
    const coreChecksumsRel = 'dist/release-tarballs/core/SHA256SUMS';
    const testingTarballRel = 'dist/release-tarballs/testing/angular-helpers-testing-22.14.0.tgz';
    const testingChecksumsRel = 'dist/release-tarballs/testing/SHA256SUMS';

    const harness = createPublishHarness({
      packages: ['core', 'testing'],
      manifests: {
        core: { name: '@angular-helpers/core', version: '22.14.0' },
        testing: { name: '@angular-helpers/testing', version: '22.14.0' },
      },
      existingDist: ['core', 'testing'],
      existingAssets: [coreTarballRel, coreChecksumsRel, testingTarballRel, testingChecksumsRel],
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            name: '@angular-helpers/core',
            readme: '',
            readmeFilename: '',
            versions: { '22.14.0': {} },
          }),
          { status: 200 },
        ),
      onCommand(command, args) {
        if (command === 'npm' && args[0] === 'view') {
          return { code: 1, stdout: '', stderr: 'npm error code E404' };
        }
        if (command === 'npm' && args[0] === 'publish') {
          return { code: 0, stdout: 'published', stderr: '' };
        }
        throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
      },
    });

    await assert.rejects(
      () => main({ ...harness.options, targetPkg: 'all', isDryRun: false }),
      /Post-publish packument verification failed for @angular-helpers\/core@22\.14\.0/,
    );

    assert.deepEqual(harness.outputs, [
      { name: 'published_packages', value: 'core' },
      { name: 'published_tarballs', value: coreTarballRel },
    ]);
    assert.equal(
      harness.calls.some((c) => c.args.some((arg) => arg.includes('@angular-helpers/testing'))),
      false,
    );
  });

  it('completes a batch publish with a -next prerelease before stable packages when prerelease top-level readme is empty', async () => {
    const aiTarballRel = 'dist/release-tarballs/ai/angular-helpers-ai-22.0.0-next.3.tgz';
    const aiChecksumsRel = 'dist/release-tarballs/ai/SHA256SUMS';
    const browserTarballRel =
      'dist/release-tarballs/browser-web-apis/angular-helpers-browser-web-apis-22.13.0.tgz';
    const browserChecksumsRel = 'dist/release-tarballs/browser-web-apis/SHA256SUMS';
    const schematicsTarballRel =
      'dist/release-tarballs/schematics/angular-helpers-schematics-1.0.3.tgz';
    const schematicsChecksumsRel = 'dist/release-tarballs/schematics/SHA256SUMS';

    const validReadme = [
      '# @angular-helpers',
      '',
      ...REQUIRED_README_DISCOVERY_URLS.map((url, idx) => `- [Link ${idx}](${url})`),
    ].join('\n');

    const harness = createPublishHarness({
      packages: ['ai', 'browser-web-apis', 'schematics'],
      manifests: {
        ai: { name: '@angular-helpers/ai', version: '22.0.0-next.3' },
        'browser-web-apis': { name: '@angular-helpers/browser-web-apis', version: '22.13.0' },
        schematics: { name: '@angular-helpers/schematics', version: '1.0.3' },
      },
      existingDist: ['ai', 'browser-web-apis', 'schematics'],
      existingAssets: [
        aiTarballRel,
        aiChecksumsRel,
        browserTarballRel,
        browserChecksumsRel,
        schematicsTarballRel,
        schematicsChecksumsRel,
      ],
      fetchImpl: async (url) => {
        const decodedName = decodeURIComponent(url.slice(url.lastIndexOf('/') + 1));
        if (decodedName === '@angular-helpers/ai') {
          return new Response(
            JSON.stringify({
              name: decodedName,
              readme: '',
              readmeFilename: '',
              versions: { '22.0.0-next.3': { name: decodedName, version: '22.0.0-next.3' } },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        const version = decodedName === '@angular-helpers/schematics' ? '1.0.3' : '22.13.0';
        return new Response(
          JSON.stringify({
            name: decodedName,
            readme: validReadme,
            readmeFilename: 'README.md',
            versions: { [version]: { name: decodedName, version } },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
      onCommand(command, args) {
        if (command === 'npm' && args[0] === 'view') {
          return { code: 1, stdout: '', stderr: 'npm error code E404' };
        }
        if (command === 'npm' && args[0] === 'publish') {
          return { code: 0, stdout: 'published', stderr: '' };
        }
        if (command === 'gh' && args[0] === 'release' && args[1] === 'view') {
          return { code: 1, stdout: '', stderr: 'release not found' };
        }
        if (command === 'git' && args[0] === 'tag') {
          return { code: 0, stdout: '', stderr: '' };
        }
        if (command === 'git' && args[0] === 'log') {
          return { code: 0, stdout: '', stderr: '' };
        }
        if (command === 'gh' && args[0] === 'release' && args[1] === 'create') {
          return { code: 0, stdout: 'created', stderr: '' };
        }
        throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
      },
    });

    const result = await main({ ...harness.options, targetPkg: 'all', isDryRun: false });

    assert.deepEqual(result.publishedPackages, ['ai', 'browser-web-apis', 'schematics']);
    assert.deepEqual(result.publishedTarballs, [
      aiTarballRel,
      browserTarballRel,
      schematicsTarballRel,
    ]);
    assert.equal(harness.warnings.length, 1);
    assert.match(harness.warnings[0], /@angular-helpers\/ai@22\.0\.0-next\.3/);
    assert.match(harness.warnings[0], /dist-tag: next/);
  });

  describe('resolveTargetPackages and targeted publishing', () => {
    it('resolves all, single, comma-separated, array, empty/none, and rejects unknown packages', () => {
      const ordered = ['core', 'worker-http', 'testing'];

      assert.deepEqual(resolveTargetPackages(undefined, ordered), ordered);
      assert.deepEqual(resolveTargetPackages('all', ordered), ordered);
      assert.deepEqual(resolveTargetPackages('worker-http', ordered), ['worker-http']);
      assert.deepEqual(resolveTargetPackages('testing, core, testing', ordered), [
        'core',
        'testing',
      ]);
      assert.deepEqual(resolveTargetPackages(['worker-http', 'core'], ordered), [
        'core',
        'worker-http',
      ]);
      assert.deepEqual(resolveTargetPackages('', ordered), []);
      assert.deepEqual(resolveTargetPackages('   ', ordered), []);
      assert.deepEqual(resolveTargetPackages('none', ordered), []);
      assert.deepEqual(resolveTargetPackages([], ordered), []);

      assert.throws(
        () => resolveTargetPackages('unknown-pkg', ordered),
        /Invalid TARGET_PACKAGE "unknown-pkg"/,
      );
      assert.throws(
        () => resolveTargetPackages('core,unknown-pkg', ordered),
        /Invalid TARGET_PACKAGE "core,unknown-pkg"/,
      );
      assert.throws(
        () => resolveTargetPackages('all,core', ordered),
        /Invalid TARGET_PACKAGE "all,core"/,
      );
    });

    it('only publishes targeted package A even when unrelated package B also has an unpublished version', async () => {
      const workerTarballRel =
        'dist/release-tarballs/worker-http/angular-helpers-worker-http-22.11.0.tgz';
      const workerChecksumsRel = 'dist/release-tarballs/worker-http/SHA256SUMS';
      const coreTarballRel = 'dist/release-tarballs/core/angular-helpers-core-22.11.0.tgz';
      const coreChecksumsRel = 'dist/release-tarballs/core/SHA256SUMS';

      const harness = createPublishHarness({
        packages: ['core', 'worker-http'],
        manifests: {
          core: { name: '@angular-helpers/core', version: '22.11.0' },
          'worker-http': { name: '@angular-helpers/worker-http', version: '22.11.0' },
        },
        existingDist: ['core', 'worker-http'],
        existingAssets: [coreTarballRel, coreChecksumsRel, workerTarballRel, workerChecksumsRel],
        onCommand(command, args) {
          if (command === 'npm' && args[0] === 'view') {
            return { code: 1, stdout: '', stderr: 'npm error code E404' };
          }
          if (command === 'npm' && args[0] === 'publish') {
            return { code: 0, stdout: 'published', stderr: '' };
          }
          if (command === 'gh' && args[0] === 'release' && args[1] === 'view') {
            return { code: 1, stdout: '', stderr: 'release not found' };
          }
          if (command === 'git' && args[0] === 'tag') {
            return { code: 0, stdout: '', stderr: '' };
          }
          if (command === 'git' && args[0] === 'log') {
            return { code: 0, stdout: '', stderr: '' };
          }
          if (command === 'gh' && args[0] === 'release' && args[1] === 'create') {
            return { code: 0, stdout: 'created', stderr: '' };
          }
          throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
        },
      });

      const result = await main({
        ...harness.options,
        targetPkg: 'worker-http',
        isDryRun: false,
      });

      assert.deepEqual(result.publishedPackages, ['worker-http']);
      assert.deepEqual(result.publishedTarballs, [workerTarballRel]);
      assert.deepEqual(harness.outputs, [
        { name: 'published_packages', value: 'worker-http' },
        { name: 'published_tarballs', value: workerTarballRel },
      ]);
      assert.equal(
        harness.calls.some((c) => c.args.some((arg) => arg.includes('@angular-helpers/core'))),
        false,
        'Expected unrelated @angular-helpers/core not to be queried or published.',
      );
    });

    it('publishes comma-separated multi-package targets in topological order while skipping untargeted packages', async () => {
      const coreTarballRel = 'dist/release-tarballs/core/angular-helpers-core-22.11.0.tgz';
      const coreChecksumsRel = 'dist/release-tarballs/core/SHA256SUMS';
      const testingTarballRel = 'dist/release-tarballs/testing/angular-helpers-testing-22.11.0.tgz';
      const testingChecksumsRel = 'dist/release-tarballs/testing/SHA256SUMS';

      const harness = createPublishHarness({
        packages: ['core', 'worker-http', 'testing'],
        manifests: {
          core: { name: '@angular-helpers/core', version: '22.11.0' },
          'worker-http': { name: '@angular-helpers/worker-http', version: '22.11.0' },
          testing: { name: '@angular-helpers/testing', version: '22.11.0' },
        },
        existingDist: ['core', 'worker-http', 'testing'],
        existingAssets: [coreTarballRel, coreChecksumsRel, testingTarballRel, testingChecksumsRel],
        onCommand(command, args) {
          if (command === 'npm' && args[0] === 'view') {
            return { code: 1, stdout: '', stderr: 'npm error code E404' };
          }
          if (command === 'npm' && args[0] === 'publish') {
            return { code: 0, stdout: 'published', stderr: '' };
          }
          if (command === 'gh' && args[0] === 'release' && args[1] === 'view') {
            return { code: 1, stdout: '', stderr: 'release not found' };
          }
          if (command === 'git' && args[0] === 'tag') {
            return { code: 0, stdout: '', stderr: '' };
          }
          if (command === 'git' && args[0] === 'log') {
            return { code: 0, stdout: '', stderr: '' };
          }
          if (command === 'gh' && args[0] === 'release' && args[1] === 'create') {
            return { code: 0, stdout: 'created', stderr: '' };
          }
          throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
        },
      });

      const result = await main({
        ...harness.options,
        targetPkg: 'testing,core',
        isDryRun: false,
      });

      assert.deepEqual(result.publishedPackages, ['core', 'testing']);
      assert.equal(
        harness.calls.some((c) =>
          c.args.some((arg) => arg.includes('@angular-helpers/worker-http')),
        ),
        false,
      );
    });

    it('exits cleanly without publishing anything when TARGET_PACKAGE is empty (fail-closed)', async () => {
      const harness = createPublishHarness({
        packages: ['core'],
        manifests: {
          core: { name: '@angular-helpers/core', version: '22.11.0' },
        },
        existingDist: ['core'],
        onCommand(command, args) {
          throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
        },
      });

      const result = await main({
        ...harness.options,
        targetPkg: '',
        isDryRun: false,
      });

      assert.deepEqual(result, { publishedPackages: [], publishedTarballs: [] });
      assert.deepEqual(harness.calls, []);
      assert.deepEqual(harness.outputs, [
        { name: 'published_packages', value: '' },
        { name: 'published_tarballs', value: '' },
      ]);
    });
  });
});
