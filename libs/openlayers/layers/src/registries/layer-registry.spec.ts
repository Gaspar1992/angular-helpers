import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import GeoJSON from 'ol/format/GeoJSON';
import TopoJSON from 'ol/format/TopoJSON';
import KML from 'ol/format/KML';
import FeatureFormat from 'ol/format/Feature';
import VectorLayer from 'ol/layer/Vector';
import TileLayer from 'ol/layer/Tile';
import ImageLayer from 'ol/layer/Image';
import HeatmapLayer from 'ol/layer/Heatmap';
import { OlMapService, OlZoneHelper, provideOpenLayers } from '@angular-helpers/openlayers/core';
import { OlLayerService } from '../services/layer.service';
import { withLayers } from '../config/providers';
import {
  DEFAULT_FORMAT_FACTORIES,
  OL_FORMAT_FACTORIES,
  OL_LAYER_FACTORIES,
  provideFormatFactories,
  provideLayerFactories,
  type LayerFactory,
} from './layer-registry';
import {
  provideKmlFormat,
  provideTopoJsonFormat,
  withKmlFormat,
  withTopoJsonFormat,
} from './optional-formats';

describe('Layer & Format Factory Registries', () => {
  it('registers only geojson in DEFAULT_FORMAT_FACTORIES and default OL_FORMAT_FACTORIES', () => {
    const opts = { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' };
    expect(Object.keys(DEFAULT_FORMAT_FACTORIES)).toEqual(['geojson']);
    expect(DEFAULT_FORMAT_FACTORIES['geojson'](opts)).toBeInstanceOf(GeoJSON);
    expect(DEFAULT_FORMAT_FACTORIES['topojson']).toBeUndefined();
    expect(DEFAULT_FORMAT_FACTORIES['kml']).toBeUndefined();

    TestBed.configureTestingModule({
      providers: [provideOpenLayers(withLayers())],
    });
    const formats = TestBed.inject(OL_FORMAT_FACTORIES);
    expect(Object.keys(formats)).toEqual(['geojson']);
    expect(formats['geojson'](opts)).toBeInstanceOf(GeoJSON);
    expect(formats['topojson']).toBeUndefined();
    expect(formats['kml']).toBeUndefined();
  });

  it('registers KML and TopoJSON formats via opt-in withKmlFormat() and withTopoJsonFormat()', () => {
    const opts = { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' };

    TestBed.configureTestingModule({
      providers: [provideOpenLayers(withLayers(), withKmlFormat(), withTopoJsonFormat())],
    });

    const formats = TestBed.inject(OL_FORMAT_FACTORIES);
    expect(formats['geojson'](opts)).toBeInstanceOf(GeoJSON);
    expect(formats['kml'](opts)).toBeInstanceOf(KML);
    expect(formats['topojson'](opts)).toBeInstanceOf(TopoJSON);
  });

  it('registers KML and TopoJSON formats via standalone provideKmlFormat() and provideTopoJsonFormat()', () => {
    const opts = { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' };
    const mockMap = {
      addLayer: vi.fn(),
      removeLayer: vi.fn(),
      getView: vi.fn().mockReturnValue({
        getProjection: () => ({ getCode: () => 'EPSG:3857' }),
      }),
    };

    TestBed.configureTestingModule({
      providers: [
        OlLayerService,
        OlZoneHelper,
        { provide: OlMapService, useValue: { getMap: () => mockMap, onReady: vi.fn() } },
        provideKmlFormat(),
        provideTopoJsonFormat(),
      ],
    });

    const formats = TestBed.inject(OL_FORMAT_FACTORIES);
    expect(formats['kml'](opts)).toBeInstanceOf(KML);
    expect(formats['topojson'](opts)).toBeInstanceOf(TopoJSON);

    const service = TestBed.inject(OlLayerService);
    service.addLayer({
      id: 'kml-layer',
      type: 'vector',
      url: 'https://example.com/a.kml',
      format: 'kml',
    });
    service.addLayer({
      id: 'topo-layer',
      type: 'vector',
      url: 'https://example.com/a.topojson',
      format: 'topojson',
    });

    const kmlSource = (service.getLayer('kml-layer') as VectorLayer).getSource();
    const topoSource = (service.getLayer('topo-layer') as VectorLayer).getSource();
    expect(kmlSource?.getFormat()).toBeInstanceOf(KML);
    expect(topoSource?.getFormat()).toBeInstanceOf(TopoJSON);
  });

  it('merges custom layer and format factories via provideLayerFactories / provideFormatFactories', () => {
    const customFormat = new FeatureFormat();
    const customFormatFactory = vi.fn().mockReturnValue(customFormat);
    const customLayer = new VectorLayer();
    const customLayerFactory: LayerFactory = vi.fn().mockReturnValue(customLayer);

    TestBed.configureTestingModule({
      providers: [
        provideFormatFactories({ custom: customFormatFactory }),
        provideLayerFactories({ customLayer: customLayerFactory }),
      ],
    });

    const formats = TestBed.inject(OL_FORMAT_FACTORIES);
    const layers = TestBed.inject(OL_LAYER_FACTORIES);

    expect(formats['geojson']).toBeDefined();
    expect(formats['custom']).toBe(customFormatFactory);
    expect(layers['vector']).toBeDefined();
    expect(layers['tile']).toBeDefined();
    expect(layers['image']).toBeDefined();
    expect(layers['customLayer']).toBe(customLayerFactory);
  });

  it('allows OlLayerService to resolve custom layer factories via DI', () => {
    const mockMap = {
      addLayer: vi.fn(),
      removeLayer: vi.fn(),
      getView: vi.fn().mockReturnValue({
        getProjection: () => ({ getCode: () => 'EPSG:3857' }),
      }),
    };
    const mockMapService = {
      getMap: vi.fn().mockReturnValue(mockMap),
      onReady: vi.fn(),
    };
    const customLayer = new TileLayer();
    const customFactory: LayerFactory = vi.fn().mockReturnValue(customLayer);

    TestBed.configureTestingModule({
      providers: [
        OlLayerService,
        OlZoneHelper,
        { provide: OlMapService, useValue: mockMapService },
        provideLayerFactories({ customType: customFactory }),
      ],
    });

    const service = TestBed.inject(OlLayerService);
    service.addLayer({ id: 'custom-1', type: 'customType' } as unknown as Parameters<
      OlLayerService['addLayer']
    >[0]);

    expect(customFactory).toHaveBeenCalledTimes(1);
    expect(mockMap.addLayer).toHaveBeenCalledWith(customLayer);
    expect(service.getLayer('custom-1')).toBe(customLayer);
  });

  it('creates default vector, tile, image, and lazy heatmap layers', async () => {
    const mockMap = {
      addLayer: vi.fn(),
      removeLayer: vi.fn(),
      getView: vi.fn().mockReturnValue({
        getProjection: () => ({ getCode: () => 'EPSG:3857' }),
      }),
    };
    const mockMapService = {
      getMap: vi.fn().mockReturnValue(mockMap),
      onReady: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        OlLayerService,
        OlZoneHelper,
        { provide: OlMapService, useValue: mockMapService },
      ],
    });

    const service = TestBed.inject(OlLayerService);
    service.addLayer({ id: 'v1', type: 'vector', features: [] });
    service.addLayer({ id: 't1', type: 'tile', source: { type: 'osm' } });
    service.addLayer({
      id: 'i1',
      type: 'image',
      source: { type: 'static', url: 'https://example.com/map.png', imageExtent: [0, 0, 10, 10] },
    });
    service.addLayer({ id: 'h1', type: 'heatmap', features: [] });

    expect(service.getLayer('v1')).toBeInstanceOf(VectorLayer);
    expect(service.getLayer('t1')).toBeInstanceOf(TileLayer);
    expect(service.getLayer('i1')).toBeInstanceOf(ImageLayer);
    await vi.waitFor(() => {
      expect(service.getLayer('h1')).toBeInstanceOf(HeatmapLayer);
    });
  });
});
