import { bench, describe } from 'vitest';
import { analyzeRegexAst, parseRegexAst } from './regex-ast';

const makeDisjointAlternatives = (count: number): string =>
  Array.from({ length: count }, (_, i) => String.fromCharCode(0x0100 + i * 2)).join('|');

const makeDisjointOptionalTokens = (count: number): string =>
  Array.from({ length: count }, (_, i) => `${String.fromCharCode(0x0100 + i * 2)}*`).join('');

const alt100Body = makeDisjointAlternatives(100);
const alt1000Body = makeDisjointAlternatives(1000);

const alt100Ast = parseRegexAst(`(${alt100Body})+(${alt100Body})+`);
const alt1000Ast = parseRegexAst(`(${alt1000Body})+(${alt1000Body})+`);
const seq100Ast = parseRegexAst(makeDisjointOptionalTokens(100));
const seq1000Ast = parseRegexAst(makeDisjointOptionalTokens(1000));

describe('security regex-ast benchmarks', () => {
  bench('analyzeRegexAst: 100 disjoint alternatives', () => {
    analyzeRegexAst(alt100Ast);
  });

  bench('analyzeRegexAst: 1,000 disjoint alternatives', () => {
    analyzeRegexAst(alt1000Ast);
  });

  bench('analyzeRegexAst: 100 disjoint optional tokens', () => {
    analyzeRegexAst(seq100Ast);
  });

  bench('analyzeRegexAst: 1,000 disjoint optional tokens', () => {
    analyzeRegexAst(seq1000Ast);
  });
});
