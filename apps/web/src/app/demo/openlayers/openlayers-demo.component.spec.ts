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

    expect(() => component.onMapClick(clickEvent)).not.toThrow();
    expect(component.lastClick()).toEqual(clickEvent);
    expect(() => component.fitToCities()).not.toThrow();
    expect(() => component.openRandomCityComponentPopup()).not.toThrow();
    expect(openPopupSpy).toHaveBeenCalledTimes(1);
  });

  it('delegates to mapService methods once mapServicePromise resolves and handles empty hit-testing', async () => {
    const fixture = TestBed.createComponent(OpenLayersDemoComponent);
    const component = fixture.componentInstance;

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

    // Empty click clears selection
    component.onMapClick({
      coordinate: [2.17, 41.38],
      pixel: [50, 50],
      originalEvent: new MouseEvent('click'),
    });
    expect(getMapSpy).toHaveBeenCalledTimes(1);
    expect(clearSelectionSpy).toHaveBeenCalledTimes(1);

    // Hit click keeps selection
    mockMap.forEachFeatureAtPixel.mockImplementation((_px: unknown, cb: () => boolean) => cb());
    component.onMapClick({
      coordinate: [2.17, 41.38],
      pixel: [50, 50],
      originalEvent: new MouseEvent('click'),
    });
    expect(clearSelectionSpy).toHaveBeenCalledTimes(1);

    // Error during forEachFeatureAtPixel is suppressed and clears selection
    mockMap.forEachFeatureAtPixel.mockImplementation(() => {
      throw new Error('hit detection disabled');
    });
    component.onMapClick({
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

  it('manages view, layers, interactions, measurement, WebGL points, and feature styling', () => {
    const fixture = TestBed.createComponent(OpenLayersDemoComponent);
    const component = fixture.componentInstance;

    const layerService = fixture.debugElement.injector.get(OlLayerService);
    const interactionService = fixture.debugElement.injector.get(OlInteractionService);
    const stateService = fixture.debugElement.injector.get(InteractionStateService);
    const measurementService = fixture.debugElement.injector.get(MeasurementInteractionService);

    vi.spyOn(measurementService, 'startMeasuring').mockImplementation(() => undefined);
    vi.spyOn(measurementService, 'stopMeasuring').mockImplementation(() => undefined);
    vi.spyOn(interactionService, 'enableSelect').mockImplementation(() => undefined);
    vi.spyOn(interactionService, 'enableDraw').mockImplementation(() => undefined);
    vi.spyOn(interactionService, 'enableModify').mockImplementation(() => undefined);
    vi.spyOn(interactionService, 'disableInteraction').mockImplementation(() => undefined);

    // View & navigation
    component.onViewChange({ center: [-3.7, 40.42], zoom: 10 });
    expect(component.center()).toEqual([-3.7, 40.42]);
    expect(component.zoom()).toBe(10);

    component.jumpTo([2.17, 41.38], 12);
    expect(component.center()).toEqual([2.17, 41.38]);

    // Basemap & layers
    component.onBasemapChange('osm');
    component.onBasemapChange('non-existent');
    component.onLayerVisibilityChange({ id: 'cities', visible: false });
    component.onLayerOpacityChange({ id: 'cities', opacity: 0.5 });
    component.toggleLayerVisibility('cities');
    component.setActiveLayer('cities');
    expect(component.activeLayerId()).toBe('cities');
    expect(component.layerVisibility()['cities']).toBeDefined();
    expect(Array.isArray(component.layerSwitcherItems())).toBe(true);

    // Selected city derived signals
    expect(component.selectedCity()).toBeNull();
    expect(component.selectedCityCoord()).toBeNull();
    expect(component.selectedCityInfo()).toBeNull();
    component.onSpiderfyClick(component.cityFeatures()[0]);
    expect(component.selectedCity()?.id).toBe('barcelona-1');
    expect(component.selectedCityCoord()).not.toBeNull();
    expect(component.selectedCityInfo()?.name).toBe('Barcelona Centro');
    component.clearSelection();

    // Interactions & measurement toggles
    component.toggleSelect();
    component.toggleDraw();
    component.toggleModify();
    component.toggleMeasure();
    expect(component.measureActive()).toBe(true);
    component.onMeasureTypeClick('Polygon');
    expect(component.measureType()).toBe('Polygon');
    component.toggleMeasure();
    expect(component.measureActive()).toBe(false);
    component.onMeasureTypeClick('LineString');

    // Toggle when already active
    vi.spyOn(interactionService, 'isActive').mockReturnValue(true);
    component.toggleSelect();
    component.toggleDraw();
    component.toggleModify();
    component.onDrawTypeClick('Circle');
    expect(component.drawType()).toBe('Circle');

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
    expect(strokeInput?.classList.contains('border-base-content/40')).toBe(true);
    expect(fillInput?.classList.contains('border-base-content/10')).toBe(false);
    expect(fillInput?.classList.contains('border-base-content/40')).toBe(true);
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
});
