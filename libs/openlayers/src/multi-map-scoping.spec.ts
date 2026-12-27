import {
  Component,
  Directive,
  provideZonelessChangeDetection,
  signal,
  viewChild,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import {
  OlMapComponent,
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
  provideMapInteractions,
  withInteractions,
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
    <ol-map #secondMap olTestScopedMapFeatures [center]="[10, 20]" [zoom]="6">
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

describe('Multi-map scoping integration', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('isolates layers, controls, popups, and feature services per enclosing <ol-map> and survives destroying the first map', async () => {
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
    expect(secondMapCmp.mapService.getMap()).toBe(secondMap);
    expect(secondMap.getLayers().getLength()).toBe(1);
    expect(secondMap.getControls().getLength()).toBe(2);
    expect(secondMap.getOverlays().getLength()).toBe(1);

    // Second map view still responds to changes
    secondMap.getView().setZoom(8);
    expect(secondMap.getView().getZoom()).toBe(8);
  });
});
