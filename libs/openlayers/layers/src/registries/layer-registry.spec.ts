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
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlLayerService } from '../services/layer.service';
import {
  DEFAULT_FORMAT_FACTORIES,
  OL_FORMAT_FACTORIES,
  OL_LAYER_FACTORIES,
  provideFormatFactories,
  provideLayerFactories,
  type LayerFactory,
} from './layer-registry';

describe('Layer & Format Factory Registries', () => {
  it('provides default format factories for geojson, topojson, and kml', () => {
    const opts = { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' };
    expect(DEFAULT_FORMAT_FACTORIES['geojson'](opts)).toBeInstanceOf(GeoJSON);
    expect(DEFAULT_FORMAT_FACTORIES['topojson'](opts)).toBeInstanceOf(TopoJSON);
    expect(DEFAULT_FORMAT_FACTORIES['kml'](opts)).toBeInstanceOf(KML);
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
    expect(layers['heatmap']).toBeDefined();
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

  it('creates default vector, tile, image, and heatmap layers through DEFAULT_LAYER_FACTORIES', () => {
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
    expect(service.getLayer('h1')).toBeInstanceOf(HeatmapLayer);
  });
});
