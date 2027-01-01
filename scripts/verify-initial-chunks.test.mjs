import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { verifyInitialChunks } from './verify-initial-chunks.mjs';

const MAIN_ENTRY = 'apps/web/src/main.ts';
const LOCALE_SERVICE = 'apps/web/src/app/core/services/locale.service.ts';
const BLOG_POSTS = 'apps/web/src/app/blog/config/posts.data.ts';
const BLOG_ROUTES = 'apps/web/src/app/blog/blog.routes.ts';

describe('initial bundle chunk boundary verification', () => {
  it('passes when locale.service.ts has no static edge to posts.data.ts and posts.data.ts stays in lazy chunks', () => {
    const stats = {
      inputs: {
        [LOCALE_SERVICE]: {
          bytes: 8000,
          imports: [{ path: 'node_modules/@angular/core/index.mjs', kind: 'import-statement' }],
        },
      },
      outputs: {
        'main-HASH.js': {
          entryPoint: MAIN_ENTRY,
          bytes: 735_000,
          imports: [{ path: 'chunk-LAZY-BLOG.js', kind: 'dynamic-import' }],
          inputs: {
            [MAIN_ENTRY]: { bytesInOutput: 1200 },
            [LOCALE_SERVICE]: { bytesInOutput: 8000 },
          },
        },
        'chunk-LAZY-BLOG.js': {
          entryPoint: BLOG_ROUTES,
          bytes: 38_000,
          inputs: {
            [BLOG_ROUTES]: { bytesInOutput: 1500 },
            [BLOG_POSTS]: { bytesInOutput: 34_000 },
          },
        },
      },
    };

    const result = verifyInitialChunks(stats);
    assert.deepEqual(result.errors, []);
    assert.equal(result.summary.mainChunk, 'main-HASH.js');
    assert.deepEqual(result.summary.lazyBlogPostsChunks, ['chunk-LAZY-BLOG.js']);
  });

  it('fails when locale.service.ts statically imports posts.data.ts and main bundles posts.data.ts', () => {
    const stats = {
      inputs: {
        [LOCALE_SERVICE]: {
          bytes: 8000,
          imports: [{ path: BLOG_POSTS, kind: 'import-statement' }],
        },
      },
      outputs: {
        'main-HASH.js': {
          entryPoint: MAIN_ENTRY,
          bytes: 771_000,
          imports: [],
          inputs: {
            [MAIN_ENTRY]: { bytesInOutput: 1200 },
            [LOCALE_SERVICE]: { bytesInOutput: 8000 },
            [BLOG_POSTS]: { bytesInOutput: 34_000 },
          },
        },
      },
    };

    const { errors } = verifyInitialChunks(stats);
    assert.equal(
      errors.some((err) => err.includes('static import edge(s) (import-statement)')),
      true,
    );
    assert.equal(
      errors.some((err) =>
        err.includes('Initial bundle chunk (main-HASH.js) unexpectedly bundles'),
      ),
      true,
    );
    assert.equal(
      errors.some((err) => err.includes('Could not locate') && err.includes('lazy browser chunk')),
      true,
    );
  });

  it('fails when a statically imported initial chunk bundles posts.data.ts', () => {
    const stats = {
      inputs: {
        [LOCALE_SERVICE]: {
          bytes: 8000,
          imports: [],
        },
      },
      outputs: {
        'main-HASH.js': {
          entryPoint: MAIN_ENTRY,
          bytes: 700_000,
          imports: [{ path: 'chunk-SHARED-INITIAL.js', kind: 'import-statement' }],
          inputs: {
            [MAIN_ENTRY]: { bytesInOutput: 1200 },
            [LOCALE_SERVICE]: { bytesInOutput: 8000 },
          },
        },
        'chunk-SHARED-INITIAL.js': {
          bytes: 36_000,
          imports: [],
          inputs: {
            [BLOG_POSTS]: { bytesInOutput: 34_000 },
          },
        },
      },
    };

    const { errors } = verifyInitialChunks(stats);
    assert.equal(
      errors.some((err) =>
        err.includes('Initial bundle chunk (chunk-SHARED-INITIAL.js) unexpectedly bundles'),
      ),
      true,
    );
  });

  it('fails when required modules or chunks are missing from stats', () => {
    const { errors } = verifyInitialChunks({ inputs: {}, outputs: {} });
    assert.equal(errors.length, 3);
  });
});
