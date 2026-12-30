import '@angular/compiler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApplicationRef,
  Component,
  EnvironmentInjector,
  createComponent,
  createEnvironmentInjector,
} from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlLayerService } from '../services/layer.service';
import { OlVectorLayerComponent } from './vector-layer.component';

@Component({ selector: 'ol-vector-layer-test-root', template: '' })
class RootComponent {}

let rootInjector: EnvironmentInjector | null = null;
const ensureRootInjector = async (): Promise<EnvironmentInjector> => {
  if (rootInjector) return rootInjector;
  const host = document.createElement('ol-vector-layer-test-root');
  document.body.appendChild(host);
  const appRef = await bootstrapApplication(RootComponent);
  rootInjector = appRef.injector as EnvironmentInjector;
  return rootInjector;
};

const passthroughZone = {
  runOutsideAngular: <T>(f: () => T) => f(),
  runInsideAngular: <T>(f: () => T) => f(),
};

describe('OlVectorLayerComponent', () => {
  let layerServiceMock: any;
  let mapServiceMock: any;

  beforeEach(() => {
    layerServiceMock = {
      addLayer: vi.fn(),
      removeLayer: vi.fn(),
      getLayer: vi.fn().mockReturnValue({}),
      updateFeatures: vi.fn(),
      updateVectorLayerConfig: vi.fn(),
      setOpacity: vi.fn(),
      setVisibility: vi.fn(),
      setZIndex: vi.fn(),
      setStyle: vi.fn(),
      fitToLayer: vi.fn(),
    };
    mapServiceMock = {
      getMap: vi.fn().mockReturnValue({}),
      onReady: vi.fn(),
    };
  });

  const buildHarness = async (
    inputs: {
      id: string;
      source?: any;
      url?: string;
      format?: any;
      coordinateProjection?: string;
      features?: any[];
      style?: any;
      autoFit?: any;
    } = { id: 'v-layer' },
  ) => {
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [
        { provide: OlMapService, useValue: mapServiceMock },
        { provide: OlLayerService, useValue: layerServiceMock },
        { provide: OlZoneHelper, useValue: passthroughZone },
      ],
      parent,
    );

    const appRef = parent.get(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const componentRef = createComponent(OlVectorLayerComponent, {
      environmentInjector: env,
      hostElement: host,
    });

    componentRef.setInput('id', inputs.id);
    if (inputs.source !== undefined) {
      componentRef.setInput('source', inputs.source);
    }
    if (inputs.url !== undefined) {
      componentRef.setInput('url', inputs.url);
    }
    if (inputs.format !== undefined) {
      componentRef.setInput('format', inputs.format);
    }
    if (inputs.coordinateProjection !== undefined) {
      componentRef.setInput('coordinateProjection', inputs.coordinateProjection);
    }
    if (inputs.features !== undefined) {
      componentRef.setInput('features', inputs.features);
    }
    if (inputs.style !== undefined) {
      componentRef.setInput('style', inputs.style);
    }
    if (inputs.autoFit !== undefined) {
      componentRef.setInput('autoFit', inputs.autoFit);
    }

    appRef.attachView(componentRef.hostView);
    componentRef.changeDetectorRef.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));

    return { componentRef, host, appRef };
  };

  it('does not call updateFeatures when features is undefined and url is configured', async () => {
    await buildHarness({ id: 'v-layer', url: 'https://example.com/data.geojson' });
    expect(layerServiceMock.updateFeatures).not.toHaveBeenCalled();
  });

  it('calls updateFeatures when features is explicitly provided (even if empty)', async () => {
    await buildHarness({ id: 'v-layer', url: 'https://example.com/data.geojson', features: [] });
    expect(layerServiceMock.updateFeatures).toHaveBeenCalledWith('v-layer', []);
  });

  it('triggers auto-fit on initialization for static features', async () => {
    await buildHarness({ id: 'v-layer', features: [], autoFit: true });
    expect(layerServiceMock.fitToLayer).toHaveBeenCalledWith('v-layer', undefined);
  });

  it('triggers auto-fit with custom options', async () => {
    const customOptions = { padding: [10], duration: 150 };
    await buildHarness({ id: 'v-layer', features: [], autoFit: customOptions });
    expect(layerServiceMock.fitToLayer).toHaveBeenCalledWith('v-layer', customOptions);
  });

  it('sets up featuresloadend listener for remote url and fits on load', async () => {
    let loadEndCallback: any;
    const mockSource = {
      on: vi.fn((event, cb) => {
        if (event === 'featuresloadend') {
          loadEndCallback = cb;
        }
      }),
    };
    layerServiceMock.getLayer = vi.fn().mockReturnValue({
      getSource: () => mockSource,
    });

    const customOptions = { padding: [10], duration: 150 };
    await buildHarness({
      id: 'v-layer',
      url: 'https://example.com/data.geojson',
      autoFit: customOptions,
    });

    expect(mockSource.on).toHaveBeenCalledWith('featuresloadend', expect.any(Function));
    expect(layerServiceMock.fitToLayer).not.toHaveBeenCalled();

    // Trigger the load end event
    loadEndCallback();
    expect(layerServiceMock.fitToLayer).toHaveBeenCalledWith('v-layer', customOptions);
  });

  it('triggers auto-fit reactively when features change', async () => {
    const { componentRef } = await buildHarness({
      id: 'v-layer',
      features: [{ id: 'f1', geometry: { type: 'Point', coordinates: [0, 0] } }],
      autoFit: true,
    });

    // Initial fit
    expect(layerServiceMock.fitToLayer).toHaveBeenCalledWith('v-layer', undefined);
    layerServiceMock.fitToLayer.mockClear();

    // Update features
    componentRef.setInput('features', [{ id: 'f1' }, { id: 'f2' }]);
    componentRef.changeDetectorRef.detectChanges();

    // Flush microtasks
    await Promise.resolve();
    expect(layerServiceMock.fitToLayer).toHaveBeenCalledWith('v-layer', undefined);
  });

  it('calls updateFeatures once and does not call updateVectorLayerConfig when [source] Feature[] changes', async () => {
    const initialFeatures = [{ id: 'f1', geometry: { type: 'Point', coordinates: [0, 0] } }];
    const { componentRef, appRef } = await buildHarness({
      id: 'v-reactive-array',
      source: initialFeatures,
    });

    layerServiceMock.updateFeatures.mockClear();
    layerServiceMock.updateVectorLayerConfig.mockClear();

    const updatedFeatures = [
      initialFeatures[0],
      { id: 'f2', geometry: { type: 'Point', coordinates: [1, 1] } },
    ];
    componentRef.setInput('source', updatedFeatures);
    componentRef.changeDetectorRef.detectChanges();
    appRef.tick();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(layerServiceMock.updateFeatures).toHaveBeenCalledTimes(1);
    expect(layerServiceMock.updateFeatures).toHaveBeenCalledWith(
      'v-reactive-array',
      updatedFeatures,
    );
    expect(layerServiceMock.updateVectorLayerConfig).not.toHaveBeenCalled();

    componentRef.destroy();
  });

  it('does not call updateVectorLayerConfig when [source] VectorSourceConfig keeps url, format, and coordinateProjection unchanged', async () => {
    const f1 = { id: 'f1', geometry: { type: 'Point', coordinates: [0, 0] } };
    const { componentRef, appRef } = await buildHarness({
      id: 'v-reactive-cfg',
      source: {
        url: 'https://example.com/a.geojson',
        format: 'geojson',
        coordinateProjection: 'EPSG:4326',
        features: [f1],
      },
    });

    layerServiceMock.updateFeatures.mockClear();
    layerServiceMock.updateVectorLayerConfig.mockClear();

    const f2 = { id: 'f2', geometry: { type: 'Point', coordinates: [2, 2] } };
    componentRef.setInput('source', {
      url: 'https://example.com/a.geojson',
      format: 'geojson',
      coordinateProjection: 'EPSG:4326',
      features: [f1, f2],
    });
    componentRef.changeDetectorRef.detectChanges();
    appRef.tick();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(layerServiceMock.updateFeatures).toHaveBeenCalledTimes(1);
    expect(layerServiceMock.updateFeatures).toHaveBeenCalledWith('v-reactive-cfg', [f1, f2]);
    expect(layerServiceMock.updateVectorLayerConfig).not.toHaveBeenCalled();

    componentRef.destroy();
  });

  it('calls updateVectorLayerConfig when url, format, or coordinateProjection changes', async () => {
    const { componentRef, appRef } = await buildHarness({
      id: 'v-config-change',
      url: 'https://example.com/v1.geojson',
      format: 'geojson',
      coordinateProjection: 'EPSG:4326',
    });

    layerServiceMock.updateVectorLayerConfig.mockClear();

    componentRef.setInput('url', 'https://example.com/v2.geojson');
    componentRef.changeDetectorRef.detectChanges();
    appRef.tick();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(layerServiceMock.updateVectorLayerConfig).toHaveBeenCalledTimes(1);
    expect(layerServiceMock.updateVectorLayerConfig).toHaveBeenCalledWith('v-config-change', {
      url: 'https://example.com/v2.geojson',
      format: 'geojson',
      coordinateProjection: 'EPSG:4326',
      features: undefined,
    });

    layerServiceMock.updateVectorLayerConfig.mockClear();

    componentRef.setInput('format', 'topojson');
    componentRef.changeDetectorRef.detectChanges();
    appRef.tick();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(layerServiceMock.updateVectorLayerConfig).toHaveBeenCalledTimes(1);
    expect(layerServiceMock.updateVectorLayerConfig).toHaveBeenCalledWith('v-config-change', {
      url: 'https://example.com/v2.geojson',
      format: 'topojson',
      coordinateProjection: 'EPSG:4326',
      features: undefined,
    });

    layerServiceMock.updateVectorLayerConfig.mockClear();

    componentRef.setInput('coordinateProjection', 'EPSG:3857');
    componentRef.changeDetectorRef.detectChanges();
    appRef.tick();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(layerServiceMock.updateVectorLayerConfig).toHaveBeenCalledTimes(1);
    expect(layerServiceMock.updateVectorLayerConfig).toHaveBeenCalledWith('v-config-change', {
      url: 'https://example.com/v2.geojson',
      format: 'topojson',
      coordinateProjection: 'EPSG:3857',
      features: undefined,
    });

    componentRef.destroy();
  });

  it('calls setStyle reactively when style input changes between static, function, and undefined', async () => {
    const initialStyle = { fill: { color: '#ff0000' } };
    const { componentRef, appRef } = await buildHarness({
      id: 'v-style-reactive',
      style: initialStyle,
    });

    expect(layerServiceMock.setStyle).toHaveBeenCalledWith('v-style-reactive', initialStyle);
    layerServiceMock.setStyle.mockClear();

    const updatedStaticStyle = { fill: { color: '#00ff00' } };
    componentRef.setInput('style', updatedStaticStyle);
    componentRef.changeDetectorRef.detectChanges();
    appRef.tick();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(layerServiceMock.setStyle).toHaveBeenCalledTimes(1);
    expect(layerServiceMock.setStyle).toHaveBeenCalledWith('v-style-reactive', updatedStaticStyle);
    layerServiceMock.setStyle.mockClear();

    const styleFn = () => ({ fill: { color: '#0000ff' } });
    componentRef.setInput('style', styleFn);
    componentRef.changeDetectorRef.detectChanges();
    appRef.tick();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(layerServiceMock.setStyle).toHaveBeenCalledTimes(1);
    expect(layerServiceMock.setStyle).toHaveBeenCalledWith('v-style-reactive', styleFn);
    layerServiceMock.setStyle.mockClear();

    componentRef.setInput('style', undefined);
    componentRef.changeDetectorRef.detectChanges();
    appRef.tick();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(layerServiceMock.setStyle).toHaveBeenCalledTimes(1);
    expect(layerServiceMock.setStyle).toHaveBeenCalledWith('v-style-reactive', undefined);

    componentRef.destroy();
  });

  it('forwards [features] and [source] updates when getLayer returns undefined without calling reactive fitToLayer', async () => {
    layerServiceMock.getLayer.mockReturnValue(undefined);
    mapServiceMock.getMap.mockReturnValue(null);

    const { componentRef, appRef } = await buildHarness({
      id: 'v-pending-features',
      features: [],
      autoFit: true,
    });

    layerServiceMock.updateFeatures.mockClear();
    layerServiceMock.fitToLayer.mockClear();

    const asyncFeatures = [{ id: 'f1', geometry: { type: 'Point', coordinates: [10, 20] } }];
    componentRef.setInput('features', asyncFeatures);
    componentRef.changeDetectorRef.detectChanges();
    appRef.tick();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(layerServiceMock.updateFeatures).toHaveBeenCalledWith(
      'v-pending-features',
      asyncFeatures,
    );
    expect(layerServiceMock.fitToLayer).not.toHaveBeenCalled();

    layerServiceMock.updateFeatures.mockClear();
    const sourceFeatures = [{ id: 'f2', geometry: { type: 'Point', coordinates: [30, 40] } }];
    componentRef.setInput('source', sourceFeatures);
    componentRef.changeDetectorRef.detectChanges();
    appRef.tick();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(layerServiceMock.updateFeatures).toHaveBeenCalledWith(
      'v-pending-features',
      sourceFeatures,
    );
    expect(layerServiceMock.fitToLayer).not.toHaveBeenCalled();

    componentRef.destroy();
  });

  it('forwards [url], [format], and [coordinateProjection] updates when getLayer returns undefined', async () => {
    layerServiceMock.getLayer.mockReturnValue(undefined);
    mapServiceMock.getMap.mockReturnValue(null);

    const { componentRef, appRef } = await buildHarness({
      id: 'v-pending-config',
      url: 'https://example.com/v1.geojson',
      format: 'geojson',
      coordinateProjection: 'EPSG:4326',
    });

    layerServiceMock.updateVectorLayerConfig.mockClear();

    componentRef.setInput('url', 'https://example.com/v2.geojson');
    componentRef.setInput('format', 'topojson');
    componentRef.setInput('coordinateProjection', 'EPSG:3857');
    componentRef.changeDetectorRef.detectChanges();
    appRef.tick();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(layerServiceMock.updateVectorLayerConfig).toHaveBeenCalledTimes(1);
    expect(layerServiceMock.updateVectorLayerConfig).toHaveBeenCalledWith('v-pending-config', {
      url: 'https://example.com/v2.geojson',
      format: 'topojson',
      coordinateProjection: 'EPSG:3857',
      features: undefined,
    });
    expect(layerServiceMock.updateFeatures).not.toHaveBeenCalled();

    componentRef.destroy();
  });

  it('cancels queued onReady and skips attachMap/setupFitListener when destroyed before setMap runs', async () => {
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [
        OlMapService,
        { provide: OlLayerService, useValue: layerServiceMock },
        { provide: OlZoneHelper, useValue: passthroughZone },
      ],
      parent,
    );
    const mapService = env.get(OlMapService);
    const appRef = parent.get(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const mockSource = { on: vi.fn() };
    layerServiceMock.getLayer.mockReturnValue({ getSource: () => mockSource });

    const componentRef = createComponent(OlVectorLayerComponent, {
      environmentInjector: env,
      hostElement: host,
    });
    componentRef.setInput('id', 'v-pre-ready');
    componentRef.setInput('url', 'https://example.com/data.geojson');
    componentRef.setInput('autoFit', true);

    appRef.attachView(componentRef.hostView);
    componentRef.changeDetectorRef.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect((mapService as unknown as { readyCallbacks: unknown[] }).readyCallbacks).toHaveLength(1);

    componentRef.destroy();
    expect((mapService as unknown as { readyCallbacks: unknown[] }).readyCallbacks).toHaveLength(0);

    layerServiceMock.fitToLayer.mockClear();
    mockSource.on.mockClear();

    mapService.setMap({ getView: () => null } as never);

    expect(mockSource.on).not.toHaveBeenCalled();
    expect(layerServiceMock.fitToLayer).not.toHaveBeenCalled();
    host.remove();
  });

  it('skips addLayer and attachMap when destroyed before afterNextRender completes', async () => {
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [
        { provide: OlMapService, useValue: mapServiceMock },
        { provide: OlLayerService, useValue: layerServiceMock },
        { provide: OlZoneHelper, useValue: passthroughZone },
      ],
      parent,
    );
    const host = document.createElement('div');
    document.body.appendChild(host);

    const componentRef = createComponent(OlVectorLayerComponent, {
      environmentInjector: env,
      hostElement: host,
    });
    componentRef.setInput('id', 'v-early-destroy');
    componentRef.setInput('autoFit', true);
    componentRef.destroy();

    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(layerServiceMock.addLayer).not.toHaveBeenCalled();
    expect(layerServiceMock.fitToLayer).not.toHaveBeenCalled();
    expect(mapServiceMock.onReady).not.toHaveBeenCalled();
    host.remove();
  });
});
