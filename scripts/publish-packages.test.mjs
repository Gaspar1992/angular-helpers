import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildGhReleaseArgs,
  buildNpmPublishArgs,
  isPrereleaseVersion,
  resolveNpmDistTag,
} from './publish-packages.mjs';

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
  });

  describe('buildGhReleaseArgs', () => {
    it('omits --prerelease for stable releases with and without prevTag', () => {
      assert.deepEqual(
        buildGhReleaseArgs({
          tag: '@angular-helpers/core@22.13.0',
          releaseHeader: 'notes',
          prevTag: '@angular-helpers/core@22.12.0',
          isPrerelease: false,
        }),
        [
          'release',
          'create',
          '@angular-helpers/core@22.13.0',
          '--title',
          '@angular-helpers/core@22.13.0',
          '--notes',
          'notes',
          '--generate-notes',
          '--notes-start-tag',
          '@angular-helpers/core@22.12.0',
        ],
      );

      assert.deepEqual(
        buildGhReleaseArgs({
          tag: '@angular-helpers/core@22.13.0',
          releaseHeader: 'notes',
          prevTag: '',
          isPrerelease: false,
        }),
        [
          'release',
          'create',
          '@angular-helpers/core@22.13.0',
          '--title',
          '@angular-helpers/core@22.13.0',
          '--notes',
          'notes',
          '--generate-notes',
        ],
      );
    });

    it('includes --prerelease for prereleases with and without prevTag', () => {
      assert.deepEqual(
        buildGhReleaseArgs({
          tag: '@angular-helpers/core@22.13.0-next.0',
          releaseHeader: 'notes',
          prevTag: '@angular-helpers/core@22.12.0',
          isPrerelease: true,
        }),
        [
          'release',
          'create',
          '@angular-helpers/core@22.13.0-next.0',
          '--title',
          '@angular-helpers/core@22.13.0-next.0',
          '--notes',
          'notes',
          '--generate-notes',
          '--notes-start-tag',
          '@angular-helpers/core@22.12.0',
          '--prerelease',
        ],
      );

      assert.deepEqual(
        buildGhReleaseArgs({
          tag: '@angular-helpers/core@22.13.0-next.0',
          releaseHeader: 'notes',
          prevTag: '',
          isPrerelease: true,
        }),
        [
          'release',
          'create',
          '@angular-helpers/core@22.13.0-next.0',
          '--title',
          '@angular-helpers/core@22.13.0-next.0',
          '--notes',
          'notes',
          '--generate-notes',
          '--prerelease',
        ],
      );
    });
  });
});
