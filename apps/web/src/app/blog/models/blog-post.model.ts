/**
 * Explicit `package` frontmatter value that opts a monorepo-wide blog post out of
 * rendering a single-package install CTA card.
 */
export const BLOG_POST_PACKAGE_OPT_OUT = 'none' as const;

type BlogPostPackage = (string & {}) | typeof BLOG_POST_PACKAGE_OPT_OUT;

export interface BlogPost {
  slug: string;
  title: string;
  publishedAt: string;
  tags: string[];
  excerpt: string;
  readingTimeMinutes?: number;
  /**
   * Primary `@angular-helpers/*` package for this post, or `'none'` to explicitly
   * opt out of rendering a package-specific install switcher.
   */
  package?: BlogPostPackage;
  /**
   * Optional spotlight card slug (e.g. `'core-router'`, `'openlayers-webgl'`) that
   * overrides the default package-derived Open Graph / Twitter / JSON-LD image.
   */
  spotlightImage?: string;
}
