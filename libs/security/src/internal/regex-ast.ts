/**
 * Lightweight, zero-dependency JavaScript RegExp AST parser and static ReDoS analyzer.
 *
 * Parses standard ECMAScript regular expression patterns in linear time (with a
 * nesting-depth guard) and performs structural analysis for:
 * - Nested quantifiers across groups / alternations (star-height > 1)
 * - Unbounded quantifiers wrapping nullable expressions (e.g. `(a?)+`)
 * - Overlapping alternations under repetition (e.g. `(a|aa)+`)
 * - Adjacent ambiguous quantifiers (e.g. `a+a+`, `.*.*`)
 * - Quantified backreferences (e.g. `(a+)\1+`)
 * - Lookahead / lookbehind assertions, non-capturing groups, braced quantifiers, and greedy dots
 */

export type CharRange = readonly [start: number, end: number];
export type CharSet = readonly CharRange[];

export type RegexAstNode =
  | DisjunctionNode
  | SequenceNode
  | QuantifierNode
  | GroupNode
  | AssertionNode
  | CharClassNode
  | DotNode
  | LiteralNode
  | ShorthandNode
  | BackreferenceNode;

export interface DisjunctionNode {
  type: 'Disjunction';
  alternatives: SequenceNode[];
}

export interface SequenceNode {
  type: 'Sequence';
  elements: RegexAstNode[];
}

export interface QuantifierNode {
  type: 'Quantifier';
  child: RegexAstNode;
  min: number;
  max: number;
  greedy: boolean;
  braced: boolean;
}

export interface GroupNode {
  type: 'Group';
  kind: 'capturing' | 'non-capturing' | 'named';
  body: DisjunctionNode;
}

export interface AssertionNode {
  type: 'Assertion';
  kind:
    | 'start'
    | 'end'
    | 'word-boundary'
    | 'non-word-boundary'
    | 'lookahead'
    | 'negative-lookahead'
    | 'lookbehind'
    | 'negative-lookbehind';
  body?: DisjunctionNode;
}

export interface CharClassNode {
  type: 'CharClass';
  negated: boolean;
  charSet: CharSet;
}

export interface DotNode {
  type: 'Dot';
}

export interface LiteralNode {
  type: 'Literal';
  codePoint: number;
}

export interface ShorthandNode {
  type: 'Shorthand';
  kind: 'd' | 'D' | 'w' | 'W' | 's' | 'S';
}

export interface BackreferenceNode {
  type: 'Backreference';
  ref: number | string;
}

export interface AstAnalysisFindings {
  nestedQuantifiers: number;
  nullableRepetitions: number;
  overlappingAlternations: number;
  adjacentAmbiguousQuantifiers: number;
  quantifiedBackreferences: number;
  lookaheads: number;
  negativeLookaheads: number;
  lookbehinds: number;
  nonCapturingGroups: number;
  bracedQuantifiers: number;
  greedyDotQuantifiers: number;
  groupCount: number;
  maxGroupDepth: number;
}

const MAX_CODE_UNIT = 0xffff;
const MAX_NESTING_DEPTH = 64;

const DIGIT_RANGES: CharSet = [[48, 57]]; // 0-9
const WORD_RANGES: CharSet = [
  [48, 57], // 0-9
  [65, 90], // A-Z
  [95, 95], // _
  [97, 122], // a-z
];
const SPACE_RANGES: CharSet = [
  [9, 13], // \t \n \v \f \r
  [32, 32], // space
  [160, 160], // \u00a0
  [0x1680, 0x1680],
  [0x2000, 0x200a],
  [0x2028, 0x2029],
  [0x202f, 0x202f],
  [0x205f, 0x205f],
  [0x3000, 0x3000],
  [0xfeff, 0xfeff],
];
const DOT_RANGES: CharSet = complementRanges([
  [10, 10], // \n
  [13, 13], // \r
  [0x2028, 0x2029],
]);
const ANY_CHAR_RANGES: CharSet = [[0, MAX_CODE_UNIT]];
const NON_DIGIT_RANGES: CharSet = complementRanges(DIGIT_RANGES);
const NON_WORD_RANGES: CharSet = complementRanges(WORD_RANGES);
const NON_SPACE_RANGES: CharSet = complementRanges(SPACE_RANGES);

function normalizeRanges(ranges: readonly CharRange[]): CharRange[] {
  const len = ranges.length;
  if (len === 0) return [];
  if (len === 1) return [ranges[0]];

  let isSorted = true;
  let isNormalized = true;
  for (let i = 1; i < len; i++) {
    const prev = ranges[i - 1];
    const cur = ranges[i];
    if (cur[0] <= prev[1] + 1) {
      isNormalized = false;
      if (cur[0] < prev[0] || (cur[0] === prev[0] && cur[1] < prev[1])) {
        isSorted = false;
        break;
      }
    }
  }
  if (isNormalized) {
    return ranges.slice();
  }

  const sorted = isSorted ? ranges : [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: CharRange[] = [sorted[0]];
  for (let i = 1; i < len; i++) {
    const cur = sorted[i];
    const start = cur[0];
    const end = cur[1];
    const last = merged[merged.length - 1];
    if (start <= last[1] + 1) {
      if (end > last[1]) {
        merged[merged.length - 1] = [last[0], end];
      }
    } else {
      merged.push(cur);
    }
  }
  return merged;
}

function complementRanges(ranges: readonly CharRange[]): CharRange[] {
  const normalized = normalizeRanges(ranges);
  const result: CharRange[] = [];
  let cursor = 0;
  for (const [start, end] of normalized) {
    if (cursor < start) {
      result.push([cursor, start - 1]);
    }
    cursor = end + 1;
  }
  if (cursor <= MAX_CODE_UNIT) {
    result.push([cursor, MAX_CODE_UNIT]);
  }
  return result;
}

function appendRanges(target: CharRange[], source: CharSet): void {
  for (let i = 0; i < source.length; i++) {
    target.push(source[i]);
  }
}

function unionCharSets(a: CharSet, b: CharSet): CharSet {
  if (a.length === 0) return b;
  if (b.length === 0 || a === b) return a;
  const merged: CharRange[] = [];
  let i = 0;
  let j = 0;
  const aLen = a.length;
  const bLen = b.length;
  while (i < aLen || j < bLen) {
    let next: CharRange;
    if (
      j >= bLen ||
      (i < aLen && (a[i][0] < b[j][0] || (a[i][0] === b[j][0] && a[i][1] <= b[j][1])))
    ) {
      next = a[i++];
    } else {
      next = b[j++];
    }
    if (merged.length === 0) {
      merged.push(next);
    } else {
      const last = merged[merged.length - 1];
      if (next[0] <= last[1] + 1) {
        if (next[1] > last[1]) {
          merged[merged.length - 1] = [last[0], next[1]];
        }
      } else {
        merged.push(next);
      }
    }
  }
  return merged;
}

function charSetsIntersect(a: CharSet, b: CharSet): boolean {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const [aStart, aEnd] = a[i];
    const [bStart, bEnd] = b[j];
    if (aStart <= bEnd && bStart <= aEnd) {
      return true;
    }
    if (aEnd < bEnd) {
      i++;
    } else {
      j++;
    }
  }
  return false;
}

