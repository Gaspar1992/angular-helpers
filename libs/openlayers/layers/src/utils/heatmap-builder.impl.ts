import HeatmapLayer from 'ol/layer/Heatmap';
import VectorSource from 'ol/source/Vector';
import type OLFeature from 'ol/Feature';
import { featureToOlFeature } from '@angular-helpers/openlayers/core';
import type { HeatmapLayerConfig } from '../models/layer.types';

export function buildHeatmapLayerImpl(config: HeatmapLayerConfig): HeatmapLayer {
  const vectorSource = new VectorSource();

  if (config.features && config.features.length > 0) {
    const olFeatures = config.features.map((f) => featureToOlFeature(f));
    vectorSource.addFeatures(olFeatures);
  }

  const layer = new HeatmapLayer({
    source: vectorSource,
    visible: config.visible ?? true,
    opacity: config.opacity ?? 1,
    zIndex: config.zIndex,
    ...(config.blur !== undefined && { blur: config.blur }),
    ...(config.radius !== undefined && { radius: config.radius }),
    ...(config.weight !== undefined && {
      weight: config.weight as string | ((feature: OLFeature) => number),
    }),
  });

  layer.set('id', config.id);
  return layer;
}
