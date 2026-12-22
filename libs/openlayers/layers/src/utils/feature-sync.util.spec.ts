import { beforeEach, describe, expect, it, vi } from 'vitest';
import VectorSource from 'ol/source/Vector';
import ClusterSource from 'ol/source/Cluster';
import type { Feature } from '@angular-helpers/openlayers/core';

vi.mock('@angular-helpers/openlayers/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/openlayers/core')>();
  return {
    ...actual,
    featureToOlFeature: vi.fn(actual.featureToOlFeature),
  };
});

import { featureToOlFeature } from '@angular-helpers/openlayers/core';
import { clearFeatureSyncCache, syncVectorSourceFeatures } from './feature-sync.util';

const DEFAULT_OPTS = {
  sourceProjection: 'EPSG:4326',
  targetProjection: 'EPSG:3857',
  styleProp: '__angular_helpers_style__',
};

function makePoint(
  id: string,
  lon: number,
  lat: number,
  properties?: Record<string, unknown>,
  style?: Feature['style'],
): Feature {
  return {
    id,
    geometry: { type: 'Point', coordinates: [lon, lat] },
    ...(properties !== undefined ? { properties } : {}),
    ...(style !== undefined ? { style } : {}),
  };
}

describe('feature-sync.util', () => {
  const projectSpy = vi.mocked(featureToOlFeature);

  beforeEach(() => {
    projectSpy.mockClear();
  });

  it('bulk-adds initial features without clearing an empty source', () => {
    const source = new VectorSource();
    const clearSpy = vi.spyOn(source, 'clear');
    const addSpy = vi.spyOn(source, 'addFeatures');

    const features = [makePoint('f1', 0, 0), makePoint('f2', 1, 1)];
    syncVectorSourceFeatures(source, features, DEFAULT_OPTS);

    expect(clearSpy).not.toHaveBeenCalled();
    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(projectSpy).toHaveBeenCalledTimes(2);
    expect(source.getFeatures()).toHaveLength(2);
  });

  it('skips projection when feature references or payloads are unchanged', () => {
    const source = new VectorSource();
    const f1 = makePoint(
      'f1',
      10,
      20,
      { name: 'A', nested: { flag: true } },
      { fill: { color: '#fff' } },
    );
    const f2 = makePoint('f2', 30, 40, { tags: ['x', 'y'] });

    syncVectorSourceFeatures(source, [f1, f2], DEFAULT_OPTS);
    projectSpy.mockClear();

    const clearSpy = vi.spyOn(source, 'clear');
    const removeSpy = vi.spyOn(source, 'removeFeature');
    const addSpy = vi.spyOn(source, 'addFeatures');

    // Same references
    syncVectorSourceFeatures(source, [f1, f2], DEFAULT_OPTS);
    expect(projectSpy).not.toHaveBeenCalled();
    expect(clearSpy).not.toHaveBeenCalled();
    expect(removeSpy).not.toHaveBeenCalled();
    expect(addSpy).not.toHaveBeenCalled();

    // Cloned objects with identical payloads
    syncVectorSourceFeatures(
      source,
      [
        makePoint('f1', 10, 20, { name: 'A', nested: { flag: true } }, { fill: { color: '#fff' } }),
        makePoint('f2', 30, 40, { tags: ['x', 'y'] }),
      ],
      DEFAULT_OPTS,
    );
    expect(projectSpy).not.toHaveBeenCalled();
    expect(clearSpy).not.toHaveBeenCalled();
    expect(removeSpy).not.toHaveBeenCalled();
    expect(addSpy).not.toHaveBeenCalled();
  });

  it('incrementally removes, adds, and replaces modified geometry/properties/style features', () => {
    const source = new VectorSource();
    const f1 = makePoint('f1', 0, 0, { status: 'ok' }, { fill: { color: 'green' } });
    const f2 = makePoint('f2', 1, 1, { status: 'ok' });
    const f3 = makePoint('f3', 2, 2, { status: 'ok' });
    const f4 = makePoint('f4', 3, 3, { status: 'ok' });
    const f5 = makePoint('f5', 4, 4, { status: 'ok' });
    const f6 = makePoint('f6', 5, 5, { status: 'ok' });

    syncVectorSourceFeatures(source, [f1, f2, f3, f4, f5, f6], DEFAULT_OPTS);
    projectSpy.mockClear();

    const clearSpy = vi.spyOn(source, 'clear');
    const removeSpy = vi.spyOn(source, 'removeFeature');
    const addSpy = vi.spyOn(source, 'addFeatures');

    // Remove f6, modify f2 (geometry) and f3 (properties & style), add f7; keep f1, f4, f5 unchanged
    const f2Updated = makePoint('f2', 10, 10, { status: 'ok' });
    const f3Updated = makePoint('f3', 2, 2, { status: 'alert' }, { fill: { color: 'red' } });
    const f7Added = makePoint('f7', 6, 6, { status: 'new' });

    syncVectorSourceFeatures(source, [f1, f2Updated, f3Updated, f4, f5, f7Added], DEFAULT_OPTS);

    expect(clearSpy).not.toHaveBeenCalled();
    // Only f2Updated, f3Updated, and f7Added should be projected
    expect(projectSpy).toHaveBeenCalledTimes(3);
    // f6 removed + old f2 and f3 replaced
    expect(removeSpy).toHaveBeenCalledTimes(3);
    expect(addSpy).toHaveBeenCalledTimes(1);

    expect(source.getFeatures()).toHaveLength(6);
    expect(source.getFeatureById('f6')).toBeNull();
    expect(source.getFeatureById('f3')?.get('status')).toBe('alert');
    expect(source.getFeatureById('f3')?.get('__angular_helpers_style__')).toEqual({
      fill: { color: 'red' },
    });
    expect(source.getFeatureById('f7')?.get('status')).toBe('new');
  });

  it('falls back to clear(true) and bulk addFeatures for unkeyed or duplicate IDs', () => {
    const source = new VectorSource();
    syncVectorSourceFeatures(source, [makePoint('f1', 0, 0), makePoint('f2', 1, 1)], DEFAULT_OPTS);
    projectSpy.mockClear();

    const clearSpy = vi.spyOn(source, 'clear');
    const addSpy = vi.spyOn(source, 'addFeatures');

    // Unkeyed (empty id)
    syncVectorSourceFeatures(source, [makePoint('', 0, 0), makePoint('f2', 1, 1)], DEFAULT_OPTS);
    expect(clearSpy).toHaveBeenCalledWith(true);
    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(projectSpy).toHaveBeenCalledTimes(2);

    clearSpy.mockClear();
    addSpy.mockClear();
    projectSpy.mockClear();

    // Duplicate IDs
    syncVectorSourceFeatures(
      source,
      [makePoint('dup', 0, 0), makePoint('dup', 2, 2)],
      DEFAULT_OPTS,
    );
    expect(clearSpy).toHaveBeenCalledWith(true);
    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(projectSpy).toHaveBeenCalledTimes(2);
  });

  it('falls back to clear(true) and single addFeatures when churn exceeds fullReplaceThreshold', () => {
    const source = new VectorSource();
    const initial = Array.from({ length: 10 }, (_, i) => makePoint(`old-${i}`, i, i));
    syncVectorSourceFeatures(source, initial, DEFAULT_OPTS);
    projectSpy.mockClear();

    const clearSpy = vi.spyOn(source, 'clear');
    const removeSpy = vi.spyOn(source, 'removeFeature');
    const addSpy = vi.spyOn(source, 'addFeatures');

    // Full dataset swap (100% churn > 0.5 threshold)
    const replacement = Array.from({ length: 10 }, (_, i) => makePoint(`new-${i}`, i, i));
    syncVectorSourceFeatures(source, replacement, DEFAULT_OPTS);

    expect(clearSpy).toHaveBeenCalledWith(true);
    expect(removeSpy).not.toHaveBeenCalled();
    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(projectSpy).toHaveBeenCalledTimes(10);
    expect(source.getFeatures()).toHaveLength(10);
  });

  it('fast-clears when transitioning to an empty feature array and skips clear if already empty', () => {
    const source = new VectorSource();
    const clearSpy = vi.spyOn(source, 'clear');

    // Already empty -> no clear
    syncVectorSourceFeatures(source, [], DEFAULT_OPTS);
    expect(clearSpy).not.toHaveBeenCalled();

    syncVectorSourceFeatures(source, [makePoint('f1', 0, 0)], DEFAULT_OPTS);
    clearSpy.mockClear();

    // Non-empty -> empty triggers clear(true)
    syncVectorSourceFeatures(source, [], DEFAULT_OPTS);
    expect(clearSpy).toHaveBeenCalledWith(true);
    expect(source.getFeatures()).toHaveLength(0);
  });

  it('re-projects all features with clear(true) when coordinate projection changes', () => {
    const source = new VectorSource();
    const f1 = makePoint('f1', 0, 0);
    syncVectorSourceFeatures(source, [f1], DEFAULT_OPTS);
    projectSpy.mockClear();

    const clearSpy = vi.spyOn(source, 'clear');
    syncVectorSourceFeatures(source, [f1], {
      ...DEFAULT_OPTS,
      sourceProjection: 'EPSG:3857',
    });

    expect(clearSpy).toHaveBeenCalledWith(true);
    expect(projectSpy).toHaveBeenCalledTimes(1);
  });

  it('clears cache for both VectorSource and wrapped ClusterSource and handles external clears', () => {
    const vectorSource = new VectorSource();
    const clusterSource = new ClusterSource({ source: vectorSource });
    const f1 = makePoint('f1', 0, 0);

    syncVectorSourceFeatures(vectorSource, [f1], DEFAULT_OPTS);
    projectSpy.mockClear();

    // clearFeatureSyncCache on ClusterSource unwraps and clears underlying VectorSource cache
    clearFeatureSyncCache(clusterSource);
    vectorSource.clear(true);

    syncVectorSourceFeatures(vectorSource, [f1], DEFAULT_OPTS);
    expect(projectSpy).toHaveBeenCalledTimes(1);
    expect(vectorSource.getFeatures()).toHaveLength(1);

    // External vectorSource.clear() without clearFeatureSyncCache is also detected
    projectSpy.mockClear();
    vectorSource.clear(true);
    syncVectorSourceFeatures(vectorSource, [f1], DEFAULT_OPTS);
    expect(projectSpy).toHaveBeenCalledTimes(1);
    expect(vectorSource.getFeatures()).toHaveLength(1);
  });
});
