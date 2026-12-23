import { PACKAGES } from '../../core/config/packages.data';
import type { BlogPost } from '../models/blog-post.model';

export interface ContinueReadingItem {
  readonly post: BlogPost;
  readonly label: 'Next article' | 'Previous article' | 'Related article';
}

const PACKAGE_NAMES = new Set(PACKAGES.map((pkg) => pkg.name.toLowerCase()));
const GENERIC_TAGS = new Set(['angular']);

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
 * 1. The next chronological post (or previous chronological post if already on the newest article).
 * 2. The closest tag-matched related post (excluding the current and chronological posts).
 */
export function getContinueReadingPosts(
  current: Pick<BlogPost, 'slug' | 'tags'>,
  posts: readonly BlogPost[],
): readonly ContinueReadingItem[] {
  if (posts.length === 0) return [];

  const result: ContinueReadingItem[] = [];
  const usedSlugs = new Set<string>([current.slug]);
  const currentIndex = posts.findIndex((post) => post.slug === current.slug);

  if (currentIndex > 0) {
    const nextPost = posts[currentIndex - 1];
    result.push({ post: nextPost, label: 'Next article' });
    usedSlugs.add(nextPost.slug);
  } else if (currentIndex === 0 && posts.length > 1) {
    const previousPost = posts[1];
    result.push({ post: previousPost, label: 'Previous article' });
    usedSlugs.add(previousPost.slug);
  }

  const sourceTags = new Set(current.tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean));

  const candidates = posts
    .map((post, index) => ({
      post,
      index,
      score: scoreTagOverlap(sourceTags, post),
    }))
    .filter((entry) => !usedSlugs.has(entry.post.slug))
    .sort((a, b) => b.score - a.score || a.index - b.index);

  for (const candidate of candidates) {
    if (result.length >= 2) break;
    result.push({ post: candidate.post, label: 'Related article' });
    usedSlugs.add(candidate.post.slug);
  }

  return result;
}
