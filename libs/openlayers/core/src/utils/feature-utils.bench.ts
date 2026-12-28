import { bench, describe } from 'vitest';
import { featureToOlFeature, olFeatureToFeature } from './feature-utils';
import type { Coordinate, Feature } from '../models/types';

const POINT_COUNT = 10_000;
const POLYGON_COUNT = 200;
const POLYGON_VERTICES = 500;
const LINESTRING_COUNT = 500;
const LINESTRING_VERTICES = 200;

const projOptions = {
  sourceProjection: 'EPSG:4326',
  targetProjection: 'EPSG:3857',
};

function createPoints(count: number): Feature[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `pt-${idx}`,
    geometry: {
      type: 'Point',
      coordinates: [-3.7 + (idx % 100) * 0.001, 40.4 + Math.floor(idx / 100) * 0.001],
    },
    properties: { idx },
  }));
}

function createPolygons(count: number, verticesPerRing: number): Feature[] {
  return Array.from({ length: count }, (_, pIdx) => {
    const baseLon = -3.7 + (pIdx % 20) * 0.05;
    const baseLat = 40.4 + Math.floor(pIdx / 20) * 0.05;
    const ring: Coordinate[] = [];
    const steps = verticesPerRing - 1;
    for (let v = 0; v < steps; v++) {
      const angle = (v / steps) * Math.PI * 2;
      ring.push([baseLon + Math.cos(angle) * 0.01, baseLat + Math.sin(angle) * 0.01]);
    }
    ring.push([ring[0][0], ring[0][1]]);
    return {
      id: `poly-${pIdx}`,
      geometry: {
        type: 'Polygon',
        coordinates: [ring],
      },
      properties: { idx: pIdx },
    };
  });
}

function createLineStrings(count: number, verticesPerLine: number): Feature[] {
  return Array.from({ length: count }, (_, lIdx) => {
    const baseLon = -3.7 + (lIdx % 25) * 0.04;
    const baseLat = 40.4 + Math.floor(lIdx / 25) * 0.04;
    const coords: Coordinate[] = [];
    for (let v = 0; v < verticesPerLine; v++) {
      coords.push([baseLon + v * 0.0002, baseLat + Math.sin(v * 0.1) * 0.005]);
    }
    return {
      id: `line-${lIdx}`,
      geometry: {
        type: 'LineString',
        coordinates: coords,
      },
      properties: { idx: lIdx },
    };
  });
}

const pointFeatures = createPoints(POINT_COUNT);
const polygonFeatures = createPolygons(POLYGON_COUNT, POLYGON_VERTICES);
const lineStringFeatures = createLineStrings(LINESTRING_COUNT, LINESTRING_VERTICES);

const olPointFeatures = pointFeatures.map((f) => featureToOlFeature(f, projOptions));
const olPolygonFeatures = polygonFeatures.map((f) => featureToOlFeature(f, projOptions));
const olLineStringFeatures = lineStringFeatures.map((f) => featureToOlFeature(f, projOptions));

describe('featureToOlFeature (EPSG:4326 -> EPSG:3857)', () => {
  bench('10,000 points', () => {
    for (let i = 0; i < pointFeatures.length; i++) {
      featureToOlFeature(pointFeatures[i], projOptions);
    }
  });

  bench('200 polygons x 500 vertices (100,000 vertices)', () => {
    for (let i = 0; i < polygonFeatures.length; i++) {
      featureToOlFeature(polygonFeatures[i], projOptions);
    }
  });

  bench('500 line strings x 200 vertices (100,000 vertices)', () => {
    for (let i = 0; i < lineStringFeatures.length; i++) {
      featureToOlFeature(lineStringFeatures[i], projOptions);
    }
  });
});

describe('olFeatureToFeature (EPSG:3857 -> EPSG:4326)', () => {
  bench('10,000 points', () => {
    for (let i = 0; i < olPointFeatures.length; i++) {
      olFeatureToFeature(olPointFeatures[i], projOptions);
    }
  });

  bench('200 polygons x 500 vertices (100,000 vertices)', () => {
    for (let i = 0; i < olPolygonFeatures.length; i++) {
      olFeatureToFeature(olPolygonFeatures[i], projOptions);
    }
  });

  bench('500 line strings x 200 vertices (100,000 vertices)', () => {
    for (let i = 0; i < olLineStringFeatures.length; i++) {
      olFeatureToFeature(olLineStringFeatures[i], projOptions);
    }
  });
});
