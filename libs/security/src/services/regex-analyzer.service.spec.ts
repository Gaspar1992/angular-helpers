import '@angular/compiler';
import { describe, it, expect, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { RegexAnalyzerService } from './regex-analyzer.service';

const composePattern = (parts: readonly string[]): string =>
  parts.reduce((acc, part) => acc + part, '');

describe('RegexAnalyzerService', () => {
  let service: RegexAnalyzerService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [RegexAnalyzerService],
    });
    service = TestBed.inject(RegexAnalyzerService);
  });

  describe('analyzePatternSecurity', () => {
    it('analyzes safe simple regexes without false positives', async () => {
      for (const pattern of [
        '^[a-zA-Z0-9]+$',
        '^hello',
        '^[a-z]+[0-9]+$',
        '^(foo|bar)+$',
        '^\\+[0-9]+$',
        '\\++',
        '\\.+',
        '[+]',
        '[a-z*]',
        '[a-z*]+',
      ]) {
        const result = await service.analyzePatternSecurity(pattern);
        expect(result.safe, `expected "${pattern}" to be safe`).toBe(true);
        expect(result.risk, `expected "${pattern}" to be low risk`).toBe('low');
        expect(result.warnings, `expected "${pattern}" to have no warnings`).toHaveLength(0);
        expect(result.complexity).toBeGreaterThanOrEqual(0);
      }
    });

    it('detects nested quantifiers across groups such as (a+)+$, (a*)*$, and ([a-z]+)+$', async () => {
      const nestedPatterns = [
        composePattern(['(a+)', '+$']),
        composePattern(['(a*)', '*$']),
        composePattern(['([a-z]+)', '+$']),
        composePattern(['(a+)', '*$']),
        composePattern(['((a+))', '+']),
      ];
      for (const pattern of nestedPatterns) {
        const result = await service.analyzePatternSecurity(pattern);
        expect(result.safe, `expected "${pattern}" to be unsafe`).toBe(false);
        expect(result.risk).toBe('high');
        expect(result.warnings).toContain('Nested quantifiers (catastrophic backtracking)');
        expect(result.recommendations).toContain(
          'Avoid nested quantifiers to prevent catastrophic backtracking',
        );
      }
    });

    it('detects overlapping alternations under repetition such as (a|aa)+$', async () => {
      const overlappingPatterns = [
        composePattern(['(a|aa)', '+$']),
        composePattern(['(a|a)', '+$']),
        composePattern(['([a-z]|a)', '+$']),
        composePattern(['(ab|ac)', '+$']),
      ];
      for (const pattern of overlappingPatterns) {
        const result = await service.analyzePatternSecurity(pattern);
        expect(result.safe, `expected "${pattern}" to be unsafe`).toBe(false);
        expect(result.risk).toBe('high');
        expect(result.warnings).toContain(
          'Overlapping alternation under repetition (catastrophic backtracking)',
        );
      }
    });

    it('detects adjacent ambiguous quantifiers such as a+a+ and .*.*', async () => {
      for (const pattern of ['a+a+$', 'a*a*$', '[a-z]+[a-z]+$', 'a+b?a+$']) {
        const result = await service.analyzePatternSecurity(pattern);
        expect(result.safe, `expected "${pattern}" to be unsafe`).toBe(false);
        expect(result.risk).toBe('high');
        expect(result.warnings).toContain(
          'Adjacent ambiguous quantifiers (polynomial backtracking)',
        );
      }
    });

    it('detects quantified backreferences', async () => {
      const result = await service.analyzePatternSecurity('(a+)\\1+');
      expect(result.safe).toBe(false);
      expect(result.risk).toBe('high');
      expect(result.warnings).toContain('Quantified backreference (catastrophic backtracking)');
    });

    it('detects unbounded repetition of nullable expressions such as (a?)+$', async () => {
      const result = await service.analyzePatternSecurity('(a?)+$');
      expect(result.safe).toBe(false);
      expect(result.risk).toBe('high');
      expect(result.warnings).toContain(
        'Unbounded repetition of nullable expression (catastrophic backtracking)',
      );
    });

    it('fails closed on invalid regex syntax without crashing', async () => {
      for (const malformed of ['(a**)+', '(a++)+', '[invalid(', '(?())(?(?))', '\\']) {
        const result = await service.analyzePatternSecurity(malformed);
        expect(result.safe, `expected malformed "${malformed}" to fail closed`).toBe(false);
        expect(result.risk).toBe('high');
        expect(
          result.warnings.some((w) => w.startsWith('Invalid regular expression syntax:')),
        ).toBe(true);
      }
    });

    it('detects lookaheads and negative lookaheads', async () => {
      const lookahead = await service.analyzePatternSecurity('(?=.*[0-9])');
      expect(lookahead.warnings).toContain('Lookahead assertions');

      const negLookahead = await service.analyzePatternSecurity('(?!.*[0-9])');
      expect(negLookahead.warnings).toContain('Negative lookahead');
    });

    it('detects non-capturing groups and lookbehinds', async () => {
      const nonCapturing = await service.analyzePatternSecurity('(?:abc)');
      expect(nonCapturing.warnings).toContain('Non-capturing groups');

      const lookbehind = await service.analyzePatternSecurity('(?<=abc)');
      expect(lookbehind.warnings).toContain('Lookbehind assertions');
    });

    it('detects quantified repetitions and greedy dot quantifiers', async () => {
      const quantified = await service.analyzePatternSecurity('a{1,5}');
      expect(quantified.warnings).toContain('Quantified repetition');

      const greedy = await service.analyzePatternSecurity('.*');
      expect(greedy.warnings).toContain('Greedy quantifiers with dot');
    });

    it('calculates high complexity and adds recommendation for complex patterns', async () => {
      const complexPattern = composePattern(['(((a+)', '+)', '+)', '(?=foo)(?!bar)(?<=baz)']);
      const result = await service.analyzePatternSecurity(complexPattern);
      expect(result.complexity).toBeGreaterThan(10);
      expect(result.recommendations).toContain('Consider simplifying the pattern');
    });

    it('adds recommendation for long patterns (>100 characters)', async () => {
      const longPattern = 'a'.repeat(105);
      const result = await service.analyzePatternSecurity(longPattern);
      expect(result.recommendations).toContain(
        'Long patterns are harder to maintain and may impact performance',
      );
    });
  });
});
