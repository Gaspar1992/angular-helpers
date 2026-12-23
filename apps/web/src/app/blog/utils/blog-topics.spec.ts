import { describe, it, expect } from 'vitest';
import { PACKAGES } from '../../core/config/packages.data';
import { BLOG_POSTS } from '../config/posts.data';
import {
  BLOG_TOPICS,
  buildBlogTopics,
  getTagFilterQueryParams,
  normalizeTopic,
} from './blog-topics';

describe('blog-topics', () => {
  it('includes All with total count, all packages present in posts, and top-frequency tags', () => {
    expect(BLOG_TOPICS[0]).toEqual({
      label: 'All',
      value: 'all',
      count: BLOG_POSTS.length,
    });

    const values = new Set(BLOG_TOPICS.map((t) => t.value));
    for (const requiredTag of [
      'signals',
      'release',
      'web-workers',
      'performance',
      'yjs',
      'testing',
    ]) {
      expect(values.has(requiredTag)).toBe(true);
    }

    for (const pkg of PACKAGES) {
      const hasPost = BLOG_POSTS.some((post) =>
        post.tags.some((t) => t.toLowerCase() === pkg.name.toLowerCase()),
      );
      if (hasPost) {
        expect(values.has(pkg.name.toLowerCase())).toBe(true);
      }
    }

    const signalsTopic = BLOG_TOPICS.find((t) => t.value === 'signals');
    const expectedSignalsCount = BLOG_POSTS.filter((p) =>
      p.tags.some((t) => t.toLowerCase() === 'signals'),
    ).length;
    expect(signalsTopic?.count).toBe(expectedSignalsCount);
  });

  it('deduplicates repeated tags on a single post when counting', () => {
    const topics = buildBlogTopics(
      [
        {
          slug: 'a',
          title: 'A',
          publishedAt: '2026-01-01',
          tags: ['signals', 'Signals', 'core'],
          excerpt: 'A',
        },
      ],
      PACKAGES,
    );

    const signals = topics.find((t) => t.value === 'signals');
    expect(signals?.count).toBe(1);
  });

  it('normalizes valid topics and falls back to all for unknown values', () => {
    expect(normalizeTopic('SIGNALS')).toBe('signals');
    expect(normalizeTopic('  yjs  ')).toBe('yjs');
    expect(normalizeTopic('nonexistent-tag')).toBe('all');
    expect(normalizeTopic(null)).toBe('all');
  });

  it('routes topic chips to ?topic= and non-topic tags to ?q=', () => {
    expect(getTagFilterQueryParams('worker-http')).toEqual({ topic: 'worker-http' });
    expect(getTagFilterQueryParams('Signals')).toEqual({ topic: 'signals' });
    expect(getTagFilterQueryParams('zero-copy')).toEqual({ q: 'zero-copy' });
    expect(getTagFilterQueryParams('transferables')).toEqual({ q: 'transferables' });
  });
});