function shorthandCharSet(kind: ShorthandNode['kind']): CharSet {
  switch (kind) {
    case 'd':
      return DIGIT_RANGES;
    case 'D':
      return NON_DIGIT_RANGES;
    case 'w':
      return WORD_RANGES;
    case 'W':
      return NON_WORD_RANGES;
    case 's':
      return SPACE_RANGES;
    case 'S':
      return NON_SPACE_RANGES;
  }
}

class RegexParser {
  private pos = 0;
  private depth = 0;

  constructor(private readonly pattern: string) {}

  parse(): DisjunctionNode {
    const ast = this.parseDisjunction();
    if (this.pos < this.pattern.length) {
      throw new SyntaxError(`Unexpected token '${this.pattern[this.pos]}' at index ${this.pos}`);
    }
    return ast;
  }

  private parseDisjunction(): DisjunctionNode {
    const alternatives: SequenceNode[] = [this.parseSequence()];
    while (this.pos < this.pattern.length && this.pattern[this.pos] === '|') {
      this.pos++;
      alternatives.push(this.parseSequence());
    }
    return { type: 'Disjunction', alternatives };
  }

  private parseSequence(): SequenceNode {
    const elements: RegexAstNode[] = [];
    while (this.pos < this.pattern.length) {
      const ch = this.pattern[this.pos];
      if (ch === '|' || ch === ')') {
        break;
      }
      const atom = this.parseAtom();
      const quantified = this.parseOptionalQuantifier(atom);
      elements.push(quantified);
    }
    return { type: 'Sequence', elements };
  }

  private parseAtom(): RegexAstNode {
    const ch = this.pattern[this.pos];

    if (ch === '^') {
      this.pos++;
      return { type: 'Assertion', kind: 'start' };
    }
    if (ch === '$') {
      this.pos++;
      return { type: 'Assertion', kind: 'end' };
    }
    if (ch === '.') {
      this.pos++;
      return { type: 'Dot' };
    }
    if (ch === '(') {
      return this.parseGroupOrAssertion();
    }
    if (ch === '[') {
      return this.parseCharClass();
    }
    if (ch === '\\') {
      return this.parseEscape();
    }
    if (ch === '*' || ch === '+' || ch === '?') {
      throw new SyntaxError(`Nothing to repeat at index ${this.pos}`);
    }

    this.pos++;
    return { type: 'Literal', codePoint: ch.charCodeAt(0) };
  }

  private parseGroupOrAssertion(): GroupNode | AssertionNode {
    this.pos++; // consume '('
    this.depth++;
    if (this.depth > MAX_NESTING_DEPTH) {
      throw new SyntaxError(`Maximum group nesting depth (${MAX_NESTING_DEPTH}) exceeded`);
    }

    let node: GroupNode | AssertionNode;

    if (this.pattern[this.pos] === '?') {
      this.pos++; // consume '?'
      const next = this.pattern[this.pos];
      if (next === ':') {
        this.pos++;
        const body = this.parseDisjunction();
        node = { type: 'Group', kind: 'non-capturing', body };
      } else if (next === '=') {
        this.pos++;
        const body = this.parseDisjunction();
        node = { type: 'Assertion', kind: 'lookahead', body };
      } else if (next === '!') {
        this.pos++;
        const body = this.parseDisjunction();
        node = { type: 'Assertion', kind: 'negative-lookahead', body };
      } else if (next === '<') {
        const afterLt = this.pattern[this.pos + 1];
        if (afterLt === '=') {
          this.pos += 2;
          const body = this.parseDisjunction();
          node = { type: 'Assertion', kind: 'lookbehind', body };
        } else if (afterLt === '!') {
          this.pos += 2;
          const body = this.parseDisjunction();
          node = { type: 'Assertion', kind: 'negative-lookbehind', body };
        } else {
          // Named capturing group (?<name>...)
          const closeAngle = this.pattern.indexOf('>', this.pos + 1);
          if (closeAngle === -1) {
            throw new SyntaxError(`Unterminated named group at index ${this.pos}`);
          }
          this.pos = closeAngle + 1;
          const body = this.parseDisjunction();
          node = { type: 'Group', kind: 'named', body };
        }
      } else {
        // ES2025 modifier group (?ims-ims:...)
        const colonIdx = this.pattern.indexOf(':', this.pos);
        if (colonIdx !== -1 && /^[ims-]*$/.test(this.pattern.slice(this.pos, colonIdx))) {
          this.pos = colonIdx + 1;
          const body = this.parseDisjunction();
          node = { type: 'Group', kind: 'non-capturing', body };
        } else {
          throw new SyntaxError(`Invalid group construct at index ${this.pos}`);
        }
      }
    } else {
      const body = this.parseDisjunction();
      node = { type: 'Group', kind: 'capturing', body };
    }

    if (this.pattern[this.pos] !== ')') {
      throw new SyntaxError(`Unterminated group at index ${this.pos}`);
    }
    this.pos++; // consume ')'
    this.depth--;

    return node;
  }

