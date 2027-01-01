import HeatmapLayer from 'ol/layer/Heatmap';
import VectorSource from 'ol/source/Vector';
import type OLFeature from 'ol/Feature';
import {
  olFeatureToFeature,
  syncVectorSourceFeatures,
  type Feature,
} from '@angular-helpers/openlayers/core';
import type { HeatmapLayerConfig } from '../models/layer.types';

const DEFAULT_SOURCE_PROJECTION = 'EPSG:4326';
const DEFAULT_TARGET_PROJECTION = 'EPSG:3857';

interface CachedHeatmapFeatureWrapper {
  revision: number;
  feature: Feature;
}

function toNumericWeight(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 1;
  }
  if (typeof raw === 'string' && raw.trim().length > 0) {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : 1;
  }
  return 1;
}

export function buildHeatmapLayerImpl(
  config: HeatmapLayerConfig,
  targetProjection = DEFAULT_TARGET_PROJECTION,
): HeatmapLayer {
  const vectorSource = new VectorSource();

  if (config.features && config.features.length > 0) {
    syncVectorSourceFeatures(vectorSource, config.features, {
      sourceProjection: DEFAULT_SOURCE_PROJECTION,
      targetProjection,
    });
  }

  let currentWeight: HeatmapLayerConfig['weight'] = config.weight;
  const featureWrapperCache = new WeakMap<OLFeature, CachedHeatmapFeatureWrapper>();

  const weightDelegate = (olFeature: OLFeature): number => {
    if (typeof currentWeight === 'function') {
      const revision = olFeature.getRevision();
      let cached = featureWrapperCache.get(olFeature);
      if (!cached || cached.revision !== revision) {
        const feature: Feature = olFeature.getGeometry()
          ? olFeatureToFeature(olFeature, {
              sourceProjection: DEFAULT_SOURCE_PROJECTION,
              targetProjection,
            })
          : {
              id: olFeature.getId()?.toString() ?? '',
              geometry: { type: 'Point', coordinates: [0, 0] },
              properties: olFeature.getProperties(),
            };
        cached = { revision, feature };
        featureWrapperCache.set(olFeature, cached);
      }
      const value = currentWeight(cached.feature);
      return typeof value === 'number' && Number.isFinite(value) ? value : 1;
    }

    const propName =
      typeof currentWeight === 'string' && currentWeight.length > 0 ? currentWeight : 'weight';
    return toNumericWeight(olFeature.get(propName));
  };

  const layer = new HeatmapLayer({
    source: vectorSource,
    visible: config.visible ?? true,
    opacity: config.opacity ?? 1,
    zIndex: config.zIndex,
    ...(config.blur !== undefined && { blur: config.blur }),
    ...(config.radius !== undefined && { radius: config.radius }),
    weight: weightDelegate,
  });

  layer.set('id', config.id);
  layer.set('set-heatmap-weight', (nextWeight: HeatmapLayerConfig['weight']): boolean => {
    if (Object.is(currentWeight, nextWeight)) {
      return false;
    }
    currentWeight = nextWeight;
    return true;
  });

  return layer;
}
