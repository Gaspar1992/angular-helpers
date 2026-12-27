import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolve } from 'node:path';
import {
  discoverPublicPackages,
  scanForCommittedSecrets,
  validatePublishedPostsRegistry,
  verifyLinkedInLive,
  type FetchLike,
  type PublishedPostsRegistry,
} from './verify-linkedin-integration.ts';

const ALLOWED_PACKAGES = new Set([
  '@angular-helpers/ai',
  '@angular-helpers/browser-web-apis',
  '@angular-helpers/core',
  '@angular-helpers/openlayers',
  '@angular-helpers/schematics',
  '@angular-helpers/security',
  '@angular-helpers/storage',
  '@angular-helpers/testing',
  '@angular-helpers/worker-http',
  '@angular-helpers/yjs',
]);

describe('discoverPublicPackages', () => {
  it('discovers all 10 published @angular-helpers/* packages including schematics', () => {
    const packages = discoverPublicPackages(resolve(process.cwd()));
    assert.equal(packages.size, 10);
    assert.equal(packages.has('@angular-helpers/ai'), true);
    assert.equal(packages.has('@angular-helpers/core'), true);
    assert.equal(packages.has('@angular-helpers/browser-web-apis'), true);
    assert.equal(packages.has('@angular-helpers/schematics'), true);
  });
});

describe('validatePublishedPostsRegistry', () => {
  it('accepts an empty registry with null organizationUrn', () => {
    const issues = validatePublishedPostsRegistry(
      {
        $schema: './published-posts.schema.json',
        organizationUrn: null,
        posts: [],
      },
      ALLOWED_PACKAGES,
    );
    assert.deepEqual(issues, []);
  });

  it('accepts valid bilingual English and Spanish posts for public packages', () => {
    const issues = validatePublishedPostsRegistry(
      {
        organizationUrn: 'urn:li:organization:12345678',
        posts: [
          {
            postUrn: 'urn:li:share:7300000000000000001',
            language: 'en',
            targetPackage: '@angular-helpers/browser-web-apis',
            publishedAt: '2026-12-21T18:00:00Z',
            authorType: 'organization',
            title: 'Signal-first Browser Web APIs',
            url: 'https://www.linkedin.com/feed/update/urn:li:share:7300000000000000001/',
            approvedBy: 'grodriguez1992',
          },
          {
            postUrn: 'urn:li:ugcPost:7300000000000000002',
            language: 'es',
            targetPackage: '@angular-helpers/schematics',
            publishedAt: '2026-12-21',
            authorType: 'member',
          },
        ],
      },
      ALLOWED_PACKAGES,
    );
    assert.deepEqual(issues, []);
  });

  it('rejects unknown packages and invalid fields', () => {
    const issues = validatePublishedPostsRegistry(
      {
        organizationUrn: 'not-a-urn',
        posts: [
          {
            postUrn: 'urn:li:invalid:123',
            language: 'fr',
            targetPackage: '@angular-helpers/unknown-pkg',
            publishedAt: '2026-02-30',
            authorType: 'bot',
          },
        ],
      },
      ALLOWED_PACKAGES,
    );

    const fields = issues.map((issue) => issue.field);
    assert.equal(fields.includes('organizationUrn'), true);
    assert.equal(fields.includes('posts[0].postUrn'), true);
    assert.equal(fields.includes('posts[0].language'), true);
    assert.equal(fields.includes('posts[0].targetPackage'), true);
    assert.equal(fields.includes('posts[0].publishedAt'), true);
    assert.equal(fields.includes('posts[0].authorType'), true);
  });

  it('rejects duplicate postUrn entries', () => {
    const issues = validatePublishedPostsRegistry(
      {
        organizationUrn: 'urn:li:organization:12345678',
        posts: [
          {
            postUrn: 'urn:li:share:7300000000000000001',
            language: 'en',
            targetPackage: '@angular-helpers/core',
            publishedAt: '2026-12-21',
            authorType: 'organization',
          },
          {
            postUrn: 'urn:li:share:7300000000000000001',
            language: 'es',
            targetPackage: '@angular-helpers/core',
            publishedAt: '2026-12-21',
            authorType: 'organization',
          },
        ],
      },
      ALLOWED_PACKAGES,
    );

    assert.equal(issues.length, 1);
    assert.match(issues[0]!.message, /Duplicate postUrn/);
  });
});

describe('scanForCommittedSecrets', () => {
  it('flags Bearer tokens and OAuth secret fields', () => {
    const issues = scanForCommittedSecrets('{"access_token": "Bearer abcdefghijklmnop123456"}');
    assert.equal(issues.length >= 2, true);
  });

  it('returns no issues for clean registry JSON', () => {
    const issues = scanForCommittedSecrets(
      JSON.stringify({ organizationUrn: null, posts: [] }, null, 2),
    );
    assert.deepEqual(issues, []);
  });
});

describe('verifyLinkedInLive', () => {
  it('passes all 6 required endpoints when API returns HTTP 200', async () => {
    const calledUrls: string[] = [];
    const mockFetch: FetchLike = async (url) => {
      calledUrls.push(url);
      if (url.includes('/v2/organizationAcls')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              elements: [{ organization: 'urn:li:organization:99887766' }],
            }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ elements: [] }),
      };
    };

    const registry: PublishedPostsRegistry = {
      organizationUrn: null,
      posts: [
        {
          postUrn: 'urn:li:share:7300000000000000001',
          language: 'en',
          targetPackage: '@angular-helpers/core',
          publishedAt: '2026-12-21T18:00:00Z',
          authorType: 'organization',
        },
      ],
    };

    const summary = await verifyLinkedInLive({
      accessToken: 'test-token',
      registry,
      fetchImpl: mockFetch,
    });

    assert.equal(summary.ok, true);
    assert.equal(summary.organizationUrn, 'urn:li:organization:99887766');
    assert.deepEqual(
      summary.checks.map((check) => check.action),
      [
        'GET_COMPANY_INFO',
        'GET_ORG_PAGE_STATS',
        'GET_SHARE_STATS',
        'GET_NETWORK_SIZE',
        'GET_POST_CONTENT',
        'LIST_REACTIONS',
      ],
    );
    assert.equal(
      summary.checks.every((check) => check.status === 'pass'),
      true,
    );
    assert.equal(calledUrls.length, 6);
  });

  it('fails clearly when GET_COMPANY_INFO returns HTTP 403 missing r_organization_admin', async () => {
    const mockFetch: FetchLike = async () => ({
      ok: false,
      status: 403,
      text: async () =>
        JSON.stringify({
          message:
            "Forbidden. You don't have permission to access organization ACLs. Ensure you have the r_organization_admin scope.",
        }),
    });

    const summary = await verifyLinkedInLive({
      accessToken: 'test-token',
      registry: { organizationUrn: null, posts: [] },
      fetchImpl: mockFetch,
    });

    assert.equal(summary.ok, false);
    assert.equal(summary.checks[0]?.action, 'GET_COMPANY_INFO');
    assert.equal(summary.checks[0]?.status, 'fail');
    assert.equal(summary.checks[0]?.httpStatus, 403);
    assert.match(summary.checks[0]?.message ?? '', /r_organization_admin/);
  });
});
