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
  if (ranges.length === 0) return [];
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: CharRange[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const [start, end] = sorted[i];
    const last = merged[merged.length - 1];
    if (start <= last[1] + 1) {
      merged[merged.length - 1] = [last[0], Math.max(last[1], end)];
    } else {
      merged.push([start, end]);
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

function unionCharSets(a: CharSet, b: CharSet): CharSet {
  if (a.length === 0) return b;
  if (b.length === 0) return a;
  return normalizeRanges([...a, ...b]);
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
      const match = /^\{(\d+)(?:,(\d*))?\}/.exec(this.pattern.slice(this.pos));
      if (!match) {
        return atom;
      }
      min = Number.parseInt(match[1], 10);
      if (match[2] === undefined) {
        max = min;
      } else if (match[2] === '') {
        max = Infinity;
      } else {
        max = Number.parseInt(match[2], 10);
      }
      this.pos += match[0].length;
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
}

/**
 * Parses a JavaScript RegExp pattern string into an AST.
 */
export function parseRegexAst(pattern: string): DisjunctionNode {
  return new RegexParser(pattern).parse();
}

function canMatchEmpty(node: RegexAstNode): boolean {
  switch (node.type) {
    case 'Disjunction':
      return node.alternatives.some((alt) => canMatchEmpty(alt));
    case 'Sequence':
      return node.elements.every((el) => canMatchEmpty(el));
    case 'Quantifier':
      return node.min === 0 || canMatchEmpty(node.child);
    case 'Group':
      return canMatchEmpty(node.body);
    case 'Assertion':
      return true;
    case 'Backreference':
      return true; // Conservative: captured group may have matched empty
    case 'CharClass':
    case 'Dot':
    case 'Literal':
    case 'Shorthand':
      return false;
  }
}

function firstChars(node: RegexAstNode): CharSet {
  switch (node.type) {
    case 'Disjunction': {
      let acc: CharSet = [];
      for (const alt of node.alternatives) {
        acc = unionCharSets(acc, firstChars(alt));
      }
      return acc;
    }
    case 'Sequence': {
      let acc: CharSet = [];
      for (const el of node.elements) {
        acc = unionCharSets(acc, firstChars(el));
        if (!canMatchEmpty(el)) {
          break;
        }
      }
      return acc;
    }
    case 'Quantifier':
      return node.max === 0 ? [] : firstChars(node.child);
    case 'Group':
      return firstChars(node.body);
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
  }
}

function lastChars(node: RegexAstNode): CharSet {
  switch (node.type) {
    case 'Disjunction': {
      let acc: CharSet = [];
      for (const alt of node.alternatives) {
        acc = unionCharSets(acc, lastChars(alt));
      }
      return acc;
    }
    case 'Sequence': {
      let acc: CharSet = [];
      for (let i = node.elements.length - 1; i >= 0; i--) {
        const el = node.elements[i];
        acc = unionCharSets(acc, lastChars(el));
        if (!canMatchEmpty(el)) {
          break;
        }
      }
      return acc;
    }
    case 'Quantifier':
      return node.max === 0 ? [] : lastChars(node.child);
    case 'Group':
      return lastChars(node.body);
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
  }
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

function extractTrailingVariableRepeatingQuantifiers(
  node: RegexAstNode,
  depth = 0,
): QuantifierNode[] {
  if (depth > MAX_NESTING_DEPTH) {
    return [];
  }
  if (isVariableRepeatingQuantifier(node)) {
    return [node];
  }
  switch (node.type) {
    case 'Group':
      return extractTrailingVariableRepeatingQuantifiers(node.body, depth + 1);
    case 'Disjunction': {
      const result: QuantifierNode[] = [];
      for (const alt of node.alternatives) {
        result.push(...extractTrailingVariableRepeatingQuantifiers(alt, depth));
      }
      return result;
    }
    case 'Sequence': {
      const result: QuantifierNode[] = [];
      for (let i = node.elements.length - 1; i >= 0; i--) {
        const el = node.elements[i];
        result.push(...extractTrailingVariableRepeatingQuantifiers(el, depth));
        if (!canMatchEmpty(el)) {
          break;
        }
      }
      return result;
    }
    default:
      return [];
  }
}

function extractLeadingVariableRepeatingQuantifiers(
  node: RegexAstNode,
  depth = 0,
): QuantifierNode[] {
  if (depth > MAX_NESTING_DEPTH) {
    return [];
  }
  if (isVariableRepeatingQuantifier(node)) {
    return [node];
  }
  switch (node.type) {
    case 'Group':
      return extractLeadingVariableRepeatingQuantifiers(node.body, depth + 1);
    case 'Disjunction': {
      const result: QuantifierNode[] = [];
      for (const alt of node.alternatives) {
        result.push(...extractLeadingVariableRepeatingQuantifiers(alt, depth));
      }
      return result;
    }
    case 'Sequence': {
      const result: QuantifierNode[] = [];
      for (const el of node.elements) {
        result.push(...extractLeadingVariableRepeatingQuantifiers(el, depth));
        if (!canMatchEmpty(el)) {
          break;
        }
      }
      return result;
    }
    default:
      return [];
  }
}

function overlappingSeparatorCharSet(
  node: RegexAstNode,
  leftLast: CharSet,
  leftFirst: CharSet,
  depth = 0,
): CharSet | null {
  if (depth > MAX_NESTING_DEPTH) {
    return null;
  }

  switch (node.type) {
    case 'Literal': {
      const charSet: CharSet = [[node.codePoint, node.codePoint]];
      return charSetsIntersect(leftLast, charSet) || charSetsIntersect(leftFirst, charSet)
        ? charSet
        : null;
    }
    case 'CharClass':
      return charSetsIntersect(leftLast, node.charSet) || charSetsIntersect(leftFirst, node.charSet)
        ? node.charSet
        : null;
    case 'Shorthand': {
      const charSet = shorthandCharSet(node.kind);
      return charSetsIntersect(leftLast, charSet) || charSetsIntersect(leftFirst, charSet)
        ? charSet
        : null;
    }
    case 'Dot':
      return charSetsIntersect(leftLast, DOT_RANGES) || charSetsIntersect(leftFirst, DOT_RANGES)
        ? DOT_RANGES
        : null;
    case 'Group':
      return overlappingSeparatorCharSet(node.body, leftLast, leftFirst, depth + 1);
    case 'Sequence': {
      let acc: CharSet = [];
      for (const el of node.elements) {
        if (canMatchEmpty(el)) {
          continue;
        }
        const elCharSet = overlappingSeparatorCharSet(el, leftLast, leftFirst, depth);
        if (elCharSet === null) {
          return null;
        }
        acc = unionCharSets(acc, elCharSet);
      }
      return acc;
    }
    case 'Disjunction': {
      let acc: CharSet = [];
      let hasBridgeableAlt = false;
      for (const alt of node.alternatives) {
        const altCharSet = overlappingSeparatorCharSet(alt, leftLast, leftFirst, depth);
        if (altCharSet !== null) {
          hasBridgeableAlt = true;
          acc = unionCharSets(acc, altCharSet);
        }
      }
      return hasBridgeableAlt ? acc : null;
    }
    case 'Quantifier':
      return overlappingSeparatorCharSet(node.child, leftLast, leftFirst, depth);
    default:
      return null;
  }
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

  interface WalkContext {
    inRepeatingQuantifier: boolean;
    inVariableRepeatingQuantifier: boolean;
    followChars: CharSet;
    groupDepth: number;
  }

  const walk = (node: RegexAstNode, ctx: WalkContext): void => {
    switch (node.type) {
      case 'Disjunction': {
        if (ctx.inRepeatingQuantifier && node.alternatives.length > 1) {
          const altFirstSets = node.alternatives.map((alt) => firstChars(alt));
          let hasOverlap = false;
          for (let i = 0; i < node.alternatives.length && !hasOverlap; i++) {
            for (let j = i + 1; j < node.alternatives.length; j++) {
              if (
                charSetsIntersect(altFirstSets[i], altFirstSets[j]) ||
                (canMatchEmpty(node.alternatives[i]) && canMatchEmpty(node.alternatives[j]))
              ) {
                hasOverlap = true;
                break;
              }
            }
          }
          if (hasOverlap) {
            findings.overlappingAlternations++;
          }
        }
        for (const alt of node.alternatives) {
          walk(alt, ctx);
        }
        break;
      }

      case 'Sequence': {
        // Check for adjacent ambiguous quantifiers (possibly separated by nullable elements
        // or non-nullable separators that can be bridged by characters overlapping with
        // the preceding quantifier)
        const elements = node.elements;
        for (let i = 0; i < elements.length; i++) {
          const leftQuantifiers = extractTrailingVariableRepeatingQuantifiers(elements[i]);
          if (leftQuantifiers.length === 0) continue;

          let leftLast: CharSet = [];
          let leftFirst: CharSet = [];
          for (const q of leftQuantifiers) {
            leftLast = unionCharSets(leftLast, lastChars(q));
            leftFirst = unionCharSets(leftFirst, firstChars(q));
          }

          let separatorChars: CharSet = [];
          for (let j = i + 1; j < elements.length; j++) {
            const right = elements[j];
            const rightQuantifiers = extractLeadingVariableRepeatingQuantifiers(right);
            if (rightQuantifiers.length > 0) {
              let rightFirst: CharSet = [];
              for (const q of rightQuantifiers) {
                rightFirst = unionCharSets(rightFirst, firstChars(q));
              }
              if (
                charSetsIntersect(leftLast, rightFirst) ||
                charSetsIntersect(leftFirst, rightFirst) ||
                (separatorChars.length > 0 && charSetsIntersect(separatorChars, rightFirst))
              ) {
                findings.adjacentAmbiguousQuantifiers++;
                break;
              }
            }
            if (!canMatchEmpty(right)) {
              const sepCharSet = overlappingSeparatorCharSet(right, leftLast, leftFirst);
              if (sepCharSet !== null) {
                separatorChars = unionCharSets(separatorChars, sepCharSet);
                continue;
              }
              break;
            }
          }
        }
        if (ctx.inRepeatingQuantifier && elements.length > 0) {
          const elementFollows: CharSet[] = Array.from({ length: elements.length });
          let runningFollow = ctx.followChars;
          for (let i = elements.length - 1; i >= 0; i--) {
            elementFollows[i] = runningFollow;
            const el = elements[i];
            runningFollow = canMatchEmpty(el)
              ? unionCharSets(runningFollow, firstChars(el))
              : firstChars(el);
          }
          for (let i = 0; i < elements.length; i++) {
            walk(elements[i], {
              ...ctx,
              followChars: elementFollows[i],
            });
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
