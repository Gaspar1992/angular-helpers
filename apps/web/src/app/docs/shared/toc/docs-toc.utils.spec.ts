import { describe, it, expect } from 'vitest';
import { deduplicateTocItems, slugifyHeading, type DocsTocItem } from './docs-toc.utils';

describe('docs-toc.utils', () => {
  describe('slugifyHeading', () => {
    it('converts standard section titles to lowercase slugs', () => {
      expect(slugifyHeading('Inputs')).toBe('inputs');
      expect(slugifyHeading('Outputs')).toBe('outputs');
      expect(slugifyHeading('Methods')).toBe('methods');
      expect(slugifyHeading('Properties')).toBe('properties');
    });

    it('splits camelCase, PascalCase, and acronym boundaries', () => {
      expect(slugifyHeading('BatteryInfo')).toBe('battery-info');
      expect(slugifyHeading('ClipboardConfig')).toBe('clipboard-config');
      expect(slugifyHeading('HTMLCanvasElement')).toBe('html-canvas-element');
    });

    it('normalizes punctuation, whitespace, and empty strings', () => {
      expect(slugifyHeading('  Multi-file Guide & Patterns!  ')).toBe('multi-file-guide-patterns');
      expect(slugifyHeading('   ')).toBe('section');
      expect(slugifyHeading('---')).toBe('section');
    });
  });

  describe('deduplicateTocItems', () => {
    it('preserves unique IDs and appends numeric suffixes on collisions', () => {
      const items: DocsTocItem[] = [
        { id: 'methods', label: 'Methods', level: 2 },
        { id: 'methods', label: 'Methods', level: 3 },
        { id: 'methods', label: 'Methods', level: 3 },
        { id: 'battery-info', label: 'BatteryInfo', level: 3 },
      ];

      expect(deduplicateTocItems(items)).toEqual([
        { id: 'methods', label: 'Methods', level: 2 },
        { id: 'methods-2', label: 'Methods', level: 3 },
        { id: 'methods-3', label: 'Methods', level: 3 },
        { id: 'battery-info', label: 'BatteryInfo', level: 3 },
      ]);
    });
  });
});
