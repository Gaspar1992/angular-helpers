import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  OlMapService,
  provideOpenLayers,
  type MapClickEvent,
} from '@angular-helpers/openlayers/core';
import { OlLayerService } from '@angular-helpers/openlayers/layers';
import {
  InteractionStateService,
  MeasurementInteractionService,
  OlInteractionService,
} from '@angular-helpers/openlayers/interactions';
import { OlPopupService } from '@angular-helpers/openlayers/overlays';
import { FeatureInspectorComponent } from './components/feature-inspector.component';
import { MapTelemetryComponent } from './components/map-telemetry.component';
import { OpenLayersDemoComponent } from './openlayers-demo.component';
import type { OpenLayersMapController } from './widgets/openlayers-map-widget.component';

const getMapController = (component: OpenLayersDemoComponent): OpenLayersMapController =>
  (component as unknown as { mapController: OpenLayersMapController }).mapController;

describe('OpenLayersDemoComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [OpenLayersDemoComponent],
      providers: [provideOpenLayers()],
    })
      .overrideComponent(OpenLayersDemoComponent, {
        set: {
          template: '<div></div>',
          imports: [],
        },
      })
      .compileComponents();
  });

  it('does not throw TypeError when onMapClick, fitToCities, or openRandomCityComponentPopup are called before mapService resolves', () => {
    const fixture = TestBed.createComponent(OpenLayersDemoComponent);
    const component = fixture.componentInstance;
    const mapController = getMapController(component);

    const popupService = fixture.debugElement.injector.get(OlPopupService);
    const openPopupSpy = vi.spyOn(popupService, 'openComponent').mockReturnValue({
      close: vi.fn(),
      setPosition: vi.fn(),
      getPosition: vi.fn(() => undefined),
      isOpen: vi.fn(() => true),
      id: 'random-city',
    });

    const clickEvent: MapClickEvent = {
      coordinate: [2.17, 41.38],
      pixel: [100, 100],
      originalEvent: new MouseEvent('click'),
    };

    expect(() => mapController.onMapClick(clickEvent)).not.toThrow();
    expect(component.lastClick()).toEqual(clickEvent);
    expect(() => component.fitToCities()).not.toThrow();
    expect(() => component.openRandomCityComponentPopup()).not.toThrow();
    expect(openPopupSpy).toHaveBeenCalledTimes(1);
  });

  it('delegates to mapService methods once mapServicePromise resolves and handles empty hit-testing', async () => {
    const fixture = TestBed.createComponent(OpenLayersDemoComponent);
    const component = fixture.componentInstance;
    const mapController = getMapController(component);

    const mapService = fixture.debugElement.injector.get(OlMapService);
    const interactionService = fixture.debugElement.injector.get(OlInteractionService);
    const clearSelectionSpy = vi.spyOn(interactionService, 'clearSelection');

    const mockMap = {
      addLayer: vi.fn(),
      forEachFeatureAtPixel: vi.fn(),
    };
    const getMapSpy = vi.spyOn(mapService, 'getMap').mockReturnValue(mockMap as never);
    const fitExtentSpy = vi.spyOn(mapService, 'fitExtent').mockImplementation(() => undefined);
    const animateViewSpy = vi.spyOn(mapService, 'animateView').mockImplementation(() => undefined);

    const popupService = fixture.debugElement.injector.get(OlPopupService);
    vi.spyOn(popupService, 'openComponent').mockReturnValue({
      close: vi.fn(),
      setPosition: vi.fn(),
      getPosition: vi.fn(() => undefined),
      isOpen: vi.fn(() => true),
      id: 'random-city',
    });

    await new Promise((resolve) => setTimeout(resolve, 25));
    getMapSpy.mockClear();

    // Empty click clears selection and filters out webgl-perf
    mapController.onMapClick({
      coordinate: [2.17, 41.38],
      pixel: [50, 50],
      originalEvent: new MouseEvent('click'),
    });
    expect(getMapSpy).toHaveBeenCalledTimes(1);
    expect(clearSelectionSpy).toHaveBeenCalledTimes(1);

    const hitOptions = mockMap.forEachFeatureAtPixel.mock.calls[0][2] as {
      layerFilter: (layer: { get: (key: string) => unknown }) => boolean;
    };
    expect(typeof hitOptions?.layerFilter).toBe('function');
    expect(hitOptions.layerFilter({ get: (k) => (k === 'id' ? 'webgl-perf' : undefined) })).toBe(
      false,
    );
    expect(hitOptions.layerFilter({ get: (k) => (k === 'id' ? 'cities' : undefined) })).toBe(true);

    // Hit click keeps selection
    mockMap.forEachFeatureAtPixel.mockImplementation((_px: unknown, cb: () => boolean) => cb());
    mapController.onMapClick({
      coordinate: [2.17, 41.38],
      pixel: [50, 50],
      originalEvent: new MouseEvent('click'),
    });
    expect(clearSelectionSpy).toHaveBeenCalledTimes(1);

    // Error during forEachFeatureAtPixel is suppressed and clears selection
    mockMap.forEachFeatureAtPixel.mockImplementation(() => {
      throw new Error('hit detection disabled');
    });
    mapController.onMapClick({
      coordinate: [2.17, 41.38],
      pixel: [50, 50],
      originalEvent: new MouseEvent('click'),
    });
    expect(clearSelectionSpy).toHaveBeenCalledTimes(2);

    component.fitToCities();
    component.openRandomCityComponentPopup();
    expect(fitExtentSpy).toHaveBeenCalledTimes(1);
    expect(animateViewSpy).toHaveBeenCalledTimes(1);

    // Early returns when cityFeatures is empty
    component.cityFeatures.set([]);
    component.fitToCities();
    component.openRandomCityComponentPopup();
    expect(fitExtentSpy).toHaveBeenCalledTimes(1);
    expect(animateViewSpy).toHaveBeenCalledTimes(1);
  });

  it('manages view, layers, interactions, measurement, WebGL points, and feature styling', async () => {
    const fixture = TestBed.createComponent(OpenLayersDemoComponent);
    const component = fixture.componentInstance;
    const mapController = getMapController(component);

    const layerService = fixture.debugElement.injector.get(OlLayerService);
    const interactionService = fixture.debugElement.injector.get(OlInteractionService);
    const stateService = fixture.debugElement.injector.get(InteractionStateService);

    const measurementProto = Object.getPrototypeOf(
      MeasurementInteractionService.prototype,
    ) as MeasurementInteractionService;
    const startMeasuringSpy = vi
      .spyOn(measurementProto, 'startMeasuring')
      .mockImplementation(() => undefined);
    const stopMeasuringSpy = vi
      .spyOn(measurementProto, 'stopMeasuring')
      .mockImplementation(() => undefined);
    vi.spyOn(interactionService, 'enableSelect').mockImplementation(() => ({
      cleanup: vi.fn(),
    }));
    vi.spyOn(interactionService, 'enableDraw').mockImplementation(() => ({
      cleanup: vi.fn(),
      isActive: () => true,
    }));
    vi.spyOn(interactionService, 'enableModify').mockImplementation(() => ({
      cleanup: vi.fn(),
    }));
    vi.spyOn(interactionService, 'disableInteraction').mockImplementation(() => undefined);

    // View & navigation
    component.jumpTo([2.17, 41.38], 12);
    expect(component.center()).toEqual([2.17, 41.38]);

    // Basemap & layers
    mapController.onBasemapChange('osm');
    mapController.onBasemapChange('non-existent');
    mapController.onLayerVisibilityChange({ id: 'cities', visible: false });
    mapController.onLayerOpacityChange({ id: 'cities', opacity: 0.5 });
    component.toggleLayerVisibility('cities');
    component.setActiveLayer('cities');
    expect(component.activeLayerId()).toBe('cities');
    expect(component.layerVisibility()['cities']).toBeDefined();
    expect(Array.isArray(mapController.layerSwitcherItems())).toBe(true);

    // Selected city derived signals
    expect(mapController.selectedCity()).toBeNull();
    expect(mapController.selectedCityCoord()).toBeNull();
    expect(mapController.selectedCityInfo()).toBeNull();
    mapController.onSpiderfyClick(component.cityFeatures()[0]);
    expect(mapController.selectedCity()?.id).toBe('barcelona-1');
    expect(mapController.selectedCityCoord()).not.toBeNull();
    expect(mapController.selectedCityInfo()?.name).toBe('Barcelona Centro');
    component.clearSelection();

    // Interactions & lazy measurement toggles
    mapController.toggleSelect();
    mapController.toggleDraw();
    mapController.toggleModify();
    mapController.toggleMeasure();
    expect(mapController.measureActive()).toBe(true);
    await vi.waitFor(() => {
      expect(startMeasuringSpy).toHaveBeenCalledWith('LineString');
    });
    mapController.onMeasureTypeClick('Polygon');
    expect(mapController.measureType()).toBe('Polygon');
    expect(startMeasuringSpy).toHaveBeenCalledWith('Polygon');
    mapController.toggleMeasure();
    expect(mapController.measureActive()).toBe(false);
    expect(stopMeasuringSpy).toHaveBeenCalledTimes(1);
    mapController.onMeasureTypeClick('LineString');

    // Toggle when already active
    vi.spyOn(interactionService, 'isActive').mockReturnValue(true);
    mapController.toggleSelect();
    mapController.toggleDraw();
    mapController.toggleModify();
    mapController.onDrawTypeClick('Circle');
    expect(mapController.drawType()).toBe('Circle');

    // WebGL points & radius
    component.webglPointCount.set(5);
    component.generateWebGLPoints();
    expect(component.webglFeatures().length).toBe(5);
    component.onPointRadiusChange({ target: { value: '8' } } as unknown as Event);
    expect(component.webglPointRadius()).toBe(8);
    component.clearDrawnFeatures();
    expect(component.drawnCount()).toBe(0);

    // updateSelectedFeatureStyle branches (no layer, no source, no feature, hex/short-hex/rgb/invalid)
    const getLayerSpy = vi.spyOn(layerService, 'getLayer').mockReturnValue(undefined);
    component.updateSelectedFeatureStyle('f1', { name: 'Updated' });

    getLayerSpy.mockReturnValue({ getSource: () => null } as never);
    component.updateSelectedFeatureStyle('f1', { name: 'Updated' });

    getLayerSpy.mockReturnValue({ getSource: () => ({ getFeatureById: () => null }) } as never);
    component.updateSelectedFeatureStyle('f1', { name: 'Updated' });

    const props: Record<string, unknown> = {};
    const olFeature = {
      getProperties: () => props,
      set: (k: string, v: unknown) => {
        props[k] = v;
      },
      changed: vi.fn(),
    };
    getLayerSpy.mockReturnValue({
      getSource: () => ({ getFeatureById: () => olFeature }),
    } as never);
    stateService.setSelectedFeatures([
      { id: 'f1', geometry: { type: 'Point', coordinates: [0, 0] }, properties: {} },
    ]);

    component.updateSelectedFeatureStyle('f1', {
      name: 'Sketch A',
      strokeColor: '#ff0000',
      strokeWidth: 3,
      fillColor: '#0f0',
      fillOpacity: 0.5,
    });
    component.updateSelectedFeatureStyle('f1', { fillColor: 'rgb(10, 20, 30)' });
    component.updateSelectedFeatureStyle('f1', { fillColor: 'invalid-color' });
    component.updateSelectedFeatureStyle('f1', {});
    expect(olFeature.changed).toHaveBeenCalledTimes(4);

    startMeasuringSpy.mockRestore();
    stopMeasuringSpy.mockRestore();
  });

  it('cancels in-flight lazy MeasurementInteractionService start when toggled off rapidly', async () => {
    const fixture = TestBed.createComponent(OpenLayersDemoComponent);
    const mapController = getMapController(fixture.componentInstance);

    const startMeasuringSpy = vi
      .spyOn(MeasurementInteractionService.prototype, 'startMeasuring')
      .mockImplementation(() => undefined);

    // Rapidly toggle on then off before dynamic import resolves
    mapController.toggleMeasure();
    expect(mapController.measureActive()).toBe(true);
    mapController.toggleMeasure();
    expect(mapController.measureActive()).toBe(false);

    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(startMeasuringSpy).not.toHaveBeenCalled();

    startMeasuringSpy.mockRestore();
  });

  it('defaults activeLayerId to cities and webglActive to true', () => {
    const fixture = TestBed.createComponent(OpenLayersDemoComponent);
    const component = fixture.componentInstance;
    const mapController = getMapController(component);

    expect(component.activeLayerId()).toBe('cities');
    expect(component.webglActive()).toBe(true);
    expect(mapController.activeTool()).toBe('none');
    expect(mapController.activeToolHint()).toBeNull();
  });

  it('enforces exclusive tool modes and allows Select alongside Modify only in modify mode', async () => {
    const fixture = TestBed.createComponent(OpenLayersDemoComponent);
    const mapController = getMapController(fixture.componentInstance);

    const interactionService = fixture.debugElement.injector.get(OlInteractionService);
    const measurementProto = Object.getPrototypeOf(
      MeasurementInteractionService.prototype,
    ) as MeasurementInteractionService;

    const startMeasuringSpy = vi
      .spyOn(measurementProto, 'startMeasuring')
      .mockImplementation(() => undefined);
    const stopMeasuringSpy = vi
      .spyOn(measurementProto, 'stopMeasuring')
      .mockImplementation(() => undefined);
    const enableSelectSpy = vi.spyOn(interactionService, 'enableSelect').mockImplementation(() => ({
      cleanup: vi.fn(),
    }));
    const enableDrawSpy = vi.spyOn(interactionService, 'enableDraw').mockImplementation(() => ({
      cleanup: vi.fn(),
      isActive: () => true,
    }));
    const enableModifySpy = vi.spyOn(interactionService, 'enableModify').mockImplementation(() => ({
      cleanup: vi.fn(),
    }));
    const disableInteractionSpy = vi
      .spyOn(interactionService, 'disableInteraction')
      .mockImplementation(() => undefined);

    // Select -> Draw disables Select
    mapController.toggleSelect();
    expect(mapController.activeTool()).toBe('select');
    expect(mapController.selectActive()).toBe(true);
    expect(enableSelectSpy).toHaveBeenCalledTimes(1);

    mapController.toggleDraw();
    expect(mapController.activeTool()).toBe('draw');
    expect(mapController.selectActive()).toBe(false);
    expect(mapController.drawActive()).toBe(true);
    expect(disableInteractionSpy).toHaveBeenCalledWith('demo-select');
    expect(enableDrawSpy).toHaveBeenCalledTimes(1);
    expect(mapController.activeToolHint()).toBe('Click to add points, double-click to finish');

    // Changing draw shape updates hint
    mapController.onDrawTypeClick('Point');
    expect(mapController.activeToolHint()).toBe('Click on the map to place a point');
    mapController.onDrawTypeClick('Circle');
    expect(mapController.activeToolHint()).toBe('Click center, drag to size, click to finish');

    // Draw -> Modify disables Draw and enables Select + Modify
    mapController.toggleModify();
    expect(mapController.activeTool()).toBe('modify');
    expect(mapController.drawActive()).toBe(false);
    expect(mapController.modifyActive()).toBe(true);
    expect(disableInteractionSpy).toHaveBeenCalledWith('demo-draw');
    expect(enableSelectSpy).toHaveBeenCalledTimes(2);
    expect(enableModifySpy).toHaveBeenCalledTimes(1);

    // Modify -> Measure disables Modify and Select, starts Measure lazily
    mapController.toggleMeasure();
    expect(mapController.activeTool()).toBe('measure');
    expect(mapController.modifyActive()).toBe(false);
    expect(mapController.measureActive()).toBe(true);
    expect(disableInteractionSpy).toHaveBeenCalledWith('demo-modify');
    expect(disableInteractionSpy).toHaveBeenCalledWith('demo-select');
    await vi.waitFor(() => {
      expect(startMeasuringSpy).toHaveBeenCalledWith('LineString');
    });
    expect(mapController.activeToolHint()).toBe(
      'Click points to measure distance, double-click to finish',
    );

    mapController.onMeasureTypeClick('Polygon');
    expect(mapController.activeToolHint()).toBe(
      'Click corners to measure area, double-click to finish',
    );

    // Cancel exits active tool cleanly
    mapController.cancelActiveTool();
    expect(mapController.activeTool()).toBe('none');
    expect(mapController.measureActive()).toBe(false);
    expect(stopMeasuringSpy).toHaveBeenCalledTimes(1);
    expect(mapController.activeToolHint()).toBeNull();

    startMeasuringSpy.mockRestore();
    stopMeasuringSpy.mockRestore();
  });

  it('tracks generation time, FPS loop lifecycle, caution state, and clears benchmark points', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cafSpy = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);

    const fixture = TestBed.createComponent(OpenLayersDemoComponent);
    const component = fixture.componentInstance;

    expect(component.canvasCautionActive()).toBe(false);
    component.webglActive.set(false);
    component.webglPointCount.set(15000);
    expect(component.canvasCautionActive()).toBe(true);

    component.webglActive.set(true);
    expect(component.canvasCautionActive()).toBe(false);

    rafSpy.mockClear();
    rafCallbacks.length = 0;

    component.webglPointCount.set(100);
    component.generateWebGLPoints();
    expect(component.webglFeatures().length).toBe(100);
    expect(component.lastGenerationTimeMs()).toBeGreaterThanOrEqual(1);
    expect(rafSpy).toHaveBeenCalledTimes(1);

    // Simulate frames across a >500ms window to compute FPS
    const firstTick = rafCallbacks.shift()!;
    firstTick(performance.now() + 600);
    expect(component.benchmarkFps()).not.toBeNull();

    // Clear Data empties features, resets metrics, and cancels RAF
    component.clearWebGLPoints();
    expect(component.webglFeatures().length).toBe(0);
    expect(component.lastGenerationTimeMs()).toBeNull();
    expect(component.benchmarkFps()).toBeNull();
    expect(cafSpy).toHaveBeenCalled();

    // Generating again and destroying stops RAF cleanly
    component.generateWebGLPoints();
    fixture.destroy();
    expect(cafSpy).toHaveBeenCalledTimes(2);

    rafSpy.mockRestore();
    cafSpy.mockRestore();
  });

  it('hides decorative SVGs and uses accessible input borders in FeatureInspectorComponent and MapTelemetryComponent', () => {
    const inspectorFixture = TestBed.createComponent(FeatureInspectorComponent);
    inspectorFixture.componentRef.setInput('selectedFeatures', [
      { id: 'drawn-1', properties: { name: 'Zone A' } },
    ]);
    inspectorFixture.detectChanges();

    const inspectorEl = inspectorFixture.nativeElement as HTMLElement;
    const inspectorSvgs = Array.from(inspectorEl.querySelectorAll('svg'));
    expect(inspectorSvgs.length).toBeGreaterThan(0);
    for (const svg of inspectorSvgs) {
      expect(svg.getAttribute('aria-hidden')).toBe('true');
    }

    const labelInput = inspectorEl.querySelector('#fi-label');
    const strokeInput = inspectorEl.querySelector('#fi-stroke');
    const fillInput = inspectorEl.querySelector('#fi-fill');

    expect(labelInput?.classList.contains('border-base-content/10')).toBe(false);
    expect(labelInput?.classList.contains('input-bordered')).toBe(true);
    expect(strokeInput?.classList.contains('border-base-content/10')).toBe(false);
    expect(strokeInput?.classList.contains('border-border-control')).toBe(true);
    expect(fillInput?.classList.contains('border-base-content/10')).toBe(false);
    expect(fillInput?.classList.contains('border-border-control')).toBe(true);
    inspectorFixture.destroy();

    const telemetryFixture = TestBed.createComponent(MapTelemetryComponent);
    telemetryFixture.componentRef.setInput('center', [2.17, 41.38]);
    telemetryFixture.componentRef.setInput('zoom', 10);
    telemetryFixture.detectChanges();

    const telemetryEl = telemetryFixture.nativeElement as HTMLElement;
    const telemetrySvgs = Array.from(telemetryEl.querySelectorAll('svg'));
    expect(telemetrySvgs.length).toBe(2);
    for (const svg of telemetrySvgs) {
      expect(svg.getAttribute('aria-hidden')).toBe('true');
    }
    telemetryFixture.destroy();
  });

  it('pauses OlTimeService when OpenLayersMapController is destroyed and updates WebGL variables once per frame during playback', async () => {
    const { OpenLayersMapWidgetComponent } =
      await import('./widgets/openlayers-map-widget.component');
    const { OlWebGLVectorLayerComponent } = await import('@angular-helpers/openlayers/webgl');
    const WebGLVectorLayer = (await import('ol/layer/WebGLVector')).default;
    const { Component } = await import('@angular/core');

    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    const cafSpy = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);

    const updateStyleVarsSpy = vi
      .spyOn(WebGLVectorLayer.prototype, 'updateStyleVariables')
      .mockImplementation(() => undefined);

    const { withLayers } = await import('@angular-helpers/openlayers/layers');
    const { withInteractions } = await import('@angular-helpers/openlayers/interactions');

    // Override OpenLayersMapWidgetComponent template to mount only OlWebGLVectorLayerComponent
    // with the exact same [variables] binding as production
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [OpenLayersMapWidgetComponent],
      providers: [provideOpenLayers(withLayers(), withInteractions())],
    })
      .overrideComponent(OpenLayersMapWidgetComponent, {
        set: {
          imports: [OlWebGLVectorLayerComponent],
          template: `
            <ol-webgl-vector-layer
              #webglLayer
              id="webgl-perf"
              [features]="ctrl().webglFeatures()"
              [zIndex]="15"
              [flatStyle]="webglFlatStyle"
              [variables]="webglVariables()"
            />
          `,
        },
      })
      .compileComponents();

    const mapService = TestBed.inject(OlMapService);
    const mockMap = {
      addLayer: vi.fn(),
      removeLayer: vi.fn(),
      getView: () => ({ getProjection: () => ({ getCode: () => 'EPSG:3857' }) }),
    };
    vi.spyOn(mapService, 'getMap').mockReturnValue(mockMap as never);

    @Component({
      imports: [OpenLayersMapWidgetComponent],
      template: `<app-openlayers-map-widget />`,
    })
    class HostComponent {}

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    TestBed.tick();

    const widget = fixture.debugElement.children[0].componentInstance as InstanceType<
      typeof OpenLayersMapWidgetComponent
    >;
    const ctrl = (
      widget as unknown as {
        ctrl(): {
          timeSvc: {
            play(): void;
            pause(): void;
            isPlaying(): boolean;
            setTime(t: number): void;
            setUiUpdateInterval(ms: number): void;
          };
          isBrowser: { set(v: boolean): void };
          timeAnimationActive: { set(v: boolean): void };
          webglPointRadius: { set(v: number): void };
        };
      }
    ).ctrl();
    ctrl.isBrowser.set(true);
    fixture.detectChanges();
    TestBed.tick();

    // Clear initial mount variable seeding calls
    updateStyleVarsSpy.mockClear();

    const baseTime = 1_700_000_000_000;
    ctrl.timeSvc.setTime(baseTime);
    updateStyleVarsSpy.mockClear();

    ctrl.timeSvc.setUiUpdateInterval(50);
    rafCallbacks.length = 0;
    ctrl.timeAnimationActive.set(true);
    fixture.detectChanges();
    TestBed.tick();
    expect(ctrl.timeSvc.isPlaying()).toBe(true);

    // Simulate 6 frames at 60 FPS (every 16.67ms, spanning >50ms so throttled signal also fires)
    const startNow = performance.now();
    for (let i = 1; i <= 6; i++) {
      const frameCallbacks = rafCallbacks.splice(0);
      expect(frameCallbacks.length).toBeGreaterThan(0);
      for (const cb of frameCallbacks) {
        cb(startNow + i * 16.67);
      }
      fixture.detectChanges();
      TestBed.tick();
    }

    // Must be called strictly ONCE per frame (6 calls for 6 frames, not 12)
    expect(updateStyleVarsSpy).toHaveBeenCalledTimes(6);

    // Destroying the host pauses timeSvc via OpenLayersMapController teardown
    const pauseSpy = vi.spyOn(ctrl.timeSvc, 'pause');
    fixture.destroy();
    expect(pauseSpy).toHaveBeenCalled();
    expect(ctrl.timeSvc.isPlaying()).toBe(false);

    updateStyleVarsSpy.mockRestore();
    rafSpy.mockRestore();
    cafSpy.mockRestore();
  });

  it('centers map and creates user-location feature when locateMe() succeeds', async () => {
    await TestBed.configureTestingModule({
      imports: [OpenLayersDemoComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(OpenLayersDemoComponent);
    const component = fixture.componentInstance;
    const ctrl = (
      component as unknown as {
        mapController: OpenLayersMapController;
      }
    ).mapController;

    const mockPosition = {
      coords: {
        longitude: -58.38,
        latitude: -34.6,
        accuracy: 20,
      },
    } as GeolocationPosition;

    const supportedSpy = vi.spyOn(ctrl.geolocation, 'isSupported').mockReturnValue(true);
    const getCurrentSpy = vi.spyOn(ctrl.geolocation, 'getCurrent').mockImplementation(async () => {
      (ctrl.geolocation.position as unknown as { set?: (v: GeolocationPosition) => void }).set?.(
        mockPosition,
      );
      return mockPosition;
    });

    await component.locateMe();

    expect(getCurrentSpy).toHaveBeenCalledTimes(1);
    expect(component.center()).toEqual([-58.38, -34.6]);
    expect(component.zoom()).toBe(14);
    expect(component.locationError()).toBeNull();
    expect(component.locating()).toBe(false);

    supportedSpy.mockRestore();
    getCurrentSpy.mockRestore();
  });

  it('sets locationError and clears locating when locateMe() fails', async () => {
    await TestBed.configureTestingModule({
      imports: [OpenLayersDemoComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(OpenLayersDemoComponent);
    const component = fixture.componentInstance;
    const ctrl = (
      component as unknown as {
        mapController: OpenLayersMapController;
      }
    ).mapController;

    const supportedSpy = vi.spyOn(ctrl.geolocation, 'isSupported').mockReturnValue(true);
    const getCurrentSpy = vi
      .spyOn(ctrl.geolocation, 'getCurrent')
      .mockRejectedValue(new Error('Permission denied'));

    await component.locateMe();

    expect(component.locationError()).toBe('Permission denied');
    expect(component.locating()).toBe(false);

    supportedSpy.mockRestore();
    getCurrentSpy.mockRestore();
  });
});