  private parseCharClass(): CharClassNode {
    this.pos++; // consume '['
    let negated = false;
    if (this.pattern[this.pos] === '^') {
      negated = true;
      this.pos++;
    }

    const ranges: CharRange[] = [];
    let first = true;

    while (this.pos < this.pattern.length) {
      const ch = this.pattern[this.pos];
      if (ch === ']' && !first) {
        this.pos++;
        const normalized = normalizeRanges(ranges);
        return {
          type: 'CharClass',
          negated,
          charSet: negated ? complementRanges(normalized) : normalized,
        };
      }
      first = false;

      const item = this.parseCharClassAtom();

      // Check for range a-z (only when followed by '-' and another atom before ']')
      if (
        item.singleCodePoint !== undefined &&
        this.pattern[this.pos] === '-' &&
        this.pos + 1 < this.pattern.length &&
        this.pattern[this.pos + 1] !== ']'
      ) {
        this.pos++; // consume '-'
        const endItem = this.parseCharClassAtom();
        if (endItem.singleCodePoint !== undefined) {
          const start = Math.min(item.singleCodePoint, endItem.singleCodePoint);
          const end = Math.max(item.singleCodePoint, endItem.singleCodePoint);
          ranges.push([start, end]);
        } else {
          ranges.push([item.singleCodePoint, item.singleCodePoint]);
          ranges.push([45, 45]); // '-'
          ranges.push(...endItem.ranges);
        }
      } else {
        ranges.push(...item.ranges);
      }
    }

    throw new SyntaxError(`Unterminated character class`);
  }

  private parseCharClassAtom(): { singleCodePoint?: number; ranges: CharRange[] } {
    const ch = this.pattern[this.pos];
    if (ch === '\\') {
      this.pos++;
      if (this.pos >= this.pattern.length) {
        throw new SyntaxError('Trailing backslash in character class');
      }
      const esc = this.pattern[this.pos];
      if (esc === 'd' || esc === 'D' || esc === 'w' || esc === 'W' || esc === 's' || esc === 'S') {
        this.pos++;
        return { ranges: [...shorthandCharSet(esc)] };
      }
      if (esc === 'p' || esc === 'P') {
        this.consumeUnicodePropertyEscape();
        return { ranges: [...ANY_CHAR_RANGES] };
      }
      const cp = this.parseEscapeCodePoint();
      return { singleCodePoint: cp, ranges: [[cp, cp]] };
    }

    this.pos++;
    const cp = ch.charCodeAt(0);
    return { singleCodePoint: cp, ranges: [[cp, cp]] };
  }

  private parseEscape(): RegexAstNode {
    this.pos++; // consume '\'
    if (this.pos >= this.pattern.length) {
      throw new SyntaxError('Trailing backslash at end of pattern');
    }

    const esc = this.pattern[this.pos];
    if (esc === 'b') {
      this.pos++;
      return { type: 'Assertion', kind: 'word-boundary' };
    }
    if (esc === 'B') {
      this.pos++;
      return { type: 'Assertion', kind: 'non-word-boundary' };
    }
    if (esc === 'd' || esc === 'D' || esc === 'w' || esc === 'W' || esc === 's' || esc === 'S') {
      this.pos++;
      return { type: 'Shorthand', kind: esc };
    }
    if (esc === 'k' && this.pattern[this.pos + 1] === '<') {
      const closeAngle = this.pattern.indexOf('>', this.pos + 2);
      if (closeAngle !== -1) {
        const name = this.pattern.slice(this.pos + 2, closeAngle);
        this.pos = closeAngle + 1;
        return { type: 'Backreference', ref: name };
      }
    }
    if (esc >= '1' && esc <= '9') {
      let numStr = esc;
      this.pos++;
      while (
        this.pos < this.pattern.length &&
        this.pattern[this.pos] >= '0' &&
        this.pattern[this.pos] <= '9'
      ) {
        numStr += this.pattern[this.pos];
        this.pos++;
      }
      return { type: 'Backreference', ref: Number.parseInt(numStr, 10) };
    }
    if (esc === 'p' || esc === 'P') {
      this.consumeUnicodePropertyEscape();
      return { type: 'CharClass', negated: false, charSet: ANY_CHAR_RANGES };
    }

    const cp = this.parseEscapeCodePoint();
    return { type: 'Literal', codePoint: cp };
  }

  private consumeUnicodePropertyEscape(): void {
    this.pos++; // consume 'p' or 'P'
    if (this.pattern[this.pos] === '{') {
      const closeBrace = this.pattern.indexOf('}', this.pos + 1);
      if (closeBrace !== -1) {
        this.pos = closeBrace + 1;
      }
    }
  }

  private parseEscapeCodePoint(): number {
    const esc = this.pattern[this.pos++];
    switch (esc) {
      case 'n':
        return 10;
      case 'r':
        return 13;
      case 't':
        return 9;
      case 'f':
        return 12;
      case 'v':
        return 11;
      case '0':
        return 0;
      case 'x': {
        const hex = this.pattern.slice(this.pos, this.pos + 2);
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          this.pos += 2;
          return Number.parseInt(hex, 16);
        }
        return 'x'.charCodeAt(0);
      }
      case 'u': {
        if (this.pattern[this.pos] === '{') {
          const closeBrace = this.pattern.indexOf('}', this.pos + 1);
          if (closeBrace !== -1) {
            const hex = this.pattern.slice(this.pos + 1, closeBrace);
            if (/^[0-9a-fA-F]+$/.test(hex)) {
              this.pos = closeBrace + 1;
              return Math.min(Number.parseInt(hex, 16), MAX_CODE_UNIT);
            }
          }
        }
        const hex = this.pattern.slice(this.pos, this.pos + 4);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          this.pos += 4;
          return Number.parseInt(hex, 16);
        }
        return 'u'.charCodeAt(0);
      }
      case 'c': {
        if (this.pos < this.pattern.length && /[a-zA-Z]/.test(this.pattern[this.pos])) {
          const code = this.pattern.charCodeAt(this.pos++) % 32;
          return code;
        }
        return 'c'.charCodeAt(0);
      }
      default:
        return esc.charCodeAt(0);
    }
  }

  private parseOptionalQuantifier(atom: RegexAstNode): RegexAstNode {
    if (this.pos >= this.pattern.length) {
      return atom;
    }

    const ch = this.pattern[this.pos];
    let min: number;
    let max: number;
    let braced = false;

    if (ch === '*') {
      this.pos++;
      min = 0;
      max = Infinity;
    } else if (ch === '+') {
      this.pos++;
      min = 1;
      max = Infinity;
    } else if (ch === '?') {
      this.pos++;
      min = 0;
      max = 1;
    } else if (ch === '{') {
      const parsed = this.tryParseBracedQuantifier();
      if (!parsed) {
        return atom;
      }
      min = parsed.min;
      max = parsed.max;
      braced = true;
    } else {
      return atom;
    }

    let greedy = true;
    if (this.pos < this.pattern.length && this.pattern[this.pos] === '?') {
      greedy = false;
      this.pos++;
    }

    return {
      type: 'Quantifier',
      child: atom,
      min,
      max,
      greedy,
      braced,
    };
  }

  private tryParseBracedQuantifier(): { min: number; max: number } | null {
    const pattern = this.pattern;
    const len = pattern.length;
    let cursor = this.pos + 1; // skip '{'

    const minStart = cursor;
    let min = 0;
    while (cursor < len) {
      const code = pattern.charCodeAt(cursor);
      if (code < 48 || code > 57) {
        break;
      }
      min = min * 10 + (code - 48);
      cursor++;
    }
    if (cursor === minStart || cursor >= len) {
      return null;
    }

    const sepCode = pattern.charCodeAt(cursor);
    if (sepCode === 125) {
      // '}'
      this.pos = cursor + 1;
      return { min, max: min };
    }
    if (sepCode !== 44) {
      // ','
      return null;
    }

    cursor++; // skip ','
    const maxStart = cursor;
    let max = 0;
    while (cursor < len) {
      const code = pattern.charCodeAt(cursor);
      if (code < 48 || code > 57) {
        break;
      }
      max = max * 10 + (code - 48);
      cursor++;
    }
    if (cursor >= len || pattern.charCodeAt(cursor) !== 125) {
      return null;
    }

    this.pos = cursor + 1;
    return {
      min,
      max: cursor === maxStart ? Infinity : max,
    };
  }
}

