const FRONTMATTER_REGEX = /^---\r?\n([\s\S]+?)\r?\n---(?:\r?\n([\s\S]*)|$)/;

export interface ParsedFrontmatterDocument {
  hasFrontmatter: boolean;
  fields: Record<string, string>;
  tags: string[] | undefined;
  body: string;
}

function stripSurroundingQuotes(value: string): string {
  return value
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();
}

function parseBracketedTagList(value: string): string[] {
  return value
    .replace(/^\[|\]$/g, '')
    .split(',')
    .map((tag) => stripSurroundingQuotes(tag))
    .filter(Boolean);
}

/**
 * Pure, dependency-free YAML frontmatter parser shared by runtime blog
 * resolution and repository verification scripts.
 */
export function parseYamlFrontmatter(raw: string): ParsedFrontmatterDocument {
  const match = raw.match(FRONTMATTER_REGEX);
  if (!match) {
    return { hasFrontmatter: false, fields: {}, tags: undefined, body: raw };
  }

  const yamlBlock = match[1];
  const body = match[2] ?? '';
  const fields: Record<string, string> = {};
  let tags: string[] | undefined;
  const lines = yamlBlock.split(/\r?\n/);

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;

    const key = line.slice(0, colonIdx).trim();
    if (!key) continue;

    const rawValue = line.slice(colonIdx + 1).trim();

    if (key === 'tags') {
      if (rawValue === '') {
        if (idx + 1 < lines.length && /^\s*\[/.test(lines[idx + 1])) {
          const bracketLines: string[] = [];
          while (idx + 1 < lines.length) {
            idx++;
            bracketLines.push(lines[idx].trim());
            if (lines[idx].includes(']')) break;
          }
          tags = parseBracketedTagList(bracketLines.join(' '));
        } else {
          const listTags: string[] = [];
          while (idx + 1 < lines.length && /^\s*-\s+/.test(lines[idx + 1])) {
            idx++;
            const tag = stripSurroundingQuotes(lines[idx].replace(/^\s*-\s+/, ''));
            if (tag) {
              listTags.push(tag);
            }
          }
          tags = listTags;
        }
      } else {
        tags = parseBracketedTagList(rawValue);
      }
      continue;
    }

    fields[key] = stripSurroundingQuotes(rawValue);
  }

  return { hasFrontmatter: true, fields, tags, body };
}
