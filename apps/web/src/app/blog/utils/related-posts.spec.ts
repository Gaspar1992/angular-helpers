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

  it('returns previous same-language article and related article when on the newest post', () => {
    const newest = BLOG_POSTS[0];
    const items = getContinueReadingPosts(newest, BLOG_POSTS);
    const expectedPrevious = BLOG_POSTS.slice(1).find(
      (p) => (p.lang ?? 'en') === (newest.lang ?? 'en') && p.slug !== newest.alternateSlug,
    );

    expect(items).toHaveLength(2);
    expect(items[0].label).toBe('Previous article');
    expect(items[0].post.slug).toBe(expectedPrevious?.slug);
    expect(items[0].post.slug).not.toBe(newest.alternateSlug);
    expect(items[1].label).toBe('Related article');
    expect(items[1].post.slug).not.toBe(newest.slug);
    expect(items[1].post.slug).not.toBe(newest.alternateSlug);
  });

  it('recommends Spanish articles first with Spanish labels for all Spanish posts and never recommends the English twin', () => {
    const spanishPosts = BLOG_POSTS.filter((p) => p.lang === 'es');
    expect(spanishPosts.length).toBeGreaterThanOrEqual(12);

    for (const current of spanishPosts) {
      const items = getContinueReadingPosts(current, BLOG_POSTS);
      expect(items).toHaveLength(2);
      for (const item of items) {
        expect(item.post.lang).toBe('es');
        expect(item.post.slug).not.toBe(current.slug);
        expect(item.post.slug).not.toBe(current.alternateSlug);
      }
      expect(['Siguiente artículo', 'Artículo anterior']).toContain(items[0].label);
      expect(items[1].label).toBe('Artículo relacionado');
    }
  });

  it('falls back to other languages only when fewer than two same-language candidates exist and still excludes the twin', () => {
    const minimalPosts = [
      {
        slug: 'post-es',
        title: 'Post ES',
        publishedAt: '2026-12-25',
        lang: 'es' as const,
        alternateSlug: 'post-en',
        tags: ['core', 'signals'],
        excerpt: 'ES',
      },
      {
        slug: 'post-en',
        title: 'Post EN',
        publishedAt: '2026-12-25',
        lang: 'en' as const,
        alternateSlug: 'post-es',
        tags: ['core', 'signals'],
        excerpt: 'EN',
      },
      {
        slug: 'other-es',
        title: 'Other ES',
        publishedAt: '2026-12-24',
        lang: 'es' as const,
        tags: ['router'],
        excerpt: 'Other ES',
      },
      {
        slug: 'other-en',
        title: 'Other EN',
        publishedAt: '2026-12-23',
        lang: 'en' as const,
        tags: ['core', 'signals'],
        excerpt: 'Other EN',
      },
    ];

    const items = getContinueReadingPosts(minimalPosts[0], minimalPosts);
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({ post: minimalPosts[2], label: 'Artículo anterior' });
    expect(items[1]).toEqual({ post: minimalPosts[3], label: 'Artículo relacionado' });
    expect(items.map((i) => i.post.slug)).not.toContain('post-en');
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
