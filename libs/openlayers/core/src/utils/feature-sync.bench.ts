import { bench, describe } from 'vitest';
import VectorSource from 'ol/source/Vector';
import { featureToOlFeature } from './feature-utils';
import type { Feature } from '../models/types';
import { clearFeatureSyncCache, syncVectorSourceFeatures } from './feature-sync.util';

const DATASET_SIZE = 10_000;
const CHANGED_COUNT = 100;

function createDataset(size: number): Feature[] {
  return Array.from({ length: size }, (_, idx) => ({
    id: `f-${idx}`,
    geometry: {
      type: 'Point',
      coordinates: [-3.7 + (idx % 100) * 0.001, 40.4 + Math.floor(idx / 100) * 0.001],
    },
    properties: { idx, status: 'active' },
  }));
}

function createDeltaDataset(base: Feature[], changedCount: number, tick: number): Feature[] {
  const next = base.slice();
  for (let i = 0; i < changedCount; i++) {
    const prev = base[i];
    next[i] = {
      ...prev,
      geometry: {
        type: 'Point',
        coordinates: [
          (prev.geometry.coordinates as [number, number])[0] + tick * 0.0001,
          (prev.geometry.coordinates as [number, number])[1] + tick * 0.0001,
        ],
      },
      properties: { ...prev.properties, tick },
    };
  }
  return next;
}

const baseDataset = createDataset(DATASET_SIZE);
const syncOptions = {
  sourceProjection: 'EPSG:4326',
  targetProjection: 'EPSG:3857',
};

const baselineSource = new VectorSource();
baselineSource.addFeatures(baseDataset.map((f) => featureToOlFeature(f, syncOptions)));
let baselineTick = 0;

const patchedSource = new VectorSource();
syncVectorSourceFeatures(patchedSource, baseDataset, syncOptions);
let patchedTick = 0;

describe('feature sync benchmark (10,000 features, 100 changed)', () => {
  bench('baseline: full clear() + re-project all 10,000 features', () => {
    baselineTick++;
    const next = createDeltaDataset(baseDataset, CHANGED_COUNT, baselineTick);
    baselineSource.clear();
    const olFeatures = next.map((f) => featureToOlFeature(f, syncOptions));
    baselineSource.addFeatures(olFeatures);
  });

  bench('patched: keyed incremental diff (100 changed of 10,000)', () => {
    patchedTick++;
    const next = createDeltaDataset(baseDataset, CHANGED_COUNT, patchedTick);
    syncVectorSourceFeatures(patchedSource, next, syncOptions);
  });

  bench('patched: fast-clear fallback (full 10,000 swap)', () => {
    const tempSource = new VectorSource();
    syncVectorSourceFeatures(tempSource, baseDataset, syncOptions);
    const swapped = baseDataset.map((f, idx) => ({ ...f, id: `swap-${idx}` }));
    syncVectorSourceFeatures(tempSource, swapped, syncOptions);
    clearFeatureSyncCache(tempSource);
  });
});
