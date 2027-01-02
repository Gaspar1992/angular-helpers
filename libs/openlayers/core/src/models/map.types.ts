// Map service types for @angular-helpers/openlayers/core

import type { Coordinate } from './types';

/**
 * Options for animating the map view.
 */
export interface AnimationOptions {
  /** Target center coordinate */
  center?: Coordinate;
  /** Target zoom level */
  zoom?: number;
  /** Target rotation in radians */
  rotation?: number;
  /** Animation duration in milliseconds */
  duration?: number;
}

/**
 * Options for fitting the view to an extent.
 */
export interface FitOptions {
  /** Padding around the extent [top, right, bottom, left] */
  padding?: [number, number, number, number];
  /** Maximum zoom level to use */
  maxZoom?: number;
  /** Animation duration in milliseconds */
  duration?: number;
}

/**
 * Configuration options for the map view.
 */
export interface MapViewOptions {
  /** Initial center coordinate */
  center?: Coordinate;
  /** Initial zoom level */
  zoom?: number;
  /** Minimum allowed zoom */
  minZoom?: number;
  /** Maximum allowed zoom */
  maxZoom?: number;
  /** Initial rotation in radians */
  rotation?: number;
  /** Map projection (e.g., 'EPSG:3857') */
  projection?: string;
}

/**
 * Configuration options for default OpenLayers map navigation interactions.
 *
 * Omitted interaction flags default to `true`, except `onFocusOnly` which defaults to `false`.
 */
export interface MapInteractionOptions {
  /** Enable zooming with the mouse wheel (default: `true`) */
  mouseWheelZoom?: boolean;
  /** Enable panning by dragging the map (default: `true`) */
  dragPan?: boolean;
  /** Enable zooming by double-clicking the map (default: `true`) */
  doubleClickZoom?: boolean;
  /** Enable pinch-to-zoom on touch devices (default: `true`) */
  pinchZoom?: boolean;
  /** Enable pinch-to-rotate on touch devices (default: `true`, gated by `enableRotation`) */
  pinchRotate?: boolean;
  /** Enable Alt+Shift+drag map rotation (default: `true`, gated by `enableRotation`) */
  altShiftDragRotate?: boolean;
  /** Enable Shift+drag box zoom (default: `true`) */
  shiftDragZoom?: boolean;
  /** Enable keyboard pan and zoom interactions (default: `true`) */
  keyboard?: boolean;
  /** Only handle `MouseWheelZoom` and `DragPan` when the map container has focus (default: `false`) */
  onFocusOnly?: boolean;
}
