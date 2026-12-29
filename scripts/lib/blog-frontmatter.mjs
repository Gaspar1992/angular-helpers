import { parseYamlFrontmatter } from '../../apps/web/src/app/blog/utils/parse-frontmatter.ts';

/**
 * @typedef {{ hasFrontmatter: boolean; tags: string[]; package: string | undefined; spotlightImage: string | undefined; lang: 'en' | 'es' | undefined }} BlogFrontmatter
 */

/**
 * Parses YAML frontmatter from a blog markdown document, extracting `tags`, `package`, `spotlightImage`, and `lang`.
 *
 * @param {string} raw
 * @returns {BlogFrontmatter}
 */
export function parseBlogFrontmatter(raw) {
  const { hasFrontmatter, fields, tags } = parseYamlFrontmatter(raw);
  if (!hasFrontmatter) {
    return {
      hasFrontmatter: false,
      tags: [],
      package: undefined,
      spotlightImage: undefined,
      lang: undefined,
    };
  }

  const rawLang = fields['lang']?.toLowerCase();
  const lang = rawLang === 'es' || rawLang === 'en' ? rawLang : undefined;

  return {
    hasFrontmatter: true,
    tags: tags ?? [],
    package: fields['package'],
    spotlightImage: fields['spotlightImage'] || undefined,
    lang,
  };
}
