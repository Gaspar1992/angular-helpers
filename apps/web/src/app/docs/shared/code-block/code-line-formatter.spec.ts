import { describe, expect, it } from 'vitest';
import { formatCodeLines, parseCodeFenceInfo, parseHighlightLines } from './code-line-formatter';
import { highlightCodeSync } from './code-highlighter-engine';

describe('code-line-formatter', () => {
  describe('parseHighlightLines', () => {
    it('parses single lines, ranges, braces, whitespace, arrays, and sets', () => {
      expect([...parseHighlightLines('1,3-5')]).toEqual([1, 3, 4, 5]);
      expect([...parseHighlightLines('{ 2, 4 - 6 }')]).toEqual([2, 4, 5, 6]);
      expect([...parseHighlightLines([1, 3, 3, 5])]).toEqual([1, 3, 5]);
      expect([...parseHighlightLines(new Set([2, 4]))]).toEqual([2, 4]);
    });

    it('ignores malformed, zero/negative, non-integer, and reversed range tokens', () => {
      expect([...parseHighlightLines('0,abc,5-2,-1,1-2-3, ,7')]).toEqual([7]);
      expect([...parseHighlightLines([0, -3, 1.5, Number.NaN, 2])]).toEqual([2]);
      expect(parseHighlightLines(undefined).size).toBe(0);
      expect(parseHighlightLines(null).size).toBe(0);
      expect(parseHighlightLines('').size).toBe(0);
      expect(parseHighlightLines('   ').size).toBe(0);
    });
  });

  describe('parseCodeFenceInfo', () => {
    it('extracts language, linenums, and highlight metadata from fence info strings', () => {
      expect(parseCodeFenceInfo('ts')).toEqual({
        language: 'ts',
        showLineNumbers: false,
      });
      expect(parseCodeFenceInfo('typescript linenums')).toEqual({
        language: 'typescript',
        showLineNumbers: true,
      });
      expect(parseCodeFenceInfo('ts {1,3-5}')).toEqual({
        language: 'ts',
        showLineNumbers: false,
        highlightLines: '1,3-5',
      });
      expect(parseCodeFenceInfo('ts{2,4-5}')).toEqual({
        language: 'ts',
        showLineNumbers: false,
        highlightLines: '2,4-5',
      });
      expect(parseCodeFenceInfo('ts linenums {1,3-5}')).toEqual({
        language: 'ts',
        showLineNumbers: true,
        highlightLines: '1,3-5',
      });
      expect(parseCodeFenceInfo('typescript linenums highlight="7-10"')).toEqual({
        language: 'typescript',
        showLineNumbers: true,
        highlightLines: '7-10',
      });
      expect(parseCodeFenceInfo('ts highlight=2,4')).toEqual({
        language: 'ts',
        showLineNumbers: false,
        highlightLines: '2,4',
      });
      expect(parseCodeFenceInfo('ts linenums=false highlight=[1,3]')).toEqual({
        language: 'ts',
        showLineNumbers: false,
        highlightLines: '1,3',
      });
    });

    it('falls back to plaintext for empty or unsafe language tokens', () => {
      expect(parseCodeFenceInfo('')).toEqual({
        language: 'plaintext',
        showLineNumbers: false,
      });
      expect(parseCodeFenceInfo('ts<script> linenums')).toEqual({
        language: 'plaintext',
        showLineNumbers: true,
      });
    });
  });

  describe('formatCodeLines', () => {
    it('returns original HTML unchanged when neither line numbers nor highlights are active', () => {
      const html = '<span class="hljs-keyword">const</span> x = 1;';
      expect(formatCodeLines(html)).toBe(html);
      expect(formatCodeLines(html, { showLineNumbers: false, highlightLines: '0,5-2,abc' })).toBe(
        html,
      );
    });

    it('strips a single trailing newline and renders presentation-only line-number gutters', () => {
      const formatted = formatCodeLines('line1\nline2\n', {
        showLineNumbers: true,
        highlightLines: '2',
      });
      const container = document.createElement('code');
      container.innerHTML = formatted;

      const lines = container.querySelectorAll('.code-line');
      expect(lines).toHaveLength(2);
      expect(lines[0].classList.contains('code-line-highlighted')).toBe(false);
      expect(lines[1].classList.contains('code-line-highlighted')).toBe(true);

      const numbers = container.querySelectorAll('.code-line-number');
      expect(numbers).toHaveLength(2);
      expect(numbers[0].textContent).toBe('1');
      expect(numbers[0].getAttribute('role')).toBe('presentation');
      expect(numbers[0].getAttribute('aria-hidden')).toBe('true');
      expect(numbers[1].textContent).toBe('2');

      const contents = Array.from(
        container.querySelectorAll('.code-line-content'),
        (el) => el.textContent,
      );
      expect(contents).toEqual(['line1', 'line2']);
    });

    it('closes and reopens multi-line highlight.js spans across line breaks', () => {
      const code = ['/*', ' * multi-line comment', ' */', 'const ready = true;'].join('\n');
      const hljsHtml = highlightCodeSync(code, 'typescript');
      const formatted = formatCodeLines(hljsHtml, {
        showLineNumbers: true,
        highlightLines: '2-3',
      });

      const container = document.createElement('code');
      container.innerHTML = formatted;

      const lines = container.querySelectorAll('.code-line');
      expect(lines).toHaveLength(4);
      expect(lines[0].querySelector('.hljs-comment')?.textContent).toBe('/*');
      expect(lines[1].querySelector('.hljs-comment')?.textContent).toBe(' * multi-line comment');
      expect(lines[2].querySelector('.hljs-comment')?.textContent).toBe(' */');
      expect(lines[1].classList.contains('code-line-highlighted')).toBe(true);
      expect(lines[2].classList.contains('code-line-highlighted')).toBe(true);
      expect(lines[3].querySelector('.hljs-keyword')?.textContent).toBe('const');
      expect(lines[3].classList.contains('code-line-highlighted')).toBe(false);
    });

    it('supports highlight-only mode without rendering line-number gutters', () => {
      const formatted = formatCodeLines('a\nb\nc', { highlightLines: [2] });
      const container = document.createElement('code');
      container.innerHTML = formatted;

      const lines = container.querySelectorAll('.code-line');
      expect(lines).toHaveLength(3);
      expect(lines[0].tagName).toBe('SPAN');
      expect(lines[1].tagName).toBe('MARK');
      expect(lines[2].tagName).toBe('SPAN');
      expect(container.querySelectorAll('.code-line-number')).toHaveLength(0);
      expect(container.querySelectorAll('mark.code-line-highlighted')).toHaveLength(1);
      expect(container.querySelector('mark.code-line-highlighted .sr-only')?.textContent).toBe(
        'Highlighted line: ',
      );
      expect(
        container.querySelector('.code-line-highlighted .code-line-content')?.textContent,
      ).toBe('b');
    });

    it('supports localized highlightLabel, escapes HTML in labels, and falls back to default on blank labels', () => {
      const localized = formatCodeLines('uno\ndos', {
        showLineNumbers: true,
        highlightLines: '2',
        highlightLabel: 'Línea destacada: ',
      });
      const esContainer = document.createElement('code');
      esContainer.innerHTML = localized;

      const esLines = esContainer.querySelectorAll('.code-line');
      expect(esLines[0].tagName).toBe('SPAN');
      expect(esLines[0].querySelector('.sr-only')).toBeNull();
      expect(esLines[1].tagName).toBe('MARK');
      expect(esLines[1].querySelector('.sr-only')?.textContent).toBe('Línea destacada: ');
      expect(esLines[1].querySelector('.code-line-content')?.textContent).toBe('dos');

      const escaped = formatCodeLines('line1', {
        highlightLines: [1],
        highlightLabel: '<script>alert("x")</script>',
      });
      const escapedContainer = document.createElement('code');
      escapedContainer.innerHTML = escaped;
      expect(escapedContainer.querySelector('script')).toBeNull();
      expect(escapedContainer.querySelector('.sr-only')?.textContent).toBe(
        '<script>alert("x")</script>',
      );

      const blankLabel = formatCodeLines('line1', {
        highlightLines: [1],
        highlightLabel: '   ',
      });
      const blankContainer = document.createElement('code');
      blankContainer.innerHTML = blankLabel;
      expect(blankContainer.querySelector('.sr-only')?.textContent).toBe('Highlighted line: ');
    });
  });
});
