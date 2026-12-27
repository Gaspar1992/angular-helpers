import { describe, it, expect } from 'vitest';
import { BLOG_POSTS } from '../config/posts.data';
import { getContinueReadingPosts } from './related-posts';

describe('getContinueReadingPosts', () => {
  it('returns next chronological post and closest tag-matched related post for middle articles', () => {
    const currentIndex = BLOG_POSTS.findIndex((p) => p.slug === 'worker-http-performance-boost');
    expect(currentIndex).toBeGreaterThan(0);
    const current = BLOG_POSTS[currentIndex];
    const items = getContinueReadingPosts(current, BLOG_POSTS);

    expect(items).toHaveLength(2);
    expect(items[0].label).toBe('Next article');
    expect(items[0].post.slug).toBe(BLOG_POSTS[currentIndex - 1].slug);
    expect(items[1].label).toBe('Related article');
    expect(items[1].post.slug).not.toBe(current.slug);
    expect(items[1].post.slug).not.toBe(items[0].post.slug);
    expect(items[1].post.tags.map((t) => t.toLowerCase())).toContain('worker-http');
  });

  it('returns previous article and related article when on the newest post', () => {
    const newest = BLOG_POSTS[0];
    const items = getContinueReadingPosts(newest, BLOG_POSTS);

    expect(items).toHaveLength(2);
    expect(items[0].label).toBe('Previous article');
    expect(items[0].post.slug).toBe(BLOG_POSTS[1].slug);
    expect(items[1].label).toBe('Related article');
    expect(items[1].post.slug).not.toBe(newest.slug);
  });

  it('returns up to two related articles for a slug not in the list', () => {
    const items = getContinueReadingPosts(
      { slug: 'synthetic-post', tags: ['yjs', 'signals'] },
      BLOG_POSTS,
    );

    expect(items).toHaveLength(2);
    expect(items[0].label).toBe('Related article');
    expect(items[0].post.slug).toBe('yjs-collaborative-signals-and-multi-doc-di');
  });

  it('returns an empty array when posts list is empty', () => {
    expect(getContinueReadingPosts({ slug: 'a', tags: [] }, [])).toEqual([]);
  });
});
