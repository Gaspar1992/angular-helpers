import { PACKAGES, type PackageInfo } from '../../core/config/packages.data';
import { BLOG_POST_PACKAGE_OPT_OUT, type BlogPost } from '../models/blog-post.model';

function normalizePackageIdentifier(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^@angular-helpers\//, '');
}

/**
 * Returns true when the given `package` frontmatter value explicitly opts out of
 * rendering a package-specific install CTA (e.g. `package: none`).
 */
export function isPackageOptOut(value: string | null | undefined): boolean {
  if (!value) return false;
  return normalizePackageIdentifier(value) === BLOG_POST_PACKAGE_OPT_OUT;
}

/**
 * Resolves the primary related `@angular-helpers/*` package for a blog post.
 * Returns `null` immediately when `package` is explicitly opted out (`'none'`),
 * otherwise prefers an explicit frontmatter `package` field, then falls back to
 * matching article `tags` in order against `PackageInfo.name`.
 */
export function resolveRelatedPackage(
  post: Pick<BlogPost, 'package' | 'tags'> | null | undefined,
): PackageInfo | null {
  if (!post) return null;

  if (post.package) {
    if (isPackageOptOut(post.package)) {
      return null;
    }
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
