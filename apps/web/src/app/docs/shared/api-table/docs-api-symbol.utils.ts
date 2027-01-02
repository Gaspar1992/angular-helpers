import { slugifyHeading } from '../../../shared/components/toc/docs-toc.utils';

export interface ApiSymbolTarget {
  /** Angular Router commands (e.g. `[]` for same-page fragment or `['/docs/storage/storage-resource']`). */
  readonly route: readonly string[];
  /** Optional URL fragment (without leading `#`) for same-page anchors. */
  readonly fragment?: string;
  /** Optional query params (e.g. `{ v: '21' }`) to preserve active Angular version. */
  readonly queryParams?: Record<string, string> | null;
}

export type ApiSymbolMap = ReadonlyMap<string, ApiSymbolTarget>;

export interface ApiCodeToken {
  readonly text: string;
  readonly target: ApiSymbolTarget | null;
}

export interface ApiWrappedCodeToken extends ApiCodeToken {
  readonly segments: readonly string[];
  readonly breakBefore: boolean;
}

/** Syntax delimiters after which `<wbr>` wrap opportunities are inserted in code cells. */
const WRAP_AFTER_DELIMITERS = new Set(['<', '(', ',', '.', '|', ':', '_', '/']);

function isAsciiWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function isLowerOrDigit(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9');
}

function isUpper(ch: string): boolean {
  return ch >= 'A' && ch <= 'Z';
}

function isLower(ch: string): boolean {
  return ch >= 'a' && ch <= 'z';
}

function shouldInsertCodeBreak(
  text: string,
  index: number,
  nextChar: string,
  nextNextChar: string,
): boolean {
  if (!nextChar || isAsciiWhitespace(nextChar)) {
    return false;
  }

  const prevChar = text[index];
  if (WRAP_AFTER_DELIMITERS.has(prevChar)) {
    // Keep consecutive dots (`...` spread), repeated delimiters (`::`), and empty `()` intact.
    if (prevChar === '.' && nextChar === '.') {
      return false;
    }
    if (prevChar === '(' && nextChar === ')') {
      return false;
    }
    if (prevChar === ':' && nextChar === ':') {
      return false;
    }
    return true;
  }

  // camelCase transition: lowercase/digit -> Uppercase (e.g. getCurrentPosition, Uint8Array)
  if (isLowerOrDigit(prevChar) && isUpper(nextChar)) {
    return true;
  }

  // Acronym to TitleCase transition: Uppercase -> Uppercase + lowercase (e.g. HTMLDivElement)
  if (isUpper(prevChar) && isUpper(nextChar) && nextNextChar !== '' && isLower(nextNextChar)) {
    return true;
  }

  return false;
}

/**
 * Splits a code string into segments between which `<wbr>` wrap opportunities should be rendered.
 * Breaks occur after syntax delimiters (`<`, `(`, `,`, `.`, `|`, `:`, `_`, `/`) and before
 * camelCase transitions without injecting any visible or zero-width characters.
 */
export function splitCodeWrapSegments(text: string): readonly string[] {
  if (!text) {
    return [];
  }

  const segments: string[] = [];
  let start = 0;

  for (let i = 0; i < text.length - 1; i++) {
    const nextChar = text[i + 1];
    const nextNextChar = i + 2 < text.length ? text[i + 2] : '';
    if (shouldInsertCodeBreak(text, i, nextChar, nextNextChar)) {
      segments.push(text.slice(start, i + 1));
      start = i + 1;
    }
  }

  segments.push(text.slice(start));
  return segments;
}

/**
 * Tokenizes TypeScript code for symbol cross-linking and enriches each token with semantic
 * `<wbr>` wrap segments while preserving `RouterLink` targets and exact `textContent`.
 */
export function tokenizeApiCodeWithWrap(
  expression: string,
  symbols?: ApiSymbolMap | null,
): ApiWrappedCodeToken[] {
  const baseTokens = tokenizeApiCode(expression, symbols);
  return baseTokens.map((token, idx) => {
    let breakBefore = false;
    if (idx > 0) {
      const prevText = baseTokens[idx - 1].text;
      if (prevText.length > 0 && token.text.length > 0) {
        const nextChar = token.text[0];
        const nextNextChar = token.text.length > 1 ? token.text[1] : '';
        breakBefore = shouldInsertCodeBreak(prevText, prevText.length - 1, nextChar, nextNextChar);
      }
    }
    return {
      text: token.text,
      target: token.target,
      segments: splitCodeWrapSegments(token.text),
      breakBefore,
    };
  });
}

