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
  const match = raw.match(/^---\r?\n([\s\S]+?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    return {
      hasFrontmatter: false,
      tags: [],
      package: undefined,
      spotlightImage: undefined,
      lang: undefined,
    };
  }

  const lines = match[1].split(/\r?\n/);
  let tags = [];
  let pkg;
  let spotlightImage;
  let lang;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;

    const key = line.slice(0, colonIdx).trim();
    const value = line.slice(colonIdx + 1).trim();

    if (key === 'tags') {
      if (value === '') {
        if (idx + 1 < lines.length && /^\s*\[/.test(lines[idx + 1])) {
          const bracketLines = [];
          while (idx + 1 < lines.length) {
            idx++;
            bracketLines.push(lines[idx].trim());
            if (lines[idx].includes(']')) break;
          }
          tags = bracketLines
            .join(' ')
            .replace(/^\[|\]$/g, '')
            .split(',')
            .map((t) =>
              t
                .trim()
                .replace(/^['"]|['"]$/g, '')
                .trim(),
            )
            .filter(Boolean);
        } else {
          const listTags = [];
          while (idx + 1 < lines.length && /^\s*-\s+/.test(lines[idx + 1])) {
            idx++;
            const tag = lines[idx]
              .replace(/^\s*-\s+/, '')
              .trim()
              .replace(/^['"]|['"]$/g, '')
              .trim();
            if (tag) listTags.push(tag);
          }
          tags = listTags;
        }
      } else {
        tags = value
          .replace(/^\[|\]$/g, '')
          .split(',')
          .map((t) =>
            t
              .trim()
              .replace(/^['"]|['"]$/g, '')
              .trim(),
          )
          .filter(Boolean);
      }
    } else if (key === 'package') {
      pkg = value.replace(/^['"]|['"]$/g, '').trim();
    } else if (key === 'spotlightImage') {
      const cleaned = value.replace(/^['"]|['"]$/g, '').trim();
      spotlightImage = cleaned || undefined;
    } else if (key === 'lang') {
      const cleaned = value
        .replace(/^['"]|['"]$/g, '')
        .trim()
        .toLowerCase();
      if (cleaned === 'es' || cleaned === 'en') {
        lang = cleaned;
      }
    }
  }

  return { hasFrontmatter: true, tags, package: pkg, spotlightImage, lang };
}
