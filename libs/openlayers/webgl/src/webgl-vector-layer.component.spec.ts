import '@angular/compiler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import type OLMap from 'ol/Map';
import GeoJSON from 'ol/format/GeoJSON';
import KML from 'ol/format/KML';
import TopoJSON from 'ol/format/TopoJSON';
import type Point from 'ol/geom/Point';
import VectorSource from 'ol/source/Vector';
import WebGLVectorLayer from 'ol/layer/WebGLVector';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlWebGLVectorLayerComponent } from './webgl-vector-layer.component';

const passthroughZone = {
  runOutsideAngular: <T>(f: () => T) => f(),
  runInsideAngular: <T>(f: () => T) => f(),
};

describe('OlWebGLVectorLayerComponent (@angular-helpers/openlayers/webgl)', () => {
  let viewFitSpy: ReturnType<typeof vi.fn>;
  let projectionCode: string;
  let mapMock: {
    addLayer: ReturnType<typeof vi.fn>;
    removeLayer: ReturnType<typeof vi.fn>;
    getView: () => {
      getProjection: () => { getCode: () => string };
      getCenter: () => [number, number];
      getZoom: () => number;
      getRotation: () => number;
      getResolution: () => number;
      fit: ReturnType<typeof vi.fn>;
    };
  };
  let mapServiceMock: {
    getMap: () => typeof mapMock;
    onReady: (cb: (m: typeof mapMock) => void) => void;
  };

  beforeEach(() => {
    projectionCode = 'EPSG:3857';
    viewFitSpy = vi.fn();
    mapMock = {
      addLayer: vi.fn(),
      removeLayer: vi.fn(),
      getView: () => ({
        getProjection: () => ({
          getCode: () => projectionCode,
        }),
        getCenter: () => [0, 0],
        getZoom: () => 2,
        getRotation: () => 0,
        getResolution: () => 1,
        fit: viewFitSpy,
      }),
    };
    mapServiceMock = {
      getMap: () => mapMock,
      onReady: (cb) => cb(mapMock),
    };

    TestBed.configureTestingModule({
      imports: [OlWebGLVectorLayerComponent],
      providers: [
        { provide: OlMapService, useValue: mapServiceMock },
        { provide: OlZoneHelper, useValue: passthroughZone },
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('creates a WebGLVectorLayer, syncs features, updates variables/props, and disposes on destroy', () => {
    const fixture = TestBed.createComponent(OlWebGLVectorLayerComponent);
    fixture.componentRef.setInput('id', 'webgl-entry-layer');
    fixture.componentRef.setInput('flatStyle', {
      'circle-radius': ['var', 'radius'],
      'circle-fill-color': 'red',
    });
    fixture.componentRef.setInput('variables', { radius: 6 });
    fixture.componentRef.setInput('features', [
      { id: 'p1', geometry: { type: 'Point', coordinates: [-3.7, 40.4] }, properties: { n: 1 } },
    ]);
    fixture.componentRef.setInput('visible', true);
    fixture.componentRef.setInput('opacity', 0.8);
    fixture.componentRef.setInput('zIndex', 4);
    fixture.detectChanges();
    TestBed.tick();

    expect(mapMock.addLayer).toHaveBeenCalledOnce();
    const layer = mapMock.addLayer.mock.calls[0][0] as WebGLVectorLayer;
    expect(layer).toBeInstanceOf(WebGLVectorLayer);
    expect(layer.getSource()).toBeInstanceOf(VectorSource);

    const updateVarsSpy = vi.spyOn(WebGLVectorLayer.prototype, 'updateStyleVariables');
    fixture.componentInstance.updateVariables({ radius: 10 });
    expect(updateVarsSpy).toHaveBeenCalledWith({ radius: 10 });

    const setStyleSpy = vi.spyOn(layer, 'setStyle');
    const updatedStyle = { 'circle-radius': 12, 'circle-fill-color': 'blue' };
    fixture.componentRef.setInput('flatStyle', updatedStyle);
    fixture.componentRef.setInput('visible', false);
    fixture.componentRef.setInput('opacity', 0.5);
    fixture.componentRef.setInput('zIndex', 9);
    fixture.detectChanges();
    TestBed.tick();

    expect(setStyleSpy).toHaveBeenCalledWith(updatedStyle);
    expect(layer.getVisible()).toBe(false);
    expect(layer.getOpacity()).toBe(0.5);
    expect(layer.getZIndex()).toBe(9);

    const sourceClearSpy = vi.spyOn(VectorSource.prototype, 'clear');
    const sourceDisposeSpy = vi.spyOn(VectorSource.prototype, 'dispose');
    const layerDisposeSpy = vi.spyOn(WebGLVectorLayer.prototype, 'dispose');

    fixture.destroy();

    expect(mapMock.removeLayer).toHaveBeenCalledOnce();
    expect(sourceClearSpy).toHaveBeenCalledWith(true);
    expect(sourceDisposeSpy).toHaveBeenCalledOnce();
    expect(layerDisposeSpy).toHaveBeenCalledOnce();
  });

  it('resolves string URL source input into resolvedSourceConfig', () => {
    const fixture = TestBed.createComponent(OlWebGLVectorLayerComponent);
    fixture.componentRef.setInput('id', 'webgl-url-layer');
    fixture.componentRef.setInput('source', 'https://example.com/points.geojson');
    fixture.detectChanges();

    expect(fixture.componentInstance.resolvedSourceConfig().url).toBe(
      'https://example.com/points.geojson',
    );

    fixture.destroy();
  });

  it('mounts when rendered before OlMapService.setMap() runs and skips attachment if destroyed before map is ready', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [OlWebGLVectorLayerComponent],
      providers: [OlMapService, { provide: OlZoneHelper, useValue: passthroughZone }],
    });

    const realMapService = TestBed.inject(OlMapService);

    // 1. Destroyed before map is ready -> never attaches
    const earlyFixture = TestBed.createComponent(OlWebGLVectorLayerComponent);
    earlyFixture.componentRef.setInput('id', 'destroyed-before-ready');
    earlyFixture.detectChanges();
    TestBed.tick();
    earlyFixture.destroy();

    // 2. Mounted before map is ready -> attaches once setMap() runs
    const deferredFixture = TestBed.createComponent(OlWebGLVectorLayerComponent);
    deferredFixture.componentRef.setInput('id', 'deferred-webgl-vector');
    deferredFixture.componentRef.setInput('source', [
      { id: 'f1', geometry: { type: 'Point', coordinates: [-3.7, 40.4] } },
    ]);
    deferredFixture.detectChanges();
    TestBed.tick();

    expect(mapMock.addLayer).not.toHaveBeenCalled();

    realMapService.setMap(mapMock as unknown as OLMap);

    expect(mapMock.addLayer).toHaveBeenCalledOnce();
    const layer = mapMock.addLayer.mock.calls[0][0] as WebGLVectorLayer;
    expect(layer.get('id')).toBe('deferred-webgl-vector');
    expect(layer.getSource()?.getFeatures()).toHaveLength(1);

    deferredFixture.destroy();
    expect(mapMock.removeLayer).toHaveBeenCalledWith(layer);
  });

  it('projects features into the active map view projection instead of hardcoded EPSG:3857', () => {
    projectionCode = 'EPSG:4326';

    const fixture = TestBed.createComponent(OlWebGLVectorLayerComponent);
    fixture.componentRef.setInput('id', 'custom-proj-layer');
    fixture.componentRef.setInput('coordinateProjection', 'EPSG:4326');
    fixture.componentRef.setInput('features', [
      { id: 'madrid', geometry: { type: 'Point', coordinates: [-3.7, 40.4] } },
    ]);
    fixture.detectChanges();
    TestBed.tick();

    const layer = mapMock.addLayer.mock.calls[0][0] as WebGLVectorLayer;
    const olFeature = layer.getSource()?.getFeatureById('madrid');
    expect(olFeature).toBeTruthy();
    const coords = (olFeature!.getGeometry() as Point).getCoordinates();

    // If hardcoded to EPSG:3857, coords would be ~[-411882, 4924235]
    expect(coords[0]).toBeCloseTo(-3.7, 5);
    expect(coords[1]).toBeCloseTo(40.4, 5);

    fixture.destroy();
  });

  it('honors url, format, coordinateProjection, source config, and autoFit reactively', () => {
    projectionCode = 'EPSG:4326';

    const fixture = TestBed.createComponent(OlWebGLVectorLayerComponent);
    fixture.componentRef.setInput('id', 'url-format-layer');
    fixture.componentRef.setInput('url', 'https://example.com/data.geojson');
    fixture.componentRef.setInput('format', 'geojson');
    fixture.componentRef.setInput('autoFit', { padding: [10, 10, 10, 10], duration: 200 });
    fixture.detectChanges();
    TestBed.tick();

    const layer = mapMock.addLayer.mock.calls[0][0] as WebGLVectorLayer;
    const initialSource = layer.getSource() as VectorSource;
    expect(initialSource.getUrl()).toBe('https://example.com/data.geojson');
    expect(initialSource.getFormat()).toBeInstanceOf(GeoJSON);

    // Simulate remote features loaded -> triggers autoFit via featuresloadend
    initialSource.addFeatures(
      new GeoJSON().readFeatures({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', geometry: { type: 'Point', coordinates: [1, 2] }, properties: {} },
          { type: 'Feature', geometry: { type: 'Point', coordinates: [5, 6] }, properties: {} },
        ],
      }),
    );
    initialSource.dispatchEvent('featuresloadend');
    expect(viewFitSpy).toHaveBeenCalledWith([1, 2, 5, 6], {
      padding: [10, 10, 10, 10],
      duration: 200,
    });

    // Switching format to topojson rebuilds VectorSource and disposes old source
    const oldDisposeSpy = vi.spyOn(initialSource, 'dispose');
    fixture.componentRef.setInput('format', 'topojson');
    fixture.detectChanges();
    TestBed.tick();

    const topoSource = layer.getSource() as VectorSource;
    expect(topoSource).not.toBe(initialSource);
    expect(topoSource.getFormat()).toBeInstanceOf(TopoJSON);
    expect(oldDisposeSpy).toHaveBeenCalledOnce();

    // Switching format to kml via source object config
    const topoDisposeSpy = vi.spyOn(topoSource, 'dispose');
    fixture.componentRef.setInput('source', {
      url: 'https://example.com/routes.kml',
      format: 'kml',
      autoFit: false,
    });
    fixture.detectChanges();
    TestBed.tick();

    const kmlSource = layer.getSource() as VectorSource;
    expect(kmlSource.getUrl()).toBe('https://example.com/routes.kml');
    expect(kmlSource.getFormat()).toBeInstanceOf(KML);
    expect(topoDisposeSpy).toHaveBeenCalledOnce();

    // Switching to inline Feature[] source with autoFit fits immediately
    viewFitSpy.mockClear();
    fixture.componentRef.setInput('source', {
      url: undefined,
      features: [
        { id: 'a', geometry: { type: 'Point', coordinates: [10, 20] } },
        { id: 'b', geometry: { type: 'Point', coordinates: [30, 40] } },
      ],
      autoFit: true,
    });
    fixture.detectChanges();
    TestBed.tick();

    const inlineSource = layer.getSource() as VectorSource;
    expect(inlineSource.getFeatures()).toHaveLength(2);
    expect(viewFitSpy).toHaveBeenCalledWith([10, 20, 30, 40], {
      padding: undefined,
      duration: undefined,
    });

    fixture.destroy();
  });
});
