// @angular-helpers/openlayers/layers

export { OlVectorLayerComponent } from './features/vector-layer.component';
export { OlClusterComponent } from './features/cluster.component';
export { OlTileLayerComponent } from './features/tile-layer.component';
export { OlImageLayerComponent } from './features/image-layer.component';
export { OlHeatmapLayerComponent } from './features/heatmap-layer.component';
export { OlWebGLVectorLayerComponent } from './features/webgl-vector-layer.component';
export { OlWebGLTileLayerComponent } from './features/webgl-tile-layer.component';
export { OlLayerService, type LayerInfo } from './services/layer.service';
export {
  OL_LAYER_FACTORIES,
  OL_FORMAT_FACTORIES,
  DEFAULT_LAYER_FACTORIES,
  DEFAULT_FORMAT_FACTORIES,
  provideLayerFactories,
  provideFormatFactories,
  type LayerFactory,
  type LayerFactoryContext,
  type LayerFactoryRegistry,
  type FeatureFormatFactory,
  type FormatFactoryRegistry,
} from './registries/layer-registry';
export {
  withKmlFormat,
  withTopoJsonFormat,
  provideKmlFormat,
  provideTopoJsonFormat,
} from './registries/optional-formats';
export { withLayers, provideLayers, provideMapLayers } from './config/providers';
export { clearFeatureSyncCache, syncVectorSourceFeatures } from './utils/feature-sync.util';
export { resolveVectorSourceConfig } from './utils/source-builders.util';
export type {
  AutoFitOptions,
  LayerConfig,
  VectorLayerConfig,
  VectorSourceConfig,
  TileLayerConfig,
  ImageLayerConfig,
  HeatmapLayerConfig,
  SourceConfig,
  ImageSourceConfig,
} from './models/layer.types';
