import { Injectable } from '@angular/core';
import { analyzeRegexAst, parseRegexAst, type AstAnalysisFindings } from '../internal/regex-ast';
import type { RegexSecurityResult } from './regex-types';

/**
 * Service responsible for statically analyzing regular expressions
 * to detect ReDoS vulnerabilities and complexity issues.
 */
@Injectable()
export class RegexAnalyzerService {
  /**
   * Analyzes the security of a regular expression pattern using syntax validation
   * and structural AST analysis.
   */
  async analyzePatternSecurity(pattern: string): Promise<RegexSecurityResult> {
    const warnings: string[] = [];
    const recommendations: string[] = [];
    let risk: 'low' | 'medium' | 'high' | 'critical' = 'low';

    if (typeof pattern !== 'string') {
      return {
        safe: false,
        complexity: 0,
        risk: 'high',
        warnings: ['Invalid regular expression syntax: pattern must be a string'],
        recommendations: ['Provide a valid regular expression string'],
      };
    }

    // Fail closed on invalid JS RegExp syntax before running AST analysis
    try {
      new RegExp(pattern);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        safe: false,
        complexity: Math.round(pattern.length * 0.01 * 100) / 100,
        risk: 'high',
        warnings: [`Invalid regular expression syntax: ${message}`],
        recommendations: ['Fix the regular expression syntax error before executing'],
      };
    }

    let findings: AstAnalysisFindings;
    try {
      const ast = parseRegexAst(pattern);
      findings = analyzeRegexAst(ast);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        safe: false,
        complexity: Math.round(pattern.length * 0.01 * 100) / 100,
        risk: 'high',
        warnings: [`Failed to parse regular expression AST: ${message}`],
        recommendations: ['Simplify or fix the regular expression pattern before executing'],
      };
    }

    const elevateRisk = (candidate: 'low' | 'medium' | 'high' | 'critical'): void => {
      if (this.getRiskLevel(candidate) > this.getRiskLevel(risk)) {
        risk = candidate;
      }
    };

    if (findings.nestedQuantifiers > 0) {
      warnings.push('Nested quantifiers (catastrophic backtracking)');
      elevateRisk('high');
    }

    if (findings.nullableRepetitions > 0) {
      warnings.push('Unbounded repetition of nullable expression (catastrophic backtracking)');
      elevateRisk('high');
    }

    if (findings.overlappingAlternations > 0) {
      warnings.push('Overlapping alternation under repetition (catastrophic backtracking)');
      elevateRisk('high');
    }

    if (findings.adjacentAmbiguousQuantifiers > 0) {
      warnings.push('Adjacent ambiguous quantifiers (polynomial backtracking)');
      elevateRisk('high');
    }

    if (findings.quantifiedBackreferences > 0) {
      warnings.push('Quantified backreference (catastrophic backtracking)');
      elevateRisk('high');
    }

    if (findings.lookaheads > 0) {
      warnings.push('Lookahead assertions');
      elevateRisk('medium');
    }

    if (findings.negativeLookaheads > 0) {
      warnings.push('Negative lookahead');
      elevateRisk('medium');
    }

    if (findings.nonCapturingGroups > 0) {
      warnings.push('Non-capturing groups');
      elevateRisk('low');
    }

    if (findings.lookbehinds > 0) {
      warnings.push('Lookbehind assertions');
      elevateRisk('high');
    }

    if (findings.bracedQuantifiers > 0) {
      warnings.push('Quantified repetition');
      elevateRisk('medium');
    }

    if (findings.greedyDotQuantifiers > 0) {
      warnings.push('Greedy quantifiers with dot');
      elevateRisk('medium');
    }

    const complexity = this.calculateComplexity(pattern, findings);

    if (complexity > 10) {
      recommendations.push('Consider simplifying the pattern');
      elevateRisk('high');
    }

    if (
      findings.nestedQuantifiers > 0 ||
      findings.nullableRepetitions > 0 ||
      findings.overlappingAlternations > 0 ||
      findings.adjacentAmbiguousQuantifiers > 0 ||
      findings.quantifiedBackreferences > 0
    ) {
      recommendations.push('Avoid nested quantifiers to prevent catastrophic backtracking');
    }

    if (pattern.length > 100) {
      recommendations.push('Long patterns are harder to maintain and may impact performance');
    }

    const safe = risk === 'low' && warnings.length === 0;

    return {
      safe,
      complexity,
      risk,
      warnings,
      recommendations,
    };
  }

  /**
   * Calculates the structural complexity of a parsed pattern
   */
  private calculateComplexity(pattern: string, findings: AstAnalysisFindings): number {
    let complexity = 0;

    // Structural backtracking hazards
    complexity += findings.nestedQuantifiers * 5;
    complexity += findings.nullableRepetitions * 5;
    complexity += findings.overlappingAlternations * 5;
    complexity += findings.adjacentAmbiguousQuantifiers * 4;
    complexity += findings.quantifiedBackreferences * 5;

    // Lookaheads / lookbehinds
    complexity += findings.lookaheads * 2;
    complexity += findings.negativeLookaheads * 2;
    complexity += findings.lookbehinds * 3;

    // Groups and nesting depth
    complexity += findings.groupCount * 0.5;
    if (findings.maxGroupDepth > 1) {
      complexity += (findings.maxGroupDepth - 1) * 0.5;
    }

    // Pattern length
    complexity += pattern.length * 0.01;

    return Math.round(complexity * 100) / 100;
  }

  /**
   * Gets numeric risk level
   */
  private getRiskLevel(risk: 'low' | 'medium' | 'high' | 'critical'): number {
    const levels = { low: 1, medium: 2, high: 3, critical: 4 };
    return levels[risk] || 0;
  }
}
