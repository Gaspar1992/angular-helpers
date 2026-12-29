import { describe, it, expect } from 'vitest';
import { Circle as CircleGeom, LineString, Point, Polygon } from 'ol/geom';
import { transform } from 'ol/proj';
import { featureToOlFeature, olFeatureToFeature } from './feature-utils';
import type { Coordinate, Feature } from '../models/types';
import proj4 from 'proj4';
import { register } from 'ol/proj/proj4';

// Register custom UTM projection for tests
proj4.defs(
  'EPSG:25830',
  '+proj=utm +zone=30 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs',
);
register(proj4);

function maxFlatDiff(a: number[], b: number[]): number {
  expect(a.length).toBe(b.length);
  let max = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = Math.abs(a[i] - b[i]);
    if (diff > max) {
      max = diff;
    }
  }
  return max;
}

describe('featureToOlFeature and olFeatureToFeature projections', () => {
  it('should transform coordinates from EPSG:4326 to EPSG:3857 by default', () => {
    const feature: Feature = {
      id: 'f1',
      geometry: {
        type: 'Point',
        coordinates: [-58.3816, -34.6037], // Buenos Aires Lon/Lat
      },
      properties: { name: 'Obelisco' },
    };

    const olf = featureToOlFeature(feature);
    const geometry = olf.getGeometry() as Point;
    expect(geometry.getType()).toBe('Point');

    const coords = geometry.getCoordinates();
    // EPSG:3857 projected coordinates are significantly larger than EPSG:4326 coordinates
    expect(Math.abs(coords[0])).toBeGreaterThan(1000);
    expect(Math.abs(coords[1])).toBeGreaterThan(1000);

    // Convert back
    const back = olFeatureToFeature(olf, {
      sourceProjection: 'EPSG:4326',
      targetProjection: 'EPSG:3857',
    });
    expect(back.geometry.coordinates[0]).toBeCloseTo(-58.3816, 4);
    expect(back.geometry.coordinates[1]).toBeCloseTo(-34.6037, 4);
  });

  it('should transform coordinates to custom projection when specified', () => {
    const feature: Feature = {
      id: 'f2',
      geometry: {
        type: 'Point',
        coordinates: [-3.70379, 40.41678], // Madrid Lon/Lat
      },
      properties: { name: 'Madrid' },
    };

    // Convert to UTM Zone 30 (EPSG:25830)
    const olf = featureToOlFeature(feature, {
      sourceProjection: 'EPSG:4326',
      targetProjection: 'EPSG:25830',
    });

    const geometry = olf.getGeometry() as Point;
    const coords = geometry.getCoordinates();

    // UTM Zone 30 coordinate scale check for Madrid: ~440000m Easting, ~4474000m Northing
    expect(coords[0]).toBeCloseTo(440291, 0);
    expect(coords[1]).toBeCloseTo(4474255, 0);

    // Convert back
    const back = olFeatureToFeature(olf, {
      sourceProjection: 'EPSG:4326',
      targetProjection: 'EPSG:25830',
    });
    expect(back.geometry.coordinates[0]).toBeCloseTo(-3.70379, 4);
    expect(back.geometry.coordinates[1]).toBeCloseTo(40.41678, 4);
  });

  it('should bypass transformation and keep coordinates untouched when source matches target', () => {
    const feature: Feature = {
      id: 'f3',
      geometry: {
        type: 'Point',
        coordinates: [440291, 4474255], // Already in UTM EPSG:25830 coordinates
      },
      properties: { name: 'Madrid UTM' },
    };

    // Since source is target, it should keep the UTM coords exactly as they are!
    const olf = featureToOlFeature(feature, {
      sourceProjection: 'EPSG:25830',
      targetProjection: 'EPSG:25830',
    });

    const geometry = olf.getGeometry() as Point;
    expect(geometry.getCoordinates()).toEqual([440291, 4474255]);

    // Convert back should keep them untouched too
    const back = olFeatureToFeature(olf, {
      sourceProjection: 'EPSG:25830',
      targetProjection: 'EPSG:25830',
    });
    expect(back.geometry.coordinates).toEqual([440291, 4474255]);
  });

  it('should transform LineString with zero coordinate drift on EPSG:4326 <-> EPSG:3857 and EPSG:25830', () => {
    const lineCoords: Coordinate[] = [
      [-3.70379, 40.41678],
      [-3.68835, 40.41536],
      [-3.71431, 40.42379],
    ];

    for (const targetProjection of ['EPSG:3857', 'EPSG:25830']) {
      const options = { sourceProjection: 'EPSG:4326', targetProjection };
      const olf = featureToOlFeature(
        {
          id: `line-${targetProjection}`,
          geometry: { type: 'LineString', coordinates: lineCoords },
        },
        options,
      );

      const geom = olf.getGeometry() as LineString;
      const expectedFlat = lineCoords.flatMap((c) => transform(c, 'EPSG:4326', targetProjection));
      expect(maxFlatDiff(geom.getFlatCoordinates(), expectedFlat)).toBe(0);

      const back = olFeatureToFeature(olf, options);
      const backCoords = back.geometry.coordinates as Coordinate[];
      const expectedBackFlat = geom
        .getCoordinates()
        .flatMap((c) => transform(c, targetProjection, 'EPSG:4326'));
      expect(maxFlatDiff(backCoords.flat(), expectedBackFlat)).toBe(0);
    }
  });

  it('should transform Polygon with holes with zero coordinate drift on EPSG:4326 <-> EPSG:3857 and EPSG:25830', () => {
    const outerRing: Coordinate[] = [
      [-3.72, 40.4],
      [-3.68, 40.4],
      [-3.68, 40.44],
      [-3.72, 40.44],
      [-3.72, 40.4],
    ];
    const holeRing: Coordinate[] = [
      [-3.71, 40.41],
      [-3.71, 40.43],
      [-3.69, 40.43],
      [-3.69, 40.41],
      [-3.71, 40.41],
    ];
    const polygonCoords: Coordinate[][] = [outerRing, holeRing];

    for (const targetProjection of ['EPSG:3857', 'EPSG:25830']) {
      const options = { sourceProjection: 'EPSG:4326', targetProjection };
      const olf = featureToOlFeature(
        {
          id: `poly-holes-${targetProjection}`,
          geometry: { type: 'Polygon', coordinates: polygonCoords },
        },
        options,
      );

      const geom = olf.getGeometry() as Polygon;
      const expectedFlat = polygonCoords
        .flat()
        .flatMap((c) => transform(c, 'EPSG:4326', targetProjection));
      expect(maxFlatDiff(geom.getFlatCoordinates(), expectedFlat)).toBe(0);
      expect(geom.getCoordinates()).toHaveLength(2);

      const back = olFeatureToFeature(olf, options);
      const backRings = back.geometry.coordinates as Coordinate[][];
      expect(backRings).toHaveLength(2);

      const expectedBackFlat = geom
        .getCoordinates()
        .flat()
        .flatMap((c) => transform(c, targetProjection, 'EPSG:4326'));
      expect(maxFlatDiff(backRings.flat(2), expectedBackFlat)).toBe(0);
    }
  });

  it('should transform Circle center and preserve radius on EPSG:3857 and EPSG:25830', () => {
    const center: Coordinate = [-3.70379, 40.41678];

    for (const targetProjection of ['EPSG:3857', 'EPSG:25830']) {
      const options = { sourceProjection: 'EPSG:4326', targetProjection };
      const olf = featureToOlFeature(
        {
          id: `circle-${targetProjection}`,
          geometry: { type: 'Circle', coordinates: center, radius: 1250 },
        },
        options,
      );

      const geom = olf.getGeometry() as CircleGeom;
      const expectedCenter = transform(center, 'EPSG:4326', targetProjection);
      expect(maxFlatDiff(geom.getCenter(), expectedCenter)).toBe(0);
      expect(geom.getRadius()).toBe(1250);

      const back = olFeatureToFeature(olf, options);
      const expectedBackCenter = transform(geom.getCenter(), targetProjection, 'EPSG:4326');
      expect(maxFlatDiff(back.geometry.coordinates as number[], expectedBackCenter)).toBe(0);
      expect(back.geometry.radius).toBe(1250);
    }
  });

  it('should handle empty coordinate arrays for LineString and Polygon without throwing', () => {
    const options = { sourceProjection: 'EPSG:4326', targetProjection: 'EPSG:3857' };

    const emptyLine = featureToOlFeature(
      { id: 'empty-line', geometry: { type: 'LineString', coordinates: [] } },
      options,
    );
    expect((emptyLine.getGeometry() as LineString).getCoordinates()).toEqual([]);
    expect(olFeatureToFeature(emptyLine, options).geometry.coordinates).toEqual([]);

    const emptyPoly = featureToOlFeature(
      { id: 'empty-poly', geometry: { type: 'Polygon', coordinates: [] } },
      options,
    );
    expect((emptyPoly.getGeometry() as Polygon).getCoordinates()).toEqual([]);
    expect(olFeatureToFeature(emptyPoly, options).geometry.coordinates).toEqual([]);

    const emptyRingPoly = featureToOlFeature(
      { id: 'empty-ring-poly', geometry: { type: 'Polygon', coordinates: [[]] } },
      options,
    );
    expect((emptyRingPoly.getGeometry() as Polygon).getCoordinates()).toEqual([[]]);
    expect(olFeatureToFeature(emptyRingPoly, options).geometry.coordinates).toEqual([[]]);
  });

  it('should not mutate caller-owned coordinate arrays passed into featureToOlFeature', () => {
    const pointCoords: Coordinate = [-3.70379, 40.41678];
    const pointSnapshot = structuredClone(pointCoords);

    const lineCoords: Coordinate[] = [
      [-3.70379, 40.41678],
      [-3.68835, 40.41536],
    ];
    const lineSnapshot = structuredClone(lineCoords);

    const polygonCoords: Coordinate[][] = [
      [
        [-3.72, 40.4],
        [-3.68, 40.4],
        [-3.68, 40.44],
        [-3.72, 40.4],
      ],
    ];
    const polygonSnapshot = structuredClone(polygonCoords);

    const circleCenter: Coordinate = [-3.70379, 40.41678];
    const circleSnapshot = structuredClone(circleCenter);

    featureToOlFeature({ id: 'p', geometry: { type: 'Point', coordinates: pointCoords } });
    featureToOlFeature({ id: 'l', geometry: { type: 'LineString', coordinates: lineCoords } });
    featureToOlFeature({ id: 'g', geometry: { type: 'Polygon', coordinates: polygonCoords } });
    featureToOlFeature({
      id: 'c',
      geometry: { type: 'Circle', coordinates: circleCenter, radius: 500 },
    });

    expect(pointCoords).toEqual(pointSnapshot);
    expect(lineCoords).toEqual(lineSnapshot);
    expect(polygonCoords).toEqual(polygonSnapshot);
    expect(circleCenter).toEqual(circleSnapshot);
  });

  it('should not mutate live OpenLayers geometries inside olFeatureToFeature', () => {
    const options = { sourceProjection: 'EPSG:4326', targetProjection: 'EPSG:3857' };

    const olPoint = featureToOlFeature(
      { id: 'live-p', geometry: { type: 'Point', coordinates: [-3.70379, 40.41678] } },
      options,
    );
    const olLine = featureToOlFeature(
      {
        id: 'live-l',
        geometry: {
          type: 'LineString',
          coordinates: [
            [-3.70379, 40.41678],
            [-3.68835, 40.41536],
          ],
        },
      },
      options,
    );
    const olPoly = featureToOlFeature(
      {
        id: 'live-g',
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [-3.72, 40.4],
              [-3.68, 40.4],
              [-3.68, 40.44],
              [-3.72, 40.4],
            ],
          ],
        },
      },
      options,
    );
    const olCircle = featureToOlFeature(
      {
        id: 'live-c',
        geometry: { type: 'Circle', coordinates: [-3.70379, 40.41678], radius: 750 },
      },
      options,
    );

    const pointBefore = (olPoint.getGeometry() as Point).getFlatCoordinates().slice();
    const lineBefore = (olLine.getGeometry() as LineString).getFlatCoordinates().slice();
    const polyBefore = (olPoly.getGeometry() as Polygon).getFlatCoordinates().slice();
    const circleCenterBefore = (olCircle.getGeometry() as CircleGeom).getCenter().slice();
    const circleRadiusBefore = (olCircle.getGeometry() as CircleGeom).getRadius();

    olFeatureToFeature(olPoint, options);
    olFeatureToFeature(olLine, options);
    olFeatureToFeature(olPoly, options);
    olFeatureToFeature(olCircle, options);

    expect((olPoint.getGeometry() as Point).getFlatCoordinates()).toEqual(pointBefore);
    expect((olLine.getGeometry() as LineString).getFlatCoordinates()).toEqual(lineBefore);
    expect((olPoly.getGeometry() as Polygon).getFlatCoordinates()).toEqual(polyBefore);
    expect((olCircle.getGeometry() as CircleGeom).getCenter()).toEqual(circleCenterBefore);
    expect((olCircle.getGeometry() as CircleGeom).getRadius()).toBe(circleRadiusBefore);
  });
});
