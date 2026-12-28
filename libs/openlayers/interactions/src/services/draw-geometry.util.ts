import { Polygon } from 'ol/geom';
import type { Feature as OLFeature } from 'ol';
import { olFeatureToFeature } from '@angular-helpers/openlayers/core';
import type { DrawEndEvent } from '../models/interaction.types';

const DEFAULT_DRAW_STYLE = {
  fill: { color: 'rgba(59, 130, 246, 0.2)' },
  stroke: { color: '#3b82f6', width: 2 },
};

/**
 * Builds an ellipse Polygon geometry from a center coordinate and an edge coordinate.
 */
export function createEllipseGeometry(
  center: number[],
  edge: number[],
  existingGeom?: Polygon,
): Polygon {
  const geom = existingGeom ?? new Polygon([]);
  const dx = edge[0] - center[0];
  const dy = edge[1] - center[1];
  const semiMajor = Math.sqrt(dx * dx + dy * dy);
  const semiMinor = semiMajor * 0.7;
  const rotation = Math.atan2(dy, dx);

  const ring: number[][] = [];
  const segments = 64;
  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const ax = Math.cos(theta) * semiMajor;
    const ay = Math.sin(theta) * semiMinor;
    const rx = ax * Math.cos(rotation) - ay * Math.sin(rotation);
    const ry = ax * Math.sin(rotation) + ay * Math.cos(rotation);
    ring.push([center[0] + rx, center[1] + ry]);
  }
  ring.push(ring[0]);
  geom.setCoordinates([ring]);
  return geom;
}

/**
 * Builds a donut (ring with inner hole) Polygon geometry from a center coordinate and an outer-edge coordinate.
 */
export function createDonutGeometry(
  center: number[],
  edge: number[],
  existingGeom?: Polygon,
): Polygon {
  const geom = existingGeom ?? new Polygon([]);
  const dx = edge[0] - center[0];
  const dy = edge[1] - center[1];
  const outerRadius = Math.sqrt(dx * dx + dy * dy);
  const innerRadius = outerRadius * 0.6;

  const outer: number[][] = [];
  const inner: number[][] = [];
  const segments = 64;
  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    outer.push([center[0] + cosT * outerRadius, center[1] + sinT * outerRadius]);
    inner.push([center[0] + cosT * innerRadius, center[1] + sinT * innerRadius]);
  }
  inner.reverse();
  outer.push(outer[0]);
  inner.push(inner[0]);
  geom.setCoordinates([outer, inner]);
  return geom;
}

/**
 * Applies standard drawn-feature metadata/styles and builds the DrawEndEvent payload.
 */
export function finalizeDrawnFeature(
  olFeature: OLFeature,
  interactionId: string,
  geometryType: string,
): DrawEndEvent {
  const uniqueId = `drawn-${Date.now()}`;
  olFeature.setId(uniqueId);
  olFeature.set('name', 'Sketch');
  olFeature.set('__angular_helpers_style__', DEFAULT_DRAW_STYLE);

  const feature = olFeatureToFeature(olFeature);
  feature.id = uniqueId;
  feature.properties = {
    ...feature.properties,
    name: 'Sketch',
    strokeColor: '#3b82f6',
    strokeWidth: 2,
    fillColor: '#3b82f6',
    fillOpacity: 0.2,
  };
  feature.style = DEFAULT_DRAW_STYLE;

  return { interactionId, feature, type: geometryType };
}
