export type HighlightLinesInput =
  | string
  | readonly number[]
  | ReadonlySet<number>
  | undefined
  | null;

export interface FormatCodeLinesOptions {
  readonly showLineNumbers?: boolean;
  readonly highlightLines?: HighlightLinesInput;
  readonly highlightLabel?: string;
}

export interface CodeFenceMetadata {
  readonly language: string;
  readonly showLineNumbers: boolean;
  readonly highlightLines?: string;
}

const MAX_RANGE_SPAN = 10_000;
const SPAN_TAG_REGEX = /<\/?span\b[^>]*>/gi;
const VALID_LANGUAGE_REGEX = /^[a-z0-9_-]+$/i;
const DEFAULT_HIGHLIGHT_LABEL = 'Highlighted line: ';

function escapeLabelHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Parses a line-highlight specification (such as `"1,3-5"`, `"{1,3-5}"`, or `[1, 3, 4, 5]`)
 * into a set of 1-based positive line numbers. Malformed, zero/negative, and reversed
 * ranges (e.g. `5-2`) are ignored.
 */
export function parseHighlightLines(input?: HighlightLinesInput): Set<number> {
  const lines = new Set<number>();
  if (input === undefined || input === null) {
    return lines;
  }

  if (typeof input !== 'string') {
    for (const value of input) {
      if (Number.isInteger(value) && value >= 1) {
        lines.add(value);
      }
    }
    return lines;
  }

  const trimmed = input
    .trim()
    .replace(/^[{"'[]+/, '')
    .replace(/[}"'\]]+$/, '')
    .trim();

  if (!trimmed) {
    return lines;
  }

  for (const rawToken of trimmed.split(',')) {
    const token = rawToken.trim();
    if (!token) {
      continue;
    }

    const singleMatch = /^(\d+)$/.exec(token);
    if (singleMatch) {
      const line = Number.parseInt(singleMatch[1], 10);
      if (line >= 1) {
        lines.add(line);
      }
      continue;
    }

    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    if (rangeMatch) {
      const start = Number.parseInt(rangeMatch[1], 10);
      const end = Number.parseInt(rangeMatch[2], 10);
      if (start >= 1 && end >= start && end - start <= MAX_RANGE_SPAN) {
        for (let line = start; line <= end; line += 1) {
          lines.add(line);
        }
      }
    }
  }

  return lines;
}

/**
 * Extracts the language identifier and optional `linenums` / highlight range metadata
 * from a fenced Markdown code block info string (e.g. `ts linenums {1,3-5}` or
 * `typescript linenums highlight="2,4-6"`).
 */
export function parseCodeFenceInfo(info?: string): CodeFenceMetadata {
  const trimmed = (info ?? '').trim();
  if (!trimmed) {
    return { language: 'plaintext', showLineNumbers: false };
  }

  let langToken = trimmed;
  let meta = '';
  const separatorIdx = trimmed.search(/[\s{]/);
  if (separatorIdx !== -1) {
    langToken = trimmed.slice(0, separatorIdx);
    meta = trimmed.slice(separatorIdx).trim();
  }

  const language = VALID_LANGUAGE_REGEX.test(langToken) ? langToken : 'plaintext';
  if (!meta) {
    return { language, showLineNumbers: false };
  }

  const hasExplicitDisable = /\b(?:linenums|showLineNumbers)\s*=\s*false\b/i.test(meta);
  const showLineNumbers =
    !hasExplicitDisable && /\b(?:linenums|showLineNumbers)(?:\s*=\s*true)?\b/i.test(meta);

  let highlightLines: string | undefined;
  const highlightAttrMatch =
    /\bhighlight\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\}|\[([^\]]*)\]|([^\s]+))/i.exec(meta);
  if (highlightAttrMatch) {
    highlightLines = (
      highlightAttrMatch[1] ??
      highlightAttrMatch[2] ??
      highlightAttrMatch[3] ??
      highlightAttrMatch[4] ??
      highlightAttrMatch[5] ??
      ''
    ).trim();
  } else {
    const braceMatch = /\{([^}]*)\}/.exec(meta);
    if (braceMatch) {
      highlightLines = braceMatch[1].trim();
    }
  }

  return {
    language,
    showLineNumbers,
    ...(highlightLines ? { highlightLines } : {}),
  };
}

/**
 * Wraps highlighted (or escaped) HTML lines in presentation-safe `<span>` elements (or semantic
 * `<mark>` elements with visually hidden status prefixes for highlighted lines) with optional
 * line-number gutters.
 *
 * Returns `html` unchanged when neither line numbers nor highlighted lines are enabled.
 * Balances multi-line `<span>` tags (such as `highlight.js` comments or template strings)
 * across line breaks so every line produces valid DOM.
 */
export function formatCodeLines(html: string, options: FormatCodeLinesOptions = {}): string {
  const showLineNumbers = Boolean(options.showLineNumbers);
  const highlightedLines = parseHighlightLines(options.highlightLines);

  if (!showLineNumbers && highlightedLines.size === 0) {
    return html;
  }

  if (html.length === 0) {
    return '';
  }

  const rawLabel = options.highlightLabel;
  const resolvedLabel = rawLabel && rawLabel.trim().length > 0 ? rawLabel : DEFAULT_HIGHLIGHT_LABEL;
  const escapedHighlightLabel = escapeLabelHtml(resolvedLabel);

  const normalized = html.replace(/\r?\n$/, '');
  const rawLines = normalized.split(/\r?\n/);
  const openTags: string[] = [];

  return rawLines
    .map((rawLine, index) => {
      const prefix = openTags.join('');
      SPAN_TAG_REGEX.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = SPAN_TAG_REGEX.exec(rawLine)) !== null) {
        const tag = match[0];
        if (tag.startsWith('</')) {
          openTags.pop();
        } else {
          openTags.push(tag);
        }
      }
      const suffix = openTags.length > 0 ? '</span>'.repeat(openTags.length) : '';
      const lineHtml = `${prefix}${rawLine}${suffix}`;
      const lineNumber = index + 1;
      const isHighlighted = highlightedLines.has(lineNumber);
      const gutter = showLineNumbers
        ? `<span class="code-line-number" role="presentation" aria-hidden="true">${lineNumber}</span>`
        : '';

      if (isHighlighted) {
        return `<mark class="code-line code-line-highlighted">${gutter}<span class="sr-only">${escapedHighlightLabel}</span><span class="code-line-content">${lineHtml}</span></mark>`;
      }

      return `<span class="code-line">${gutter}<span class="code-line-content">${lineHtml}</span></span>`;
    })
    .join('');
}
