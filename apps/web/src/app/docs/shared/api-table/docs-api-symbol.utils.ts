import { slugifyHeading } from '../toc/docs-toc.utils';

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
