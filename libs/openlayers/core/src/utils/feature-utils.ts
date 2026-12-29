// Feature conversion utilities for OpenLayers interactions

import FeatureClass from 'ol/Feature';
import type { Feature as OLFeature } from 'ol';
import type { Feature, Coordinate } from '../models/types';

/**
 * Converts an OpenLayers feature to the internal Feature format.
 * Handles coordinate extraction and geometry type mapping.
 *
 * @param olFeature - The OpenLayers feature to convert
 * @returns The converted Feature with normalized structure
 */
import { Point, LineString, Polygon, Circle as CircleGeom } from 'ol/geom';
import { getTransform, type TransformFunction } from 'ol/proj';

export interface ProjectionOptions {
  sourceProjection?: string;
  targetProjection?: string;
}

function resolveTransform(
  sourceProj: string | undefined,
  targetProj: string | undefined,
): TransformFunction | null {
  if (!sourceProj || !targetProj || sourceProj === targetProj) {
    return null;
  }
  return getTransform(sourceProj, targetProj);
}

function transformCoordsWithFn(coords: unknown, transformFn: TransformFunction): unknown {
  if (!Array.isArray(coords) || coords.length === 0) {
    return coords;
  }

  if (typeof coords[0] === 'number') {
    return transformFn(coords as number[], undefined, coords.length);
  }

  return coords.map((c) => transformCoordsWithFn(c, transformFn));
}

/**
 * Converts an OpenLayers feature to the internal Feature format.
 * Handles coordinate extraction and geometry type mapping with custom projections.
 *
 * @param olFeature - The OpenLayers feature to convert
 * @param options - Projection source and target codes
 * @returns The converted Feature with normalized structure
 */
export function olFeatureToFeature(olFeature: OLFeature, options?: ProjectionOptions): Feature {
  // Unwrap spider features
  const spiderFeature = olFeature.get('spider-feature') as OLFeature | undefined;
  if (spiderFeature) {
    return olFeatureToFeature(spiderFeature, options);
  }

  // Unwrap single-item clusters
  const clusterFeatures = olFeature.get('features');
  if (Array.isArray(clusterFeatures) && clusterFeatures.length === 1) {
    return olFeatureToFeature(clusterFeatures[0] as OLFeature, options);
  }

  const geometry = olFeature.getGeometry();
  const geomType = geometry?.getType() ?? 'Point';

  const sourceProj = options?.targetProjection;
  const targetProj = options?.sourceProjection;
  const transformFn = resolveTransform(sourceProj, targetProj);

  // Convert coordinates based on geometry type
  let coordinates: Coordinate | Coordinate[] | Coordinate[][];
  let radius: number | undefined;

  if (geomType === 'Circle') {
    // ol/geom/Circle has no getCoordinates() — use getCenter() instead
    const circle = geometry as unknown as { getCenter(): number[]; getRadius(): number };
    const center = circle.getCenter();
    coordinates = (transformFn ? transformCoordsWithFn(center, transformFn) : center) as Coordinate;
    radius = circle.getRadius();
  } else {
    const olCoords = (geometry as unknown as { getCoordinates(): unknown }).getCoordinates();
    coordinates = (transformFn ? transformCoordsWithFn(olCoords, transformFn) : olCoords) as
      | Coordinate
      | Coordinate[]
      | Coordinate[][];
  }

  return {
    id: olFeature.getId()?.toString() ?? `feature-${Math.random().toString(36).slice(2)}`,
    geometry: {
      type: geomType as Feature['geometry']['type'],
      coordinates,
      ...(radius !== undefined ? { radius } : {}),
    },
    properties: olFeature.getProperties(),
  };
}

/**
 * Converts an internal Feature to an OpenLayers feature.
 */
export function featureToOlFeature(feature: Feature, options?: ProjectionOptions): OLFeature {
  const sourceProj = options?.sourceProjection ?? 'EPSG:4326';
  const targetProj = options?.targetProjection ?? 'EPSG:3857';
  const transformFn = resolveTransform(sourceProj, targetProj);

  const geom = feature.geometry;
  let geometry;

  if (!geom.coordinates) {
    geometry = new Point([0, 0]);
  } else if (geom.type === 'Point') {
    const coords = geom.coordinates as Coordinate;
    geometry = new Point(transformFn ? transformFn(coords.slice()) : coords);
  } else if (geom.type === 'LineString') {
    geometry = new LineString(geom.coordinates as Coordinate[]);
    if (transformFn) {
      geometry.applyTransform(transformFn);
    }
  } else if (geom.type === 'Polygon') {
    geometry = new Polygon(geom.coordinates as Coordinate[][]);
    if (transformFn) {
      geometry.applyTransform(transformFn);
    }
  } else if (geom.type === 'Circle') {
    const center = geom.coordinates as Coordinate;
    geometry = new CircleGeom(
      transformFn ? transformFn(center.slice()) : center,
      geom.radius ?? 1000,
    );
  } else {
    geometry = new Point([0, 0]);
  }

  // Create OL Feature
  // Note: we must avoid passing 'geometry' as a plain object to OLFeature constructor,
  // so we pass the object properties without it, then set geometry explicitly.
  const props = { ...feature.properties };
  delete props['geometry']; // Just in case

  const olFeature = new FeatureClass(props);
  olFeature.setGeometry(geometry);
  olFeature.setId(feature.id);

  return olFeature;
}
