import { PACKAGES, type PackageInfo } from '../../core/config/packages.data';
import { BLOG_POSTS } from '../config/posts.data';
import type { BlogPost } from '../models/blog-post.model';

export interface BlogTopicItem {
  readonly label: string;
  readonly value: string;
  readonly count: number;
}

const TOP_FREQUENCY_LIMIT = 7;

export function buildBlogTopics(
  posts: readonly BlogPost[],
  packages: readonly PackageInfo[] = PACKAGES,
): readonly BlogTopicItem[] {
  const tagCounts = new Map<string, number>();

  for (const post of posts) {
    const uniquePostTags = new Set(
      post.tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean),
    );
    for (const tag of uniquePostTags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }

  const packageTagNames = new Set(packages.map((pkg) => pkg.name.trim().toLowerCase()));
  const packageTags = packages
    .map((pkg) => pkg.name.trim().toLowerCase())
    .filter((name) => (tagCounts.get(name) ?? 0) > 0);

  const sortedNonPackageTagCounts = [...tagCounts.entries()]
    .filter(([tag]) => !packageTagNames.has(tag))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const topCutoff =
    sortedNonPackageTagCounts[
      Math.min(TOP_FREQUENCY_LIMIT, sortedNonPackageTagCounts.length) - 1
    ]?.[1] ?? 1;
  const topFrequencyTags = sortedNonPackageTagCounts
    .filter(([, count]) => count >= topCutoff)
    .map(([tag]) => tag);

  const includedTags = Array.from(new Set([...topFrequencyTags, ...packageTags])).sort(
    (a, b) => (tagCounts.get(b) ?? 0) - (tagCounts.get(a) ?? 0) || a.localeCompare(b),
  );

  return [
    { label: 'All', value: 'all', count: posts.length },
    ...includedTags.map((tag) => ({
      label: tag,
      value: tag,
      count: tagCounts.get(tag) ?? 0,
    })),
  ];
}

export const BLOG_TOPICS: readonly BlogTopicItem[] = buildBlogTopics(BLOG_POSTS, PACKAGES);

export type BlogTopic = string;

const VALID_TOPICS = new Set<string>(BLOG_TOPICS.map((t) => t.value));

export function normalizeTopic(raw: string | null): BlogTopic {
  if (!raw) return 'all';
  const normalized = raw.trim().toLowerCase();
  return VALID_TOPICS.has(normalized) ? normalized : 'all';
}

export function getTagFilterQueryParams(tag: string): { topic: string } | { q: string } {
  const trimmed = tag.trim();
  const normalized = trimmed.toLowerCase();
  if (normalized !== 'all' && VALID_TOPICS.has(normalized)) {
    return { topic: normalized };
  }
  return { q: trimmed };
}
