import { InjectionToken, type Signal } from '@angular/core';
import type { Observable } from 'rxjs';
import type { Coordinate, Feature, Pixel } from './types';

/**
 * Payload emitted by declarative vector feature pointer events
 * (`featureClick`, `featureDblClick`, `pointerEnter`, `pointerLeave`).
 */
export interface OlFeatureEvent {
  /** Resolved feature payload in the layer's `coordinateProjection`. */
  feature: Feature;
  /** Pointer coordinate transformed to the layer's `coordinateProjection`. */
  coordinate: Coordinate;
  /** Screen pixel coordinates of the pointer event. */
  pixel: Pixel;
  /** Underlying DOM event when available. */
  originalEvent?: Event;
}

/**
 * Payload emitted by declarative vector feature drag events
 * (`dragStart`, `drag`, `dragEnd`).
 */
export interface OlFeatureDragEvent {
  /** Feature payload with updated geometry in the layer's `coordinateProjection`. */
  feature: Feature;
  /** Current anchor coordinate transformed to the layer's `coordinateProjection`. */
  coordinate: Coordinate;
}

/**
 * Shared contract provided by declarative vector shape components (`<ol-marker>`,
 * `<ol-polygon>`, `<ol-polyline>`, `<ol-circle>`) and optionally injected by
 * nested overlay components (such as `<ol-popup>`) without introducing circular
 * dependencies between `@angular-helpers/openlayers/layers` and
 * `@angular-helpers/openlayers/overlays`.
 */
export interface OlFeatureAnchor {
  /**
   * Current anchor coordinate in the layer's `coordinateProjection`, or `null`
   * if the feature geometry is not yet initialized. Updates reactively when
   * inputs change or while the feature is being dragged.
   */
  readonly anchorCoordinate: Signal<Coordinate | null>;

  /**
   * Optional signal providing the coordinate projection of `anchorCoordinate`
   * (e.g. `'EPSG:4326'`). Consumers default to `'EPSG:4326'` when omitted.
   */
  readonly coordinateProjection?: Signal<string>;

  /**
   * Lazy observable stream emitting when the parent feature is clicked.
   * Subscribing activates click delegation on the parent vector layer;
   * unsubscribing releases the observer reference.
   */
  readonly featureClick$?: Observable<OlFeatureEvent>;

  /**
   * Optional hook invoked by attached overlays when their visibility changes
   * so drag tracking can synchronize live overlay positions when open.
   */
  readonly setAnchorActive?: (active: boolean) => void;
}

/**
 * Injection token for anchoring nested overlays (e.g. `<ol-popup>`) to a parent
 * declarative vector feature component.
 */
export const OL_FEATURE_ANCHOR = new InjectionToken<OlFeatureAnchor>('OL_FEATURE_ANCHOR');
