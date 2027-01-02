// @angular-helpers/openlayers/core

export { OlMapComponent, type MapClickEvent, type MapPointerEvent } from './features/map.component';
export {
  OlMapService,
  type AnimationOptions,
  type FitOptions,
  type MapViewOptions,
} from './services/map.service';
export type { MapInteractionOptions } from './models/map.types';
export { OlZoneHelper } from './services/zone-helper.service';
export {
  OlMapAccessibilityCoordinator,
  getDefaultMapAccessibilityCoordinator,
  OL_ACCESSIBILITY_OVERLAY_FLAG,
  OL_A11Y_PRIORITY_DECLARATIVE_LAYER,
  OL_A11Y_PRIORITY_DECLARATIVE_MOVE,
  OL_A11Y_PRIORITY_INTERACTION,
  OL_A11Y_FOCUS_STYLE,
  OL_A11Y_PICKED_STYLE,
  OL_A11Y_CROSSHAIR_STYLE,
  getArrowKeyDelta,
  matchesAccessibilityKey,
  type OlAccessibilityModeRegistration,
} from './services/map-accessibility-coordinator.service';
export { OlGeometryService } from './services/geometry.service';
export { OlTimeService } from './services/time.service';
export {
  createVectorResource,
  type VectorResourceCacheOptions,
  type VectorResourceOptions,
} from './services/vector-resource';
export { olFeatureToFeature, featureToOlFeature } from './utils/feature-utils';
export {
  clearFeatureSyncCache,
  syncVectorSourceFeatures,
  type SyncFeaturesOptions,
} from './utils/feature-sync.util';
export { resolveVectorSourceConfig } from './utils/vector-source.util';
export { getMapViewProjection, onMapReady, type MapReadyService } from './utils/map-lifecycle.util';
export { provideOpenLayers, type OlFeature, type OlFeatureKind } from './config/providers';
export { withProjections, type Proj4Definition } from './config/with-projections';
export type {
  AutoFitOptions,
  Coordinate,
  Extent,
  Pixel,
  Feature,
  Layer,
  VectorSourceConfig,
  ViewState,
  GeometryType,
  Geometry,
  Style,
  MapConfig,
  ProjectionCode,
} from './models/types';
export type { EllipseConfig, SectorConfig, DonutConfig } from './models/geometry.types';
export {
  OL_FEATURE_ANCHOR,
  type OlFeatureAnchor,
  type OlFeatureEvent,
  type OlFeatureDragEvent,
} from './models/feature-anchor.token';
