import {
  Component,
  Directive,
  provideZonelessChangeDetection,
  signal,
  viewChild,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OlMapComponent,
  OlMapService,
  provideOpenLayers,
  type Coordinate,
  type Feature,
} from '@angular-helpers/openlayers/core';
import {
  OlLayerService,
  OlVectorLayerComponent,
  provideMapLayers,
  withLayers,
} from '@angular-helpers/openlayers/layers';
import {
  OlControlService,
  OlRotateControlComponent,
  OlZoomControlComponent,
  provideMapControls,
  withControls,
} from '@angular-helpers/openlayers/controls';
import {
  OlInteractionService,
  OlSelectInteractionComponent,
  provideMapInteractions,
  withDrawInteraction,
  withInteractions,
  withModifyInteraction,
  withSelectInteraction,
} from '@angular-helpers/openlayers/interactions';
import {
  OlPopupComponent,
  OlPopupService,
  provideMapOverlays,
  withOverlays,
} from '@angular-helpers/openlayers/overlays';

@Directive({
  selector: '[olTestScopedMapFeatures]',
  providers: [
    provideMapLayers(),
    provideMapControls(),
    provideMapInteractions(),
    provideMapOverlays(),
  ],
})
class TestScopedMapFeaturesDirective {}

@Component({
  selector: 'ol-test-multi-map-host',
  imports: [
    OlMapComponent,
    OlVectorLayerComponent,
    OlZoomControlComponent,
    OlRotateControlComponent,
    OlPopupComponent,
    TestScopedMapFeaturesDirective,
  ],
  template: `
    @if (showFirst()) {
      <ol-map
        #firstMap
        olTestScopedMapFeatures
        [useRootService]="false"
        [center]="[0, 0]"
        [zoom]="4"
        [minZoom]="2"
        [maxZoom]="10"
        [enableRotation]="false"
      >
        <ol-vector-layer id="first-layer" [features]="firstFeatures" />
        <ol-zoom-control />
        <ol-rotate-control />
        <ol-popup [position]="firstPopupPos">First Popup</ol-popup>
      </ol-map>
    }
    <ol-map
      #secondMap
      olTestScopedMapFeatures
      [useRootService]="false"
      [center]="[10, 20]"
      [zoom]="6"
    >
      <ol-vector-layer id="second-layer" [features]="secondFeatures" />
      <ol-zoom-control />
      <ol-rotate-control />
      <ol-popup [position]="secondPopupPos">Second Popup</ol-popup>
    </ol-map>
  `,
})
class MultiMapHostComponent {
  readonly showFirst = signal(true);
  readonly firstMap = viewChild<OlMapComponent>('firstMap');
  readonly secondMap = viewChild<OlMapComponent>('secondMap');

  readonly firstFeatures: Feature[] = [
    { id: 'f1', geometry: { type: 'Point', coordinates: [0, 0] } },
  ];
  readonly secondFeatures: Feature[] = [
    { id: 'f2', geometry: { type: 'Point', coordinates: [10, 20] } },
  ];
  readonly firstPopupPos: Coordinate = [0, 0];
  readonly secondPopupPos: Coordinate = [1000, 2000];
}

@Component({
  selector: 'ol-test-quick-start-host',
  imports: [
    OlMapComponent,
    OlVectorLayerComponent,
    OlZoomControlComponent,
    OlSelectInteractionComponent,
  ],
  template: `
    <ol-map #map [center]="[-3.7038, 40.4168]" [zoom]="6">
      <ol-vector-layer id="markers" [features]="features" />
      <ol-select-interaction id="declarative-select" [layers]="['markers']" />
      <ol-zoom-control />
    </ol-map>
  `,
})
class QuickStartHostComponent {
  readonly map = viewChild<OlMapComponent>('map');
  readonly features: Feature[] = [
    { id: 'madrid', geometry: { type: 'Point', coordinates: [-3.7038, 40.4168] } },
  ];
}

