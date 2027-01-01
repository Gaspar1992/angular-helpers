import { describe, expect, it } from 'vitest';
import OSM, { ATTRIBUTION as OSM_ATTRIBUTION } from 'ol/source/OSM';
import XYZ from 'ol/source/XYZ';
import TileWMS from 'ol/source/TileWMS';
import VectorTileSource from 'ol/source/VectorTile';
import type Source from 'ol/source/Source';
import {
  areAttributionsEqual,
  getCurrentAttributions,
  hasUrlChanged,
  normalizeAttributions,
} from './tile-source-update.util';

describe('tile-source-update.util', () => {
  describe('hasUrlChanged', () => {
    it('returns false when nextUrl is undefined', () => {
      expect(hasUrlChanged(['https://tiles.example.com/{z}/{x}/{y}.png'], undefined)).toBe(false);
      expect(hasUrlChanged(null, undefined)).toBe(false);
    });

    it('returns true when currentUrls is null', () => {
      expect(hasUrlChanged(null, 'https://tiles.example.com/{z}/{x}/{y}.png')).toBe(true);
    });

    it('compares single URLs', () => {
      const url = 'https://tiles.example.com/{z}/{x}/{y}.png';
      expect(hasUrlChanged([url], url)).toBe(false);
      expect(hasUrlChanged([url], 'https://other.example.com/{z}/{x}/{y}.png')).toBe(true);
    });

    it('expands URL template ranges before comparing', () => {
      const template = 'https://{a-c}.tiles.example.com/{z}/{x}/{y}.png';
      const expanded = [
        'https://a.tiles.example.com/{z}/{x}/{y}.png',
        'https://b.tiles.example.com/{z}/{x}/{y}.png',
        'https://c.tiles.example.com/{z}/{x}/{y}.png',
      ];
      expect(hasUrlChanged(expanded, template)).toBe(false);
      expect(hasUrlChanged(expanded.slice(0, 2), template)).toBe(true);
      expect(
        hasUrlChanged(
          [
            'https://a.tiles.example.com/{z}/{x}/{y}.png',
            'https://d.tiles.example.com/{z}/{x}/{y}.png',
            'https://c.tiles.example.com/{z}/{x}/{y}.png',
          ],
          template,
        ),
      ).toBe(true);
    });
  });

  describe('normalizeAttributions', () => {
    it('falls back to OSM_ATTRIBUTION when undefined on an OSM source', () => {
      expect(normalizeAttributions(undefined, true)).toEqual([OSM_ATTRIBUTION]);
    });

    it('returns null when undefined on a non-OSM source', () => {
      expect(normalizeAttributions(undefined, false)).toBeNull();
    });

    it('returns null for falsy attributions', () => {
      expect(normalizeAttributions(null, true)).toBeNull();
      expect(normalizeAttributions(null, false)).toBeNull();
      expect(normalizeAttributions('', true)).toBeNull();
      expect(normalizeAttributions('', false)).toBeNull();
    });

    it('wraps a single attribution string in an array', () => {
      expect(normalizeAttributions('© Custom', false)).toEqual(['© Custom']);
    });

    it('returns attribution arrays as-is', () => {
      const attrs = ['© One', '© Two'];
      expect(normalizeAttributions(attrs, true)).toBe(attrs);
    });
  });

  describe('getCurrentAttributions', () => {
    it('returns null when a source has no attributions', () => {
      const xyz = new XYZ({ url: 'https://tiles.example.com/{z}/{x}/{y}.png' });
      expect(getCurrentAttributions(xyz)).toBeNull();
    });

    it('returns null when the attribution callback resolves to a falsy value', () => {
      const fakeSource = {
        getAttributions: () => () => '',
      } as unknown as Source;
      expect(getCurrentAttributions(fakeSource)).toBeNull();
    });

    it('resolves single string attributions into an array', () => {
      const fakeSource = {
        getAttributions: () => () => '© Single',
      } as unknown as Source;
      expect(getCurrentAttributions(fakeSource)).toEqual(['© Single']);
    });

    it('resolves attributions from OSM, XYZ, TileWMS, and VectorTileSource', () => {
      const osm = new OSM();
      expect(getCurrentAttributions(osm)).toEqual([OSM_ATTRIBUTION]);

      const xyz = new XYZ({
        url: 'https://tiles.example.com/{z}/{x}/{y}.png',
        attributions: ['© XYZ A', '© XYZ B'],
      });
      expect(getCurrentAttributions(xyz)).toEqual(['© XYZ A', '© XYZ B']);

      const wms = new TileWMS({
        url: 'https://wms.example.com',
        params: { LAYERS: 'test' },
        attributions: '© WMS',
      });
      expect(getCurrentAttributions(wms)).toEqual(['© WMS']);

      const mvt = new VectorTileSource({
        url: 'https://mvt.example.com/{z}/{x}/{y}.pbf',
        attributions: ['© MVT'],
      });
      expect(getCurrentAttributions(mvt)).toEqual(['© MVT']);
    });
  });

  describe('areAttributionsEqual', () => {
    it('returns true when both values are null', () => {
      expect(areAttributionsEqual(null, null)).toBe(true);
    });

    it('returns false when only one value is null', () => {
      expect(areAttributionsEqual(null, ['© A'])).toBe(false);
      expect(areAttributionsEqual(['© A'], null)).toBe(false);
    });

    it('returns false when array lengths differ', () => {
      expect(areAttributionsEqual(['© A'], ['© A', '© B'])).toBe(false);
    });

    it('returns false when array items differ', () => {
      expect(areAttributionsEqual(['© A', '© B'], ['© A', '© C'])).toBe(false);
    });

    it('returns true when arrays have identical elements', () => {
      expect(areAttributionsEqual(['© A', '© B'], ['© A', '© B'])).toBe(true);
      expect(areAttributionsEqual([], [])).toBe(true);
    });
  });
});
