import { bench, describe } from 'vitest';
import type OLMap from 'ol/Map';
import VectorSource from 'ol/source/Vector';
import type { Feature } from '@angular-helpers/openlayers/core';
import {
  DEFAULT_FORMAT_FACTORIES,
  DEFAULT_LAYER_FACTORIES,
  type LayerFactoryContext,
} from './layer-registry';
import type { VectorLayerConfig } from '../models/layer.types';
import type { SpiderficationManager } from '../utils/spiderfication.manager';

function makeFeatures(count: number): Feature[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `f-${idx}`,
    geometry: {
      type: 'Point',
      coordinates: [-3.7 + idx * 0.01, 40.4 + idx * 0.01],
    },
    properties: { idx },
  }));
}

const features10 = makeFeatures(10);
const features200 = makeFeatures(200);

const mockCtx: LayerFactoryContext = {
  map: {
    getView: () => ({
      getProjection: () => ({ getCode: () => 'EPSG:3857' }),
    }),
  } as unknown as OLMap,
  createVectorSource: () => new VectorSource(),
  spiderManager: { register: () => {} } as unknown as SpiderficationManager,
};

const baseConfig: Omit<VectorLayerConfig, 'features'> = {
  id: 'bench-vector',
  type: 'vector',
};

describe('openlayers layer & format registry benchmarks', () => {
  bench('DEFAULT_FORMAT_FACTORIES: geojson instantiation', () => {
    DEFAULT_FORMAT_FACTORIES['geojson']({
      dataProjection: 'EPSG:4326',
      featureProjection: 'EPSG:3857',
    });
  });

  bench('DEFAULT_LAYER_FACTORIES: vector layer with 10 features', () => {
    DEFAULT_LAYER_FACTORIES['vector']({ ...baseConfig, features: features10 }, mockCtx);
  });

  bench('DEFAULT_LAYER_FACTORIES: vector layer with 200 features', () => {
    DEFAULT_LAYER_FACTORIES['vector']({ ...baseConfig, features: features200 }, mockCtx);
  });
});
