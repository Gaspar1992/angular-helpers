import { parseYamlFrontmatter } from '../../apps/web/src/app/blog/utils/parse-frontmatter.ts';

/**
 * @typedef {'stable' | 'next' | 'experimental'} BlogPostChannel
 * @typedef {{ hasFrontmatter: boolean; title: string | undefined; tags: string[]; package: string | undefined; spotlightImage: string | undefined; lang: 'en' | 'es' | undefined; channel: BlogPostChannel }} BlogFrontmatter
 */

/**
 * Normalizes a raw release channel string to `'stable' | 'next' | 'experimental'`.
 * Omitted or unrecognized values default to `'stable'`.
 *
 * @param {string | undefined | null} raw
 * @returns {BlogPostChannel}
 */
export function normalizeBlogChannel(raw) {
  const normalized = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (normalized === 'next' || normalized === 'experimental') {
    return normalized;
  }
  return 'stable';
}

/**
 * Parses YAML frontmatter from a blog markdown document, extracting `title`, `tags`, `package`, `spotlightImage`, `lang`, and `channel`.
 *
 * @param {string} raw
 * @returns {BlogFrontmatter}
 */
export function parseBlogFrontmatter(raw) {
  const { hasFrontmatter, fields, tags } = parseYamlFrontmatter(raw);
  if (!hasFrontmatter) {
    return {
      hasFrontmatter: false,
      title: undefined,
      tags: [],
      package: undefined,
      spotlightImage: undefined,
      lang: undefined,
      channel: 'stable',
    };
  }

  const rawLang = fields['lang']?.toLowerCase();
  const lang = rawLang === 'es' || rawLang === 'en' ? rawLang : undefined;
  const channel = normalizeBlogChannel(fields['channel']);

  return {
    hasFrontmatter: true,
    title: fields['title'] || undefined,
    tags: tags ?? [],
    package: fields['package'],
    spotlightImage: fields['spotlightImage'] || undefined,
    lang,
    channel,
  };
}
