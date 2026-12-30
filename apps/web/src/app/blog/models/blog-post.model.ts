/**
 * Explicit `package` frontmatter value that opts a monorepo-wide blog post out of
 * rendering a single-package install CTA card.
 */
export const BLOG_POST_PACKAGE_OPT_OUT = 'none' as const;

type BlogPostPackage = (string & {}) | typeof BLOG_POST_PACKAGE_OPT_OUT;

export type BlogPostLang = 'en' | 'es';

export type BlogPostChannel = 'stable' | 'next' | 'experimental';

export interface BlogPost {
  slug: string;
  title: string;
  publishedAt: string;
  tags: string[];
  excerpt: string;
  /**
   * Optional BCP-47 language code for the article. Omitted values default to `'en'`.
   */
  lang?: BlogPostLang;
  /**
   * Optional slug of the translated counterpart (e.g. EN <-> ES) used for reciprocal
   * `hreflang` links, in-article language switching, and recommendation filtering.
   */
  alternateSlug?: string;
  /**
   * Release channel for the article. Omitted values default to `'stable'`.
   * Only `'stable'` posts are syndicated to RSS and JSON feeds.
   */
  channel?: BlogPostChannel;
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
