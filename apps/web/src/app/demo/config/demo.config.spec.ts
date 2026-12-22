import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DEMO_OG_IMAGE,
  DEMO_HOME_METADATA,
  DEMO_ROUTE_METADATA,
  PUBLIC_DEMO_METADATA,
  PUBLIC_DEMO_SECTIONS,
  formatDemoDocumentTitle,
  getDemoRouteMetadata,
} from './demo.config';

describe('demo.config metadata catalog', () => {
  it('covers /demo and all 9 PUBLIC_DEMO_SECTIONS', () => {
    expect(PUBLIC_DEMO_SECTIONS).toHaveLength(9);
    expect(PUBLIC_DEMO_METADATA).toHaveLength(10);
    expect(Object.keys(DEMO_ROUTE_METADATA)).toHaveLength(10);

    expect(getDemoRouteMetadata('/demo')).toEqual(DEMO_HOME_METADATA);
    for (const section of PUBLIC_DEMO_SECTIONS) {
      const meta = getDemoRouteMetadata(section.path);
      expect(meta).not.toBeNull();
      expect(meta?.path).toBe(section.path);
      expect(meta?.description).toBe(section.description);
      expect(meta?.image).toBe(DEFAULT_DEMO_OG_IMAGE);
    }
  });

  it('provides unique titles, descriptions, and paths across all public demo routes', () => {
    const paths = new Set(PUBLIC_DEMO_METADATA.map((entry) => entry.path));
    const titles = new Set(PUBLIC_DEMO_METADATA.map((entry) => entry.title));
    const descriptions = new Set(PUBLIC_DEMO_METADATA.map((entry) => entry.description));

    expect(paths.size).toBe(PUBLIC_DEMO_METADATA.length);
    expect(titles.size).toBe(PUBLIC_DEMO_METADATA.length);
    expect(descriptions.size).toBe(PUBLIC_DEMO_METADATA.length);
  });

  it('formats document titles consistently with SeoService and handles unknown paths', () => {
    expect(formatDemoDocumentTitle('/demo')).toBe('Interactive Demos — Angular Helpers');
    expect(formatDemoDocumentTitle('/demo/worker-http')).toBe(
      'Worker HTTP — Demo — Angular Helpers',
    );
    expect(getDemoRouteMetadata('/demo/library-services')).toBeNull();
    expect(formatDemoDocumentTitle('/demo/library-services')).toBe('Angular Helpers');
  });
});
