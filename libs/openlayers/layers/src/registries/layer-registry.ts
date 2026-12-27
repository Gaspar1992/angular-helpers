import { InjectionToken, Optional, Self, SkipSelf, type Provider } from '@angular/core';
import GeoJSON from 'ol/format/GeoJSON';
import type FeatureFormat from 'ol/format/Feature';
import type BaseLayer from 'ol/layer/Base';
import type OLMap from 'ol/Map';
import ClusterSource from 'ol/source/Cluster';
import type VectorSource from 'ol/source/Vector';
import { getCenter } from 'ol/extent';
import { Point } from 'ol/geom';
import type {
  AnyLayerConfig,
  ImageLayerConfig,
  TileLayerConfig,
  VectorLayerConfig,
} from '../models/layer.types';
import { syncVectorSourceFeatures } from '@angular-helpers/openlayers/core';
import { buildImageLayer, buildTileLayer, buildVectorLayer } from '../utils/layer-builders.util';
import { buildImageSource, buildTileSource } from '../utils/source-builders.util';
import type { SpiderficationManager } from '../utils/spiderfication.manager';

const STYLE_PROP = '__angular_helpers_style__';

export type FeatureFormatFactory = (options: {
  dataProjection: string;
  featureProjection: string;
}) => FeatureFormat;

export type FormatFactoryRegistry = Record<string, FeatureFormatFactory>;

export const DEFAULT_FORMAT_FACTORIES: FormatFactoryRegistry = {
  geojson: (options) => new GeoJSON(options),
};

const OL_FORMAT_FACTORY_OVERRIDES = new InjectionToken<FormatFactoryRegistry[]>(
  'OL_FORMAT_FACTORY_OVERRIDES',
);

export const OL_FORMAT_FACTORIES = new InjectionToken<FormatFactoryRegistry>(
  'OL_FORMAT_FACTORIES',
  {
    providedIn: 'root',
    factory: () => DEFAULT_FORMAT_FACTORIES,
  },
);

export interface LayerFactoryContext {
  map: OLMap;
  createVectorSource: (config: VectorLayerConfig, map: OLMap) => VectorSource;
  spiderManager: SpiderficationManager;
}

export type LayerFactory = (config: AnyLayerConfig, ctx: LayerFactoryContext) => BaseLayer;

export type LayerFactoryRegistry = Record<string, LayerFactory>;

export function buildClusterSource(
  vectorSource: VectorSource,
  distance = 40,
  minDistance = 20,
): ClusterSource {
  return new ClusterSource({
    source: vectorSource,
    distance,
    minDistance,
    geometryFunction: (feature) => {
      const geometry = feature.getGeometry();
      if (!geometry) return null;
      if (geometry.getType() === 'Point') return geometry as Point;
      return new Point(getCenter(geometry.getExtent()));
    },
  });
}

export const CORE_LAYER_FACTORIES: LayerFactoryRegistry = {
  vector: (config, ctx) => {
    const vConfig = config as VectorLayerConfig;
    const vectorSource = ctx.createVectorSource(vConfig, ctx.map);

    const targetProj =
      (typeof ctx.map.getView === 'function'
        ? ctx.map.getView()?.getProjection()?.getCode()
        : undefined) ?? 'EPSG:3857';
    const sourceProj = vConfig.coordinateProjection ?? 'EPSG:4326';

    if (vConfig.features && vConfig.features.length > 0) {
      syncVectorSourceFeatures(vectorSource, vConfig.features, {
        sourceProjection: sourceProj,
        targetProjection: targetProj,
        styleProp: STYLE_PROP,
      });
    }

    const clusterCfg = vConfig.cluster;
    const source = clusterCfg?.enabled
      ? buildClusterSource(vectorSource, clusterCfg.distance ?? 40, clusterCfg.minDistance ?? 20)
      : vectorSource;

    const layer = buildVectorLayer(vConfig, source);
    if (clusterCfg?.spiderfyOnSelect) {
      ctx.spiderManager.register(ctx.map);
    }
    return layer;
  },
  tile: (config) => {
    const tConfig = config as TileLayerConfig;
    return buildTileLayer(tConfig, buildTileSource(tConfig.source));
  },
  image: (config) => {
    const iConfig = config as ImageLayerConfig;
    return buildImageLayer(iConfig, buildImageSource(iConfig.source));
  },
};

export const DEFAULT_LAYER_FACTORIES: LayerFactoryRegistry = CORE_LAYER_FACTORIES;

export const OL_LAYER_FACTORIES = new InjectionToken<LayerFactoryRegistry>('OL_LAYER_FACTORIES', {
  providedIn: 'root',
  factory: () => CORE_LAYER_FACTORIES,
});

export function provideLayerFactories(factories: LayerFactoryRegistry): Provider {
  return {
    provide: OL_LAYER_FACTORIES,
    useValue: { ...DEFAULT_LAYER_FACTORIES, ...factories },
  };
}

export function provideFormatFactories(factories: FormatFactoryRegistry): Provider {
  return [
    {
      provide: OL_FORMAT_FACTORY_OVERRIDES,
      multi: true,
      useValue: factories,
    },
    {
      provide: OL_FORMAT_FACTORIES,
      useFactory: (
        parent: FormatFactoryRegistry | null,
        overrides: FormatFactoryRegistry[] | null,
      ) => Object.assign({}, parent ?? DEFAULT_FORMAT_FACTORIES, ...(overrides ?? [])),
      deps: [
        [new Optional(), new SkipSelf(), OL_FORMAT_FACTORIES],
        [new Optional(), new Self(), OL_FORMAT_FACTORY_OVERRIDES],
      ],
    },
  ];
}