/**
 * Parses a JavaScript RegExp pattern string into an AST.
 */
export function parseRegexAst(pattern: string): DisjunctionNode {
  return new RegexParser(pattern).parse();
}

function isVariableQuantifier(node: QuantifierNode): boolean {
  return node.max > node.min;
}

function isRepeatingQuantifier(node: QuantifierNode): boolean {
  return node.max > 1;
}

function isVariableRepeatingQuantifier(node: RegexAstNode): node is QuantifierNode {
  return node.type === 'Quantifier' && isRepeatingQuantifier(node) && isVariableQuantifier(node);
}

interface ActiveInterval {
  readonly index: number;
  readonly end: number;
}

interface SweepEvent {
  readonly start: number;
  readonly end: number;
  readonly index: number;
  readonly isRight: boolean;
}

function pushMinHeap(heap: ActiveInterval[], item: ActiveInterval): void {
  heap.push(item);
  let i = heap.length - 1;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[parent].index <= heap[i].index) {
      break;
    }
    const tmp = heap[parent];
    heap[parent] = heap[i];
    heap[i] = tmp;
    i = parent;
  }
}

function popMinHeap(heap: ActiveInterval[]): void {
  const last = heap.pop();
  if (heap.length === 0 || !last) {
    return;
  }
  heap[0] = last;
  let i = 0;
  const n = heap.length;
  while (true) {
    const left = (i << 1) + 1;
    const right = left + 1;
    let smallest = i;
    if (left < n && heap[left].index < heap[smallest].index) {
      smallest = left;
    }
    if (right < n && heap[right].index < heap[smallest].index) {
      smallest = right;
    }
    if (smallest === i) {
      break;
    }
    const tmp = heap[i];
    heap[i] = heap[smallest];
    heap[smallest] = tmp;
    i = smallest;
  }
}

function pushMaxHeap(heap: ActiveInterval[], item: ActiveInterval): void {
  heap.push(item);
  let i = heap.length - 1;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[parent].index >= heap[i].index) {
      break;
    }
    const tmp = heap[parent];
    heap[parent] = heap[i];
    heap[i] = tmp;
    i = parent;
  }
}

function popMaxHeap(heap: ActiveInterval[]): void {
  const last = heap.pop();
  if (heap.length === 0 || !last) {
    return;
  }
  heap[0] = last;
  let i = 0;
  const n = heap.length;
  while (true) {
    const left = (i << 1) + 1;
    const right = left + 1;
    let largest = i;
    if (left < n && heap[left].index > heap[largest].index) {
      largest = left;
    }
    if (right < n && heap[right].index > heap[largest].index) {
      largest = right;
    }
    if (largest === i) {
      break;
    }
    const tmp = heap[i];
    heap[i] = heap[largest];
    heap[largest] = tmp;
    i = largest;
  }
}

/**
 * For a maximal nullable run `[runStart, runEnd]` with optional non-nullable terminator `endIdx`,
 * marks `matched[i] = true` for every `i` in `[runStart, runEnd]` whose `leftCombined[i]`
 * intersects `elRightFirst[j]` for at least one `j` in `(i, endIdx]`.
 * Runs in O((L + R) log (L + R)) time using an interval sweep-line with lazy binary heaps.
 */
function markNullableRunOverlaps(
  runStart: number,
  runEnd: number,
  endIdx: number,
  leftCombinedByIndex: readonly (CharSet | null)[],
  elRightFirst: readonly CharSet[],
  matched: Uint8Array,
): void {
  const events: SweepEvent[] = [];

  for (let i = runStart; i <= runEnd; i++) {
    const leftSet = leftCombinedByIndex[i];
    if (!leftSet || leftSet.length === 0) {
      continue;
    }
    for (let r = 0; r < leftSet.length; r++) {
      const [start, end] = leftSet[r];
      events.push({ start, end, index: i, isRight: false });
    }
  }

  if (events.length === 0) {
    return;
  }

  let hasRightEvents = false;
  for (let j = runStart + 1; j <= endIdx; j++) {
    const rightSet = elRightFirst[j];
    if (rightSet.length === 0) {
      continue;
    }
    hasRightEvents = true;
    for (let r = 0; r < rightSet.length; r++) {
      const [start, end] = rightSet[r];
      events.push({ start, end, index: j, isRight: true });
    }
  }

  if (!hasRightEvents) {
    return;
  }

  // Sort by start ascending; at equal start, process LEFT (false) before RIGHT (true)
  events.sort((a, b) => a.start - b.start || (a.isRight ? 1 : 0) - (b.isRight ? 1 : 0));

  const leftMinHeap: ActiveInterval[] = [];
  const rightMaxHeap: ActiveInterval[] = [];

  for (let e = 0; e < events.length; e++) {
    const ev = events[e];
    const pos = ev.start;
    if (!ev.isRight) {
      if (matched[ev.index] !== 0) {
        continue;
      }
      while (rightMaxHeap.length > 0 && rightMaxHeap[0].end < pos) {
        popMaxHeap(rightMaxHeap);
      }
      if (rightMaxHeap.length > 0 && rightMaxHeap[0].index > ev.index) {
        matched[ev.index] = 1;
      } else {
        pushMinHeap(leftMinHeap, { index: ev.index, end: ev.end });
      }
    } else {
      pushMaxHeap(rightMaxHeap, { index: ev.index, end: ev.end });
      while (leftMinHeap.length > 0) {
        const top = leftMinHeap[0];
        if (top.end < pos) {
          popMinHeap(leftMinHeap);
        } else if (top.index < ev.index) {
          popMinHeap(leftMinHeap);
          matched[top.index] = 1;
        } else {
          break;
        }
      }
    }
  }
}

