export interface LibraryEntryPoint {
  pkg: string;
  entryPoint: string;
  file: string;
}

export interface LibraryDocsRegistration {
  file: string;
  corpus: string;
}

export interface DocsCoverageIssue {
  message: string;
  file: string;
}

export interface ExportCoverageResult {
  checkedRuntimeExports: number;
  verifiedEntryPoints: number;
  skippedAllowlistedEntryPoints: number;
  skippedAllowlistedLibraries: string[];
  unregisteredLibraries: string[];
  issues: DocsCoverageIssue[];
}

export interface CheckExportCoverageOptions {
  entryPoints: readonly LibraryEntryPoint[];
  docsByLibrary: Readonly<Record<string, LibraryDocsRegistration | undefined>>;
  undocumentedLibraries?: ReadonlySet<string>;
  getEntryPointExports: (entryPoint: LibraryEntryPoint) => readonly string[] | null;
  isExcludedSymbol?: (entryPoint: string, symbolName: string) => boolean;
}

/**
 * Verifies that every discovered workspace library entry point is registered in
 * `DOCS_BY_LIBRARY` (unless explicitly allowlisted in `UNDOCUMENTED_LIBRARIES`)
 * and that all non-excluded public runtime exports are documented.
 */
export function checkLibraryExportCoverage(
  options: CheckExportCoverageOptions,
): ExportCoverageResult {
  const {
    entryPoints,
    docsByLibrary,
    undocumentedLibraries = new Set<string>(),
    getEntryPointExports,
    isExcludedSymbol,
  } = options;

  let checkedRuntimeExports = 0;
  let verifiedEntryPoints = 0;
  let skippedAllowlistedEntryPoints = 0;
  const skippedAllowlistedLibraries = new Set<string>();
  const unregisteredLibraries = new Set<string>();
  const issues: DocsCoverageIssue[] = [];

  for (const ep of entryPoints) {
    const dataset = docsByLibrary[ep.pkg];
    if (!dataset) {
      if (undocumentedLibraries.has(ep.pkg)) {
        skippedAllowlistedEntryPoints++;
        skippedAllowlistedLibraries.add(ep.pkg);
        continue;
      }

      if (!unregisteredLibraries.has(ep.pkg)) {
        unregisteredLibraries.add(ep.pkg);
        issues.push({
          message: `Library "${ep.pkg}" discovered under libs/ is not registered in DOCS_BY_LIBRARY (add it to DOCS_BY_LIBRARY or explicitly opt it out via UNDOCUMENTED_LIBRARIES)`,
          file: 'scripts/verify-docs-consistency.ts',
        });
      }
      continue;
    }

    const runtimeExports = getEntryPointExports(ep);
    if (runtimeExports === null) {
      issues.push({
        message: `Could not load entry point source file: ${ep.file}`,
        file: ep.file,
      });
      continue;
    }

    verifiedEntryPoints++;

    for (const symbolName of runtimeExports) {
      if (isExcludedSymbol?.(ep.entryPoint, symbolName)) {
        continue;
      }

      checkedRuntimeExports++;
      const escaped = symbolName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const symbolPattern = new RegExp(`\\b${escaped}\\b`);
      if (!symbolPattern.test(dataset.corpus)) {
        issues.push({
          message: `Public runtime export "${symbolName}" from "@angular-helpers/${ep.entryPoint}" is not documented in ${dataset.file}`,
          file: dataset.file,
        });
      }
    }
  }

  return {
    checkedRuntimeExports,
    verifiedEntryPoints,
    skippedAllowlistedEntryPoints,
    skippedAllowlistedLibraries: [...skippedAllowlistedLibraries].sort(),
    unregisteredLibraries: [...unregisteredLibraries].sort(),
    issues,
  };
}

export interface BlogPostCoverageEntry {
  slug: string;
  lang?: 'en' | 'es';
  channel?: 'stable' | 'next' | 'experimental';
  alternateSlug?: string;
  package?: string | null;
  tags: readonly string[];
}

export interface BilingualBlogCoverageResult {
  checkedStablePackages: number;
  checkedAlternateLinks: number;
  coveredPackagesByLang: {
    en: string[];
    es: string[];
  };
  issues: DocsCoverageIssue[];
}

export interface CheckBilingualBlogCoverageOptions {
  posts: readonly BlogPostCoverageEntry[];
  stablePackages: readonly string[];
  resolvePackage: (post: BlogPostCoverageEntry) => string | null;
  postsFile?: string;
}

/**
 * Verifies that every non-experimental published package has at least one stable
 * English post and one stable Spanish post, and that every declared `alternateSlug`
 * points to a valid reciprocal counterpart in the opposite language.
 */
