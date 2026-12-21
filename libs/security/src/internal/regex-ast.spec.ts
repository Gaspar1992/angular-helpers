import { describe, it, expect } from 'vitest';
import { analyzeRegexAst, parseRegexAst } from './regex-ast';

describe('regex-ast', () => {
  describe('parseRegexAst', () => {
    it('parses shorthands, word boundaries, negated character classes, and escapes', () => {
      const ast = parseRegexAst(
        '\\b\\B\\d\\D\\w\\W\\s\\S[^a-z][\\d\\D\\w\\W\\s\\S][a-\\d]\\p{L}[\\p{L}]',
      );
      expect(ast.type).toBe('Disjunction');
      expect(ast.alternatives[0].elements.length).toBeGreaterThan(10);
    });

    it('parses character class escapes and control/hex/unicode escapes', () => {
      const ast = parseRegexAst(
        '\\n\\r\\t\\f\\v\\0\\x41\\xZZ\\u0041\\u{41}\\u{ZZZZ}\\uZZZZ\\cA\\c1[\\n\\x41\\u0041]',
      );
      expect(ast.type).toBe('Disjunction');
      expect(ast.alternatives[0].elements.length).toBeGreaterThan(10);
    });

    it('parses named groups, negative lookbehind, modifier groups, and backreferences', () => {
      const ast = parseRegexAst('(?<word>a+)(?<!foo)(?i:bar)\\k<word>\\10');
      const findings = analyzeRegexAst(ast);
      expect(findings.lookbehinds).toBe(1);
      expect(findings.nonCapturingGroups).toBe(1);
      expect(findings.groupCount).toBe(3);
    });

    it('parses braced, open-ended, lazy, and literal-brace quantifiers', () => {
      const ast = parseRegexAst('a{3}b{2,}c+?d*?e{notquant}f{0}');
      const findings = analyzeRegexAst(ast);
      expect(findings.bracedQuantifiers).toBe(3);
    });

    it('throws SyntaxError on malformed constructs and excessive nesting depth', () => {
      expect(() => parseRegexAst('abc)')).toThrow(SyntaxError);
      expect(() => parseRegexAst('*abc')).toThrow(SyntaxError);
      expect(() => parseRegexAst('+abc')).toThrow(SyntaxError);
      expect(() => parseRegexAst('?abc')).toThrow(SyntaxError);
      expect(() => parseRegexAst('(?<unterminated')).toThrow(SyntaxError);
      expect(() => parseRegexAst('(?x)')).toThrow(SyntaxError);
      expect(() => parseRegexAst('(unterminated')).toThrow(SyntaxError);
      expect(() => parseRegexAst('[unterminated')).toThrow(SyntaxError);
      expect(() => parseRegexAst('[a\\')).toThrow(SyntaxError);
      expect(() => parseRegexAst('a\\')).toThrow(SyntaxError);

      const deeplyNested = '('.repeat(65) + 'a' + ')'.repeat(65);
      expect(() => parseRegexAst(deeplyNested)).toThrow(/Maximum group nesting depth/);
    });
  });

  describe('analyzeRegexAst', () => {
    it('detects adjacent ambiguous quantifiers across shorthands, assertions, dots, and backreferences', () => {
      expect(analyzeRegexAst(parseRegexAst('\\d+\\d+')).adjacentAmbiguousQuantifiers).toBe(1);
      expect(analyzeRegexAst(parseRegexAst('\\D+\\D+')).adjacentAmbiguousQuantifiers).toBe(1);
      expect(analyzeRegexAst(parseRegexAst('\\w+\\w+')).adjacentAmbiguousQuantifiers).toBe(1);
      expect(analyzeRegexAst(parseRegexAst('\\W+\\W+')).adjacentAmbiguousQuantifiers).toBe(1);
      expect(analyzeRegexAst(parseRegexAst('\\s+\\s+')).adjacentAmbiguousQuantifiers).toBe(1);
      expect(analyzeRegexAst(parseRegexAst('\\S+\\S+')).adjacentAmbiguousQuantifiers).toBe(1);
      expect(analyzeRegexAst(parseRegexAst('.+.+')).adjacentAmbiguousQuantifiers).toBe(1);
      expect(analyzeRegexAst(parseRegexAst('a+\\ba+')).adjacentAmbiguousQuantifiers).toBe(1);
      expect(analyzeRegexAst(parseRegexAst('(a+)\\1+')).quantifiedBackreferences).toBe(1);
      expect(analyzeRegexAst(parseRegexAst('(a)(?:\\1)+')).quantifiedBackreferences).toBe(1);
    });

    it('handles zero-max quantifiers, empty alternations, and nullable overlapping alternations', () => {
      const zeroQuant = analyzeRegexAst(parseRegexAst('a{0}b+c+'));
      expect(zeroQuant.adjacentAmbiguousQuantifiers).toBe(0);

      const nullableOverlap = analyzeRegexAst(parseRegexAst('(a?|b?)+'));
      expect(nullableOverlap.overlappingAlternations).toBe(1);
      expect(nullableOverlap.nullableRepetitions).toBe(1);

      const emptyCharClass = analyzeRegexAst(parseRegexAst('[^\\u0000-\\uffff]+a+'));
      expect(emptyCharClass.adjacentAmbiguousQuantifiers).toBe(0);
    });

    it('detects greedy dot quantifiers but not lazy dot quantifiers', () => {
      expect(analyzeRegexAst(parseRegexAst('.+')).greedyDotQuantifiers).toBe(1);
      expect(analyzeRegexAst(parseRegexAst('.+?')).greedyDotQuantifiers).toBe(0);
    });

    it('tracks group depth and handles non-disjoint vs disjoint alternations', () => {
      const disjoint = analyzeRegexAst(parseRegexAst('(\\d+|[a-z]+)+'));
      expect(disjoint.overlappingAlternations).toBe(0);
      expect(disjoint.nestedQuantifiers).toBe(2);

      const adjacentDisjoint = analyzeRegexAst(parseRegexAst('\\d+a{0}[a-z]+'));
      expect(adjacentDisjoint.adjacentAmbiguousQuantifiers).toBe(0);
    });
  });
});
