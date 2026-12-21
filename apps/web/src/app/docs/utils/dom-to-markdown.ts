const SKIPPED_TAGS = new Set(['FOOTER', 'NAV', 'BUTTON', 'SCRIPT', 'STYLE', 'SVG']);

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function shouldSkipElement(el: Element): boolean {
  if (SKIPPED_TAGS.has(el.tagName)) return true;
  if (el.getAttribute('aria-hidden') === 'true') return true;
  if (el.getAttribute('role') === 'tablist') return true;
  if (el.classList.contains('sr-only') || el.classList.contains('code-header')) return true;
  return false;
}

function serializeInline(node: Node): string {
  if (node.nodeType === 3) {
    return node.textContent ?? '';
  }
  if (node.nodeType !== 1) return '';

  const el = node as Element;
  if (shouldSkipElement(el)) return '';

  if (el.tagName === 'CODE') {
    const code = normalizeWhitespace(el.textContent ?? '');
    return code ? `\`${code}\`` : '';
  }

  let result = '';
  for (const child of Array.from(el.childNodes)) {
    result += serializeInline(child);
  }
  return result;
}

function serializeTable(table: Element): string {
  const rows = Array.from(table.querySelectorAll('tr')).map((tr) =>
    Array.from(tr.querySelectorAll('th, td')).map((cell) =>
      normalizeWhitespace(serializeInline(cell)).replace(/\\/g, '\\\\').replace(/\|/g, '\\|'),
    ),
  );
  const nonEmptyRows = rows.filter((row) => row.length > 0);
  if (nonEmptyRows.length === 0) return '';

  const [header, ...body] = nonEmptyRows;
  const separator = header.map(() => '---');
  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${separator.join(' | ')} |`,
    ...body.map((row) => `| ${row.join(' | ')} |`),
  ];
  return lines.join('\n');
}

function serializeList(list: Element, ordered: boolean): string {
  const items: string[] = [];
  let index = 1;
  for (const child of Array.from(list.children)) {
    if (child.tagName !== 'LI') continue;
    const text = normalizeWhitespace(serializeInline(child));
    if (!text) continue;
    items.push(ordered ? `${index}. ${text}` : `- ${text}`);
    index += 1;
  }
  return items.join('\n');
}

function serializePre(pre: Element): string {
  const codeEl = pre.querySelector('code');
  const raw = (codeEl?.textContent ?? pre.textContent ?? '').replace(/^\n+|\n+$/g, '');
  if (!raw.trim()) return '';
  const langMatch = codeEl?.className.match(/language-([a-z0-9_-]+)/i);
  const lang = langMatch ? langMatch[1] : '';
  return `\`\`\`${lang}\n${raw}\n\`\`\``;
}

export interface SerializeMarkdownOptions {
  skipTitle?: string;
}

export function serializeElementToMarkdown(
  root: Element,
  options: SerializeMarkdownOptions = {},
): string {
  const blocks: string[] = [];
  const skipTitleNormalized = options.skipTitle ? normalizeWhitespace(options.skipTitle) : null;
  let skippedFirstH1 = false;

  const walk = (el: Element): void => {
    if (shouldSkipElement(el)) return;

    const tag = el.tagName;

    if (/^H[1-6]$/.test(tag)) {
      const level = Number(tag.charAt(1));
      const text = normalizeWhitespace(serializeInline(el));
      if (!text) return;
      if (level === 1 && !skippedFirstH1 && skipTitleNormalized && text === skipTitleNormalized) {
        skippedFirstH1 = true;
        return;
      }
      blocks.push(`${'#'.repeat(level)} ${text}`);
      return;
    }

    if (tag === 'P') {
      const text = normalizeWhitespace(serializeInline(el));
      if (text) blocks.push(text);
      return;
    }

    if (tag === 'UL' || tag === 'OL') {
      const listMd = serializeList(el, tag === 'OL');
      if (listMd) blocks.push(listMd);
      return;
    }

    if (tag === 'TABLE') {
      const tableMd = serializeTable(el);
      if (tableMd) blocks.push(tableMd);
      return;
    }

    if (tag === 'PRE') {
      const preMd = serializePre(el);
      if (preMd) blocks.push(preMd);
      return;
    }

    if (tag === 'CODE') {
      const code = normalizeWhitespace(el.textContent ?? '');
      if (code) blocks.push(`\`${code}\``);
      return;
    }

    for (const child of Array.from(el.children)) {
      walk(child);
    }
  };

  walk(root);
  return blocks.join('\n\n').trim();
}
