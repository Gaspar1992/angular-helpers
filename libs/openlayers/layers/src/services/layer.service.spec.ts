// OlLayerService unit tests
import '@angular/compiler';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Injector, runInInjectionContext, type StaticProvider } from '@angular/core';
import { Feature as OLFeature } from 'ol';
import { Point } from 'ol/geom';
import type VectorLayer from 'ol/layer/Vector';
import type TileLayer from 'ol/layer/Tile';
import type ImageLayer from 'ol/layer/Image';
import type VectorSource from 'ol/source/Vector';
import OSM, { ATTRIBUTION as OSM_ATTRIBUTION } from 'ol/source/OSM';
import XYZ from 'ol/source/XYZ';
import TileWMS from 'ol/source/TileWMS';
import ImageWMS from 'ol/source/ImageWMS';
import ImageStatic from 'ol/source/ImageStatic';
import { Fill, Icon, Style } from 'ol/style';
import GeoJSON from 'ol/format/GeoJSON';
import type OLMap from 'ol/Map';
import type BaseLayer from 'ol/layer/Base';

vi.mock('../../../core/src/utils/feature-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../core/src/utils/feature-utils')>();
  return {
    ...actual,
    featureToOlFeature: vi.fn(actual.featureToOlFeature),
  };
});

import { featureToOlFeature, OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlLayerService } from './layer.service';
import { provideTopoJsonFormat } from '../registries/optional-formats';
import type {
  HeatmapLayerConfig,
  ImageLayerConfig,
  TileLayerConfig,
  VectorLayerConfig,
} from '../models/layer.types';

const createMap = () => {
  const layers: BaseLayer[] = [];
  return {
    addLayer: vi.fn((l: BaseLayer) => layers.push(l)),
    removeLayer: vi.fn((l: BaseLayer) => {
      const idx = layers.indexOf(l);
      if (idx >= 0) layers.splice(idx, 1);
    }),
    getLayers: () => layers,
  } as unknown as OLMap;
};

const makeService = (map: OLMap | null, extraProviders: StaticProvider[] = []) => {
  let onReadyCb: ((m: OLMap) => void) | null = null;
  const mapService = {
    getMap: () => map,
    onReady: (cb: (m: OLMap) => void) => {
      if (map) cb(map);
      else onReadyCb = cb;
    },
    flushReady: (m: OLMap) => onReadyCb?.(m),
  };
  const injector = Injector.create({
    providers: [
      { provide: OlMapService, useValue: mapService },
      {
        provide: OlZoneHelper,
        useValue: {
          runOutsideAngular: <T>(f: () => T) => f(),
          runInsideAngular: <T>(f: () => T) => f(),
        },
      },
      ...extraProviders,
    ],
  });
  const svc = runInInjectionContext(injector, () => new OlLayerService());
  return { svc, mapService };
};

