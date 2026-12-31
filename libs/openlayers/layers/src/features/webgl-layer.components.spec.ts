import '@angular/compiler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApplicationRef,
  Component,
  EnvironmentInjector,
  createComponent,
  createEnvironmentInjector,
} from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';

vi.mock('../../../core/src/utils/feature-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../core/src/utils/feature-utils')>();
  return {
    ...actual,
    featureToOlFeature: vi.fn(actual.featureToOlFeature),
  };
});

import { featureToOlFeature, OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { DEFAULT_WEBGL_FLAT_STYLE, OlWebGLVectorLayerComponent } from '../index';
import {
  DEFAULT_WEBGL_FLAT_STYLE as WebGLDefaultFlatStyle,
  OlWebGLVectorLayerComponent as WebGLVectorLayerFromWebglEntry,
} from '@angular-helpers/openlayers/webgl';
import { OlWebGLTileLayerComponent } from './webgl-tile-layer.component';
import OSM, { ATTRIBUTION as OSM_ATTRIBUTION } from 'ol/source/OSM';
import XYZ from 'ol/source/XYZ';
import VectorTileSource from 'ol/source/VectorTile';
import WebGLTileLayer from 'ol/layer/WebGLTile';
import WebGLVectorTileLayer from 'ol/layer/WebGLVectorTile';
import VectorSource from 'ol/source/Vector';
import WebGLVectorLayer from 'ol/layer/WebGLVector';

@Component({ selector: 'ol-webgl-test-root', template: '' })
class RootComponent {}

let rootInjector: EnvironmentInjector | null = null;
const ensureRootInjector = async (): Promise<EnvironmentInjector> => {
  if (rootInjector) return rootInjector;
  const host = document.createElement('ol-webgl-test-root');
  document.body.appendChild(host);
  const appRef = await bootstrapApplication(RootComponent);
  rootInjector = appRef.injector as EnvironmentInjector;
  return rootInjector;
};

const passthroughZone = {
  runOutsideAngular: <T>(f: () => T) => f(),
  runInsideAngular: <T>(f: () => T) => f(),
};

describe('WebGL Layer Components', () => {
  let mapMock: any;
  let mapServiceMock: any;

  beforeEach(() => {
    mapMock = {
      addLayer: vi.fn(),
      removeLayer: vi.fn(),
      getView: () => ({
        getProjection: () => ({
          getCode: () => 'EPSG:3857',
        }),
        getCenter: () => [0, 0],
        getZoom: () => 2,
        getRotation: () => 0,
        getResolution: () => 1,
      }),
    };
    mapServiceMock = {
      getMap: () => mapMock,
      onReady: (cb: any) => cb(mapMock),
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('OlWebGLTileLayerComponent', () => {
    it('disposes of the layer and source on destroy', async () => {
      const parent = await ensureRootInjector();
      const env = createEnvironmentInjector(
        [
          { provide: OlMapService, useValue: mapServiceMock },
          { provide: OlZoneHelper, useValue: passthroughZone },
        ],
        parent,
      );

      const appRef = parent.get(ApplicationRef);
      const host = document.createElement('div');
      document.body.appendChild(host);

      const componentRef = createComponent(OlWebGLTileLayerComponent, {
        environmentInjector: env,
        hostElement: host,
      });

      componentRef.setInput('id', 'tile-layer');
      componentRef.setInput('source', 'xyz');
      componentRef.setInput('url', 'https://example.com/{z}/{x}/{y}.png');

      appRef.attachView(componentRef.hostView);
      componentRef.changeDetectorRef.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 0));

      const sourceSpy = vi.spyOn(XYZ.prototype, 'dispose');
      const layerSpy = vi.spyOn(WebGLTileLayer.prototype, 'dispose');

      componentRef.destroy();

      expect(mapMock.removeLayer).toHaveBeenCalled();
      expect(sourceSpy).toHaveBeenCalledOnce();
      expect(layerSpy).toHaveBeenCalledOnce();
    });
  });

  describe('OlWebGLVectorLayerComponent', () => {
    it('re-exports the exact same OlWebGLVectorLayerComponent and DEFAULT_WEBGL_FLAT_STYLE from layers and webgl', () => {
      expect(OlWebGLVectorLayerComponent).toBe(WebGLVectorLayerFromWebglEntry);
      expect(DEFAULT_WEBGL_FLAT_STYLE).toBe(WebGLDefaultFlatStyle);
    });

    it('tracks flatStyle, opacity, visible, and zIndex eagerly before layer init for both entry points', async () => {
      const parent = await ensureRootInjector();
      const env = createEnvironmentInjector(
        [
          { provide: OlMapService, useValue: mapServiceMock },
          { provide: OlZoneHelper, useValue: passthroughZone },
        ],
        parent,
      );

      const appRef = parent.get(ApplicationRef);

      for (const ComponentType of [OlWebGLVectorLayerComponent, WebGLVectorLayerFromWebglEntry]) {
        const host = document.createElement('div');
        document.body.appendChild(host);

        const componentRef = createComponent(ComponentType, {
          environmentInjector: env,
          hostElement: host,
        });

        componentRef.setInput('id', 'eager-tracking-layer');
        componentRef.setInput('flatStyle', { 'circle-radius': 4, 'circle-fill-color': 'green' });
        componentRef.setInput('opacity', 0.9);
        componentRef.setInput('visible', true);
        componentRef.setInput('zIndex', 2);

        // Do NOT pre-seed this.layer — effects run initially while this.layer is still null
        appRef.attachView(componentRef.hostView);
        componentRef.changeDetectorRef.detectChanges();
        await new Promise((resolve) => setTimeout(resolve, 0));

        const spyLayer = {
          setStyle: vi.fn(),
          setOpacity: vi.fn(),
          setVisible: vi.fn(),
          setZIndex: vi.fn(),
          updateStyleVariables: vi.fn(),
          dispose: vi.fn(),
        };
        (componentRef.instance as any).layer = spyLayer;

        const nextStyle = { 'circle-radius': 12, 'circle-fill-color': 'orange' };
        componentRef.setInput('flatStyle', nextStyle);
        componentRef.setInput('opacity', 0.4);
        componentRef.setInput('visible', false);
        componentRef.setInput('zIndex', 15);
        componentRef.changeDetectorRef.detectChanges();
        appRef.tick();
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(spyLayer.setStyle).toHaveBeenCalledWith(nextStyle);
        expect(spyLayer.setOpacity).toHaveBeenCalledWith(0.4);
        expect(spyLayer.setVisible).toHaveBeenCalledWith(false);
        expect(spyLayer.setZIndex).toHaveBeenCalledWith(15);

        componentRef.destroy();
      }
    });

    it('disposes of the layer and source on destroy', async () => {
      const parent = await ensureRootInjector();
      const env = createEnvironmentInjector(
        [
          { provide: OlMapService, useValue: mapServiceMock },
          { provide: OlZoneHelper, useValue: passthroughZone },
        ],
        parent,
      );

      const appRef = parent.get(ApplicationRef);
      const host = document.createElement('div');
      document.body.appendChild(host);

      const componentRef = createComponent(OlWebGLVectorLayerComponent, {
        environmentInjector: env,
        hostElement: host,
      });

      componentRef.setInput('id', 'vector-layer');
      componentRef.setInput('flatStyle', {
        'circle-radius': 5,
        'circle-fill-color': 'red',
      });

      appRef.attachView(componentRef.hostView);
      componentRef.changeDetectorRef.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 0));

      const sourceClearSpy = vi.spyOn(VectorSource.prototype, 'clear');
      const sourceDisposeSpy = vi.spyOn(VectorSource.prototype, 'dispose');
      const layerSpy = vi.spyOn(WebGLVectorLayer.prototype, 'dispose');

      componentRef.destroy();

      expect(mapMock.removeLayer).toHaveBeenCalled();
      expect(sourceClearSpy).toHaveBeenCalledWith(true);
      expect(sourceDisposeSpy).toHaveBeenCalledOnce();
      expect(layerSpy).toHaveBeenCalledOnce();
    });

    it('resolves string URL source input into resolvedSourceConfig', async () => {
      const parent = await ensureRootInjector();
      const env = createEnvironmentInjector(
        [
          { provide: OlMapService, useValue: mapServiceMock },
          { provide: OlZoneHelper, useValue: passthroughZone },
        ],
        parent,
      );

      const host = document.createElement('div');
      document.body.appendChild(host);

      const componentRef = createComponent(OlWebGLVectorLayerComponent, {
        environmentInjector: env,
        hostElement: host,
      });

      componentRef.setInput('id', 'vector-layer-url');
      componentRef.setInput('source', 'https://example.com/data.geojson');
      componentRef.setInput('flatStyle', {
        'circle-radius': 5,
        'circle-fill-color': 'blue',
      });

      expect(componentRef.instance.resolvedSourceConfig()).toEqual({
        features: [],
        url: 'https://example.com/data.geojson',
        format: undefined,
        coordinateProjection: 'EPSG:4326',
        autoFit: false,
      });

      componentRef.destroy();
    });

    it('resolves array and object source inputs into resolvedSourceConfig', async () => {
      const parent = await ensureRootInjector();
      const env = createEnvironmentInjector(
        [
          { provide: OlMapService, useValue: mapServiceMock },
          { provide: OlZoneHelper, useValue: passthroughZone },
        ],
        parent,
      );

      const host = document.createElement('div');
      document.body.appendChild(host);

      const componentRef = createComponent(OlWebGLVectorLayerComponent, {
        environmentInjector: env,
        hostElement: host,
      });

      const sampleFeatures = [
        { id: 'f1', geometry: { type: 'Point' as const, coordinates: [0, 0] } },
      ];
      componentRef.setInput('id', 'vector-layer-poly');
      componentRef.setInput('flatStyle', { 'circle-radius': 4 });

      expect(componentRef.instance.resolvedSourceConfig().features).toEqual([]);

      componentRef.setInput('source', sampleFeatures);

      expect(componentRef.instance.resolvedSourceConfig().features).toEqual(sampleFeatures);

      componentRef.setInput('source', {
        url: 'https://example.com/custom.kml',
        format: 'kml',
        autoFit: true,
      });

      expect(componentRef.instance.resolvedSourceConfig()).toEqual({
        features: [],
        url: 'https://example.com/custom.kml',
        format: 'kml',
        coordinateProjection: 'EPSG:4326',
        autoFit: true,
      });

      componentRef.destroy();
    });

    it('syncs all geometry types, updates reactive inputs, and handles updateVariables', async () => {
      const parent = await ensureRootInjector();
      const env = createEnvironmentInjector(
        [
          { provide: OlMapService, useValue: mapServiceMock },
          { provide: OlZoneHelper, useValue: passthroughZone },
        ],
        parent,
      );

      const appRef = parent.get(ApplicationRef);
      const host = document.createElement('div');
      document.body.appendChild(host);

      const componentRef = createComponent(OlWebGLVectorLayerComponent, {
        environmentInjector: env,
        hostElement: host,
      });

      const featuresList: any[] = [
        {
          id: 'pt',
          geometry: { type: 'Point', coordinates: [-3.7, 40.4] },
          properties: { name: 'Madrid' },
        },
        {
          id: 'line',
          geometry: {
            type: 'LineString',
            coordinates: [
              [0, 0],
              [1, 1],
            ],
          },
        },
        {
          id: 'poly',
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
        {
          id: 'circle-default',
          geometry: { type: 'Circle', coordinates: [2, 2] },
        },
        {
          id: 'circle-radius',
          geometry: { type: 'Circle', coordinates: [2, 2], radius: 500 },
        },
        {
          id: 'no-coords',
          geometry: { type: 'Point', coordinates: undefined },
        },
        {
          id: 'unknown-geom',
          geometry: { type: 'MultiPoint', coordinates: [[0, 0]] },
        },
      ];

      componentRef.setInput('id', 'vector-full');
      componentRef.setInput('flatStyle', { 'circle-radius': 6 });
      componentRef.setInput('features', featuresList);
      componentRef.setInput('variables', { threshold: 10 });

      // Calling updateVariables before layer exists should be a no-op
      componentRef.instance.updateVariables({ threshold: 5 });

      // Pre-seed layer so initial effect execution evaluates arguments inside optional chaining
      (componentRef.instance as any).layer = {
        setStyle: vi.fn(),
        setOpacity: vi.fn(),
        setVisible: vi.fn(),
        setZIndex: vi.fn(),
        updateStyleVariables: vi.fn(),
      };

      appRef.attachView(componentRef.hostView);
      componentRef.changeDetectorRef.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 0));

      const fakeLayer = {
        setStyle: vi.fn(),
        setOpacity: vi.fn(),
        setVisible: vi.fn(),
        setZIndex: vi.fn(),
        updateStyleVariables: vi.fn(),
        dispose: vi.fn(() => {
          throw new Error('WebGL context already lost');
        }),
      };
      (componentRef.instance as any).layer = fakeLayer;

      const source: VectorSource = (componentRef.instance as any).vectorSource;
      expect(source.getFeatures().length).toBe(7);

      // Update reactive inputs to trigger effects when this.layer is present
      componentRef.setInput('opacity', 0.5);
      componentRef.setInput('visible', false);
      componentRef.setInput('zIndex', 10);
      componentRef.setInput('flatStyle', { 'circle-radius': 10 });
      componentRef.setInput('variables', { threshold: 20 });
      componentRef.setInput('features', [featuresList[0]]);
      componentRef.changeDetectorRef.detectChanges();
      appRef.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(fakeLayer.setOpacity).toHaveBeenCalledWith(0.5);
      expect(fakeLayer.setVisible).toHaveBeenCalledWith(false);
      expect(fakeLayer.setZIndex).toHaveBeenCalledWith(10);
      expect(fakeLayer.setStyle).toHaveBeenCalledWith({ 'circle-radius': 10 });
      expect(fakeLayer.updateStyleVariables).toHaveBeenCalledWith({ threshold: 20 });
      expect(source.getFeatures().length).toBe(1);

      // Imperative updateVariables
      componentRef.instance.updateVariables({ threshold: 99 });
      expect(fakeLayer.updateStyleVariables).toHaveBeenCalledWith({ threshold: 99 });

      // Destroy should swallow layer.dispose errors gracefully
      expect(() => componentRef.destroy()).not.toThrow();
    });

    it('gracefully handles missing map on initialization', async () => {
      mapServiceMock.getMap = () => null;
      mapServiceMock.onReady = vi.fn();
      const parent = await ensureRootInjector();
      const env = createEnvironmentInjector(
        [
          { provide: OlMapService, useValue: mapServiceMock },
          { provide: OlZoneHelper, useValue: passthroughZone },
        ],
        parent,
      );

      const appRef = parent.get(ApplicationRef);
      const host = document.createElement('div');
      document.body.appendChild(host);

      const componentRef = createComponent(OlWebGLVectorLayerComponent, {
        environmentInjector: env,
        hostElement: host,
      });

      componentRef.setInput('id', 'no-map-vector');
      componentRef.setInput('flatStyle', { 'circle-radius': 5 });

      appRef.attachView(componentRef.hostView);
      componentRef.changeDetectorRef.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(mapMock.addLayer).not.toHaveBeenCalled();
      componentRef.destroy();
    });

    it('incrementally diffs features outside Angular zone and projects only added or modified items', async () => {
      const projectSpy = vi.mocked(featureToOlFeature);
      projectSpy.mockClear();

      const zoneSpy = {
        runOutsideAngular: vi.fn(<T>(f: () => T) => f()),
        runInsideAngular: vi.fn(<T>(f: () => T) => f()),
      };

      const parent = await ensureRootInjector();
      const env = createEnvironmentInjector(
        [
          { provide: OlMapService, useValue: mapServiceMock },
          { provide: OlZoneHelper, useValue: zoneSpy },
        ],
        parent,
      );

      const appRef = parent.get(ApplicationRef);
      const host = document.createElement('div');
      document.body.appendChild(host);

      const componentRef = createComponent(OlWebGLVectorLayerComponent, {
        environmentInjector: env,
        hostElement: host,
      });

      const initialFeatures = Array.from({ length: 10 }, (_, idx) => ({
        id: `m-${idx}`,
        geometry: { type: 'Point' as const, coordinates: [idx, idx] as [number, number] },
        properties: { idx },
      }));

      componentRef.setInput('id', 'webgl-diff');
      componentRef.setInput('features', initialFeatures);

      appRef.attachView(componentRef.hostView);
      componentRef.changeDetectorRef.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 0));

      // Ensure layer reference exists in jsdom (where WebGL2 context may be unavailable)
      (componentRef.instance as any).layer = {
        setStyle: vi.fn(),
        setOpacity: vi.fn(),
        setVisible: vi.fn(),
        setZIndex: vi.fn(),
        updateStyleVariables: vi.fn(),
        dispose: vi.fn(),
      };

      const source: VectorSource = (componentRef.instance as any).vectorSource;
      const clearSpy = vi.spyOn(source, 'clear');
      clearSpy.mockClear();
      projectSpy.mockClear();
      zoneSpy.runOutsideAngular.mockClear();

      // Modify 1 feature and add 1 feature; keep 9 unchanged
      const updatedFeatures = [
        ...initialFeatures.slice(0, 9),
        {
          id: 'm-9',
          geometry: { type: 'Point' as const, coordinates: [99, 99] as [number, number] },
          properties: { idx: 9, updated: true },
        },
        {
          id: 'm-10',
          geometry: { type: 'Point' as const, coordinates: [10, 10] as [number, number] },
          properties: { idx: 10 },
        },
      ];

      componentRef.setInput('features', updatedFeatures);
      componentRef.changeDetectorRef.detectChanges();
      appRef.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(zoneSpy.runOutsideAngular).toHaveBeenCalled();
      expect(clearSpy).not.toHaveBeenCalled();
      expect(projectSpy).toHaveBeenCalledTimes(2);
      expect(source.getFeatures()).toHaveLength(11);
      expect(source.getFeatureById('m-9')?.get('updated')).toBe(true);

      // Full dataset swap falls back to clear(true) + single addFeatures
      const addSpy = vi.spyOn(source, 'addFeatures');
      projectSpy.mockClear();
      const swappedFeatures = Array.from({ length: 10 }, (_, idx) => ({
        id: `swap-${idx}`,
        geometry: { type: 'Point' as const, coordinates: [idx, idx] as [number, number] },
      }));

      componentRef.setInput('features', swappedFeatures);
      componentRef.changeDetectorRef.detectChanges();
      appRef.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(clearSpy).toHaveBeenCalledWith(true);
      expect(addSpy).toHaveBeenCalledTimes(1);
      expect(projectSpy).toHaveBeenCalledTimes(10);
      expect(source.getFeatures()).toHaveLength(10);

      componentRef.destroy();
    });
  });

  describe('OlWebGLTileLayerComponent additional sources and effects', () => {
    it('supports osm and mvt sources, reactive style/variables effects, and updateVariables', async () => {
      const parent = await ensureRootInjector();
      const env = createEnvironmentInjector(
        [
          { provide: OlMapService, useValue: mapServiceMock },
          { provide: OlZoneHelper, useValue: passthroughZone },
        ],
        parent,
      );

      const appRef = parent.get(ApplicationRef);
      const hostOsm = document.createElement('div');
      document.body.appendChild(hostOsm);

      const osmRef = createComponent(OlWebGLTileLayerComponent, {
        environmentInjector: env,
        hostElement: hostOsm,
      });

      osmRef.setInput('id', 'osm-layer');
      osmRef.setInput('source', 'osm');
      osmRef.setInput('tileStyle', { brightness: 0.2 });
      osmRef.setInput('variables', { brightness: 0.2 });

      // Calling updateVariables before layer is created
      osmRef.instance.updateVariables({ brightness: 0.1 });

      // Pre-seed layer so initial effect run evaluates arguments inside optional chaining
      (osmRef.instance as any).layer = {
        setOpacity: vi.fn(),
        setVisible: vi.fn(),
        setZIndex: vi.fn(),
        setStyle: vi.fn(),
        updateStyleVariables: vi.fn(),
      };

      appRef.attachView(osmRef.hostView);
      osmRef.changeDetectorRef.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(mapMock.addLayer).toHaveBeenCalled();

      // Replace layer with spy object to test reactive effects without full WebGL context
      const fakeTileLayer = {
        setOpacity: vi.fn(),
        setVisible: vi.fn(),
        setZIndex: vi.fn(),
        setStyle: vi.fn(),
        updateStyleVariables: vi.fn(),
        dispose: vi.fn(),
      };
      (osmRef.instance as any).layer = fakeTileLayer;

      osmRef.setInput('opacity', 0.7);
      osmRef.setInput('visible', false);
      osmRef.setInput('zIndex', 5);
      osmRef.setInput('tileStyle', { contrast: 0.5 });
      osmRef.setInput('variables', { brightness: 0.8 });
      osmRef.changeDetectorRef.detectChanges();
      appRef.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(fakeTileLayer.setOpacity).toHaveBeenCalledWith(0.7);
      expect(fakeTileLayer.setVisible).toHaveBeenCalledWith(false);
      expect(fakeTileLayer.setZIndex).toHaveBeenCalledWith(5);
      expect(fakeTileLayer.setStyle).toHaveBeenCalledWith({ contrast: 0.5 });
      expect(fakeTileLayer.updateStyleVariables).toHaveBeenCalledWith({ brightness: 0.8 });

      osmRef.instance.updateVariables({ brightness: 1 });
      expect(fakeTileLayer.updateStyleVariables).toHaveBeenCalledWith({ brightness: 1 });

      osmRef.destroy();

      // Test MVT source branch
      const hostMvt = document.createElement('div');
      document.body.appendChild(hostMvt);
      const mvtRef = createComponent(OlWebGLTileLayerComponent, {
        environmentInjector: env,
        hostElement: hostMvt,
      });

      mvtRef.setInput('id', 'mvt-layer');
      mvtRef.setInput('source', 'mvt');
      mvtRef.setInput('url', 'https://example.com/tiles/{z}/{x}/{y}.pbf');
      mvtRef.setInput('variables', { zoomLevel: 5 });

      appRef.attachView(mvtRef.hostView);
      mvtRef.changeDetectorRef.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 0));

      const fakeMvtLayer = {
        setOpacity: vi.fn(),
        setVisible: vi.fn(),
        setZIndex: vi.fn(),
        setStyle: vi.fn(),
        updateStyleVariables: vi.fn(),
        dispose: vi.fn(),
      };
      (mvtRef.instance as any).layer = fakeMvtLayer;

      mvtRef.setInput('tileStyle', { 'stroke-color': 'red' });
      mvtRef.changeDetectorRef.detectChanges();
      appRef.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(fakeMvtLayer.setStyle).toHaveBeenCalledWith({ 'stroke-color': 'red' });

      mvtRef.destroy();
    });

    it('gracefully handles missing map on initialization', async () => {
      mapServiceMock.getMap = () => null;
      mapServiceMock.onReady = vi.fn();
      const parent = await ensureRootInjector();
      const env = createEnvironmentInjector(
        [
          { provide: OlMapService, useValue: mapServiceMock },
          { provide: OlZoneHelper, useValue: passthroughZone },
        ],
        parent,
      );

      const appRef = parent.get(ApplicationRef);
      const host = document.createElement('div');
      document.body.appendChild(host);

      const componentRef = createComponent(OlWebGLTileLayerComponent, {
        environmentInjector: env,
        hostElement: host,
      });

      componentRef.setInput('id', 'no-map-tile');
      componentRef.setInput('source', 'osm');

      appRef.attachView(componentRef.hostView);
      componentRef.changeDetectorRef.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(mapMock.addLayer).not.toHaveBeenCalled();
      componentRef.destroy();
    });

    it('mounts when rendered before OlMapService.setMap() runs and skips attachment if destroyed before map is ready', async () => {
      const parent = await ensureRootInjector();
      const env = createEnvironmentInjector(
        [OlMapService, { provide: OlZoneHelper, useValue: passthroughZone }],
        parent,
      );
      const realMapService = env.get(OlMapService);
      const appRef = parent.get(ApplicationRef);

      const earlyHost = document.createElement('div');
      document.body.appendChild(earlyHost);
      const earlyRef = createComponent(OlWebGLTileLayerComponent, {
        environmentInjector: env,
        hostElement: earlyHost,
      });
      earlyRef.setInput('id', 'early-destroy-tile');
      earlyRef.setInput('source', 'osm');
      appRef.attachView(earlyRef.hostView);
      earlyRef.changeDetectorRef.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 0));
      earlyRef.destroy();

      const deferredHost = document.createElement('div');
      document.body.appendChild(deferredHost);
      const deferredRef = createComponent(OlWebGLTileLayerComponent, {
        environmentInjector: env,
        hostElement: deferredHost,
      });
      deferredRef.setInput('id', 'deferred-tile');
      deferredRef.setInput('source', 'xyz');
      deferredRef.setInput('url', 'https://tiles.example.com/{z}/{x}/{y}.png');
      appRef.attachView(deferredRef.hostView);
      deferredRef.changeDetectorRef.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(mapMock.addLayer).not.toHaveBeenCalled();

      realMapService.setMap(mapMock);
      expect(mapMock.addLayer).toHaveBeenCalledOnce();
      const layer = mapMock.addLayer.mock.calls[0][0] as WebGLTileLayer;
      expect(layer.get('id')).toBe('deferred-tile');

      deferredRef.destroy();
      expect(mapMock.removeLayer).toHaveBeenCalledWith(layer);
    });

    it('updates url, attributions, and id reactively in place and disposes old layer and source when switching between osm, xyz, and mvt', async () => {
      const parent = await ensureRootInjector();
      const env = createEnvironmentInjector(
        [
          { provide: OlMapService, useValue: mapServiceMock },
          { provide: OlZoneHelper, useValue: passthroughZone },
        ],
        parent,
      );
      const appRef = parent.get(ApplicationRef);
      const host = document.createElement('div');
      document.body.appendChild(host);

      const componentRef = createComponent(OlWebGLTileLayerComponent, {
        environmentInjector: env,
        hostElement: host,
      });

      componentRef.setInput('id', 'webgl-tile-dyn');
      componentRef.setInput('source', 'xyz');
      componentRef.setInput('url', 'https://v1.example.com/{z}/{x}/{y}.png');
      componentRef.setInput('attributions', '© Initial');
      appRef.attachView(componentRef.hostView);
      componentRef.changeDetectorRef.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(mapMock.addLayer).toHaveBeenCalledTimes(1);
      const xyzLayer = mapMock.addLayer.mock.calls[0][0] as WebGLTileLayer;
      const xyzSource = (componentRef.instance as any).sourceInstance as XYZ;
      expect(xyzSource).toBeInstanceOf(XYZ);

      const setUrlSpy = vi.spyOn(xyzSource, 'setUrl');
      const setAttrSpy = vi.spyOn(xyzSource, 'setAttributions');

      // Update url, attributions, and id in place (no layer recreation)
      componentRef.setInput('url', 'https://v2.example.com/{z}/{x}/{y}.png');
      componentRef.setInput('attributions', '© Updated');
      componentRef.setInput('id', 'webgl-tile-renamed');
      componentRef.changeDetectorRef.detectChanges();
      appRef.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(setUrlSpy).toHaveBeenCalledWith('https://v2.example.com/{z}/{x}/{y}.png');
      expect(setAttrSpy).toHaveBeenCalledWith('© Updated');
      expect(xyzLayer.get('id')).toBe('webgl-tile-renamed');
      expect(mapMock.addLayer).toHaveBeenCalledTimes(1);
      expect(mapMock.removeLayer).not.toHaveBeenCalled();

      // Switch xyz -> osm: disposes old XYZ layer & source and mounts OSM
      const xyzLayerDispose = vi.spyOn(xyzLayer, 'dispose');
      const xyzSourceDispose = vi.spyOn(xyzSource, 'dispose');

      componentRef.setInput('source', 'osm');
      componentRef.setInput('attributions', undefined);
      componentRef.changeDetectorRef.detectChanges();
      appRef.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(mapMock.removeLayer).toHaveBeenCalledWith(xyzLayer);
      expect(xyzLayerDispose).toHaveBeenCalledOnce();
      expect(xyzSourceDispose).toHaveBeenCalledOnce();
      expect(mapMock.addLayer).toHaveBeenCalledTimes(2);
      const osmLayer = mapMock.addLayer.mock.calls[1][0] as WebGLTileLayer;
      const osmSource = (componentRef.instance as any).sourceInstance as OSM;
      expect(osmLayer).toBeInstanceOf(WebGLTileLayer);
      expect(osmSource).toBeInstanceOf(OSM);
      expect(osmSource.getAttributions()?.({} as never)).toEqual([OSM_ATTRIBUTION]);

      // Switch osm -> mvt: disposes old OSM layer & source and mounts WebGLVectorTileLayer
      const osmLayerDispose = vi.spyOn(osmLayer, 'dispose');
      const osmSourceDispose = vi.spyOn(osmSource, 'dispose');

      componentRef.setInput('source', 'mvt');
      componentRef.setInput('url', 'https://mvt.example.com/{z}/{x}/{y}.pbf');
      componentRef.changeDetectorRef.detectChanges();
      appRef.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(mapMock.removeLayer).toHaveBeenCalledWith(osmLayer);
      expect(osmLayerDispose).toHaveBeenCalledOnce();
      expect(osmSourceDispose).toHaveBeenCalledOnce();
      expect(mapMock.addLayer).toHaveBeenCalledTimes(3);
      const mvtLayer = mapMock.addLayer.mock.calls[2][0] as WebGLVectorTileLayer;
      const mvtSource = (componentRef.instance as any).sourceInstance as VectorTileSource;
      expect(mvtLayer).toBeInstanceOf(WebGLVectorTileLayer);
      expect(mvtSource).toBeInstanceOf(VectorTileSource);

      componentRef.destroy();
    });
  });
});