@Component({
  selector: 'ol-test-auto-multi-map-host',
  imports: [OlMapComponent],
  template: `
    @if (showFirst()) {
      <ol-map #firstMap [center]="[0, 0]" [zoom]="4" />
    }
    <ol-map #secondMap [center]="[10, 20]" [zoom]="6" />
  `,
})
class AutoMultiMapHostComponent {
  readonly showFirst = signal(true);
  readonly firstMap = viewChild<OlMapComponent>('firstMap');
  readonly secondMap = viewChild<OlMapComponent>('secondMap');
}

describe('Multi-map scoping and root auto-bridging integration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('auto-bridges default <ol-map> to root OlMapService so Quick Start layers, interactions, controls, and popups attach without [useRootService]="true"', async () => {
    TestBed.configureTestingModule({
      imports: [QuickStartHostComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideOpenLayers(
          withLayers(),
          withControls(),
          withInteractions(),
          withSelectInteraction('main-select', { multi: true, exclusive: false }),
          withDrawInteraction('main-draw', {
            type: 'Point',
            source: 'markers',
            exclusive: false,
          }),
          withModifyInteraction('main-modify', { source: 'markers', exclusive: false }),
          withOverlays(),
        ),
      ],
    });

    // Queue programmatic calls BEFORE <ol-map> renders to verify onReady replay
    const controlSvc = TestBed.inject(OlControlService);
    const popupSvc = TestBed.inject(OlPopupService);
    const customEl = document.createElement('div');
    controlSvc.addCustomControl(customEl, 'top-left');
    popupSvc.open({ id: 'welcome-popup', position: [-3.7038, 40.4168], content: 'Hello Madrid' });

    const fixture = TestBed.createComponent(QuickStartHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    const rootMapSvc = TestBed.inject(OlMapService);
    const layerSvc = TestBed.inject(OlLayerService);
    const interactionSvc = TestBed.inject(OlInteractionService);

    const mapCmp = fixture.componentInstance.map()!;
    const olMap = rootMapSvc.getMap()!;
    expect(olMap).toBeTruthy();
    expect(mapCmp.mapService).toBe(rootMapSvc);

    // Declarative vector layer attached to the root-bridged OpenLayers map
    expect(layerSvc.getLayer('markers')).toBeDefined();
    expect(olMap.getLayers().getLength()).toBe(1);

    // Declarative zoom control + programmatic custom control attached
    expect(olMap.getControls().getLength()).toBe(2);

    // Programmatic popup attached
    expect(olMap.getOverlays().getLength()).toBe(1);

    // Wait for lazy draw & modify interaction dynamic imports to attach
    await vi.waitFor(() => {
      const ids = interactionSvc.activeInteractions().map((i) => i.id);
      expect(ids).toContain('main-select');
      expect(ids).toContain('declarative-select');
      expect(ids).toContain('main-draw');
      expect(ids).toContain('main-modify');
    });

    fixture.destroy();
    expect(rootMapSvc.getMap()).toBeNull();
  });

  it('isolates layers, controls, popups, and feature services per enclosing <ol-map> with [useRootService]="false" and survives destroying the first map', async () => {
    TestBed.configureTestingModule({
      imports: [MultiMapHostComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideOpenLayers(withLayers(), withControls(), withInteractions(), withOverlays()),
      ],
    });

    const fixture = TestBed.createComponent(MultiMapHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const rootMapSvc = TestBed.inject(OlMapService);
    expect(rootMapSvc.getMap()).toBeNull();

    const host = fixture.componentInstance;
    const firstMapCmp = host.firstMap()!;
    const secondMapCmp = host.secondMap()!;

    expect(firstMapCmp).toBeDefined();
    expect(secondMapCmp).toBeDefined();
    expect(firstMapCmp.mapService).not.toBe(secondMapCmp.mapService);

    const firstMap = firstMapCmp.mapService.getMap()!;
    const secondMap = secondMapCmp.mapService.getMap()!;
    expect(firstMap).toBeTruthy();
    expect(secondMap).toBeTruthy();
    expect(firstMap).not.toBe(secondMap);

    // Scoped services on each <ol-map> element injector are distinct
    const mapDebugElements = fixture.debugElement.children;
    const firstLayerSvc = mapDebugElements[0].injector.get(OlLayerService);
    const secondLayerSvc = mapDebugElements[1].injector.get(OlLayerService);
    const firstControlSvc = mapDebugElements[0].injector.get(OlControlService);
    const secondControlSvc = mapDebugElements[1].injector.get(OlControlService);
    const firstInteractionSvc = mapDebugElements[0].injector.get(OlInteractionService);
    const secondInteractionSvc = mapDebugElements[1].injector.get(OlInteractionService);
    const firstPopupSvc = mapDebugElements[0].injector.get(OlPopupService);
    const secondPopupSvc = mapDebugElements[1].injector.get(OlPopupService);

    expect(firstLayerSvc).not.toBe(secondLayerSvc);
    expect(firstControlSvc).not.toBe(secondControlSvc);
    expect(firstInteractionSvc).not.toBe(secondInteractionSvc);
    expect(firstPopupSvc).not.toBe(secondPopupSvc);

    // Projected layers attached only to their enclosing map
    expect(firstLayerSvc.getLayer('first-layer')).toBeDefined();
    expect(firstLayerSvc.getLayer('second-layer')).toBeUndefined();
    expect(secondLayerSvc.getLayer('second-layer')).toBeDefined();
    expect(secondLayerSvc.getLayer('first-layer')).toBeUndefined();
    expect(firstMap.getLayers().getLength()).toBe(1);
    expect(secondMap.getLayers().getLength()).toBe(1);

    // Projected controls (zoom + rotate) attached only to their enclosing map
    expect(firstMap.getControls().getLength()).toBe(2);
    expect(secondMap.getControls().getLength()).toBe(2);

    // Projected popups attached only to their enclosing map
    expect(firstMap.getOverlays().getLength()).toBe(1);
    expect(secondMap.getOverlays().getLength()).toBe(1);

    // Destroy the first map and verify the second remains fully operational
    const firstMapService = firstMapCmp.mapService;
    host.showFirst.set(false);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(firstMapService.getMap()).toBeNull();
    expect(rootMapSvc.getMap()).toBeNull();
    expect(secondMapCmp.mapService.getMap()).toBe(secondMap);
    expect(secondMap.getLayers().getLength()).toBe(1);
    expect(secondMap.getControls().getLength()).toBe(2);
    expect(secondMap.getOverlays().getLength()).toBe(1);

    // Second map view still responds to changes
    secondMap.getView().setZoom(8);
    expect(secondMap.getView().getZoom()).toBe(8);
  });

  it('prevents a second default <ol-map> from overwriting the root OlMapService, warns in dev mode, and survives first-map destruction', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    TestBed.configureTestingModule({
      imports: [AutoMultiMapHostComponent],
      providers: [provideZonelessChangeDetection(), provideOpenLayers()],
    });

    const fixture = TestBed.createComponent(AutoMultiMapHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    const rootMapSvc = TestBed.inject(OlMapService);
    const host = fixture.componentInstance;
    const firstMapCmp = host.firstMap()!;
    const secondMapCmp = host.secondMap()!;

    const firstMap = firstMapCmp.mapService.getMap()!;
    const secondMap = secondMapCmp.mapService.getMap()!;

    expect(firstMapCmp.mapService).toBe(rootMapSvc);
    expect(secondMapCmp.mapService).not.toBe(rootMapSvc);
    expect(rootMapSvc.getMap()).toBe(firstMap);
    expect(secondMap).toBeTruthy();
    expect(secondMap).not.toBe(firstMap);
    expect(warnSpy).toHaveBeenCalledTimes(1);

    // Destroy the first map: root service is cleared while second map remains active
    host.showFirst.set(false);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(rootMapSvc.getMap()).toBeNull();
    expect(secondMapCmp.mapService.getMap()).toBe(secondMap);
  });
});