const HTML_TAG_OR_ENTITY_RE = /(<[^>]+>|&[A-Za-z0-9#]+;)/g;
const BACKTICK_INLINE_CODE_RE = /(`[^`]+`)/g;
const DESCRIPTION_TOKEN_RE = /([A-Za-z0-9_$.<>(),|:/[\]]+)/g;
const DOTTED_IDENTIFIER_RE = /[A-Za-z_$][A-Za-z0-9_$]*\.[A-Za-z_$]{2,}/;
const CAMEL_OR_CODE_TOKEN_RE = /[a-z0-9][A-Z]|[A-Z]{2,}[a-z]|[<(|:_/]/;

function insertWbrInDescriptionToken(token: string): string {
  if (!DOTTED_IDENTIFIER_RE.test(token) && !CAMEL_OR_CODE_TOKEN_RE.test(token)) {
    return token;
  }

  // Avoid breaking numeric decimals / versions (e.g. 0.5, v22.13) at '.'
  const segments: string[] = [];
  let start = 0;

  for (let i = 0; i < token.length - 1; i++) {
    const ch = token[i];
    const nextChar = token[i + 1];
    const nextNextChar = i + 2 < token.length ? token[i + 2] : '';

    if (ch === '.') {
      const prevIsIdent =
        i > 0 &&
        ((token[i - 1] >= 'a' && token[i - 1] <= 'z') ||
          (token[i - 1] >= 'A' && token[i - 1] <= 'Z') ||
          (token[i - 1] >= '0' && token[i - 1] <= '9') ||
          token[i - 1] === '_' ||
          token[i - 1] === '$');
      const nextIsIdentStart =
        (nextChar >= 'a' && nextChar <= 'z') ||
        (nextChar >= 'A' && nextChar <= 'Z') ||
        nextChar === '_' ||
        nextChar === '$';
      const nextNextIsIdent =
        nextNextChar !== '' &&
        ((nextNextChar >= 'a' && nextNextChar <= 'z') ||
          (nextNextChar >= 'A' && nextNextChar <= 'Z') ||
          (nextNextChar >= '0' && nextNextChar <= '9') ||
          nextNextChar === '_' ||
          nextNextChar === '$');
      if (prevIsIdent && nextIsIdentStart && nextNextIsIdent) {
        segments.push(token.slice(start, i + 1));
        start = i + 1;
      }
      continue;
    }

    if (shouldInsertCodeBreak(token, i, nextChar, nextNextChar)) {
      segments.push(token.slice(start, i + 1));
      start = i + 1;
    }
  }

  segments.push(token.slice(start));
  return segments.join('<wbr>');
}

/**
 * Inserts semantic `<wbr>` wrap opportunities into description HTML cells for inline code,
 * dotted expressions (e.g. `navigator.geolocation`), and long camelCase identifiers while
 * leaving HTML tags, entities, and normal prose untouched.
 */
export function formatDescriptionWithWbr(html: string): string {
  if (!html) {
    return '';
  }

  return html
    .split(HTML_TAG_OR_ENTITY_RE)
    .map((part) => {
      if (!part || part.startsWith('<') || part.startsWith('&')) {
        return part;
      }

      return part
        .split(BACKTICK_INLINE_CODE_RE)
        .map((chunk) => {
          if (!chunk) {
            return chunk;
          }
          if (chunk.startsWith('`') && chunk.endsWith('`') && chunk.length > 2) {
            const inner = chunk.slice(1, -1);
            return `\`${splitCodeWrapSegments(inner).join('<wbr>')}\``;
          }
          return chunk.replace(DESCRIPTION_TOKEN_RE, (token) => insertWbrInDescriptionToken(token));
        })
        .join('');
    })
    .join('');
}

/** API table column keys whose `<code>` cells should be tokenized for symbol cross-linking. */
export const LINKABLE_API_CELL_KEYS: ReadonlySet<string> = new Set([
  'signature',
  'type',
  'returns',
]);

const VALID_IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * Matches either:
 * - group 1: a single-, double-, or backtick-quoted string literal (kept as plain text so
 *   string union literals like `'local' | 'session'` are never falsely cross-linked), or
 * - group 2: a TypeScript identifier token.
 */
const CODE_TOKEN_RE =
  /('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)|([A-Za-z_$][A-Za-z0-9_$]*)/g;

/** Returns true when `name` is a single valid TypeScript identifier. */
export function isValidSymbolIdentifier(name: string): boolean {
  return VALID_IDENTIFIER_RE.test(name);
}

/** Strips trailing generic parameter lists (e.g. `StorageResourceOptions<T, R>` -> `StorageResourceOptions`). */
export function stripGenericParams(name: string): string {
  return name.replace(/<.*$/, '').trim();
}

/**
 * Builds a deterministic, section-scoped row anchor ID using `slugifyHeading`.
 */
export function buildRowAnchorId(memberName: string, anchorPrefix: string): string {
  const memberSlug = slugifyHeading(memberName);
  const trimmedPrefix = anchorPrefix.trim();
  if (!trimmedPrefix) {
    return memberSlug;
  }
  return `${slugifyHeading(trimmedPrefix)}-${memberSlug}`;
}

/**
 * Pure TypeScript identifier tokenizer modeled on Angular.dev `code-symbols.tsx`.
 * Resolves known symbols from `symbols` while preserving generics, unions, string literals,
 * punctuation, and whitespace verbatim.
 */
export function tokenizeApiCode(expression: string, symbols?: ApiSymbolMap | null): ApiCodeToken[] {
  if (!expression) {
    return [];
  }

  if (!symbols || symbols.size === 0) {
    return [{ text: expression, target: null }];
  }

  const tokens: ApiCodeToken[] = [];
  let plainBuffer = '';
  let lastIndex = 0;

  CODE_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = CODE_TOKEN_RE.exec(expression)) !== null) {
    if (match.index > lastIndex) {
      plainBuffer += expression.slice(lastIndex, match.index);
    }

    const stringLiteral = match[1];
    const identifier = match[2];

    if (stringLiteral !== undefined) {
      plainBuffer += stringLiteral;
    } else if (identifier !== undefined) {
      const target = symbols.get(identifier);
      if (target) {
        if (plainBuffer.length > 0) {
          tokens.push({ text: plainBuffer, target: null });
          plainBuffer = '';
        }
        tokens.push({ text: identifier, target });
      } else {
        plainBuffer += identifier;
      }
    }

    lastIndex = CODE_TOKEN_RE.lastIndex;
  }

  if (lastIndex < expression.length) {
    plainBuffer += expression.slice(lastIndex);
  }

  if (plainBuffer.length > 0) {
    tokens.push({ text: plainBuffer, target: null });
  }

  return tokens;
}