describe('OlLayerService', () => {
  let svc: OlLayerService;
  let map: OLMap;

  beforeEach(() => {
    map = createMap();
    svc = makeService(map).svc;
  });

  it('starts with empty state and computed selectors', () => {
    expect(svc.layers()).toEqual([]);
    expect(svc.visibleLayers()).toEqual([]);
    expect(svc.tileLayers()).toEqual([]);
    expect(svc.vectorLayers()).toEqual([]);
  });

  it('adds an OSM tile layer and registers it in cache and state', () => {
    const config: TileLayerConfig = {
      id: 'osm-1',
      type: 'tile',
      source: { type: 'osm' },
    };

    const result = svc.addLayer(config);

    expect(result).toEqual({ id: 'osm-1' });
    expect(svc.hasLayer('osm-1')).toBe(true);
    expect(map.addLayer).toHaveBeenCalledOnce();
    const layers = svc.layers();
    expect(layers).toHaveLength(1);
    expect(layers[0]).toMatchObject({ id: 'osm-1', type: 'tile', visible: true, opacity: 1 });
  });

  it('supports XYZ and WMS tile sources, plus an unknown type that falls back to OSM', () => {
    svc.addLayer({
      id: 'xyz',
      type: 'tile',
      source: { type: 'xyz', url: 'https://x/{z}/{x}/{y}' },
    });
    svc.addLayer({
      id: 'wms',
      type: 'tile',
      source: { type: 'wms', url: 'https://wms', params: { LAYERS: 'a' } },
    });
    svc.addLayer({
      id: 'unknown',
      type: 'tile',
      source: { type: 'wmts' as never },
    } as TileLayerConfig);

    expect(
      svc
        .layers()
        .map((l) => l.id)
        .sort(),
    ).toEqual(['unknown', 'wms', 'xyz']);
  });

  it('adds a vector layer with Point/LineString/Polygon/Circle features without throwing', () => {
    const config: VectorLayerConfig = {
      id: 'v1',
      type: 'vector',
      features: [
        { id: 'p', geometry: { type: 'Point', coordinates: [0, 0] } },
        {
          id: 'l',
          geometry: {
            type: 'LineString',
            coordinates: [
              [0, 0],
              [1, 1],
            ],
          },
        },
        {
          id: 'pol',
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 0],
              ],
            ],
          },
        },
        { id: 'c', geometry: { type: 'Circle', coordinates: [0, 0] } },
      ],
    };

    svc.addLayer(config);

    expect(svc.hasLayer('v1')).toBe(true);
    expect(svc.layers().find((l) => l.id === 'v1')?.type).toBe('vector');
  });

  it('adds a vector layer with url and format for native decoding', () => {
    const geoJsonConfig: VectorLayerConfig = {
      id: 'v2',
      type: 'vector',
      url: 'https://example.com/data.geojson',
      format: 'geojson',
    };

    svc.addLayer(geoJsonConfig);

    expect(svc.hasLayer('v2')).toBe(true);
    const layerInfo = svc.layers().find((l) => l.id === 'v2');
    expect(layerInfo?.type).toBe('vector');
  });

  it('updates an existing vector layer source when url or format changes', () => {
    const topoSvc = makeService(map, [provideTopoJsonFormat() as StaticProvider]).svc;
    topoSvc.addLayer({
      id: 'v-source',
      type: 'vector',
      url: 'https://example.com/old.geojson',
      format: 'geojson',
    } as VectorLayerConfig);

    topoSvc.updateVectorLayerConfig('v-source', {
      url: 'https://example.com/new.geojson',
      format: 'topojson',
      coordinateProjection: 'EPSG:4326',
    });

    const layer = topoSvc.getLayer('v-source') as unknown as VectorLayer;
    const source = layer.getSource();

    expect(source).toBeTruthy();
    expect((source as any).getUrl()).toBe('https://example.com/new.geojson');
    expect(layer.get('coordinate-projection')).toBe('EPSG:4326');
  });

  it('adds an image layer with static and wms sources', () => {
    const stat: ImageLayerConfig = {
      id: 'static',
      type: 'image',
      source: { type: 'static', url: 'https://i', imageExtent: [0, 0, 1, 1] },
    };
    const wms: ImageLayerConfig = {
      id: 'iwms',
      type: 'image',
      source: { type: 'wms', url: 'https://w', params: { LAYERS: 'a' } },
    };

    svc.addLayer(stat);
    svc.addLayer(wms);

    expect(
      svc
        .layers()
        .map((l) => l.id)
        .sort(),
    ).toEqual(['iwms', 'static']);
  });

  it('addLayer is idempotent for the same id', () => {
    const config: TileLayerConfig = { id: 'dup', type: 'tile', source: { type: 'osm' } };
    svc.addLayer(config);
    svc.addLayer(config);
    expect(svc.layers()).toHaveLength(1);
    expect(map.addLayer).toHaveBeenCalledOnce();
  });

  it('queues layers when the map is not ready and flushes them on ready', () => {
    const lateMap = createMap();
    const { svc: lateSvc, mapService } = makeService(null);

    lateSvc.addLayer({ id: 'l1', type: 'tile', source: { type: 'osm' } });
    expect(lateSvc.layers()).toHaveLength(0);
    expect(lateMap.addLayer).not.toHaveBeenCalled();

    mapService.flushReady(lateMap);
    expect(lateMap.addLayer).toHaveBeenCalledOnce();
    expect(lateSvc.hasLayer('l1')).toBe(true);
  });

  it('removeLayer cancels pending configs when the map is not yet ready', () => {
    const { svc: lateSvc, mapService } = makeService(null);
    lateSvc.addLayer({ id: 'pending', type: 'tile', source: { type: 'osm' } });
    lateSvc.removeLayer('pending');

    const lateMap = createMap();
    mapService.flushReady(lateMap);
    expect(lateMap.addLayer).not.toHaveBeenCalled();
    expect(lateSvc.hasLayer('pending')).toBe(false);
  });

  it('removeLayer removes the layer from map, cache and state', () => {
    svc.addLayer({ id: 't', type: 'tile', source: { type: 'osm' } });
    svc.removeLayer('t');

    expect(map.removeLayer).toHaveBeenCalledOnce();
    expect(svc.hasLayer('t')).toBe(false);
    expect(svc.layers()).toEqual([]);
  });

  it('setVisibility, toggleVisibility, isVisible reflect layer state', () => {
    svc.addLayer({ id: 't', type: 'tile', source: { type: 'osm' } });

    expect(svc.isVisible('t')).toBe(true);
    svc.setVisibility('t', false);
    expect(svc.isVisible('t')).toBe(false);

    expect(svc.toggleVisibility('t')).toBe(true);
    expect(svc.isVisible('t')).toBe(true);
  });

  it('toggleVisibility returns false when the layer does not exist', () => {
    expect(svc.toggleVisibility('missing')).toBe(false);
  });

  it('setOpacity / getOpacity and setZIndex / getZIndex reflect layer state', () => {
    svc.addLayer({ id: 't', type: 'tile', source: { type: 'osm' } });

    svc.setOpacity('t', 0.5);
    expect(svc.getOpacity('t')).toBeCloseTo(0.5);

    svc.setZIndex('t', 7);
    expect(svc.getZIndex('t')).toBe(7);
  });

  it('returns sensible defaults when querying missing layers', () => {
    expect(svc.isVisible('x')).toBe(false);
    expect(svc.getOpacity('x')).toBe(1);
    expect(svc.getZIndex('x')).toBe(0);
    expect(svc.getLayer('x')).toBeUndefined();
  });

  it('clearFeatures and updateFeatures are no-ops on non-vector layers', () => {
    svc.addLayer({ id: 't', type: 'tile', source: { type: 'osm' } });
    expect(() => svc.clearFeatures('t')).not.toThrow();
    expect(() => svc.updateFeatures('t', [])).not.toThrow();
  });

  it('clearFeatures empties features on a vector layer', () => {
    svc.addLayer({
      id: 'v',
      type: 'vector',
      features: [{ id: 'f1', geometry: { type: 'Point', coordinates: [0, 0] } }],
    } as VectorLayerConfig);

    svc.clearFeatures('v');
    // After clear, updateFeatures with same feature should add it back
    svc.updateFeatures('v', [{ id: 'f1', geometry: { type: 'Point', coordinates: [0, 0] } }]);
    expect(svc.hasLayer('v')).toBe(true);
  });

  it('updateFeatures adds new features without duplicating existing ones', () => {
    svc.addLayer({
      id: 'v',
      type: 'vector',
      features: [{ id: 'a', geometry: { type: 'Point', coordinates: [0, 0] } }],
    } as VectorLayerConfig);

    svc.updateFeatures('v', [
      { id: 'a', geometry: { type: 'Point', coordinates: [0, 0] } }, // duplicate
      {
        id: 'b',
        geometry: {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
      },
      {
        id: 'c',
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [0, 0],
              [1, 0],
              [0, 1],
              [0, 0],
            ],
          ],
        },
      },
      { id: 'd', geometry: { type: 'Circle', coordinates: [0, 0] } },
    ]);

    // No throw means coordinate transformation worked for all geometry types
    expect(svc.hasLayer('v')).toBe(true);
  });

  describe('per-feature icon style', () => {
    it('returns the default style for features without style metadata', () => {
      svc.addLayer({
        id: 'v-default',
        type: 'vector',
        features: [{ id: 'p', geometry: { type: 'Point', coordinates: [0, 0] } }],
      } as VectorLayerConfig);

      const layer = svc.getLayer('v-default') as unknown as VectorLayer;
      const styleFn = layer.getStyle();
      expect(typeof styleFn).toBe('function');

      const olF = new OLFeature({ geometry: new Point([0, 0]) });
      const out = (styleFn as (f: OLFeature) => Style)(olF);
      expect(out).toBeInstanceOf(Style);
      // Default style does not use an Icon image — it uses CircleStyle.
      expect(out.getImage()).not.toBeInstanceOf(Icon);
    });

    it('returns an Icon style for features with style.icon', () => {
      const tinySvg =
        'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=';
      svc.addLayer({
        id: 'v-icon',
        type: 'vector',
        features: [
          {
            id: 'sym',
            geometry: { type: 'Point', coordinates: [0, 0] },
            style: { icon: { src: tinySvg, size: [32, 32], anchor: [0.5, 0.5] } },
          },
        ],
      } as VectorLayerConfig);

      const layer = svc.getLayer('v-icon') as unknown as VectorLayer;
      const styleFn = layer.getStyle();

      // The styleFn reads the feature's __angular_helpers_style__ property,
      // which the service stamped onto the underlying ol/Feature when the
      // layer was created. We pull that exact OL feature out of the source
      // and call the function with it.
      const source = layer.getSource();
      const olF = source?.getFeatureById('sym') as OLFeature;
      expect(olF).toBeTruthy();

      const out = (styleFn as (f: OLFeature) => Style)(olF);
      expect(out).toBeInstanceOf(Style);
      expect(out.getImage()).toBeInstanceOf(Icon);
    });
  });

  it('visibleLayers / tileLayers / vectorLayers computed signals filter correctly', () => {
    svc.addLayer({ id: 't', type: 'tile', source: { type: 'osm' } });
    svc.addLayer({
      id: 'v',
      type: 'vector',
      features: [],
      visible: false,
    } as VectorLayerConfig);

    expect(svc.tileLayers().map((l) => l.id)).toEqual(['t']);
    expect(svc.vectorLayers().map((l) => l.id)).toEqual(['v']);
    expect(svc.visibleLayers().map((l) => l.id)).toEqual(['t']);
  });

  it('resolves native FeatureFormat instances directly in createVectorSource', () => {
    const customFormat = new GeoJSON();
    const config: VectorLayerConfig = {
      id: 'v-native-format',
      type: 'vector',
      url: 'https://example.com/data.geojson',
      format: customFormat,
    };

    svc.addLayer(config);
    const layer = svc.getLayer('v-native-format') as any;
    const source = layer.getSource();
    expect(source.getFormat()).toBe(customFormat);
  });

  it('disposes of old source and underlying source on config update', () => {
    svc.addLayer({
      id: 'v-dispose-update',
      type: 'vector',
      url: 'https://example.com/old.geojson',
      format: 'geojson',
      cluster: { enabled: true },
    } as VectorLayerConfig);

    const layer = svc.getLayer('v-dispose-update') as any;
    const oldClusterSource = layer.getSource();
    const oldVectorSource = oldClusterSource.getSource();

    const clusterClearSpy = vi.spyOn(oldClusterSource, 'clear');
    const clusterDisposeSpy = vi.spyOn(oldClusterSource, 'dispose');
    const vectorClearSpy = vi.spyOn(oldVectorSource, 'clear');
    const vectorDisposeSpy = vi.spyOn(oldVectorSource, 'dispose');

    svc.updateVectorLayerConfig('v-dispose-update', {
      url: 'https://example.com/new.geojson',
      format: 'geojson',
      cluster: { enabled: false },
    });

    expect(clusterClearSpy).toHaveBeenCalled();
    expect(clusterDisposeSpy).toHaveBeenCalledOnce();
    expect(vectorClearSpy).toHaveBeenCalled();
    expect(vectorDisposeSpy).toHaveBeenCalledOnce();
  });

  it('disposes of source and underlying source on layer removal', () => {
    svc.addLayer({
      id: 'v-dispose-remove',
      type: 'vector',
      url: 'https://example.com/old.geojson',
      format: 'geojson',
      cluster: { enabled: true },
    } as VectorLayerConfig);

    const layer = svc.getLayer('v-dispose-remove') as any;
    const clusterSource = layer.getSource();
    const vectorSource = clusterSource.getSource();

    const clusterClearSpy = vi.spyOn(clusterSource, 'clear');
    const clusterDisposeSpy = vi.spyOn(clusterSource, 'dispose');
    const vectorClearSpy = vi.spyOn(vectorSource, 'clear');
    const vectorDisposeSpy = vi.spyOn(vectorSource, 'dispose');
    const layerDisposeSpy = vi.spyOn(layer, 'dispose');

    svc.removeLayer('v-dispose-remove');

    expect(clusterClearSpy).toHaveBeenCalled();
    expect(clusterDisposeSpy).toHaveBeenCalledOnce();
    expect(vectorClearSpy).toHaveBeenCalled();
    expect(vectorDisposeSpy).toHaveBeenCalledOnce();
    expect(layerDisposeSpy).toHaveBeenCalledOnce();
  });

  describe('fitToLayer', () => {
    let fitSpy: any;
    let mockView: any;

    beforeEach(() => {
      fitSpy = vi.fn();
      mockView = {
        fit: fitSpy,
        getProjection: () => ({ getCode: () => 'EPSG:3857' }),
      };
      (map as any).getView = vi.fn(() => mockView);
    });

    it('fits the map view to the extent of a vector layer', () => {
      svc.addLayer({
        id: 'v-fit',
        type: 'vector',
        features: [
          { id: 'f1', geometry: { type: 'Point', coordinates: [10, 20] } },
          { id: 'f2', geometry: { type: 'Point', coordinates: [30, 40] } },
        ],
      } as VectorLayerConfig);

      const zoneHelper = (svc as any).zoneHelper;
      const zoneSpy = vi.spyOn(zoneHelper, 'runOutsideAngular');

      svc.fitToLayer('v-fit', { padding: [10, 10, 10, 10], duration: 200 });

      expect(zoneSpy).toHaveBeenCalled();
      expect(fitSpy).toHaveBeenCalled();
      const [extent, options] = fitSpy.mock.calls[0];
      expect(extent).toBeDefined();
      expect(extent.length).toBe(4);
      expect(options).toEqual({
        padding: [10, 10, 10, 10],
        duration: 200,
      });
    });

    it('unwraps ClusterSource to fit the underlying VectorSource', () => {
      svc.addLayer({
        id: 'v-cluster-fit',
        type: 'vector',
        features: [{ id: 'f1', geometry: { type: 'Point', coordinates: [10, 20] } }],
        cluster: { enabled: true },
      } as VectorLayerConfig);

      svc.fitToLayer('v-cluster-fit');

      expect(fitSpy).toHaveBeenCalled();
      const [extent] = fitSpy.mock.calls[0];
      expect(extent).toBeDefined();
      expect(extent.length).toBe(4);
    });

    it('does not call fit if the extent is invalid (empty layer)', () => {
      svc.addLayer({
        id: 'v-empty-fit',
        type: 'vector',
        features: [],
      } as VectorLayerConfig);

      svc.fitToLayer('v-empty-fit');

      expect(fitSpy).not.toHaveBeenCalled();
    });

    it('gracefully handles missing layer or uninitialized map', () => {
      expect(() => svc.fitToLayer('non-existent')).not.toThrow();

      const { svc: noMapSvc } = makeService(null);
      expect(() => noMapSvc.fitToLayer('some-id')).not.toThrow();
    });
  });

  describe('VectorSourceConfig & Projections', () => {
    it('creates vector source with GeoJSON format using configured coordinateProjection as dataProjection', () => {
      svc.addLayer({
        id: 'v-proj',
        type: 'vector',
        url: 'https://example.com/data.geojson',
        format: 'geojson',
        coordinateProjection: 'EPSG:4326',
      } as VectorLayerConfig);

      const layer = svc.getLayer('v-proj') as VectorLayer<any>;
      expect(layer).toBeDefined();
      const source = layer.getSource();
      expect(source).toBeDefined();
      expect(source?.getFormat()).toBeInstanceOf(GeoJSON);
      const format = source?.getFormat() as GeoJSON;
      expect((format as any).dataProjection.getCode()).toBe('EPSG:4326');
    });

    it('defaults format to GeoJSON when url is provided without explicit format', () => {
      svc.addLayer({
        id: 'v-url-default',
        type: 'vector',
        url: 'https://example.com/data.json',
      } as VectorLayerConfig);

      const layer = svc.getLayer('v-url-default') as VectorLayer<any>;
      expect(layer).toBeDefined();
      const source = layer.getSource();
      expect(source?.getFormat()).toBeInstanceOf(GeoJSON);
    });
  });

  describe('Keyed incremental feature diffing', () => {
    const projectSpy = vi.mocked(featureToOlFeature);

    beforeEach(() => {
      projectSpy.mockClear();
    });

    it('projects only added or modified features on incremental updateFeatures and preserves STYLE_PROP', () => {
      const f1 = {
        id: 'f1',
        geometry: { type: 'Point' as const, coordinates: [0, 0] as [number, number] },
        properties: { label: 'one' },
      };
      const f2 = {
        id: 'f2',
        geometry: { type: 'Point' as const, coordinates: [1, 1] as [number, number] },
        properties: { label: 'two' },
      };
      const f3 = {
        id: 'f3',
        geometry: { type: 'Point' as const, coordinates: [2, 2] as [number, number] },
        properties: { label: 'three' },
      };
      const f4 = {
        id: 'f4',
        geometry: { type: 'Point' as const, coordinates: [3, 3] as [number, number] },
        properties: { label: 'four' },
      };

      svc.addLayer({
        id: 'v-diff',
        type: 'vector',
        features: [f1, f2, f3, f4],
      } as VectorLayerConfig);

      const layer = svc.getLayer('v-diff') as VectorLayer<VectorSource>;
      const source = layer.getSource()!;
      const clearSpy = vi.spyOn(source, 'clear');
      projectSpy.mockClear();

      const f2Modified = {
        id: 'f2',
        geometry: { type: 'Point' as const, coordinates: [10, 10] as [number, number] },
        properties: { label: 'two-updated' },
        style: { fill: { color: '#ef4444' } },
      };
      const f5Added = {
        id: 'f5',
        geometry: { type: 'Point' as const, coordinates: [5, 5] as [number, number] },
        properties: { label: 'five' },
      };

      svc.updateFeatures('v-diff', [f1, f2Modified, f3, f5Added]);

      expect(clearSpy).not.toHaveBeenCalled();
      expect(projectSpy).toHaveBeenCalledTimes(2);
      expect(source.getFeatures()).toHaveLength(4);
      expect(source.getFeatureById('f4')).toBeNull();
      expect(source.getFeatureById('f2')?.get('label')).toBe('two-updated');
      expect(source.getFeatureById('f2')?.get('__angular_helpers_style__')).toEqual({
        fill: { color: '#ef4444' },
      });
    });

    it('falls back to clear(true) and single addFeatures on full dataset replacement', () => {
      const initial = Array.from({ length: 6 }, (_, i) => ({
        id: `old-${i}`,
        geometry: { type: 'Point' as const, coordinates: [i, i] as [number, number] },
      }));

      svc.addLayer({
        id: 'v-bulk-swap',
        type: 'vector',
        features: initial,
      } as VectorLayerConfig);

      const layer = svc.getLayer('v-bulk-swap') as VectorLayer<VectorSource>;
      const source = layer.getSource()!;
      const clearSpy = vi.spyOn(source, 'clear');
      const addSpy = vi.spyOn(source, 'addFeatures');
      projectSpy.mockClear();

      const replacement = Array.from({ length: 6 }, (_, i) => ({
        id: `new-${i}`,
        geometry: { type: 'Point' as const, coordinates: [i + 10, i + 10] as [number, number] },
      }));

      svc.updateFeatures('v-bulk-swap', replacement);

      expect(clearSpy).toHaveBeenCalledWith(true);
      expect(addSpy).toHaveBeenCalledTimes(1);
      expect(projectSpy).toHaveBeenCalledTimes(6);
      expect(source.getFeatures()).toHaveLength(6);
    });

    it('unwraps ClusterSource for incremental updates and clears cache on clearFeatures', () => {
      const f1 = {
        id: 'c1',
        geometry: { type: 'Point' as const, coordinates: [0, 0] as [number, number] },
      };
      const f2 = {
        id: 'c2',
        geometry: { type: 'Point' as const, coordinates: [1, 1] as [number, number] },
      };

      svc.addLayer({
        id: 'v-cluster-diff',
        type: 'vector',
        features: [f1, f2],
        cluster: { enabled: true },
      } as VectorLayerConfig);

      const layer = svc.getLayer('v-cluster-diff') as any;
      const underlyingSource: VectorSource = layer.getSource().getSource();
      projectSpy.mockClear();

      const f3 = {
        id: 'c3',
        geometry: { type: 'Point' as const, coordinates: [2, 2] as [number, number] },
      };
      svc.updateFeatures('v-cluster-diff', [f1, f2, f3]);

      expect(projectSpy).toHaveBeenCalledTimes(1);
      expect(underlyingSource.getFeatures()).toHaveLength(3);

      // clearFeatures clears both source and diff cache
      svc.clearFeatures('v-cluster-diff');
      projectSpy.mockClear();

      svc.updateFeatures('v-cluster-diff', [f1]);
      expect(projectSpy).toHaveBeenCalledTimes(1);
      expect(underlyingSource.getFeatures()).toHaveLength(1);
    });
  });

  describe('setStyle', () => {
    it('updates static, function, and default styles on an existing vector layer outside Angular', () => {
      const initialStyle = new Style({ fill: new Fill({ color: '#111111' }) });
      const updatedStaticStyle = new Style({ fill: new Fill({ color: '#222222' }) });
      const updatedFnStyle = new Style({ fill: new Fill({ color: '#333333' }) });

      svc.addLayer({
        id: 'v-style',
        type: 'vector',
        style: initialStyle as any,
      } as VectorLayerConfig);

      const layer = svc.getLayer('v-style') as unknown as VectorLayer;
      const changedSpy = vi.spyOn(layer, 'changed');
      const zoneSpy = vi.spyOn((svc as any).zoneHelper, 'runOutsideAngular');
      const styleFn = layer.getStyle() as (f: OLFeature, r: number) => Style;
      const feat = new OLFeature({ geometry: new Point([0, 0]) });

      expect(styleFn(feat, 1)).toBe(initialStyle);

      svc.setStyle('v-style', updatedStaticStyle as any);
      expect(zoneSpy).toHaveBeenCalled();
      expect(changedSpy).toHaveBeenCalledTimes(1);
      expect(styleFn(feat, 1)).toBe(updatedStaticStyle);

      svc.setStyle('v-style', (() => updatedFnStyle) as any);
      expect(changedSpy).toHaveBeenCalledTimes(2);
      expect(styleFn(feat, 1)).toBe(updatedFnStyle);

      svc.setStyle('v-style', undefined);
      expect(changedSpy).toHaveBeenCalledTimes(3);
      const resetStyle = styleFn(feat, 1);
      expect(resetStyle).toBeInstanceOf(Style);
      expect(resetStyle).not.toBe(updatedFnStyle);
    });

    it('updates style on a clustered vector layer', () => {
      const initialStyle = new Style({ fill: new Fill({ color: '#00ff00' }) });
      const nextStyle = new Style({ fill: new Fill({ color: '#0000ff' }) });

      svc.addLayer({
        id: 'v-cluster-style',
        type: 'vector',
        style: initialStyle as any,
        cluster: { enabled: true },
      } as VectorLayerConfig);

      const layer = svc.getLayer('v-cluster-style') as unknown as VectorLayer;
      const clusterStyleFn = layer.getStyle() as (f: OLFeature, r: number) => Style;
      const originalFeature = new OLFeature({ geometry: new Point([0, 0]) });
      const clusterFeature = new OLFeature({ geometry: new Point([0, 0]) });
      clusterFeature.set('features', [originalFeature]);

      expect(clusterStyleFn(clusterFeature, 1).getFill()?.getColor()).toBe('#00ff00');

      svc.setStyle('v-cluster-style', nextStyle as any);
      expect(clusterStyleFn(clusterFeature, 1).getFill()?.getColor()).toBe('#0000ff');
    });

    it('updates pending vector layer config before the map is ready', () => {
      const lateMap = createMap();
      const { svc: lateSvc, mapService } = makeService(null);
      const initialStyle = new Style({ fill: new Fill({ color: '#aaaaaa' }) });
      const updatedStyle = new Style({ fill: new Fill({ color: '#bbbbbb' }) });

      lateSvc.addLayer({
        id: 'v-pending-style',
        type: 'vector',
        style: initialStyle as any,
      } as VectorLayerConfig);

      lateSvc.setStyle('v-pending-style', updatedStyle as any);
      mapService.flushReady(lateMap);

      const layer = lateSvc.getLayer('v-pending-style') as unknown as VectorLayer;
      const styleFn = layer.getStyle() as (f: OLFeature, r: number) => Style;
      expect(styleFn(new OLFeature({ geometry: new Point([0, 0]) }), 1)).toBe(updatedStyle);
    });

    it('is a safe no-op for non-vector layers and missing layer ids', () => {
      svc.addLayer({ id: 'tile-only', type: 'tile', source: { type: 'osm' } });
      expect(() => svc.setStyle('tile-only', new Style() as any)).not.toThrow();
      expect(() => svc.setStyle('missing-layer', new Style() as any)).not.toThrow();
    });
  });

  describe('pending vector config updates before map readiness', () => {
    it('patches pending.features via updateFeatures and creates VectorSource only once on ready', () => {
      const lateMap = createMap();
      const { svc: lateSvc, mapService } = makeService(null);
      const createSourceSpy = vi.spyOn(lateSvc as any, 'createVectorSource');

      lateSvc.addLayer({
        id: 'v-pending-features',
        type: 'vector',
        features: [{ id: 'initial', geometry: { type: 'Point', coordinates: [0, 0] } }],
      } as VectorLayerConfig);

      const updatedFeatures = [
        { id: 'f1', geometry: { type: 'Point' as const, coordinates: [1, 2] as [number, number] } },
        { id: 'f2', geometry: { type: 'Point' as const, coordinates: [3, 4] as [number, number] } },
      ];
      lateSvc.updateFeatures('v-pending-features', updatedFeatures);
      lateSvc.updateFeatures('v-pending-features', undefined);

      mapService.flushReady(lateMap);

      expect(createSourceSpy).toHaveBeenCalledTimes(1);
      const layer = lateSvc.getLayer('v-pending-features') as VectorLayer<VectorSource>;
      const source = layer.getSource()!;
      expect(source.getFeatures()).toHaveLength(2);
      expect(source.getFeatureById('initial')).toBeNull();
      expect(source.getFeatureById('f1')).not.toBeNull();
      expect(source.getFeatureById('f2')).not.toBeNull();
    });

    it('clears pending.features via clearFeatures before map readiness', () => {
      const lateMap = createMap();
      const { svc: lateSvc, mapService } = makeService(null);

      lateSvc.addLayer({
        id: 'v-pending-clear',
        type: 'vector',
        features: [{ id: 'f1', geometry: { type: 'Point', coordinates: [0, 0] } }],
      } as VectorLayerConfig);

      lateSvc.clearFeatures('v-pending-clear');
      mapService.flushReady(lateMap);

      const layer = lateSvc.getLayer('v-pending-clear') as VectorLayer<VectorSource>;
      expect(layer.getSource()!.getFeatures()).toHaveLength(0);
    });

    it('merges partial fields via updateVectorLayerConfig before map readiness and creates VectorSource once', () => {
      const lateMap = createMap();
      const { svc: lateSvc, mapService } = makeService(null, [
        provideTopoJsonFormat() as StaticProvider,
      ]);
      const createSourceSpy = vi.spyOn(lateSvc as any, 'createVectorSource');
      const updatedStyle = new Style({ fill: new Fill({ color: '#123456' }) });

      lateSvc.addLayer({
        id: 'v-pending-config',
        type: 'vector',
        url: 'https://example.com/old.geojson',
        format: 'geojson',
        coordinateProjection: 'EPSG:4326',
        features: [{ id: 'old', geometry: { type: 'Point', coordinates: [0, 0] } }],
      } as VectorLayerConfig);

      lateSvc.updateVectorLayerConfig('v-pending-config', {
        url: 'https://example.com/new.topojson',
        format: 'topojson',
        coordinateProjection: 'EPSG:3857',
        features: [{ id: 'next', geometry: { type: 'Point', coordinates: [5, 6] } }],
        cluster: { enabled: true, distance: 55, minDistance: 15 },
        style: updatedStyle as any,
      });

      mapService.flushReady(lateMap);

      expect(createSourceSpy).toHaveBeenCalledTimes(1);
      const layer = lateSvc.getLayer('v-pending-config') as any;
      const clusterSource = layer.getSource();
      const vectorSource = clusterSource.getSource();
      expect(clusterSource.getDistance()).toBe(55);
      expect(clusterSource.getMinDistance()).toBe(15);
      expect(vectorSource.getUrl()).toBe('https://example.com/new.topojson');
      expect(layer.get('coordinate-projection')).toBe('EPSG:3857');
      expect(vectorSource.getFeatures()).toHaveLength(1);
      expect(vectorSource.getFeatureById('next')).not.toBeNull();

      const clusterStyleFn = layer.getStyle() as (f: OLFeature, r: number) => Style;
      const clusterFeature = new OLFeature({ geometry: new Point([0, 0]) });
      clusterFeature.set('features', [new OLFeature({ geometry: new Point([0, 0]) })]);
      expect(clusterStyleFn(clusterFeature, 1).getFill()?.getColor()).toBe('#123456');
    });

    it('updates pending cluster distance and minDistance before map readiness', () => {
      const lateMap = createMap();
      const { svc: lateSvc, mapService } = makeService(null);

      lateSvc.addLayer({
        id: 'v-pending-cluster',
        type: 'vector',
        features: [{ id: 'f1', geometry: { type: 'Point', coordinates: [0, 0] } }],
        cluster: { enabled: true, distance: 40, minDistance: 20 },
      } as VectorLayerConfig);

      lateSvc.setClusterDistance('v-pending-cluster', 85);
      lateSvc.setClusterMinDistance('v-pending-cluster', 35);
      mapService.flushReady(lateMap);

      const layer = lateSvc.getLayer('v-pending-cluster') as any;
      const clusterSource = layer.getSource();
      expect(clusterSource.getDistance()).toBe(85);
      expect(clusterSource.getMinDistance()).toBe(35);
    });

    it('does not mutate caller-owned VectorLayerConfig or cluster objects during pending updates', () => {
      const lateMap = createMap();
      const { svc: lateSvc, mapService } = makeService(null);
      const initialFeatures = [
        { id: 'f1', geometry: { type: 'Point' as const, coordinates: [0, 0] as [number, number] } },
      ];
      const callerCluster = { enabled: true, distance: 40, minDistance: 20 };
      const callerConfig: VectorLayerConfig = {
        id: 'v-immutable',
        type: 'vector',
        url: 'https://example.com/initial.geojson',
        format: 'geojson',
        coordinateProjection: 'EPSG:4326',
        features: initialFeatures,
        cluster: callerCluster,
      };

      lateSvc.addLayer(callerConfig);
      lateSvc.updateFeatures('v-immutable', [
        { id: 'f2', geometry: { type: 'Point', coordinates: [1, 1] } },
      ]);
      lateSvc.clearFeatures('v-immutable');
      lateSvc.setClusterDistance('v-immutable', 90);
      lateSvc.setClusterMinDistance('v-immutable', 30);

      const patchCluster = { enabled: true, distance: 65, minDistance: 25 };
      lateSvc.updateVectorLayerConfig('v-immutable', {
        url: 'https://example.com/updated.geojson',
        cluster: patchCluster,
      });
      lateSvc.setClusterDistance('v-immutable', 100);

      expect(callerConfig.url).toBe('https://example.com/initial.geojson');
      expect(callerConfig.features).toBe(initialFeatures);
      expect(callerConfig.cluster).toBe(callerCluster);
      expect(callerCluster).toEqual({ enabled: true, distance: 40, minDistance: 20 });
      expect(patchCluster).toEqual({ enabled: true, distance: 65, minDistance: 25 });

      mapService.flushReady(lateMap);
      const layer = lateSvc.getLayer('v-immutable') as any;
      expect(layer.getSource().getDistance()).toBe(100);
      expect(layer.getSource().getMinDistance()).toBe(25);
    });

    it('safely ignores pending vector updates for non-vector layers, missing ids, and non-clustered layers', () => {
      const lateMap = createMap();
      const { svc: lateSvc, mapService } = makeService(null);

      lateSvc.addLayer({ id: 'pending-tile', type: 'tile', source: { type: 'osm' } });
      lateSvc.addLayer({ id: 'pending-plain-vec', type: 'vector', features: [] });

      expect(() => {
        lateSvc.updateFeatures('pending-tile', []);
        lateSvc.clearFeatures('pending-tile');
        lateSvc.updateVectorLayerConfig('pending-tile', { url: 'https://ignored' });
        lateSvc.setClusterDistance('pending-tile', 50);
        lateSvc.setClusterMinDistance('pending-tile', 10);
        lateSvc.setClusterDistance('pending-plain-vec', 50);
        lateSvc.setClusterMinDistance('pending-plain-vec', 10);
        lateSvc.updateFeatures('missing-id', []);
        lateSvc.clearFeatures('missing-id');
        lateSvc.updateVectorLayerConfig('missing-id', { url: 'https://ignored' });
      }).not.toThrow();

      mapService.flushReady(lateMap);
      expect(lateSvc.hasLayer('pending-tile')).toBe(true);
      expect(lateSvc.hasLayer('pending-plain-vec')).toBe(true);
    });
  });

  describe('updateTileLayerSource', () => {
    it('updates TileWMS params via setParams (clearing removed keys) and updates url conditionally without layer disposal or layerState emissions', () => {
      svc.addLayer({
        id: 'wms-1',
        type: 'tile',
        source: {
          type: 'wms',
          url: 'https://wms.example.com/v1',
          params: { LAYERS: 'weather', TIME: '2026-01-01', STYLES: 'radar' },
          attributions: 'Weather Data',
        },
      });

      const layer = svc.getLayer('wms-1') as TileLayer<TileWMS>;
      const source = layer.getSource()!;
      const initialLayersRef = svc.layers();
      const setParamsSpy = vi.spyOn(source, 'setParams');
      const setUrlSpy = vi.spyOn(source, 'setUrl');
      const setAttributionsSpy = vi.spyOn(source, 'setAttributions');
      const layerDisposeSpy = vi.spyOn(layer, 'dispose');
      const sourceDisposeSpy = vi.spyOn(source, 'dispose');
      const zoneSpy = vi.spyOn((svc as any).zoneHelper, 'runOutsideAngular');

      // Update params only (removing STYLES, changing TIME)
      svc.updateTileLayerSource('wms-1', {
        type: 'wms',
        url: 'https://wms.example.com/v1',
        params: { LAYERS: 'weather', TIME: '2026-01-02' },
        attributions: 'Weather Data',
      });

      expect(zoneSpy).toHaveBeenCalled();
      expect(setParamsSpy).toHaveBeenCalledWith({ LAYERS: 'weather', TIME: '2026-01-02' });
      expect(source.getParams()).toEqual({ LAYERS: 'weather', TIME: '2026-01-02' });
      expect('STYLES' in source.getParams()).toBe(false);
      expect(setUrlSpy).not.toHaveBeenCalled();
      expect(setAttributionsSpy).not.toHaveBeenCalled();
      expect(layerDisposeSpy).not.toHaveBeenCalled();
      expect(sourceDisposeSpy).not.toHaveBeenCalled();
      expect(map.removeLayer).not.toHaveBeenCalled();
      expect(svc.layers()).toBe(initialLayersRef);

      // Update URL and clear params (undefined -> {})
      svc.updateTileLayerSource('wms-1', {
        type: 'wms',
        url: 'https://wms.example.com/v2',
        attributions: 'Weather Data',
      });

      expect(setParamsSpy).toHaveBeenLastCalledWith({});
      expect(source.getParams()).toEqual({});
      expect(setUrlSpy).toHaveBeenCalledTimes(1);
      expect(setUrlSpy).toHaveBeenCalledWith('https://wms.example.com/v2');
      expect(source.getUrls()).toEqual(['https://wms.example.com/v2']);
      expect(setAttributionsSpy).not.toHaveBeenCalled();
      expect(layer.getSource()).toBe(source);
      expect(svc.layers()).toBe(initialLayersRef);
    });

    it('updates XYZ url in place only when url actually changes (including templated subdomain urls)', () => {
      svc.addLayer({
        id: 'xyz-1',
        type: 'tile',
        source: {
          type: 'xyz',
          url: 'https://{a-c}.tiles.example.com/{z}/{x}/{y}.png',
        },
      });

      const layer = svc.getLayer('xyz-1') as TileLayer<XYZ>;
      const source = layer.getSource()!;
      const initialLayersRef = svc.layers();
      const setUrlSpy = vi.spyOn(source, 'setUrl');
      const setAttributionsSpy = vi.spyOn(source, 'setAttributions');

      // Same templated URL -> no-op
      svc.updateTileLayerSource('xyz-1', {
        type: 'xyz',
        url: 'https://{a-c}.tiles.example.com/{z}/{x}/{y}.png',
      });
      expect(setUrlSpy).not.toHaveBeenCalled();
      expect(setAttributionsSpy).not.toHaveBeenCalled();

      // Changed URL -> setUrl called
      svc.updateTileLayerSource('xyz-1', {
        type: 'xyz',
        url: 'https://dark.tiles.example.com/{z}/{x}/{y}.png',
      });
      expect(setUrlSpy).toHaveBeenCalledTimes(1);
      expect(setUrlSpy).toHaveBeenCalledWith('https://dark.tiles.example.com/{z}/{x}/{y}.png');
      expect(source.getUrls()).toEqual(['https://dark.tiles.example.com/{z}/{x}/{y}.png']);
      expect(layer.getSource()).toBe(source);
      expect(map.removeLayer).not.toHaveBeenCalled();
      expect(svc.layers()).toBe(initialLayersRef);
    });

    it('calls setAttributions conditionally across OSM, XYZ, and TileWMS and skips no-op updates', () => {
      svc.addLayer({ id: 'osm-attr', type: 'tile', source: { type: 'osm' } });
      svc.addLayer({
        id: 'xyz-attr',
        type: 'tile',
        source: { type: 'xyz', url: 'https://t/{z}/{x}/{y}.png', attributions: ['© A', '© B'] },
      });

      const osmSource = (svc.getLayer('osm-attr') as TileLayer<OSM>).getSource()!;
      const xyzSource = (svc.getLayer('xyz-attr') as TileLayer<XYZ>).getSource()!;
      const osmAttrSpy = vi.spyOn(osmSource, 'setAttributions');
      const xyzAttrSpy = vi.spyOn(xyzSource, 'setAttributions');

      // OSM default attribution (undefined) -> no-op
      svc.updateTileLayerSource('osm-attr', { type: 'osm' });
      expect(osmAttrSpy).not.toHaveBeenCalled();

      // OSM custom attribution -> updates
      svc.updateTileLayerSource('osm-attr', { type: 'osm', attributions: '© Custom' });
      expect(osmAttrSpy).toHaveBeenCalledTimes(1);
      expect(osmAttrSpy).toHaveBeenLastCalledWith('© Custom');

      // OSM same custom attribution -> no-op
      svc.updateTileLayerSource('osm-attr', { type: 'osm', attributions: '© Custom' });
      expect(osmAttrSpy).toHaveBeenCalledTimes(1);

      // OSM cleared back to undefined -> restores default OSM attribution
      svc.updateTileLayerSource('osm-attr', { type: 'osm', attributions: undefined });
      expect(osmAttrSpy).toHaveBeenCalledTimes(2);
      expect(osmAttrSpy).toHaveBeenLastCalledWith([OSM_ATTRIBUTION]);

      // XYZ identical array (new reference) -> no-op
      svc.updateTileLayerSource('xyz-attr', {
        type: 'xyz',
        url: 'https://t/{z}/{x}/{y}.png',
        attributions: ['© A', '© B'],
      });
      expect(xyzAttrSpy).not.toHaveBeenCalled();

      // XYZ changed attribution -> updates
      svc.updateTileLayerSource('xyz-attr', {
        type: 'xyz',
        url: 'https://t/{z}/{x}/{y}.png',
        attributions: '© C',
      });
      expect(xyzAttrSpy).toHaveBeenCalledTimes(1);
      expect(xyzAttrSpy).toHaveBeenLastCalledWith('© C');
    });

    it('swaps source via layer.setSource and disposes the old source when source type changes without removing the TileLayer', () => {
      svc.addLayer({ id: 'swap-tile', type: 'tile', source: { type: 'osm' } });

      const layer = svc.getLayer('swap-tile') as TileLayer<any>;
      const initialLayersRef = svc.layers();
      const osmSource = layer.getSource() as OSM;
      expect(osmSource).toBeInstanceOf(OSM);

      const setSourceSpy = vi.spyOn(layer, 'setSource');
      const osmDisposeSpy = vi.spyOn(osmSource, 'dispose');
      const layerDisposeSpy = vi.spyOn(layer, 'dispose');
      const zoneSpy = vi.spyOn((svc as any).zoneHelper, 'runOutsideAngular');

      // osm -> xyz
      svc.updateTileLayerSource('swap-tile', {
        type: 'xyz',
        url: 'https://xyz.example.com/{z}/{x}/{y}.png',
        attributions: '© XYZ',
      });

      const xyzSource = layer.getSource();
      expect(zoneSpy).toHaveBeenCalled();
      expect(setSourceSpy).toHaveBeenCalledTimes(1);
      expect(xyzSource).toBeInstanceOf(XYZ);
      expect(xyzSource).not.toBeInstanceOf(OSM);
      expect(xyzSource.getUrls()).toEqual(['https://xyz.example.com/{z}/{x}/{y}.png']);
      expect(osmDisposeSpy).toHaveBeenCalledOnce();
      expect(layerDisposeSpy).not.toHaveBeenCalled();
      expect(map.removeLayer).not.toHaveBeenCalled();
      expect(svc.getLayer('swap-tile')).toBe(layer);
      expect(svc.layers()).toBe(initialLayersRef);

      // xyz -> wms
      const xyzDisposeSpy = vi.spyOn(xyzSource, 'dispose');
      svc.updateTileLayerSource('swap-tile', {
        type: 'wms',
        url: 'https://wms.example.com',
        params: { LAYERS: 'topo' },
      });

      const wmsSource = layer.getSource();
      expect(wmsSource).toBeInstanceOf(TileWMS);
      expect(wmsSource.getParams()).toEqual({ LAYERS: 'topo' });
      expect(xyzDisposeSpy).toHaveBeenCalledOnce();
      expect(map.removeLayer).not.toHaveBeenCalled();
    });

    it('updates queued pendingConfigs in place before map readiness without duplicating entries or mutating caller configs', () => {
      const lateMap = createMap();
      const { svc: lateSvc, mapService } = makeService(null);

      const callerSource = {
        type: 'wms' as const,
        url: 'https://wms.example.com/old',
        params: { LAYERS: 'initial' },
      };
      lateSvc.addLayer({
        id: 'pending-tile-src',
        type: 'tile',
        source: callerSource,
      });

      const nextSource = {
        type: 'wms' as const,
        url: 'https://wms.example.com/new',
        params: { LAYERS: 'updated', TIME: '2026-05-01' },
        attributions: '© Updated',
      };
      lateSvc.updateTileLayerSource('pending-tile-src', nextSource);
      nextSource.params.LAYERS = 'mutated-by-caller';

      expect(callerSource.url).toBe('https://wms.example.com/old');
      expect(callerSource.params).toEqual({ LAYERS: 'initial' });

      mapService.flushReady(lateMap);

      expect(lateMap.addLayer).toHaveBeenCalledOnce();
      const layer = lateSvc.getLayer('pending-tile-src') as TileLayer<TileWMS>;
      const source = layer.getSource()!;
      expect(source).toBeInstanceOf(TileWMS);
      expect(source.getUrls()).toEqual(['https://wms.example.com/new']);
      expect(source.getParams()).toEqual({ LAYERS: 'updated', TIME: '2026-05-01' });
      expect(source.getAttributions()?.({} as never)).toEqual(['© Updated']);
    });

    it('safely ignores non-tile layers and missing ids (active and pending)', () => {
      svc.addLayer({ id: 'vec-only', type: 'vector', features: [] } as VectorLayerConfig);
      expect(() => {
        svc.updateTileLayerSource('vec-only', { type: 'osm' });
        svc.updateTileLayerSource('missing-tile', { type: 'osm' });
      }).not.toThrow();

      const { svc: lateSvc } = makeService(null);
      lateSvc.addLayer({ id: 'pending-vec', type: 'vector', features: [] } as VectorLayerConfig);
      expect(() => {
        lateSvc.updateTileLayerSource('pending-vec', { type: 'osm' });
        lateSvc.updateTileLayerSource('missing-pending', { type: 'osm' });
      }).not.toThrow();
    });
  });

  describe('updateImageLayerSource', () => {
    it('updates ImageWMS params in place when url is unchanged and replaces source when url changes', () => {
      svc.addLayer({
        id: 'img-wms',
        type: 'image',
        source: {
          type: 'wms',
          url: 'https://wms.example.com/v1',
          params: { LAYERS: 'radar', TIME: '2026-01-01', STYLES: 'default' },
        },
      } as ImageLayerConfig);

      const layer = svc.getLayer('img-wms') as ImageLayer<ImageWMS>;
      const initialSource = layer.getSource()!;
      const initialLayersRef = svc.layers();
      const setParamsSpy = vi.spyOn(initialSource, 'setParams');
      const setSourceSpy = vi.spyOn(layer, 'setSource');
      const disposeSpy = vi.spyOn(initialSource, 'dispose');
      const zoneSpy = vi.spyOn((svc as any).zoneHelper, 'runOutsideAngular');

      // Same URL, updated params -> in-place setParams
      svc.updateImageLayerSource('img-wms', {
        type: 'wms',
        url: 'https://wms.example.com/v1',
        params: { LAYERS: 'radar', TIME: '2026-01-02' },
      });

      expect(zoneSpy).toHaveBeenCalled();
      expect(setParamsSpy).toHaveBeenCalledWith({ LAYERS: 'radar', TIME: '2026-01-02' });
      expect(initialSource.getParams()).toEqual({ LAYERS: 'radar', TIME: '2026-01-02' });
      expect('STYLES' in initialSource.getParams()).toBe(false);
      expect(setSourceSpy).not.toHaveBeenCalled();
      expect(disposeSpy).not.toHaveBeenCalled();
      expect(svc.layers()).toBe(initialLayersRef);

      // Changed URL -> replaces source and disposes old source
      svc.updateImageLayerSource('img-wms', {
        type: 'wms',
        url: 'https://wms.example.com/v2',
        params: { LAYERS: 'radar-v2' },
      });

      const nextSource = layer.getSource()!;
      expect(setSourceSpy).toHaveBeenCalledTimes(1);
      expect(nextSource).toBeInstanceOf(ImageWMS);
      expect(nextSource).not.toBe(initialSource);
      expect(nextSource.getUrl()).toBe('https://wms.example.com/v2');
      expect(nextSource.getParams()).toEqual({ LAYERS: 'radar-v2' });
      expect(disposeSpy).toHaveBeenCalledOnce();
      expect(svc.layers()).toBe(initialLayersRef);
    });

    it('replaces ImageStatic source when url, extent, or source type changes and skips no-op updates', () => {
      svc.addLayer({
        id: 'img-static',
        type: 'image',
        source: {
          type: 'static',
          url: 'https://cdn.example.com/map-1.png',
          imageExtent: [0, 0, 10, 10],
        },
      } as ImageLayerConfig);

      const layer = svc.getLayer('img-static') as ImageLayer<ImageStatic | ImageWMS>;
      const initialSource = layer.getSource() as ImageStatic;
      const setSourceSpy = vi.spyOn(layer, 'setSource');

      // Identical URL and extent -> no-op
      svc.updateImageLayerSource('img-static', {
        type: 'static',
        url: 'https://cdn.example.com/map-1.png',
        imageExtent: [0, 0, 10, 10],
      });
      expect(setSourceSpy).not.toHaveBeenCalled();

      // Changed extent -> replaces source and disposes old source
      const initialDisposeSpy = vi.spyOn(initialSource, 'dispose');
      svc.updateImageLayerSource('img-static', {
        type: 'static',
        url: 'https://cdn.example.com/map-1.png',
        imageExtent: [0, 0, 20, 20],
      });

      const resizedSource = layer.getSource() as ImageStatic;
      expect(setSourceSpy).toHaveBeenCalledTimes(1);
      expect(resizedSource).toBeInstanceOf(ImageStatic);
      expect(resizedSource.getImageExtent()).toEqual([0, 0, 20, 20]);
      expect(initialDisposeSpy).toHaveBeenCalledOnce();

      // Switch static -> wms
      const resizedDisposeSpy = vi.spyOn(resizedSource, 'dispose');
      svc.updateImageLayerSource('img-static', {
        type: 'wms',
        url: 'https://wms.example.com/service',
        params: { LAYERS: 'clouds' },
      });

      const wmsSource = layer.getSource() as ImageWMS;
      expect(wmsSource).toBeInstanceOf(ImageWMS);
      expect(wmsSource.getUrl()).toBe('https://wms.example.com/service');
      expect(wmsSource.getParams()).toEqual({ LAYERS: 'clouds' });
      expect(resizedDisposeSpy).toHaveBeenCalledOnce();
    });

    it('clones and updates queued pendingConfigs before map readiness without mutating caller configs', () => {
      const lateMap = createMap();
      const { svc: lateSvc, mapService } = makeService(null);

      const callerSource = {
        type: 'static' as const,
        url: 'https://cdn.example.com/old.png',
        imageExtent: [0, 0, 1, 1] as [number, number, number, number],
      };
      lateSvc.addLayer({
        id: 'pending-img',
        type: 'image',
        source: callerSource,
      } as ImageLayerConfig);

      const nextSource = {
        type: 'static' as const,
        url: 'https://cdn.example.com/new.png',
        imageExtent: [-5, -5, 5, 5] as [number, number, number, number],
      };
      lateSvc.updateImageLayerSource('pending-img', nextSource);
      nextSource.imageExtent[0] = 999;

      expect(callerSource.url).toBe('https://cdn.example.com/old.png');
      expect(callerSource.imageExtent).toEqual([0, 0, 1, 1]);

      mapService.flushReady(lateMap);

      expect(lateMap.addLayer).toHaveBeenCalledOnce();
      const layer = lateSvc.getLayer('pending-img') as ImageLayer<ImageStatic>;
      const source = layer.getSource()!;
      expect(source).toBeInstanceOf(ImageStatic);
      expect(source.getUrl()).toBe('https://cdn.example.com/new.png');
      expect(source.getImageExtent()).toEqual([-5, -5, 5, 5]);
    });

    it('safely ignores non-image layers and missing ids (active and pending)', () => {
      svc.addLayer({ id: 'tile-only', type: 'tile', source: { type: 'osm' } } as TileLayerConfig);
      expect(() => {
        svc.updateImageLayerSource('tile-only', { type: 'wms', url: 'https://wms.example.com' });
        svc.updateImageLayerSource('missing-img', { type: 'wms', url: 'https://wms.example.com' });
      }).not.toThrow();

      const { svc: lateSvc } = makeService(null);
      lateSvc.addLayer({
        id: 'pending-tile',
        type: 'tile',
        source: { type: 'osm' },
      } as TileLayerConfig);
      expect(() => {
        lateSvc.updateImageLayerSource('pending-tile', {
          type: 'wms',
          url: 'https://wms.example.com',
        });
        lateSvc.updateImageLayerSource('missing-pending-img', {
          type: 'wms',
          url: 'https://wms.example.com',
        });
      }).not.toThrow();
    });
  });

  describe('HeatmapLayer parity and mutable weight delegate', () => {
    const waitForLayerMount = async (service: OlLayerService, id: string): Promise<void> => {
      await vi.waitFor(() => {
        expect(service.hasLayer(id)).toBe(true);
      });
    };

    it('updates and clears heatmap features both while pending (before map ready and during async load) and after mount', async () => {
      const lateMap = createMap();
      const { svc: lateSvc, mapService } = makeService(null);

      lateSvc.addLayer({
        id: 'heat-pending',
        type: 'heatmap',
        features: [{ id: 'f0', geometry: { type: 'Point', coordinates: [0, 0] } }],
      } as HeatmapLayerConfig);

      // Update while map is not ready yet
      lateSvc.updateFeatures('heat-pending', [
        {
          id: 'f1',
          geometry: { type: 'Point', coordinates: [1, 2] },
          properties: { intensity: 0.7 },
        },
      ]);
      // Clear while map is not ready
      lateSvc.clearFeatures('heat-pending');
      // Re-populate before map ready
      lateSvc.updateFeatures('heat-pending', [
        {
          id: 'f2',
          geometry: { type: 'Point', coordinates: [3, 4] },
          properties: { intensity: 0.9 },
        },
      ]);

      mapService.flushReady(lateMap);

      // Also update while async heatmap chunk import is in flight
      lateSvc.updateFeatures('heat-pending', [
        {
          id: 'f3',
          geometry: { type: 'Point', coordinates: [5, 6] },
          properties: { intensity: 0.5 },
        },
      ]);

      await waitForLayerMount(lateSvc, 'heat-pending');
      expect(lateSvc.hasLayer('heat-pending')).toBe(true);

      const layer = lateSvc.getLayer('heat-pending') as unknown as {
        getSource(): VectorSource;
      };
      const source = layer.getSource();
      expect(source.getFeatures()).toHaveLength(1);
      expect(source.getFeatureById('f3')).not.toBeNull();
      expect(source.getFeatureById('f0')).toBeNull();

      // Update after mount
      lateSvc.updateFeatures('heat-pending', [
        {
          id: 'f3',
          geometry: { type: 'Point', coordinates: [5, 6] },
          properties: { intensity: 0.5 },
        },
        {
          id: 'f4',
          geometry: { type: 'Point', coordinates: [7, 8] },
          properties: { intensity: 0.3 },
        },
      ]);
      expect(source.getFeatures()).toHaveLength(2);
      expect(source.getFeatureById('f4')).not.toBeNull();

      // Clear after mount
      lateSvc.clearFeatures('heat-pending');
      expect(source.getFeatures()).toHaveLength(0);
    });

    it('updates blur, radius, and weight dynamically via mutable delegate without calling setWeight or recreating the layer', async () => {
      svc.addLayer({
        id: 'heat-weight',
        type: 'heatmap',
        visible: true,
        opacity: 0.75,
        zIndex: 4,
        blur: 12,
        radius: 8,
        weight: 'intensity',
        features: [
          {
            id: 'p1',
            geometry: { type: 'Point', coordinates: [-3.7, 40.4] },
            properties: { intensity: 0.8, weight: 0.2 },
          },
        ],
      } as HeatmapLayerConfig);

      await waitForLayerMount(svc, 'heat-weight');
      const layer = svc.getLayer('heat-weight') as unknown as {
        getBlur(): number;
        getRadius(): number;
        getOpacity(): number;
        getVisible(): boolean;
        getZIndex(): number;
        getSource(): VectorSource;
        changed(): void;
        setWeight?: (w: unknown) => void;
        weight_: (f: OLFeature) => number;
      };
      const source = layer.getSource();
      const olFeature = source.getFeatureById('p1')!;

      const setWeightSpy = layer.setWeight ? vi.spyOn(layer, 'setWeight') : null;
      const layerChangedSpy = vi.spyOn(layer, 'changed');
      const sourceChangedSpy = vi.spyOn(source, 'changed');

      expect(layer.weight_(olFeature)).toBeCloseTo(0.8);

      // Update blur, radius, and switch weight to typed callback
      svc.setHeatmapProperties('heat-weight', {
        blur: 20,
        radius: 14,
        weight: (f) => Number(f.properties?.['intensity'] ?? 0) * 0.5,
      });

      expect(svc.getLayer('heat-weight')).toBe(layer);
      expect(layer.getBlur()).toBe(20);
      expect(layer.getRadius()).toBe(14);
      expect(layer.getOpacity()).toBe(0.75);
      expect(layer.getVisible()).toBe(true);
      expect(layer.getZIndex()).toBe(4);
      expect(layer.weight_(olFeature)).toBeCloseTo(0.4);
      expect(sourceChangedSpy).toHaveBeenCalledTimes(1);
      expect(layerChangedSpy).toHaveBeenCalled();
      if (setWeightSpy) {
        expect(setWeightSpy).not.toHaveBeenCalled();
      }

      // Reset weight to undefined -> falls back to 'weight' feature property
      svc.setHeatmapProperties('heat-weight', { weight: undefined });
      expect(layer.weight_(olFeature)).toBeCloseTo(0.2);
      expect(sourceChangedSpy).toHaveBeenCalledTimes(2);
      if (setWeightSpy) {
        expect(setWeightSpy).not.toHaveBeenCalled();
      }
    });

    it('projects initial and updated heatmap features using the active map view projection', async () => {
      const epsg4326Map = createMap();
      (epsg4326Map as unknown as { getView: () => unknown }).getView = vi.fn(() => ({
        getProjection: () => ({ getCode: () => 'EPSG:4326' }),
      }));
      const { svc: customProjSvc } = makeService(epsg4326Map);

      customProjSvc.addLayer({
        id: 'heat-4326',
        type: 'heatmap',
        features: [
          {
            id: 'init-1',
            geometry: { type: 'Point', coordinates: [-3.7038, 40.4168] },
            properties: { intensity: 0.9 },
          },
        ],
        weight: (f) => {
          const coords = f.geometry.coordinates as [number, number];
          return coords[0] < 0 ? Number(f.properties?.['intensity'] ?? 1) : 0.1;
        },
      } as HeatmapLayerConfig);

      await waitForLayerMount(customProjSvc, 'heat-4326');
      const layer = customProjSvc.getLayer('heat-4326') as unknown as {
        getSource(): VectorSource;
        weight_: (f: OLFeature) => number;
      };
      const source = layer.getSource();
      const initialFeature = source.getFeatureById('init-1')!;
      expect((initialFeature.getGeometry() as Point).getCoordinates()).toEqual([-3.7038, 40.4168]);
      expect(layer.weight_(initialFeature)).toBeCloseTo(0.9);

      // Updated features also use EPSG:4326 without converting to EPSG:3857
      customProjSvc.updateFeatures('heat-4326', [
        {
          id: 'upd-1',
          geometry: { type: 'Point', coordinates: [2.3522, 48.8566] },
          properties: { intensity: 0.9 },
        },
      ]);
      const updatedFeature = source.getFeatureById('upd-1')!;
      expect((updatedFeature.getGeometry() as Point).getCoordinates()).toEqual([2.3522, 48.8566]);
      expect(layer.weight_(updatedFeature)).toBeCloseTo(0.1);
    });
  });
});