export function checkBilingualBlogCoverage(
  options: CheckBilingualBlogCoverageOptions,
): BilingualBlogCoverageResult {
  const {
    posts,
    stablePackages,
    resolvePackage,
    postsFile = 'apps/web/src/app/blog/config/posts.data.ts',
  } = options;

  const postsBySlug = new Map(posts.map((post) => [post.slug, post]));
  const stablePackageSet = new Set(stablePackages.map((pkg) => pkg.toLowerCase()));
  const coveredEn = new Set<string>();
  const coveredEs = new Set<string>();
  const issues: DocsCoverageIssue[] = [];
  let checkedAlternateLinks = 0;

  for (const post of posts) {
    const channel = post.channel ?? 'stable';
    const lang = post.lang ?? 'en';

    if (channel === 'stable') {
      const resolvedPkg = resolvePackage(post)?.toLowerCase() ?? null;
      if (resolvedPkg && stablePackageSet.has(resolvedPkg)) {
        if (lang === 'es') {
          coveredEs.add(resolvedPkg);
        } else {
          coveredEn.add(resolvedPkg);
        }
      }
    }

    if (post.alternateSlug) {
      checkedAlternateLinks++;

      if (post.alternateSlug === post.slug) {
        issues.push({
          message: `BLOG_POSTS entry "${post.slug}" cannot reference itself as alternateSlug`,
          file: postsFile,
        });
        continue;
      }

      const target = postsBySlug.get(post.alternateSlug);
      if (!target) {
        issues.push({
          message: `BLOG_POSTS entry "${post.slug}" has alternateSlug "${post.alternateSlug}" which does not exist in BLOG_POSTS`,
          file: postsFile,
        });
        continue;
      }

      const targetLang = target.lang ?? 'en';
      if (targetLang === lang) {
        issues.push({
          message: `BLOG_POSTS entry "${post.slug}" (${lang}) has alternateSlug "${post.alternateSlug}" in the same language (${targetLang})`,
          file: postsFile,
        });
      }

      if (target.alternateSlug !== post.slug) {
        issues.push({
          message: `BLOG_POSTS entry "${post.slug}" points to alternateSlug "${post.alternateSlug}", but "${post.alternateSlug}" does not reciprocate (found ${target.alternateSlug ? `"${target.alternateSlug}"` : 'none'})`,
          file: postsFile,
        });
      }
    }
  }

  for (const pkg of [...stablePackageSet].sort()) {
    if (!coveredEn.has(pkg)) {
      issues.push({
        message: `Stable package "@angular-helpers/${pkg}" is missing a stable English blog post in BLOG_POSTS`,
        file: postsFile,
      });
    }
    if (!coveredEs.has(pkg)) {
      issues.push({
        message: `Stable package "@angular-helpers/${pkg}" is missing a stable Spanish (lang: 'es') blog post in BLOG_POSTS`,
        file: postsFile,
      });
    }
  }

  return {
    checkedStablePackages: stablePackageSet.size,
    checkedAlternateLinks,
    coveredPackagesByLang: {
      en: [...coveredEn].sort(),
      es: [...coveredEs].sort(),
    },
    issues,
  };
}

export interface BlogFrontmatterParityInput {
  fileName: string;
  relPath: string;
  frontmatter: {
    title?: string;
    channel: 'stable' | 'next' | 'experimental';
    lang?: 'en' | 'es';
  };
  postMeta: {
    title: string;
    channel?: 'stable' | 'next' | 'experimental';
    lang?: 'en' | 'es';
  };
}

/**
 * Verifies that a blog markdown file's frontmatter `title`, `channel`, and `lang`
 * match its corresponding `BLOG_POSTS` entry so `<title>`, `og:title`, feeds, and
 * `BlogPosting` JSON-LD stay synchronized.
 */
export function checkBlogFrontmatterParity(input: BlogFrontmatterParityInput): DocsCoverageIssue[] {
  const { fileName, relPath, frontmatter, postMeta } = input;
  const issues: DocsCoverageIssue[] = [];

  if (!frontmatter.title) {
    issues.push({
      message: `Blog post "${fileName}" is missing a frontmatter title`,
      file: relPath,
    });
  } else if (frontmatter.title !== postMeta.title) {
    issues.push({
      message: `Blog post "${fileName}" frontmatter title "${frontmatter.title}" does not match BLOG_POSTS title "${postMeta.title}"`,
      file: relPath,
    });
  }

  const expectedChannel = postMeta.channel ?? 'stable';
  if (frontmatter.channel !== expectedChannel) {
    issues.push({
      message: `Blog post "${fileName}" frontmatter channel "${frontmatter.channel}" does not match BLOG_POSTS channel "${expectedChannel}"`,
      file: relPath,
    });
  }

  const fmLang = frontmatter.lang ?? 'en';
  const metaLang = postMeta.lang ?? 'en';
  if (fmLang !== metaLang) {
    issues.push({
      message: `Blog post "${fileName}" frontmatter lang "${fmLang}" does not match BLOG_POSTS lang "${metaLang}"`,
      file: relPath,
    });
  }

  return issues;
}
