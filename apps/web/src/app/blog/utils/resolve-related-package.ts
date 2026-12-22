import { PACKAGES, type PackageInfo } from '../../core/config/packages.data';
import type { BlogPost } from '../models/blog-post.model';

function normalizePackageIdentifier(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^@angular-helpers\//, '');
}

/**
 * Resolves the primary related `@angular-helpers/*` package for a blog post.
 * Prefers an explicit frontmatter `package` field, then falls back to matching
 * article `tags` in order against `PackageInfo.name`.
 */
export function resolveRelatedPackage(
  post: Pick<BlogPost, 'package' | 'tags'> | null | undefined,
): PackageInfo | null {
  if (!post) return null;

  if (post.package) {
    const normalizedPkg = normalizePackageIdentifier(post.package);
    const directMatch = PACKAGES.find((pkg) => pkg.name.toLowerCase() === normalizedPkg);
    if (directMatch) return directMatch;
  }

  for (const tag of post.tags ?? []) {
    const normalizedTag = normalizePackageIdentifier(tag);
    const tagMatch = PACKAGES.find((pkg) => pkg.name.toLowerCase() === normalizedTag);
    if (tagMatch) return tagMatch;
  }

  return null;
}
