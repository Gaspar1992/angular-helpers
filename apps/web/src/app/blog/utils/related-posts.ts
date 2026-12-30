import { PACKAGES } from '../../core/config/packages.data';
import type { BlogPost, BlogPostLang } from '../models/blog-post.model';

export type ContinueReadingLabel =
  | 'Next article'
  | 'Previous article'
  | 'Related article'
  | 'Siguiente artículo'
  | 'Artículo anterior'
  | 'Artículo relacionado';

export interface ContinueReadingItem {
  readonly post: BlogPost;
  readonly label: ContinueReadingLabel;
}

const PACKAGE_NAMES = new Set(PACKAGES.map((pkg) => pkg.name.toLowerCase()));
const GENERIC_TAGS = new Set(['angular']);

function localizeLabel(
  kind: 'next' | 'previous' | 'related',
  lang: BlogPostLang,
): ContinueReadingLabel {
  if (lang === 'es') {
    if (kind === 'next') return 'Siguiente artículo';
    if (kind === 'previous') return 'Artículo anterior';
    return 'Artículo relacionado';
  }
  if (kind === 'next') return 'Next article';
  if (kind === 'previous') return 'Previous article';
  return 'Related article';
}

function getPostLang(post: Pick<BlogPost, 'lang'>): BlogPostLang {
  return post.lang === 'es' ? 'es' : 'en';
}

function scoreTagOverlap(sourceTags: ReadonlySet<string>, candidate: BlogPost): number {
  let score = 0;
  for (const rawTag of candidate.tags) {
    const tag = rawTag.trim().toLowerCase();
    if (!sourceTags.has(tag)) continue;
    if (PACKAGE_NAMES.has(tag)) {
      score += 3;
    } else if (GENERIC_TAGS.has(tag)) {
      score += 0.5;
    } else {
      score += 1.5;
    }
  }
  return score;
}

/**
 * Returns up to two follow-up articles for the "Continue reading" section:
 * 1. The next same-language chronological post (or previous same-language chronological post if already on the newest article).
 * 2. The closest tag-matched same-language related post (excluding the current post, its translation twin, and the chronological pick).
 * Falls back to other languages only when fewer than two same-language candidates exist.
 */
export function getContinueReadingPosts(
  current: Pick<BlogPost, 'slug' | 'tags' | 'lang' | 'alternateSlug'>,
  posts: readonly BlogPost[],
): readonly ContinueReadingItem[] {
  if (posts.length === 0) return [];

  const currentLang = getPostLang(current);
  const result: ContinueReadingItem[] = [];
  const excludedSlugs = new Set<string>([current.slug]);
  if (current.alternateSlug) {
    excludedSlugs.add(current.alternateSlug);
  }
  for (const post of posts) {
    if (post.alternateSlug === current.slug) {
      excludedSlugs.add(post.slug);
    }
  }

  const sameLangWithCurrent = posts.filter(
    (post) =>
      post.slug === current.slug ||
      (!excludedSlugs.has(post.slug) && getPostLang(post) === currentLang),
  );
  const currentIndex = sameLangWithCurrent.findIndex((post) => post.slug === current.slug);

  if (currentIndex > 0) {
    const nextPost = sameLangWithCurrent[currentIndex - 1];
    result.push({ post: nextPost, label: localizeLabel('next', currentLang) });
    excludedSlugs.add(nextPost.slug);
  } else if (currentIndex === 0 && sameLangWithCurrent.length > 1) {
    const previousPost = sameLangWithCurrent[1];
    result.push({ post: previousPost, label: localizeLabel('previous', currentLang) });
    excludedSlugs.add(previousPost.slug);
  }

  const sourceTags = new Set(current.tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean));

  const rankCandidates = (pool: readonly BlogPost[]) =>
    pool
      .map((post, index) => ({
        post,
        index,
        score: scoreTagOverlap(sourceTags, post),
      }))
      .filter((entry) => !excludedSlugs.has(entry.post.slug))
      .sort((a, b) => b.score - a.score || a.index - b.index);

  const sameLangCandidates = rankCandidates(
    posts.filter((post) => getPostLang(post) === currentLang),
  );
  for (const candidate of sameLangCandidates) {
    if (result.length >= 2) break;
    result.push({ post: candidate.post, label: localizeLabel('related', currentLang) });
    excludedSlugs.add(candidate.post.slug);
  }

  if (result.length < 2) {
    const fallbackCandidates = rankCandidates(
      posts.filter((post) => getPostLang(post) !== currentLang),
    );
    for (const candidate of fallbackCandidates) {
      if (result.length >= 2) break;
      result.push({ post: candidate.post, label: localizeLabel('related', currentLang) });
      excludedSlugs.add(candidate.post.slug);
    }
  }

  return result;
}
