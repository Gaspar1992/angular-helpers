const FRONTMATTER_REGEX = /^---\r?\n([\s\S]+?)\r?\n---(?:\r?\n([\s\S]*)|$)/;
const BLOCK_SCALAR_INDICATOR_REGEX = /^([>|])([-+])?$/;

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

function parseBlockScalar(
  rawLines: readonly string[],
  style: '>' | '|',
  chomp: '' | '-' | '+',
): string {
  const nonEmptyLines = rawLines.filter((line) => /\S/.test(line));
  if (nonEmptyLines.length === 0) {
    return chomp === '+' ? '\n'.repeat(rawLines.length) : '';
  }

  let commonIndent = Infinity;
  for (const line of nonEmptyLines) {
    const indentMatch = line.match(/^[ \t]*/);
    const indentLength = indentMatch ? indentMatch[0].length : 0;
    if (indentLength < commonIndent) {
      commonIndent = indentLength;
    }
  }

  const dedented = rawLines.map((line) => (/^[ \t]*$/.test(line) ? '' : line.slice(commonIndent)));

  let trailingBlankCount = 0;
  while (dedented.length > 0 && dedented[dedented.length - 1] === '') {
    dedented.pop();
    trailingBlankCount++;
  }

  let result: string;
  if (style === '|') {
    result = dedented.join('\n');
  } else {
    const parts: string[] = [];
    let pendingBlankLines = 0;
    for (const line of dedented) {
      if (line === '') {
        pendingBlankLines++;
        continue;
      }
      if (pendingBlankLines > 0) {
        parts.push('\n'.repeat(pendingBlankLines));
        pendingBlankLines = 0;
      } else if (parts.length > 0) {
        parts.push(' ');
      }
      parts.push(line);
    }
    result = parts.join('');
  }

  if (chomp === '-') {
    return result;
  }
  if (chomp === '+') {
    return `${result}\n${'\n'.repeat(trailingBlankCount)}`;
  }
  return `${result}\n`;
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

    const blockScalarMatch = rawValue.match(BLOCK_SCALAR_INDICATOR_REGEX);
    if (blockScalarMatch) {
      const style = blockScalarMatch[1] as '>' | '|';
      const chomp = (blockScalarMatch[2] ?? '') as '' | '-' | '+';
      const blockLines: string[] = [];
      while (idx + 1 < lines.length) {
        const nextLine = lines[idx + 1];
        if (/^[ \t]+/.test(nextLine) || /^[ \t]*$/.test(nextLine)) {
          idx++;
          blockLines.push(nextLine);
        } else {
          break;
        }
      }
      fields[key] = parseBlockScalar(blockLines, style, chomp);
      continue;
    }

    fields[key] = stripSurroundingQuotes(rawValue);
  }

  return { hasFrontmatter: true, fields, tags, body };
}