function hasOverlappingIntervals(ranges: CharRange[]): boolean {
  const len = ranges.length;
  if (len <= 1) {
    return false;
  }
  let isSorted = true;
  let maxEnd = ranges[0][1];
  for (let i = 1; i < len; i++) {
    const start = ranges[i][0];
    const end = ranges[i][1];
    if (start < ranges[i - 1][0]) {
      isSorted = false;
      break;
    }
    if (start <= maxEnd) {
      return true;
    }
    if (end > maxEnd) {
      maxEnd = end;
    }
  }
  if (isSorted) {
    return false;
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  maxEnd = ranges[0][1];
  for (let i = 1; i < len; i++) {
    const start = ranges[i][0];
    const end = ranges[i][1];
    if (start <= maxEnd) {
      return true;
    }
    if (end > maxEnd) {
      maxEnd = end;
    }
  }
  return false;
}

/**
 * Analyzes a parsed RegExp AST for structural ReDoS hazards and complexity metrics.
 */
export function analyzeRegexAst(ast: DisjunctionNode): AstAnalysisFindings {
  const findings: AstAnalysisFindings = {
    nestedQuantifiers: 0,
    nullableRepetitions: 0,
    overlappingAlternations: 0,
    adjacentAmbiguousQuantifiers: 0,
    quantifiedBackreferences: 0,
    lookaheads: 0,
    negativeLookaheads: 0,
    lookbehinds: 0,
    nonCapturingGroups: 0,
    bracedQuantifiers: 0,
    greedyDotQuantifiers: 0,
    groupCount: 0,
    maxGroupDepth: 0,
  };

  // Per-invocation memoization caches (scoped strictly to this analyzeRegexAst call)
  const canMatchEmptyCache = new Map<RegexAstNode, boolean>();
  const firstCharsCache = new Map<RegexAstNode, CharSet>();
  const lastCharsCache = new Map<RegexAstNode, CharSet>();
  const trailingQuantifiersCache = new Map<RegexAstNode, readonly QuantifierNode[]>();
  const leadingQuantifiersCache = new Map<RegexAstNode, readonly QuantifierNode[]>();

  const canMatchEmpty = (node: RegexAstNode): boolean => {
    switch (node.type) {
      case 'CharClass':
      case 'Dot':
      case 'Literal':
      case 'Shorthand':
        return false;
      case 'Assertion':
      case 'Backreference':
        return true; // Conservative: captured group may have matched empty
      case 'Sequence':
        if (node.elements.length === 1) {
          return canMatchEmpty(node.elements[0]);
        }
        break;
      default:
        break;
    }
    const cached = canMatchEmptyCache.get(node);
    if (cached !== undefined) {
      return cached;
    }
    let result: boolean;
    switch (node.type) {
      case 'Disjunction': {
        result = false;
        for (let i = 0; i < node.alternatives.length; i++) {
          if (canMatchEmpty(node.alternatives[i])) {
            result = true;
            break;
          }
        }
        break;
      }
      case 'Sequence': {
        result = true;
        for (let i = 0; i < node.elements.length; i++) {
          if (!canMatchEmpty(node.elements[i])) {
            result = false;
            break;
          }
        }
        break;
      }
      case 'Quantifier':
        result = node.min === 0 || canMatchEmpty(node.child);
        break;
      case 'Group':
        result = canMatchEmpty(node.body);
        break;
    }
    canMatchEmptyCache.set(node, result);
    return result;
  };

  const firstChars = (node: RegexAstNode): CharSet => {
    switch (node.type) {
      case 'Assertion':
        return [];
      case 'CharClass':
        return node.charSet;
      case 'Dot':
        return DOT_RANGES;
      case 'Literal':
        return [[node.codePoint, node.codePoint]];
      case 'Shorthand':
        return shorthandCharSet(node.kind);
      case 'Backreference':
        return ANY_CHAR_RANGES;
      case 'Sequence':
        if (node.elements.length === 1) {
          return firstChars(node.elements[0]);
        }
        break;
      default:
        break;
    }
    const cached = firstCharsCache.get(node);
    if (cached !== undefined) {
      return cached;
    }
    let result: CharSet;
    switch (node.type) {
      case 'Disjunction': {
        const alts = node.alternatives;
        if (alts.length === 1) {
          result = firstChars(alts[0]);
        } else {
          const ranges: CharRange[] = [];
          for (let i = 0; i < alts.length; i++) {
            const alt = alts[i];
            if (
              alt.type === 'Sequence' &&
              alt.elements.length === 1 &&
              alt.elements[0].type === 'Literal'
            ) {
              const cp = alt.elements[0].codePoint;
              ranges.push([cp, cp]);
            } else {
              appendRanges(ranges, firstChars(alt));
            }
          }
          result = normalizeRanges(ranges);
        }
        break;
      }
      case 'Sequence': {
        let single: CharSet | undefined;
        let ranges: CharRange[] | undefined;
        for (let i = 0; i < node.elements.length; i++) {
          const el = node.elements[i];
          const elChars = firstChars(el);
          if (elChars.length > 0) {
            if (single === undefined && ranges === undefined) {
              single = elChars;
            } else {
              if (ranges === undefined) {
                ranges = [];
                if (single !== undefined) {
                  appendRanges(ranges, single);
                  single = undefined;
                }
              }
              appendRanges(ranges, elChars);
            }
          }
          if (!canMatchEmpty(el)) {
            break;
          }
        }
        if (ranges !== undefined) {
          result = normalizeRanges(ranges);
        } else {
          result = single ?? [];
        }
        break;
      }
      case 'Quantifier':
        result = node.max === 0 ? [] : firstChars(node.child);
        break;
      case 'Group':
        result = firstChars(node.body);
        break;
    }
    firstCharsCache.set(node, result);
    return result;
  };

  const lastChars = (node: RegexAstNode): CharSet => {
    switch (node.type) {
      case 'Assertion':
        return [];
      case 'CharClass':
        return node.charSet;
      case 'Dot':
        return DOT_RANGES;
      case 'Literal':
        return [[node.codePoint, node.codePoint]];
      case 'Shorthand':
        return shorthandCharSet(node.kind);
      case 'Backreference':
        return ANY_CHAR_RANGES;
      case 'Sequence':
        if (node.elements.length === 1) {
          return lastChars(node.elements[0]);
        }
        break;
      default:
        break;
    }
    const cached = lastCharsCache.get(node);
    if (cached !== undefined) {
      return cached;
    }
    let result: CharSet;
    switch (node.type) {
      case 'Disjunction': {
        const alts = node.alternatives;
        if (alts.length === 1) {
          result = lastChars(alts[0]);
        } else {
          const ranges: CharRange[] = [];
          for (let i = 0; i < alts.length; i++) {
            const alt = alts[i];
            if (
              alt.type === 'Sequence' &&
              alt.elements.length === 1 &&
              alt.elements[0].type === 'Literal'
            ) {
              const cp = alt.elements[0].codePoint;
              ranges.push([cp, cp]);
            } else {
              appendRanges(ranges, lastChars(alt));
            }
          }
          result = normalizeRanges(ranges);
        }
        break;
      }
      case 'Sequence': {
        let single: CharSet | undefined;
        let ranges: CharRange[] | undefined;
        for (let i = node.elements.length - 1; i >= 0; i--) {
          const el = node.elements[i];
          const elChars = lastChars(el);
          if (elChars.length > 0) {
            if (single === undefined && ranges === undefined) {
              single = elChars;
            } else {
              if (ranges === undefined) {
                ranges = [];
                if (single !== undefined) {
                  appendRanges(ranges, single);
                  single = undefined;
                }
              }
              appendRanges(ranges, elChars);
            }
          }
          if (!canMatchEmpty(el)) {
            break;
          }
        }
        if (ranges !== undefined) {
          result = normalizeRanges(ranges);
        } else {
          result = single ?? [];
        }
        break;
      }
      case 'Quantifier':
        result = node.max === 0 ? [] : lastChars(node.child);
        break;
      case 'Group':
        result = lastChars(node.body);
        break;
    }
    lastCharsCache.set(node, result);
    return result;
  };

  const extractTrailingVariableRepeatingQuantifiers = (
    node: RegexAstNode,
    depth = 0,
  ): readonly QuantifierNode[] => {
    if (depth > MAX_NESTING_DEPTH) {
      return [];
    }
    const cached = trailingQuantifiersCache.get(node);
    if (cached !== undefined) {
      return cached;
    }
    let result: readonly QuantifierNode[];
    if (isVariableRepeatingQuantifier(node)) {
      result = [node];
    } else {
      switch (node.type) {
        case 'Group':
          result = extractTrailingVariableRepeatingQuantifiers(node.body, depth + 1);
          break;
        case 'Disjunction': {
          if (node.alternatives.length === 1) {
            result = extractTrailingVariableRepeatingQuantifiers(node.alternatives[0], depth);
          } else {
            const collected: QuantifierNode[] = [];
            for (let i = 0; i < node.alternatives.length; i++) {
              const altResult = extractTrailingVariableRepeatingQuantifiers(
                node.alternatives[i],
                depth,
              );
              for (let k = 0; k < altResult.length; k++) {
                collected.push(altResult[k]);
              }
            }
            result = collected;
          }
          break;
        }
        case 'Sequence': {
          const collected: QuantifierNode[] = [];
          for (let i = node.elements.length - 1; i >= 0; i--) {
            const el = node.elements[i];
            const elResult = extractTrailingVariableRepeatingQuantifiers(el, depth);
            for (let k = 0; k < elResult.length; k++) {
              collected.push(elResult[k]);
            }
            if (!canMatchEmpty(el)) {
              break;
            }
          }
          result = collected;
          break;
        }
        default:
          result = [];
          break;
      }
    }
    trailingQuantifiersCache.set(node, result);
    return result;
  };

  const extractLeadingVariableRepeatingQuantifiers = (
    node: RegexAstNode,
    depth = 0,
  ): readonly QuantifierNode[] => {
    if (depth > MAX_NESTING_DEPTH) {
      return [];
    }
    const cached = leadingQuantifiersCache.get(node);
    if (cached !== undefined) {
      return cached;
    }
    let result: readonly QuantifierNode[];
    if (isVariableRepeatingQuantifier(node)) {
      result = [node];
    } else {
      switch (node.type) {
        case 'Group':
          result = extractLeadingVariableRepeatingQuantifiers(node.body, depth + 1);
          break;
        case 'Disjunction': {
          if (node.alternatives.length === 1) {
            result = extractLeadingVariableRepeatingQuantifiers(node.alternatives[0], depth);
          } else {
            const collected: QuantifierNode[] = [];
            for (let i = 0; i < node.alternatives.length; i++) {
              const altResult = extractLeadingVariableRepeatingQuantifiers(
                node.alternatives[i],
                depth,
              );
              for (let k = 0; k < altResult.length; k++) {
                collected.push(altResult[k]);
              }
            }
            result = collected;
          }
          break;
        }
        case 'Sequence': {
          const collected: QuantifierNode[] = [];
          for (let i = 0; i < node.elements.length; i++) {
            const el = node.elements[i];
            const elResult = extractLeadingVariableRepeatingQuantifiers(el, depth);
            for (let k = 0; k < elResult.length; k++) {
              collected.push(elResult[k]);
            }
            if (!canMatchEmpty(el)) {
              break;
            }
          }
          result = collected;
          break;
        }
        default:
          result = [];
          break;
      }
    }
    leadingQuantifiersCache.set(node, result);
    return result;
  };

  const overlappingSeparatorCharSet = (
    node: RegexAstNode,
    leftCombined: CharSet,
    depth = 0,
  ): CharSet | null => {
    if (depth > MAX_NESTING_DEPTH) {
      return null;
    }

    switch (node.type) {
      case 'Literal': {
        const charSet: CharSet = [[node.codePoint, node.codePoint]];
        return charSetsIntersect(leftCombined, charSet) ? charSet : null;
      }
      case 'CharClass':
        return charSetsIntersect(leftCombined, node.charSet) ? node.charSet : null;
      case 'Shorthand': {
        const charSet = shorthandCharSet(node.kind);
        return charSetsIntersect(leftCombined, charSet) ? charSet : null;
      }
      case 'Dot':
        return charSetsIntersect(leftCombined, DOT_RANGES) ? DOT_RANGES : null;
      case 'Group':
        return overlappingSeparatorCharSet(node.body, leftCombined, depth + 1);
      case 'Sequence': {
        const ranges: CharRange[] = [];
        for (let i = 0; i < node.elements.length; i++) {
          const el = node.elements[i];
          if (canMatchEmpty(el)) {
            continue;
          }
          const elCharSet = overlappingSeparatorCharSet(el, leftCombined, depth);
          if (elCharSet === null) {
            return null;
          }
          appendRanges(ranges, elCharSet);
        }
        return normalizeRanges(ranges);
      }
      case 'Disjunction': {
        const ranges: CharRange[] = [];
        let hasBridgeableAlt = false;
        for (let i = 0; i < node.alternatives.length; i++) {
          const altCharSet = overlappingSeparatorCharSet(node.alternatives[i], leftCombined, depth);
          if (altCharSet !== null) {
            hasBridgeableAlt = true;
            appendRanges(ranges, altCharSet);
          }
        }
        return hasBridgeableAlt ? normalizeRanges(ranges) : null;
      }
      case 'Quantifier':
        return overlappingSeparatorCharSet(node.child, leftCombined, depth);
      default:
        return null;
    }
  };

  interface WalkContext {
    inRepeatingQuantifier: boolean;
    inVariableRepeatingQuantifier: boolean;
    followChars: CharSet;
    groupDepth: number;
  }

  const walk = (node: RegexAstNode, ctx: WalkContext): void => {
    switch (node.type) {
      case 'Disjunction': {
        const alts = node.alternatives;
        if (ctx.inRepeatingQuantifier && alts.length > 1) {
          let nullableCount = 0;
          let hasOverlap = false;
          for (let i = 0; i < alts.length; i++) {
            if (canMatchEmpty(alts[i])) {
              nullableCount++;
              if (nullableCount >= 2) {
                hasOverlap = true;
                break;
              }
            }
          }
          if (!hasOverlap) {
            const allRanges: CharRange[] = [];
            for (let i = 0; i < alts.length; i++) {
              const alt = alts[i];
              if (
                alt.type === 'Sequence' &&
                alt.elements.length === 1 &&
                alt.elements[0].type === 'Literal'
              ) {
                const cp = alt.elements[0].codePoint;
                allRanges.push([cp, cp]);
              } else {
                appendRanges(allRanges, firstChars(alt));
              }
            }
            hasOverlap = hasOverlappingIntervals(allRanges);
          }
          if (hasOverlap) {
            findings.overlappingAlternations++;
          }
        }
        for (let i = 0; i < alts.length; i++) {
          const alt = alts[i];
          if (
            alt.type === 'Sequence' &&
            alt.elements.length === 1 &&
            alt.elements[0].type === 'Literal'
          ) {
            continue;
          }
          walk(alt, ctx);
        }
        break;
      }

      case 'Sequence': {
        // Check for adjacent ambiguous quantifiers (possibly separated by nullable elements
        // or non-nullable separators that can be bridged by characters overlapping with
        // the preceding quantifier).
        const elements = node.elements;
        const n = elements.length;
        if (n > 1) {
          const elNullable = new Uint8Array(n);
          const elRightFirst: CharSet[] = [];
          const leftCombinedByIndex: (CharSet | null)[] = [];
          let anyLeftQuantifier = false;

          for (let i = 0; i < n; i++) {
            const el = elements[i];
            elNullable[i] = canMatchEmpty(el) ? 1 : 0;

            const rightQuantifiers = extractLeadingVariableRepeatingQuantifiers(el);
            if (rightQuantifiers.length === 0) {
              elRightFirst.push([]);
            } else if (rightQuantifiers.length === 1) {
              elRightFirst.push(firstChars(rightQuantifiers[0]));
            } else {
              const ranges: CharRange[] = [];
              for (let k = 0; k < rightQuantifiers.length; k++) {
                appendRanges(ranges, firstChars(rightQuantifiers[k]));
              }
              elRightFirst.push(normalizeRanges(ranges));
            }

            if (i < n - 1) {
              const leftQuantifiers = extractTrailingVariableRepeatingQuantifiers(el);
              if (leftQuantifiers.length === 0) {
                leftCombinedByIndex.push(null);
              } else if (leftQuantifiers.length === 1) {
                anyLeftQuantifier = true;
                const q = leftQuantifiers[0];
                leftCombinedByIndex.push(unionCharSets(lastChars(q), firstChars(q)));
              } else {
                anyLeftQuantifier = true;
                const ranges: CharRange[] = [];
                for (let k = 0; k < leftQuantifiers.length; k++) {
                  const q = leftQuantifiers[k];
                  appendRanges(ranges, lastChars(q));
                  appendRanges(ranges, firstChars(q));
                }
                leftCombinedByIndex.push(normalizeRanges(ranges));
              }
            } else {
              leftCombinedByIndex.push(null);
            }
          }

          if (anyLeftQuantifier) {
            // For each position k, nextNonNullable[k] is the smallest index >= k that is
            // non-nullable, or n if all elements from k to n - 1 are nullable.
            const nextNonNullable = new Int32Array(n);
            let nextNonNull = n;
            for (let k = n - 1; k >= 0; k--) {
              if (elNullable[k] === 0) {
                nextNonNull = k;
              }
              nextNonNullable[k] = nextNonNull;
            }

            // Precompute per-maximal-nullable-run union of elRightFirst across [runStart, endIdx]
            // (where endIdx = min(nextNonNullable[runStart], n - 1)) and Phase-1 matches inside
            // each nullable run.
            const runUnionRightFirst = new Map<number, CharSet>();
            const matchedInRun = new Uint8Array(n);

            for (let k = 0; k < n;) {
              if (elNullable[k] === 0) {
                k++;
                continue;
              }
              const runStart = k;
              const termIdx = nextNonNullable[k];
              const runEnd = termIdx - 1;
              const endIdx = termIdx < n ? termIdx : n - 1;

              if (runStart > 0) {
                const unionRanges: CharRange[] = [];
                for (let m = runStart; m <= endIdx; m++) {
                  appendRanges(unionRanges, elRightFirst[m]);
                }
                runUnionRightFirst.set(runStart, normalizeRanges(unionRanges));
              }

              if (runEnd >= runStart) {
                markNullableRunOverlaps(
                  runStart,
                  runEnd,
                  endIdx,
                  leftCombinedByIndex,
                  elRightFirst,
                  matchedInRun,
                );
              }

              k = termIdx;
            }

            for (let i = 0; i < n - 1; i++) {
              const leftCombined = leftCombinedByIndex[i];
              if (leftCombined === null) {
                continue;
              }

              // Phase 1: check up to and including the first non-nullable element after i.
              let j: number;
              if (elNullable[i] === 1) {
                if (matchedInRun[i] === 1) {
                  findings.adjacentAmbiguousQuantifiers++;
                  continue;
                }
                j = nextNonNullable[i];
              } else {
                const nextIdx = i + 1;
                if (elNullable[nextIdx] === 1) {
                  const runRight = runUnionRightFirst.get(nextIdx) ?? [];
                  if (runRight.length > 0 && charSetsIntersect(leftCombined, runRight)) {
                    findings.adjacentAmbiguousQuantifiers++;
                    continue;
                  }
                  j = nextNonNullable[nextIdx];
                } else {
                  const rightFirst = elRightFirst[nextIdx];
                  if (rightFirst.length > 0 && charSetsIntersect(leftCombined, rightFirst)) {
                    findings.adjacentAmbiguousQuantifiers++;
                    continue;
                  }
                  j = nextIdx;
                }
              }

              // Phase 2: elements[j] is non-nullable (if j < n) and its elRightFirst[j] was
              // already checked in Phase 1. Check separator bridging and continue across any
              // subsequent bridged separators / nullable runs.
              let separatorChars: CharSet = [];
              while (j < n) {
                const sepCharSet = overlappingSeparatorCharSet(elements[j], leftCombined);
                if (sepCharSet === null) {
                  break;
                }
                separatorChars = unionCharSets(separatorChars, sepCharSet);
                j++;
                if (j >= n) {
                  break;
                }

                if (elNullable[j] === 1) {
                  const runRight = runUnionRightFirst.get(j) ?? [];
                  if (
                    runRight.length > 0 &&
                    (charSetsIntersect(leftCombined, runRight) ||
                      (separatorChars.length > 0 && charSetsIntersect(separatorChars, runRight)))
                  ) {
                    findings.adjacentAmbiguousQuantifiers++;
                    break;
                  }
                  j = nextNonNullable[j];
                } else {
                  const rightFirst = elRightFirst[j];
                  if (
                    rightFirst.length > 0 &&
                    (charSetsIntersect(leftCombined, rightFirst) ||
                      (separatorChars.length > 0 && charSetsIntersect(separatorChars, rightFirst)))
                  ) {
                    findings.adjacentAmbiguousQuantifiers++;
                    break;
                  }
                }
              }
            }
          }
        }
        if (ctx.inRepeatingQuantifier && elements.length > 0) {
          if (elements.length === 1) {
            walk(elements[0], ctx);
          } else {
            const elementFollows: CharSet[] = Array.from({ length: elements.length });
            let runningFollow = ctx.followChars;
            for (let i = elements.length - 1; i >= 0; i--) {
              elementFollows[i] = runningFollow;
              if (i > 0) {
                const el = elements[i];
                runningFollow = canMatchEmpty(el)
                  ? unionCharSets(runningFollow, firstChars(el))
                  : firstChars(el);
              }
            }
            for (let i = 0; i < elements.length; i++) {
              walk(elements[i], {
                ...ctx,
                followChars: elementFollows[i],
              });
            }
          }
        } else {
          for (const el of elements) {
            walk(el, ctx);
          }
        }
        break;
      }

      case 'Quantifier': {
        if (node.braced) {
          findings.bracedQuantifiers++;
        }
        if (node.greedy && node.child.type === 'Dot') {
          findings.greedyDotQuantifiers++;
        }

        const repeating = isRepeatingQuantifier(node);
        const variable = isVariableQuantifier(node);

        if (
          repeating &&
          ctx.inRepeatingQuantifier &&
          (variable || ctx.inVariableRepeatingQuantifier)
        ) {
          findings.nestedQuantifiers++;
        } else if (
          !repeating &&
          variable &&
          ctx.inRepeatingQuantifier &&
          node.min === 0 &&
          node.max >= 1 &&
          (canMatchEmpty(node.child) || charSetsIntersect(firstChars(node.child), ctx.followChars))
        ) {
          findings.nestedQuantifiers++;
        }

        if (node.max === Infinity && canMatchEmpty(node.child)) {
          findings.nullableRepetitions++;
        }

        const nextFollowChars = repeating
          ? ctx.inRepeatingQuantifier
            ? unionCharSets(ctx.followChars, firstChars(node.child))
            : firstChars(node.child)
          : ctx.followChars;

        walk(node.child, {
          inRepeatingQuantifier: ctx.inRepeatingQuantifier || repeating,
          inVariableRepeatingQuantifier:
            ctx.inVariableRepeatingQuantifier || (repeating && variable),
          followChars: nextFollowChars,
          groupDepth: ctx.groupDepth,
        });
        break;
      }

      case 'Group': {
        const nextDepth = ctx.groupDepth + 1;
        findings.groupCount++;
        if (nextDepth > findings.maxGroupDepth) {
          findings.maxGroupDepth = nextDepth;
        }
        if (node.kind === 'non-capturing') {
          findings.nonCapturingGroups++;
        }
        walk(node.body, {
          ...ctx,
          groupDepth: nextDepth,
        });
        break;
      }

      case 'Assertion': {
        if (node.kind === 'lookahead') {
          findings.lookaheads++;
        } else if (node.kind === 'negative-lookahead') {
          findings.negativeLookaheads++;
        } else if (node.kind === 'lookbehind' || node.kind === 'negative-lookbehind') {
          findings.lookbehinds++;
        }
        if (node.body) {
          const nextDepth = ctx.groupDepth + 1;
          findings.groupCount++;
          if (nextDepth > findings.maxGroupDepth) {
            findings.maxGroupDepth = nextDepth;
          }
          // Lookarounds are zero-width; reset repeating quantifier context inside body?
          // Keep repeating context because a lookahead inside a repetition can still backtrack exponentially.
          walk(node.body, {
            ...ctx,
            followChars: [],
            groupDepth: nextDepth,
          });
        }
        break;
      }

      case 'Backreference': {
        if (ctx.inRepeatingQuantifier) {
          findings.quantifiedBackreferences++;
        }
        break;
      }

      case 'CharClass':
      case 'Dot':
      case 'Literal':
      case 'Shorthand':
        break;
    }
  };

  walk(ast, {
    inRepeatingQuantifier: false,
    inVariableRepeatingQuantifier: false,
    followChars: [],
    groupDepth: 0,
  });

  return findings;
}
