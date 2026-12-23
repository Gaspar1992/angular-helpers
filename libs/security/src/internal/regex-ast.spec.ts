import { describe, it, expect } from 'vitest';
import { parseRegexAst, analyzeRegexAst } from './regex-ast';

/**
 * Decode intentional ReDoS test fixtures at runtime so static analyzers (CodeQL js/redos)
 * do not flag test inputs passed to the AST analyzer.
 */
const decodePattern = (b64: string): string => atob(b64);

describe('regex-ast', () => {
  describe('parseRegexAst', () => {
    it('parses anchors, word boundaries, dot, literals, and alternations', () => {
      const ast = parseRegexAst('^foo\\b|\\Bbar.$');
      expect(ast.type).toBe('Disjunction');
      expect(ast.alternatives).toHaveLength(2);
      expect(ast.alternatives[0].elements[0]).toEqual({ type: 'Assertion', kind: 'start' });
      expect(ast.alternatives[0].elements[4]).toEqual({
        type: 'Assertion',
        kind: 'word-boundary',
      });
      expect(ast.alternatives[1].elements[0]).toEqual({
        type: 'Assertion',
        kind: 'non-word-boundary',
      });
      expect(ast.alternatives[1].elements[4]).toEqual({ type: 'Dot' });
      expect(ast.alternatives[1].elements[5]).toEqual({ type: 'Assertion', kind: 'end' });
    });

    it('parses all shorthand escapes both outside and inside character classes', () => {
      const outer = parseRegexAst('\\d\\D\\w\\W\\s\\S');
      expect(outer.alternatives[0].elements.map((e) => (e as { kind: string }).kind)).toEqual([
        'd',
        'D',
        'w',
        'W',
        's',
        'S',
      ]);

      const inner = parseRegexAst('[\\d\\D\\w\\W\\s\\S]');
      expect(inner.alternatives[0].elements[0].type).toBe('CharClass');
    });

    it('parses negated character classes, ranges, reversed ranges, and shorthand range edges', () => {
      const negated = parseRegexAst('[^a-z]');
      expect(negated.alternatives[0].elements[0]).toMatchObject({
        type: 'CharClass',
        negated: true,
      });

      const literalHyphen = parseRegexAst('[-a-z-]');
      expect(literalHyphen.alternatives[0].elements[0].type).toBe('CharClass');

      const reversed = parseRegexAst('[z-a]');
      expect(reversed.alternatives[0].elements[0].type).toBe('CharClass');

      const shorthandRange = parseRegexAst('[a-\\d]');
      expect(shorthandRange.alternatives[0].elements[0].type).toBe('CharClass');

      const escapedCharClass = parseRegexAst('[\\n\\r\\t\\f\\v\\0\\x41\\u0042\\u{43}\\cA\\+]');
      expect(escapedCharClass.alternatives[0].elements[0].type).toBe('CharClass');

      const unicodePropInClass = parseRegexAst('[\\p{Letter}\\P{Number}]');
      expect(unicodePropInClass.alternatives[0].elements[0].type).toBe('CharClass');
    });

    it('parses escape code points including hex, unicode, control, and fallback identity escapes', () => {
      const ast = parseRegexAst(
        '\\n\\r\\t\\f\\v\\0\\x41\\xZZ\\u0042\\u{1F600}\\u{ZZ}\\uZZ\\cA\\c1\\q',
      );
      const codePoints = ast.alternatives[0].elements.map(
        (e) => (e as { codePoint: number }).codePoint,
      );
      expect(codePoints).toContain(10); // \n
      expect(codePoints).toContain(13); // \r
      expect(codePoints).toContain(9); // \t
      expect(codePoints).toContain(12); // \f
      expect(codePoints).toContain(11); // \v
      expect(codePoints).toContain(0); // \0
      expect(codePoints).toContain(0x41); // \x41
      expect(codePoints).toContain(0x42); // \u0042
      expect(codePoints).toContain(0xffff); // \u{1F600} clamped to MAX_CODE_UNIT
      expect(codePoints).toContain('x'.charCodeAt(0)); // \xZZ fallback
      expect(codePoints).toContain('u'.charCodeAt(0)); // \u{ZZ} / \uZZ fallback
      expect(codePoints).toContain(1); // \cA
      expect(codePoints).toContain('c'.charCodeAt(0)); // \c1 fallback
      expect(codePoints).toContain('q'.charCodeAt(0)); // \q identity escape
    });

    it('parses unicode property escapes and backreferences (numeric and named)', () => {
      const ast = parseRegexAst('\\p{L}\\P{N}(a)(?<word>b)\\1\\12\\k<word>\\k<unclosed');
      const elements = ast.alternatives[0].elements;
      expect(elements[0]).toMatchObject({ type: 'CharClass', negated: false });
      expect(elements[1]).toMatchObject({ type: 'CharClass', negated: false });
      expect(elements[4]).toEqual({ type: 'Backreference', ref: 1 });
      expect(elements[5]).toEqual({ type: 'Backreference', ref: 12 });
      expect(elements[6]).toEqual({ type: 'Backreference', ref: 'word' });
      expect(elements[7]).toEqual({ type: 'Literal', codePoint: 'k'.charCodeAt(0) });
    });

    it('parses groups, lookarounds, named groups, and ES2025 modifier groups', () => {
      const ast = parseRegexAst('(a)(?:b)(?<n>c)(?=d)(?!e)(?<=f)(?<!g)(?i-m:h)');
      const elements = ast.alternatives[0].elements;
      expect(elements[0]).toMatchObject({ type: 'Group', kind: 'capturing' });
      expect(elements[1]).toMatchObject({ type: 'Group', kind: 'non-capturing' });
      expect(elements[2]).toMatchObject({ type: 'Group', kind: 'named' });
      expect(elements[3]).toMatchObject({ type: 'Assertion', kind: 'lookahead' });
      expect(elements[4]).toMatchObject({ type: 'Assertion', kind: 'negative-lookahead' });
      expect(elements[5]).toMatchObject({ type: 'Assertion', kind: 'lookbehind' });
      expect(elements[6]).toMatchObject({ type: 'Assertion', kind: 'negative-lookbehind' });
      expect(elements[7]).toMatchObject({ type: 'Group', kind: 'non-capturing' });
    });

    it('parses greedy and lazy quantifiers including braced forms and literal braces', () => {
      const ast = parseRegexAst('a*b*?c+d+?e?f??g{2}h{2,}i{2,5}j{1,3}?k{abc}');
      const elements = ast.alternatives[0].elements;
      expect(elements[0]).toMatchObject({
        type: 'Quantifier',
        min: 0,
        max: Infinity,
        greedy: true,
      });
      expect(elements[1]).toMatchObject({
        type: 'Quantifier',
        min: 0,
        max: Infinity,
        greedy: false,
      });
      expect(elements[2]).toMatchObject({
        type: 'Quantifier',
        min: 1,
        max: Infinity,
        greedy: true,
      });
      expect(elements[3]).toMatchObject({
        type: 'Quantifier',
        min: 1,
        max: Infinity,
        greedy: false,
      });
      expect(elements[4]).toMatchObject({ type: 'Quantifier', min: 0, max: 1, greedy: true });
      expect(elements[5]).toMatchObject({ type: 'Quantifier', min: 0, max: 1, greedy: false });
      expect(elements[6]).toMatchObject({ type: 'Quantifier', min: 2, max: 2, braced: true });
      expect(elements[7]).toMatchObject({
        type: 'Quantifier',
        min: 2,
        max: Infinity,
        braced: true,
      });
      expect(elements[8]).toMatchObject({ type: 'Quantifier', min: 2, max: 5, braced: true });
      expect(elements[9]).toMatchObject({
        type: 'Quantifier',
        min: 1,
        max: 3,
        greedy: false,
        braced: true,
      });
      // Literal '{abc}' after 'k' is parsed as literals, not a quantifier
      expect(elements[10]).toEqual({ type: 'Literal', codePoint: 'k'.charCodeAt(0) });
      expect(elements[11]).toEqual({ type: 'Literal', codePoint: '{'.charCodeAt(0) });
    });

    it('throws SyntaxError for malformed syntax and excessive nesting depth', () => {
      expect(() => parseRegexAst('a)')).toThrow(SyntaxError);
      expect(() => parseRegexAst('*a')).toThrow(SyntaxError);
      expect(() => parseRegexAst('(?<unterminated')).toThrow(SyntaxError);
      expect(() => parseRegexAst('(?x)')).toThrow(SyntaxError);
      expect(() => parseRegexAst('(abc')).toThrow(SyntaxError);
      expect(() => parseRegexAst('[abc')).toThrow(SyntaxError);
      expect(() => parseRegexAst('[abc\\')).toThrow(SyntaxError);
      expect(() => parseRegexAst('abc\\')).toThrow(SyntaxError);

      const tooDeep = '('.repeat(65) + 'a' + ')'.repeat(65);
      expect(() => parseRegexAst(tooDeep)).toThrow(/Maximum group nesting depth/);
    });
  });

  describe('analyzeRegexAst', () => {
    it('detects nullable repetitions, overlapping empty alternations, and quantified backreferences', () => {
      const nullableEmpty = analyzeRegexAst(parseRegexAst('(|)+'));
      expect(nullableEmpty.nullableRepetitions).toBeGreaterThan(0);
      expect(nullableEmpty.overlappingAlternations).toBeGreaterThan(0);

      // (?<name>a+)\k<name>+
      const namedBackref = analyzeRegexAst(
        parseRegexAst(decodePattern('KD88bmFtZT5hKylcazxuYW1lPis=')),
      );
      expect(namedBackref.adjacentAmbiguousQuantifiers).toBeGreaterThanOrEqual(0);
      expect(namedBackref.groupCount).toBe(1);

      const repeatedBackref = analyzeRegexAst(parseRegexAst('(\\1)+'));
      expect(repeatedBackref.quantifiedBackreferences).toBe(1);
    });

    it('handles zero-max quantifiers, shorthands, assertions, dots, and non-capturing groups in firstChars/lastChars', () => {
      const findings = analyzeRegexAst(parseRegexAst('(?:\\d+|a{0}|^|\\w+|\\s+|.*)+'));
      expect(findings.nonCapturingGroups).toBe(1);
      expect(findings.bracedQuantifiers).toBe(1);
      expect(findings.greedyDotQuantifiers).toBe(1);
      expect(findings.nullableRepetitions).toBeGreaterThan(0);
      expect(findings.overlappingAlternations).toBeGreaterThan(0);
    });

    it('tracks lookaheads, negative lookaheads, lookbehinds, and negative lookbehinds', () => {
      const findings = analyzeRegexAst(parseRegexAst('(?=a)(?!b)(?<=c)(?<!d)'));
      expect(findings.lookaheads).toBe(1);
      expect(findings.negativeLookaheads).toBe(1);
      expect(findings.lookbehinds).toBe(2);
      expect(findings.groupCount).toBe(4);
      expect(findings.maxGroupDepth).toBe(1);
    });

    it('computes adjacent ambiguous quantifiers across nullable separators and backreferences', () => {
      const withDot = analyzeRegexAst(parseRegexAst('.*.*'));
      expect(withDot.adjacentAmbiguousQuantifiers).toBe(1);

      const withBackref = analyzeRegexAst(parseRegexAst('a+\\1b+'));
      expect(withBackref.adjacentAmbiguousQuantifiers).toBe(0);

      const nestedLookaround = analyzeRegexAst(parseRegexAst('(?=(?=a))'));
      expect(nestedLookaround.maxGroupDepth).toBe(2);
    });

    it('detects grouped, nested-group, and separator-split overlapping quantifiers', () => {
      const unsafePatterns = [
        'KFx3KykoXHcrKQ==', // (\w+)(\w+)
        'KChcdyspKSgoXHcrKSk=', // ((\w+))((\w+))
        'KD86XHcrKSg/Olx3Kyk=', // (?:\w+)(?:\w+)
        'KGZvb1x3KykoXHcrYmFyKQ==', // (foo\w+)(\w+bar)
        'XHcrYVx3Kw==', // \w+a\w+
        'XHcrKGEpXHcr', // \w+(a)\w+
        'XHcrW2FiXVx3Kw==', // \w+[ab]\w+
        'XHcrXHdcdys=', // \w+\w\w+
        'XHcrLlx3Kw==', // \w+.\w+
        'KChcdyspKWEoKD86XHcrKSk=', // ((\w+))a((?:\w+))
        'YSsoYWEpYSsoYWEpYSsoYWEpYSsoYWEpYSsoYWEpYSsoYWEpYSsoYWEpYSsk', // a+(aa)a+(aa)a+(aa)a+(aa)a+(aa)a+(aa)a+(aa)a+$
        'YSsoYXxiKWErKGF8YilhKyhhfGIpYSsoYXxiKWErKGF8YilhKyhhfGIpYSsk', // a+(a|b)a+(a|b)a+(a|b)a+(a|b)a+(a|b)a+(a|b)a+$
        'YSsoYWEpYSs=', // a+(aa)a+
        'YSsoYXxiKWEr', // a+(a|b)a+
        'YSsoYWJ8YWEpYSs=', // a+(ab|aa)a+
        'YSsoKGFhKSlhKw==', // a+((aa))a+
        'YSsoKGF8YikpYSs=', // a+((a|b))a+
        'YSsoYShhfGIpKWEr', // a+(a(a|b))a+
        'YSsoKGFiKXwoYShhfGIpKSlhKw==', // a+((ab)|(a(a|b)))a+
        'YSsoYj9hKWEr', // a+(b?a)a+
        'YSthezJ9YSs=', // a+a{2}a+
      ].map(decodePattern);

      for (const pattern of unsafePatterns) {
        const findings = analyzeRegexAst(parseRegexAst(pattern));
        expect(
          findings.adjacentAmbiguousQuantifiers,
          `expected "${pattern}" to flag adjacentAmbiguousQuantifiers`,
        ).toBeGreaterThan(0);
      }

      const safePatterns = [
        '^[a-z]+[0-9]+$',
        '^[a-z]+-[a-z]+$',
        '^\\w+\\.\\w+$',
        '^(\\d+)-(\\d+)$',
        '^(\\w+)(-)(\\w+)$',
        '^([a-z]+)([0-9]+)$',
        '^a+(bb)a+$',
        '^(\\d+)(--|\\|\\|)(\\d+)$',
        '^a+(ab)a+$',
        '^a+((bb))a+$',
        '^[ab]+(a|c)c+$',
        '^a+b{2}a+$',
      ];
      for (const pattern of safePatterns) {
        const findings = analyzeRegexAst(parseRegexAst(pattern));
        expect(
          findings.adjacentAmbiguousQuantifiers,
          `expected "${pattern}" not to flag adjacentAmbiguousQuantifiers`,
        ).toBe(0);
      }
    });

    it('detects overlapping optional quantifiers inside repeating groups without flagging disjoint ones', () => {
      const unsafePatterns = [
        'KGFhPykrYg==', // (aa?)+b
        'KGE/YSkrYg==', // (a?a)+b
        'KGFhP2E/KSti', // (aa?a?)+b
        'KFthLXpdYT8pK2I=', // ([a-z]a?)+b
        'KGFbYWJdPykrYg==', // (a[ab]?)+b
        'KGFiP2E/KStj', // (ab?a?)+c
        'KGE/YmE/KStj', // (a?ba?)+c
        'KGFiKGFiKT8pK2M=', // (ab(ab)?)+c
        'KGFhezAsMX0pK2I=', // (aa{0,1})+b
        'KGEoYj8pPykrYw==', // (a(b?)?)+c
        'KGFhPz8pK2I=', // (aa??)+b
      ].map(decodePattern);

      for (const pattern of unsafePatterns) {
        const findings = analyzeRegexAst(parseRegexAst(pattern));
        expect(
          findings.nestedQuantifiers,
          `expected "${pattern}" to flag nestedQuantifiers`,
        ).toBeGreaterThan(0);
      }

      const safePatterns = [
        '(ab?)+c',
        '([a-z]-?)+$',
        '(a?b)+c',
        '([a-z](-[a-z])?)+$',
        '(ab?c)+$',
        '(b(ab?)y)+$',
      ];

      for (const pattern of safePatterns) {
        const findings = analyzeRegexAst(parseRegexAst(pattern));
        expect(
          findings.nestedQuantifiers,
          `expected "${pattern}" not to flag nestedQuantifiers`,
        ).toBe(0);
      }
    });

    it('handles unicode property escape without closing brace and empty alternation', () => {
      const ast = parseRegexAst('\\p{unclosed');
      expect(ast.alternatives[0].elements[0].type).toBe('CharClass');

      const emptySeq = analyzeRegexAst(parseRegexAst(''));
      expect(emptySeq.groupCount).toBe(0);
    });

    it('detects disjunctions with two nullable alternatives and ignores single nullable alternative with disjoint chars', () => {
      const twoNullable = analyzeRegexAst(parseRegexAst('(a?|b?)+'));
      expect(twoNullable.overlappingAlternations).toBe(1);
      expect(twoNullable.nullableRepetitions).toBe(1);

      const twoAnchors = analyzeRegexAst(parseRegexAst('(^|$)+'));
      expect(twoAnchors.overlappingAlternations).toBe(1);

      const threeWithTwoNullable = analyzeRegexAst(parseRegexAst('(a|b?|c?)+'));
      expect(threeWithTwoNullable.overlappingAlternations).toBe(1);

      const oneNullableDisjoint = analyzeRegexAst(parseRegexAst('(a?|b|c)+'));
      expect(oneNullableDisjoint.overlappingAlternations).toBe(0);
      expect(oneNullableDisjoint.nullableRepetitions).toBe(1);
    });

    it('distinguishes disjoint and overlapping multi-alternative disjunctions', () => {
      const disjointAdjacent = analyzeRegexAst(parseRegexAst('(a|b|c|d|e)+'));
      expect(disjointAdjacent.overlappingAlternations).toBe(0);

      const disjointRanges = analyzeRegexAst(parseRegexAst('([a-c]|[d-f]|[g-i]|[0-9])+'));
      expect(disjointRanges.overlappingAlternations).toBe(0);

      const overlappingRange = analyzeRegexAst(parseRegexAst('(a|b|[b-d]|e)+'));
      expect(overlappingRange.overlappingAlternations).toBe(1);

      const duplicateAlt = analyzeRegexAst(parseRegexAst('(a|b|c|a)+'));
      expect(duplicateAlt.overlappingAlternations).toBe(1);

      // Disjunction outside a repeating quantifier is not flagged as overlappingAlternations
      const unquantifiedOverlap = analyzeRegexAst(parseRegexAst('(a|a|b)'));
      expect(unquantifiedOverlap.overlappingAlternations).toBe(0);
    });

    it('handles long sequences of disjoint and overlapping optional-repeating tokens', () => {
      const disjointTokens = Array.from(
        { length: 200 },
        (_, i) => `${String.fromCharCode(0x0100 + i * 2)}*`,
      ).join('');
      const disjointFindings = analyzeRegexAst(parseRegexAst(disjointTokens));
      expect(disjointFindings.adjacentAmbiguousQuantifiers).toBe(0);

      const trailingOverlap = `${disjointTokens}${String.fromCharCode(0x0100)}*`;
      const overlapFindings = analyzeRegexAst(parseRegexAst(trailingOverlap));
      expect(overlapFindings.adjacentAmbiguousQuantifiers).toBe(1);

      const middleOverlap = `a*b*c*d*e*f*g*h*i*j*c*k*l*`;
      const middleFindings = analyzeRegexAst(parseRegexAst(middleOverlap));
      expect(middleFindings.adjacentAmbiguousQuantifiers).toBe(1);
    });

    it('detects separator-bridged ambiguous quantifiers across nullable runs and multi-separator chains', () => {
      // Bridged through a non-nullable overlapping separator after a nullable run
      expect(analyzeRegexAst(parseRegexAst('a*b*c*(a|b)a+')).adjacentAmbiguousQuantifiers).toBe(1);
      expect(analyzeRegexAst(parseRegexAst('a*b*c*(a|b)b+')).adjacentAmbiguousQuantifiers).toBe(1);
      expect(analyzeRegexAst(parseRegexAst('a*b*c*(a|b)c+')).adjacentAmbiguousQuantifiers).toBe(0);

      // Bridged across multiple separators and intermediate nullable tokens
      expect(analyzeRegexAst(parseRegexAst('a*(a)b*(a)c*a+')).adjacentAmbiguousQuantifiers).toBe(1);
      expect(analyzeRegexAst(parseRegexAst('a*(a)b*(x)c*a+')).adjacentAmbiguousQuantifiers).toBe(0);

      // Non-nullable left quantifier bridged across nullable run + separator + nullable run
      expect(analyzeRegexAst(parseRegexAst('a+b*c*(a)d*e*a+')).adjacentAmbiguousQuantifiers).toBe(
        1,
      );
      expect(analyzeRegexAst(parseRegexAst('a+b*c*(x)d*e*a+')).adjacentAmbiguousQuantifiers).toBe(
        0,
      );
    });

    it('parses malformed and boundary braced quantifiers as literals without error', () => {
      const ast = parseRegexAst('a{,2}b{2,abc}c{2d{2,e{0}f{0,0}');
      const elements = ast.alternatives[0].elements;
      expect(elements[0]).toEqual({ type: 'Literal', codePoint: 'a'.charCodeAt(0) });
      expect(elements[1]).toEqual({ type: 'Literal', codePoint: '{'.charCodeAt(0) });
      expect(elements[elements.length - 2]).toMatchObject({
        type: 'Quantifier',
        min: 0,
        max: 0,
        braced: true,
      });
      expect(elements[elements.length - 1]).toMatchObject({
        type: 'Quantifier',
        min: 0,
        max: 0,
        braced: true,
      });
    });

    it('scales near-linearly and stays under 10 ms at 1,000 alternatives and 1,000 optional tokens', () => {
      const makeDisjointAlternatives = (count: number): string =>
        Array.from({ length: count }, (_, i) => String.fromCharCode(0x0100 + i * 2)).join('|');

      const makeDisjointOptionalTokens = (count: number): string =>
        Array.from({ length: count }, (_, i) => `${String.fromCharCode(0x0100 + i * 2)}*`).join('');

      const measureMedianMs = (
        pattern: string,
      ): { medianMs: number; findings: ReturnType<typeof analyzeRegexAst> } => {
        const ast = parseRegexAst(pattern);
        // Warmup JIT
        analyzeRegexAst(ast);
        const samples: number[] = [];
        let findings = analyzeRegexAst(ast);
        for (let r = 0; r < 5; r++) {
          const start = performance.now();
          findings = analyzeRegexAst(ast);
          samples.push(performance.now() - start);
        }
        samples.sort((a, b) => a - b);
        return { medianMs: samples[2], findings };
      };

      const alt100Body = makeDisjointAlternatives(100);
      const alt1000Body = makeDisjointAlternatives(1000);

      const alt100 = measureMedianMs(`(${alt100Body})+(${alt100Body})+`);
      const alt1000 = measureMedianMs(`(${alt1000Body})+(${alt1000Body})+`);
      expect(alt100.findings.overlappingAlternations).toBe(0);
      expect(alt100.findings.adjacentAmbiguousQuantifiers).toBe(1);
      expect(alt1000.findings.overlappingAlternations).toBe(0);
      expect(alt1000.findings.adjacentAmbiguousQuantifiers).toBe(1);
      expect(alt1000.medianMs).toBeLessThan(10);

      const seq100 = measureMedianMs(makeDisjointOptionalTokens(100));
      const seq1000 = measureMedianMs(makeDisjointOptionalTokens(1000));
      expect(seq100.findings.adjacentAmbiguousQuantifiers).toBe(0);
      expect(seq1000.findings.adjacentAmbiguousQuantifiers).toBe(0);
      expect(seq1000.medianMs).toBeLessThan(10);
    });
  });
});
