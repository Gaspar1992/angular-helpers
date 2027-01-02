import { Component, signal, viewChildren } from '@angular/core';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import OLMap from 'ol/Map';
import Interaction from 'ol/interaction/Interaction';
import DoubleClickZoom from 'ol/interaction/DoubleClickZoom';
import DragPan from 'ol/interaction/DragPan';
import DragRotate from 'ol/interaction/DragRotate';
import DragZoom from 'ol/interaction/DragZoom';
import KeyboardPan from 'ol/interaction/KeyboardPan';
import KeyboardZoom from 'ol/interaction/KeyboardZoom';
import MouseWheelZoom from 'ol/interaction/MouseWheelZoom';
import PinchRotate from 'ol/interaction/PinchRotate';
import PinchZoom from 'ol/interaction/PinchZoom';
import { transform, transformExtent } from 'ol/proj';
import { render } from '@angular-helpers/testing';
import { OlMapComponent, type MapClickEvent, type MapPointerEvent } from './map.component';
import { OlMapService } from '../services/map.service';
import { OlZoneHelper } from '../services/zone-helper.service';
import type { Extent, ViewState } from '../models/types';

describe('OlMapComponent', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  it('should initialize map, view, and set map in mapService on render', async () => {
    const { component, fixture } = await render(OlMapComponent, {
      providers: [OlMapService, OlZoneHelper],
      inputs: {
        center: [0, 0],
        zoom: 4,
        rotation: 0,
        projection: 'EPSG:3857',
        coordinateProjection: 'EPSG:4326',
      },
    });

    expect(component).toBeTruthy();
    const mapService = fixture.debugElement.injector.get(OlMapService);
    const map = mapService.getMap();
    expect(map).toBeDefined();
    expect(map?.getView().getZoom()).toBe(4);
  });

  it('should react to input changes for center, zoom, and rotation', async () => {
    const { fixture } = await render(OlMapComponent, {
      providers: [OlMapService, OlZoneHelper],
      inputs: {
        center: [0, 0],
        zoom: 2,
        rotation: 0,
        projection: 'EPSG:3857',
        coordinateProjection: 'EPSG:4326',
      },
    });

    const mapService = fixture.debugElement.injector.get(OlMapService);
    const map = mapService.getMap()!;
    const view = map.getView();

    // Update zoom
    fixture.componentRef.setInput('zoom', 6);
    fixture.detectChanges();
    expect(view.getZoom()).toBe(6);

    // Update rotation
    fixture.componentRef.setInput('rotation', Math.PI / 4);
    fixture.detectChanges();
    expect(view.getRotation()).toBeCloseTo(Math.PI / 4, 4);

    // Update center
    fixture.componentRef.setInput('center', [10, 20]);
    fixture.detectChanges();
    const center = view.getCenter()!;
    expect(center).toBeDefined();
  });

  it('should emit mapClick and mapDblClick events when clicked', async () => {
    let clickEvent: MapClickEvent | null = null;
    let dblClickEvent: MapClickEvent | null = null;

    const { fixture } = await render(OlMapComponent, {
      providers: [OlMapService, OlZoneHelper],
      inputs: {
        center: [0, 0],
        zoom: 2,
        projection: 'EPSG:3857',
        coordinateProjection: 'EPSG:4326',
      },
      outputs: {
        mapClick: (e: MapClickEvent) => (clickEvent = e),
        mapDblClick: (e: MapClickEvent) => (dblClickEvent = e),
      },
    });

    const mapService = fixture.debugElement.injector.get(OlMapService);
    const map = mapService.getMap()!;

    // Simulate click event on map
    map.dispatchEvent({
      type: 'click',
      coordinate: [0, 0],
      pixel: [100, 100],
    } as any);

    expect(clickEvent).toBeDefined();
    expect(clickEvent!.pixel).toEqual([100, 100]);

    // Simulate dblclick event on map
    map.dispatchEvent({
      type: 'dblclick',
      coordinate: [0, 0],
      pixel: [200, 200],
    } as any);

    expect(dblClickEvent).toBeDefined();
    expect(dblClickEvent!.pixel).toEqual([200, 200]);
  });

  it('should emit viewChange when center or resolution changes', async () => {
    const viewChanges: ViewState[] = [];

    const { fixture } = await render(OlMapComponent, {
      providers: [OlMapService, OlZoneHelper],
      inputs: {
        center: [0, 0],
        zoom: 2,
        projection: 'EPSG:3857',
        coordinateProjection: 'EPSG:4326',
      },
      outputs: {
        viewChange: (e: ViewState) => viewChanges.push(e),
      },
    });

    const mapService = fixture.debugElement.injector.get(OlMapService);
    const map = mapService.getMap()!;
    const view = map.getView();

    // Trigger center change
    view.setCenter([1000, 1000]);
    expect(viewChanges.length).toBeGreaterThan(0);

    // Trigger resolution change
    view.setResolution(100);
    expect(mapService.resolution()).toBe(100);
  });

  it('should clean up map and observers on destroy', async () => {
    const { fixture } = await render(OlMapComponent, {
      providers: [OlMapService, OlZoneHelper],
      inputs: {
        center: [0, 0],
        zoom: 2,
      },
    });

    const mapService = fixture.debugElement.injector.get(OlMapService);
    expect(mapService.getMap()).toBeDefined();

    fixture.destroy();
    expect(mapService.getMap()).toBeNull();
  });

  it('should auto-bridge to an unclaimed parent OlMapService by default and initialize without default controls', async () => {
    const { component, fixture } = await render(OlMapComponent, {
      providers: [OlMapService, OlZoneHelper],
      inputs: {
        center: [0, 0],
        zoom: 2,
      },
    });

    const parentMapService = TestBed.inject(OlMapService);
    const componentMapService = fixture.debugElement.injector.get(OlMapService);

    expect(componentMapService).not.toBe(parentMapService);
    expect(component.mapService).toBe(parentMapService);

    const map = parentMapService.getMap();
    expect(map).toBeTruthy();
    expect(componentMapService.getMap()).toBe(map);
    expect(map?.getControls().getLength()).toBe(0);

    // Resolution and view state stay synchronized between local and parent services
    map!.getView().setResolution(50);
    expect(componentMapService.resolution()).toBe(50);
    expect(parentMapService.resolution()).toBe(50);

    fixture.destroy();
    expect(parentMapService.getMap()).toBeNull();
    expect(componentMapService.getMap()).toBeNull();
  });

  it('should isolate OlMapService per component when useRootService is false', async () => {
    const { component, fixture } = await render(OlMapComponent, {
      providers: [OlMapService, OlZoneHelper],
      inputs: {
        center: [0, 0],
        zoom: 2,
        useRootService: false,
      },
    });

    const parentMapService = TestBed.inject(OlMapService);
    const componentMapService = fixture.debugElement.injector.get(OlMapService);

    expect(componentMapService).not.toBe(parentMapService);
    expect(component.mapService).toBe(componentMapService);
    expect(parentMapService.getMap()).toBeNull();

    const map = componentMapService.getMap();
    expect(map).toBeTruthy();
    expect(map?.getControls().getLength()).toBe(0);
  });

  it('should share parent OlMapService instance when useRootService is true', async () => {
    const { component, fixture } = await render(OlMapComponent, {
      providers: [OlMapService, OlZoneHelper],
      inputs: {
        center: [0, 0],
        zoom: 2,
        useRootService: true,
      },
    });

    const parentMapService = TestBed.inject(OlMapService);
    const componentMapService = fixture.debugElement.injector.get(OlMapService);

    expect(component.mapService).toBe(parentMapService);
    const map = parentMapService.getMap();
    expect(map).toBeTruthy();
    expect(componentMapService.getMap()).toBe(map);
    expect(map?.getControls().getLength()).toBe(0);

    fixture.destroy();
    expect(parentMapService.getMap()).toBeNull();
    expect(componentMapService.getMap()).toBeNull();
  });

  describe('multi-map isolation', () => {
    @Component({
      selector: 'ol-test-two-maps-host',
      imports: [OlMapComponent],
      template: `
        @if (showFirst()) {
          <ol-map [center]="[0, 0]" [zoom]="3" />
        }
        <ol-map [center]="[10, 20]" [zoom]="7" />
      `,
    })
    class TwoMapsHostComponent {
      readonly showFirst = signal(true);
      readonly maps = viewChildren(OlMapComponent);
    }

    @Component({
      selector: 'ol-test-two-isolated-maps-host',
      imports: [OlMapComponent],
      template: `
        @if (showFirst()) {
          <ol-map [useRootService]="false" [center]="[0, 0]" [zoom]="3" />
        }
        <ol-map [useRootService]="false" [center]="[10, 20]" [zoom]="7" />
      `,
    })
    class TwoIsolatedMapsHostComponent {
      readonly showFirst = signal(true);
      readonly maps = viewChildren(OlMapComponent);
    }

    @Component({
      selector: 'ol-test-root-override-host',
      imports: [OlMapComponent],
      template: `
        @if (showFirst()) {
          <ol-map [useRootService]="true" [center]="[0, 0]" [zoom]="3" />
        }
        <ol-map [useRootService]="true" [center]="[10, 20]" [zoom]="7" />
      `,
    })
    class RootOverrideMapsHostComponent {
      readonly showFirst = signal(true);
      readonly maps = viewChildren(OlMapComponent);
    }

    it('should bridge first map to root OlMapService, isolate second map with a dev warning, and keep the second operational when the first is destroyed', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const { component, fixture } = await render(TwoMapsHostComponent, {
        providers: [OlMapService, OlZoneHelper],
      });

      const rootMapService = TestBed.inject(OlMapService);
      const [firstCmp, secondCmp] = component.maps();
      expect(firstCmp).toBeDefined();
      expect(secondCmp).toBeDefined();

      // First map claims root OlMapService; second map stays isolated on its local OlMapService
      expect(firstCmp.mapService).toBe(rootMapService);
      expect(secondCmp.mapService).not.toBe(rootMapService);
      expect(firstCmp.mapService).not.toBe(secondCmp.mapService);

      const firstMap = firstCmp.mapService.getMap()!;
      const secondMap = secondCmp.mapService.getMap()!;
      expect(firstMap).toBeTruthy();
      expect(secondMap).toBeTruthy();
      expect(firstMap).not.toBe(secondMap);
      expect(rootMapService.getMap()).toBe(firstMap);
      expect(firstMap.getView().getZoom()).toBe(3);
      expect(secondMap.getView().getZoom()).toBe(7);

      // Second map emits dev-mode warning guiding developers to [useRootService]="false" and provideMap*()
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0][0]).toContain('[useRootService]="false"');
      expect(warnSpy.mock.calls[0][0]).toContain('provideMap');

      // Register a pending callback on the surviving OlMapService to verify destroy doesn't disturb other instances
      const survivingSpy = vi.fn();
      secondCmp.mapService.onReady(survivingSpy);
      expect(survivingSpy).toHaveBeenCalledWith(secondMap);

      const firstMapService = firstCmp.mapService;
      component.showFirst.set(false);
      fixture.detectChanges();
      await fixture.whenStable();

      expect(firstMapService.getMap()).toBeNull();
      expect(rootMapService.getMap()).toBeNull();
      expect(secondCmp.mapService.getMap()).toBe(secondMap);

      // Second map view and listeners remain operational
      secondMap.getView().setResolution(42);
      expect(secondCmp.mapService.resolution()).toBe(42);
    });

    it('should keep root OlMapService null when [useRootService]="false" on all maps', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const { component } = await render(TwoIsolatedMapsHostComponent, {
        providers: [OlMapService, OlZoneHelper],
      });

      const rootMapService = TestBed.inject(OlMapService);
      expect(rootMapService.getMap()).toBeNull();
      expect(warnSpy).not.toHaveBeenCalled();

      const [firstCmp, secondCmp] = component.maps();
      expect(firstCmp.mapService).not.toBe(secondCmp.mapService);
      expect(firstCmp.mapService.getMap()).toBeTruthy();
      expect(secondCmp.mapService.getMap()).toBeTruthy();
    });

    it('should not clear parent OlMapService on destroy if another map currently owns it', async () => {
      const { component, fixture } = await render(RootOverrideMapsHostComponent, {
        providers: [OlMapService, OlZoneHelper],
      });

      const rootMapService = TestBed.inject(OlMapService);
      const [, secondCmp] = component.maps();
      const secondMap = secondCmp.mapService.getMap()!;
      expect(rootMapService.getMap()).toBe(secondMap);

      // Destroying the first map must NOT clear rootMapService because secondMap now owns it
      component.showFirst.set(false);
      fixture.detectChanges();
      await fixture.whenStable();

      expect(rootMapService.getMap()).toBe(secondMap);
    });
  });

  describe('mapReady output and view constraints', () => {
    it('should emit mapReady once inside Angular with the initialized OLMap', async () => {
      const readyMaps: OLMap[] = [];
      const zoneHelper = {
        runOutsideAngular: vi.fn(<T>(fn: () => T): T => fn()),
        runInsideAngular: vi.fn(<T>(fn: () => T): T => fn()),
      };

      const { component } = await render(OlMapComponent, {
        providers: [OlMapService, { provide: OlZoneHelper, useValue: zoneHelper }],
        inputs: {
          center: [0, 0],
          zoom: 5,
        },
        outputs: {
          mapReady: (map: OLMap) => readyMaps.push(map),
        },
      });

      expect(readyMaps).toHaveLength(1);
      expect(readyMaps[0]).toBe(component.mapService.getMap());
      expect(zoneHelper.runInsideAngular).toHaveBeenCalledTimes(1);
    });

    it('should not enter Angular during initMap when mapReady and viewChange have no subscribers', async () => {
      const zoneHelper = {
        runOutsideAngular: vi.fn(<T>(fn: () => T): T => fn()),
        runInsideAngular: vi.fn(<T>(fn: () => T): T => fn()),
      };

      await render(OlMapComponent, {
        providers: [OlMapService, { provide: OlZoneHelper, useValue: zoneHelper }],
        inputs: {
          center: [0, 0],
          zoom: 5,
        },
      });

      expect(zoneHelper.runInsideAngular).not.toHaveBeenCalled();
    });

    it('should configure minZoom, maxZoom, transformed extent, and enableRotation on View and sync minZoom/maxZoom reactively', async () => {
      const wgs84Extent: Extent = [-10, 35, 5, 45];
      const expectedProjectedExtent = transformExtent(wgs84Extent, 'EPSG:4326', 'EPSG:3857');

      const { component, fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 40],
          zoom: 6,
          minZoom: 4,
          maxZoom: 14,
          extent: wgs84Extent,
          enableRotation: false,
          projection: 'EPSG:3857',
          coordinateProjection: 'EPSG:4326',
        },
      });

      const view = component.mapService.getMap()!.getView();
      expect(view.getMinZoom()).toBe(4);
      expect(view.getMaxZoom()).toBe(14);

      // Rotation is disabled when enableRotation is false
      view.setRotation(1);
      expect(view.getRotation()).toBe(0);

      // Extent is transformed from EPSG:4326 to EPSG:3857 and constrains the view center
      const constrained = view.getConstrainedCenter([0, 0])!;
      expect(constrained[1]).toBeGreaterThanOrEqual(expectedProjectedExtent[1] - 1);
      expect(constrained[1]).toBeLessThanOrEqual(expectedProjectedExtent[3] + 1);

      // Reactive minZoom and maxZoom updates
      fixture.componentRef.setInput('minZoom', 5);
      fixture.componentRef.setInput('maxZoom', 12);
      fixture.detectChanges();

      expect(view.getMinZoom()).toBe(5);
      expect(view.getMaxZoom()).toBe(12);
    });

    it('should pass extent without transforming when coordinateProjection matches projection', async () => {
      const nativeExtent: Extent = [-1000, -1000, 1000, 1000];

      const { component } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 4,
          extent: nativeExtent,
          projection: 'EPSG:3857',
          coordinateProjection: 'EPSG:3857',
        },
      });

      const view = component.mapService.getMap()!.getView();
      const constrained = view.getConstrainedCenter([5000, 5000])!;
      expect(constrained[0]).toBeLessThanOrEqual(1000);
      expect(constrained[1]).toBeLessThanOrEqual(1000);
    });
  });

  describe('view update coalescing and zone gating', () => {
    function createRafController() {
      let nextId = 1;
      const pending = new Map<number, FrameRequestCallback>();

      const rafMock = vi.fn((cb: FrameRequestCallback): number => {
        const id = nextId++;
        pending.set(id, cb);
        return id;
      });
      const cancelRafMock = vi.fn((id: number): void => {
        pending.delete(id);
      });

      vi.stubGlobal('requestAnimationFrame', rafMock);
      vi.stubGlobal('cancelAnimationFrame', cancelRafMock);

      const flush = () => {
        const entries = Array.from(pending.entries());
        pending.clear();
        for (const [, cb] of entries) {
          cb(16);
        }
      };

      return { rafMock, cancelRafMock, pending, flush };
    }

    it('should coalesce center, resolution, and rotation changes into one rAF and one zone entry when observed', async () => {
      const { rafMock, flush } = createRafController();
      const viewChanges: ViewState[] = [];

      const { component, fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 2,
          rotation: 0,
          projection: 'EPSG:3857',
          coordinateProjection: 'EPSG:4326',
        },
        outputs: {
          viewChange: (e: ViewState) => viewChanges.push(e),
        },
      });

      const mapService = fixture.debugElement.injector.get(OlMapService);
      const zoneHelper = fixture.debugElement.injector.get(OlZoneHelper);
      const map = mapService.getMap()!;
      const view = map.getView();

      // Isolate OlMapComponent rAF scheduling from OpenLayers' internal render loop
      vi.spyOn(map, 'render').mockImplementation(() => {});
      flush();

      // Initial viewChange emitted synchronously during initMap
      expect(viewChanges).toHaveLength(1);

      let insideAngularDepth = 0;
      const runInsideSpy = vi
        .spyOn(zoneHelper, 'runInsideAngular')
        .mockImplementation(<T>(fn: () => T): T => {
          insideAngularDepth++;
          try {
            return fn();
          } finally {
            insideAngularDepth--;
          }
        });

      const updateViewStateDepths: number[] = [];
      const originalUpdateViewState = mapService.updateViewState.bind(mapService);
      const updateViewStateSpy = vi
        .spyOn(mapService, 'updateViewState')
        .mockImplementation((center, zoom, rotation) => {
          updateViewStateDepths.push(insideAngularDepth);
          originalUpdateViewState(center, zoom, rotation);
        });

      const getExternalSpy = vi.spyOn(
        component as unknown as { getExternalCoordinate: (coord: number[]) => [number, number] },
        'getExternalCoordinate',
      );

      rafMock.mockClear();
      viewChanges.length = 0;

      // Fire all three view events within the same animation frame
      view.setCenter([100000, 200000]);
      view.setResolution(50);
      view.setRotation(0.5);

      // Resolution updates immediately outside Angular (for OlHeatmapLayerComponent)
      expect(mapService.resolution()).toBe(50);
      expect(rafMock).toHaveBeenCalledTimes(1);
      expect(runInsideSpy).toHaveBeenCalledTimes(0);
      expect(updateViewStateSpy).toHaveBeenCalledTimes(0);
      expect(getExternalSpy).toHaveBeenCalledTimes(0);
      expect(viewChanges).toHaveLength(0);

      // Flush the coalesced animation frame
      flush();

      expect(getExternalSpy).toHaveBeenCalledTimes(1);
      expect(updateViewStateSpy).toHaveBeenCalledTimes(1);
      expect(updateViewStateDepths).toEqual([0]);
      expect(runInsideSpy).toHaveBeenCalledTimes(1);
      expect(viewChanges).toHaveLength(1);
      expect(viewChanges[0].rotation).toBeCloseTo(0.5, 5);
      expect(viewChanges[0].zoom).toBeCloseTo(view.getZoom()!, 5);
      expect(viewChanges[0].center).toEqual(mapService.center());

      // Subsequent frame schedules and emits normally
      view.setRotation(1.0);
      expect(rafMock).toHaveBeenCalledTimes(2);
      flush();
      expect(runInsideSpy).toHaveBeenCalledTimes(2);
      expect(viewChanges).toHaveLength(2);
      expect(viewChanges[1].rotation).toBeCloseTo(1.0, 5);
    });

    it('should invoke runInsideAngular zero times during view changes when viewChange has no subscribers', async () => {
      const { rafMock, flush } = createRafController();

      const { fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 2,
          rotation: 0,
          projection: 'EPSG:3857',
          coordinateProjection: 'EPSG:4326',
        },
      });

      const mapService = fixture.debugElement.injector.get(OlMapService);
      const zoneHelper = fixture.debugElement.injector.get(OlZoneHelper);
      const view = mapService.getMap()!.getView();

      const runInsideSpy = vi.spyOn(zoneHelper, 'runInsideAngular');
      const updateViewStateSpy = vi.spyOn(mapService, 'updateViewState');
      rafMock.mockClear();

      view.setCenter([200000, 300000]);
      view.setResolution(25);
      view.setRotation(1.25);

      expect(mapService.resolution()).toBe(25);
      expect(rafMock).toHaveBeenCalledTimes(1);

      flush();

      expect(runInsideSpy).not.toHaveBeenCalled();
      expect(updateViewStateSpy).toHaveBeenCalledTimes(1);
      expect(mapService.rotation()).toBeCloseTo(1.25, 5);
      expect(mapService.zoom()).toBeCloseTo(view.getZoom()!, 5);
      // External center should be projected from EPSG:3857 back to EPSG:4326
      expect(mapService.center()[0]).toBeCloseTo(1.7966, 2);
      expect(mapService.center()[1]).toBeCloseTo(2.694, 2);
    });

    it('should cancel any pending view-change animation frame on destroy', async () => {
      const { rafMock, cancelRafMock, pending } = createRafController();
      const viewChanges: ViewState[] = [];

      const { fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 2,
        },
        outputs: {
          viewChange: (e: ViewState) => viewChanges.push(e),
        },
      });

      const mapService = fixture.debugElement.injector.get(OlMapService);
      const view = mapService.getMap()!.getView();
      const updateViewStateSpy = vi.spyOn(mapService, 'updateViewState');

      rafMock.mockClear();
      cancelRafMock.mockClear();
      viewChanges.length = 0;

      view.setCenter([5000, 5000]);
      expect(rafMock).toHaveBeenCalledTimes(1);
      const scheduledId = rafMock.mock.results[0].value as number;
      const capturedCallback = pending.get(scheduledId)!;

      fixture.destroy();

      expect(cancelRafMock).toHaveBeenCalledWith(scheduledId);
      expect(pending.size).toBe(0);

      // Even if a stale callback were invoked manually, no updates or emissions occur
      capturedCallback(32);
      expect(updateViewStateSpy).not.toHaveBeenCalled();
      expect(viewChanges).toHaveLength(0);
    });

    it('should fall back synchronously when requestAnimationFrame is unavailable', async () => {
      const viewChanges: ViewState[] = [];
      const { fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 2,
          projection: 'EPSG:3857',
          coordinateProjection: 'EPSG:4326',
        },
        outputs: {
          viewChange: (e: ViewState) => viewChanges.push(e),
        },
      });

      const mapService = fixture.debugElement.injector.get(OlMapService);
      const zoneHelper = fixture.debugElement.injector.get(OlZoneHelper);
      const map = mapService.getMap()!;
      const view = map.getView();

      vi.spyOn(map, 'render').mockImplementation(() => {});
      vi.stubGlobal('requestAnimationFrame', undefined);

      const runInsideSpy = vi.spyOn(zoneHelper, 'runInsideAngular');
      viewChanges.length = 0;

      view.setRotation(0.75);

      expect(runInsideSpy).toHaveBeenCalledTimes(1);
      expect(viewChanges).toHaveLength(1);
      expect(viewChanges[0].rotation).toBeCloseTo(0.75, 5);
      expect(mapService.rotation()).toBeCloseTo(0.75, 5);
    });

    it('should fall back synchronously without entering Angular when requestAnimationFrame is unavailable and unobserved', async () => {
      const { fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 2,
        },
      });

      const mapService = fixture.debugElement.injector.get(OlMapService);
      const zoneHelper = fixture.debugElement.injector.get(OlZoneHelper);
      const map = mapService.getMap()!;
      const view = map.getView();

      vi.spyOn(map, 'render').mockImplementation(() => {});
      vi.stubGlobal('requestAnimationFrame', undefined);

      const runInsideSpy = vi.spyOn(zoneHelper, 'runInsideAngular');

      view.setRotation(0.4);

      expect(runInsideSpy).not.toHaveBeenCalled();
      expect(mapService.rotation()).toBeCloseTo(0.4, 5);
    });
  });

  describe('accessibility', () => {
    it('should render focusable region container with default aria-label and inset :focus-visible styles', async () => {
      const { fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 2,
        },
      });

      const container = fixture.nativeElement.querySelector(
        '.ol-map-container',
      ) as HTMLDivElement | null;
      expect(container).toBeTruthy();
      expect(container?.getAttribute('tabindex')).toBe('0');
      expect(container?.getAttribute('role')).toBe('region');
      expect(container?.getAttribute('aria-label')).toBe('Interactive map');
      expect(container?.getAttribute('aria-labelledby')).toBeNull();

      const styles = (
        (OlMapComponent as unknown as { ɵcmp?: { styles?: string[] } }).ɵcmp?.styles ?? []
      ).join('\n');
      expect(styles).toMatch(/\.ol-map-container(?:\[[^\]]+\])?:focus-visible/);
      expect(styles).toContain('outline: 2px solid #0b57d0');
      expect(styles).toContain('outline-offset: -2px');
      expect(styles).toContain('box-shadow: inset 0 0 0 4px #ffffff');
    });

    it('should support custom ariaLabel and prioritize ariaLabelledBy over ariaLabel', async () => {
      const { fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 2,
          ariaLabel: 'Buenos Aires transit map',
        },
      });

      const container = fixture.nativeElement.querySelector('.ol-map-container') as HTMLDivElement;
      expect(container.getAttribute('aria-label')).toBe('Buenos Aires transit map');
      expect(container.getAttribute('aria-labelledby')).toBeNull();

      fixture.componentRef.setInput('ariaLabelledBy', 'map-heading-id');
      fixture.detectChanges();
      expect(container.getAttribute('aria-labelledby')).toBe('map-heading-id');
      expect(container.getAttribute('aria-label')).toBeNull();

      fixture.componentRef.setInput('ariaLabelledBy', null);
      fixture.detectChanges();
      expect(container.getAttribute('aria-labelledby')).toBeNull();
      expect(container.getAttribute('aria-label')).toBe('Buenos Aires transit map');
    });
  });

  describe('keyboard focusability and live region accessibility', () => {
    it('renders focusable map container without role="application" and attaches a polite status live region', async () => {
      const { fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 4,
          ariaLabel: 'City map',
        },
      });

      const host = fixture.nativeElement as HTMLElement;
      const container = host.querySelector<HTMLElement>('.ol-map-container')!;
      expect(container.getAttribute('tabindex')).toBe('0');
      expect(container.getAttribute('role')).toBe('region');
      expect(container.getAttribute('role')).not.toBe('application');
      expect(container.getAttribute('aria-label')).toBe('City map');

      const hintId = container.getAttribute('aria-describedby');
      expect(hintId).toBeTruthy();
      const hintEl = host.querySelector(`#${hintId}`);
      expect(hintEl?.textContent).toContain('Enter or Space');

      const liveRegion = host.querySelector<HTMLElement>('[data-ol-live-region]');
      expect(liveRegion).not.toBeNull();
      expect(liveRegion?.getAttribute('role')).toBe('status');
      expect(liveRegion?.getAttribute('aria-live')).toBe('polite');
      expect(liveRegion?.getAttribute('aria-atomic')).toBe('true');
    });
  });

  describe('view-state synchronization and echo prevention', () => {
    it('does not call view.setZoom or view.setCenter when legacy (viewChange) echoes intermediate animation values', async () => {
      const rafCallbacks: FrameRequestCallback[] = [];
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });

      @Component({
        imports: [OlMapComponent],
        providers: [OlMapService, OlZoneHelper],
        template: `
          <ol-map
            [center]="center()"
            [zoom]="zoom()"
            (viewChange)="center.set($event.center); zoom.set($event.zoom)"
          />
        `,
      })
      class LegacyHostComponent {
        readonly center = signal<[number, number]>([2.17, 41.38]);
        readonly zoom = signal(12);
      }

      const fixture = TestBed.createComponent(LegacyHostComponent);
      fixture.detectChanges();

      const mapService = fixture.debugElement.injector.get(OlMapService);
      const map = mapService.getMap()!;
      const view = map.getView();

      const setZoomSpy = vi.spyOn(view, 'setZoom');
      const setCenterSpy = vi.spyOn(view, 'setCenter');

      // Simulate first frame of an OpenLayers zoom animation advancing to 12.06.
      view.setZoom(12.06);
      setZoomSpy.mockClear();
      setCenterSpy.mockClear();

      while (rafCallbacks.length > 0) {
        const cb = rafCallbacks.shift()!;
        cb(16);
      }
      fixture.detectChanges();

      // Legacy (viewChange) echoed 12.06 back into zoom input — must NOT cancel animation.
      expect(fixture.componentInstance.zoom()).toBeCloseTo(12.06, 4);
      expect(setZoomSpy).not.toHaveBeenCalled();
      expect(setCenterSpy).not.toHaveBeenCalled();
    });

    it('syncs model() signals and emits (moveEnd) on moveend without calling view.setZoom back', async () => {
      const moveEnds: ViewState[] = [];

      @Component({
        imports: [OlMapComponent],
        providers: [OlMapService, OlZoneHelper],
        template: `
          <ol-map
            [(center)]="center"
            [(zoom)]="zoom"
            [(rotation)]="rotation"
            (moveEnd)="onMoveEnd($event)"
          />
        `,
      })
      class ModelHostComponent {
        readonly center = signal<[number, number]>([0, 0]);
        readonly zoom = signal(4);
        readonly rotation = signal(0);
        onMoveEnd(state: ViewState): void {
          moveEnds.push(state);
        }
      }

      const fixture = TestBed.createComponent(ModelHostComponent);
      fixture.detectChanges();

      const mapService = fixture.debugElement.injector.get(OlMapService);
      const map = mapService.getMap()!;
      const view = map.getView();

      view.setZoom(8);
      view.setRotation(0.5);
      const setZoomSpy = vi.spyOn(view, 'setZoom');
      const setRotationSpy = vi.spyOn(view, 'setRotation');

      map.dispatchEvent('moveend');
      fixture.detectChanges();

      expect(fixture.componentInstance.zoom()).toBeCloseTo(8, 4);
      expect(fixture.componentInstance.rotation()).toBeCloseTo(0.5, 4);
      expect(moveEnds).toHaveLength(1);
      expect(moveEnds[0].zoom).toBeCloseTo(8, 4);
      expect(setZoomSpy).not.toHaveBeenCalled();
      expect(setRotationSpy).not.toHaveBeenCalled();
    });

    it('still applies genuine programmatic updates after viewChange/moveend emissions', async () => {
      @Component({
        imports: [OlMapComponent],
        providers: [OlMapService, OlZoneHelper],
        template: `<ol-map [(center)]="center" [(zoom)]="zoom" />`,
      })
      class ProgrammaticHostComponent {
        readonly center = signal<[number, number]>([2.17, 41.38]);
        readonly zoom = signal(12);
      }

      const fixture = TestBed.createComponent(ProgrammaticHostComponent);
      fixture.detectChanges();

      const mapService = fixture.debugElement.injector.get(OlMapService);
      const map = mapService.getMap()!;
      const view = map.getView();

      map.dispatchEvent('moveend');
      fixture.detectChanges();

      const setZoomSpy = vi.spyOn(view, 'setZoom');
      const setCenterSpy = vi.spyOn(view, 'setCenter');

      fixture.componentInstance.center.set([-3.7, 40.42]);
      fixture.componentInstance.zoom.set(14);
      fixture.detectChanges();

      expect(setZoomSpy).toHaveBeenCalledWith(14);
      expect(setCenterSpy).toHaveBeenCalledTimes(1);
      expect(view.getZoom()).toBeCloseTo(14, 4);
    });

    it('ignores sub-epsilon floating-point zoom differences', async () => {
      const { fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 5,
        },
      });

      const mapService = fixture.debugElement.injector.get(OlMapService);
      const view = mapService.getMap()!.getView();
      const setZoomSpy = vi.spyOn(view, 'setZoom');

      fixture.componentRef.setInput('zoom', 5.00001);
      fixture.detectChanges();

      expect(setZoomSpy).not.toHaveBeenCalled();
    });
  });

  describe('bounds, fitBounds, getBounds, and boundsChange', () => {
    it('returns null from getBounds() and omits ViewState.extent when container has zero size', async () => {
      const boundsChanges: Extent[] = [];
      const moveEnds: ViewState[] = [];

      const { component, fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 4,
          projection: 'EPSG:3857',
          coordinateProjection: 'EPSG:4326',
        },
        outputs: {
          boundsChange: (e: Extent) => boundsChanges.push(e),
          moveEnd: (e: ViewState) => moveEnds.push(e),
        },
      });

      const mapService = fixture.debugElement.injector.get(OlMapService);
      const map = mapService.getMap()!;
      map.setSize([0, 0]);

      expect(component.getBounds()).toBeNull();
      expect(mapService.getExtent()).toBeNull();

      map.dispatchEvent('moveend');
      expect(moveEnds).toHaveLength(1);
      expect(moveEnds[0].extent).toBeUndefined();
      expect(boundsChanges).toHaveLength(0);
      expect(mapService.extent()).toBeNull();
    });

    it('fits bounds on initial render, re-fits on updates, and exposes visible bounds in coordinateProjection', async () => {
      const boundsChanges: Extent[] = [];
      const viewChanges: ViewState[] = [];
      const moveEnds: ViewState[] = [];

      const initialBounds: Extent = [-10, 35, 5, 45];
      const updatedBounds: Extent = [-5, 38, 2, 43];
      const options = {
        padding: [20, 20, 20, 20] as [number, number, number, number],
        maxZoom: 10,
      };

      // Give the map container a non-zero size during initMap
      vi.spyOn(OLMap.prototype, 'getSize').mockReturnValue([800, 600]);

      const { component, fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          bounds: initialBounds,
          boundsOptions: options,
          projection: 'EPSG:3857',
          coordinateProjection: 'EPSG:4326',
        },
        outputs: {
          boundsChange: (e: Extent) => boundsChanges.push(e),
          viewChange: (e: ViewState) => viewChanges.push(e),
          moveEnd: (e: ViewState) => moveEnds.push(e),
        },
      });

      const mapService = fixture.debugElement.injector.get(OlMapService);
      const map = mapService.getMap()!;
      const view = map.getView();

      const initialVisible = component.getBounds();
      expect(initialVisible).not.toBeNull();
      // Fitted center should be near the center of [-10, 35, 5, 45] => [-2.5, 40]
      const fittedCenter4326 = transform(view.getCenter()!, 'EPSG:3857', 'EPSG:4326');
      expect(fittedCenter4326[0]).toBeCloseTo(-2.5, 1);
      expect(fittedCenter4326[1]).toBeCloseTo(40, 0);

      // viewChange emitted during initMap includes extent
      expect(viewChanges.length).toBeGreaterThan(0);
      expect(viewChanges[0].extent).toEqual(initialVisible);
      expect(mapService.extent()).toEqual(initialVisible);
      expect(mapService.getExtent()).toEqual(initialVisible);

      // Identical bounds value (new array reference) does not re-fit
      const fitSpy = vi.spyOn(view, 'fit');
      fixture.componentRef.setInput('bounds', [...initialBounds]);
      fixture.detectChanges();
      expect(fitSpy).not.toHaveBeenCalled();

      // Updating bounds re-fits with boundsOptions and transformed extent
      fixture.componentRef.setInput('bounds', updatedBounds);
      fixture.detectChanges();
      expect(fitSpy).toHaveBeenCalledTimes(1);
      const expectedProjected = transformExtent(updatedBounds, 'EPSG:4326', 'EPSG:3857');
      expect(fitSpy).toHaveBeenCalledWith(expectedProjected, options);

      // Dispatching moveend populates moveEnd.extent, emits boundsChange, and updates OlMapService.extent()
      map.dispatchEvent('moveend');
      const afterMoveEnd = component.getBounds()!;
      expect(afterMoveEnd).not.toBeNull();
      expect(boundsChanges).toHaveLength(1);
      expect(boundsChanges[0]).toEqual(afterMoveEnd);
      expect(moveEnds).toHaveLength(1);
      expect(moveEnds[0].extent).toEqual(afterMoveEnd);
      expect(mapService.extent()).toEqual(afterMoveEnd);

      // Imperative fitBounds() transforms and delegates to view.fit
      fitSpy.mockClear();
      component.fitBounds([-3, 40, 3, 44], { duration: 150 });
      expect(fitSpy).toHaveBeenCalledTimes(1);
      expect(fitSpy).toHaveBeenCalledWith(
        transformExtent([-3, 40, 3, 44], 'EPSG:4326', 'EPSG:3857'),
        { duration: 150 },
      );
    });

    it('defers initial bounds fit until ResizeObserver reports a non-zero container size', async () => {
      let resizeCallback: ResizeObserverCallback | null = null;
      class MockResizeObserver {
        constructor(cb: ResizeObserverCallback) {
          resizeCallback = cb;
        }
        observe = vi.fn();
        disconnect = vi.fn();
        unobserve = vi.fn();
      }
      vi.stubGlobal('ResizeObserver', MockResizeObserver);

      const rafCallbacks: FrameRequestCallback[] = [];
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });
      vi.stubGlobal('cancelAnimationFrame', vi.fn());

      let currentSize: [number, number] = [0, 0];
      vi.spyOn(OLMap.prototype, 'getSize').mockImplementation(() => currentSize);
      vi.spyOn(OLMap.prototype, 'updateSize').mockImplementation(() => {});

      const bounds: Extent = [-10, 35, 5, 45];
      const { fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          bounds,
          boundsOptions: { maxZoom: 9 },
          projection: 'EPSG:3857',
          coordinateProjection: 'EPSG:4326',
        },
      });

      const map = fixture.debugElement.injector.get(OlMapService).getMap()!;
      const view = map.getView();
      const fitSpy = vi.spyOn(view, 'fit');

      // Initially zero size — fit has not run yet
      expect(fitSpy).not.toHaveBeenCalled();

      // Container resizes to 800x600
      currentSize = [800, 600];
      resizeCallback?.([], {} as ResizeObserver);
      while (rafCallbacks.length > 0) {
        rafCallbacks.shift()!(16);
      }

      expect(fitSpy).toHaveBeenCalledTimes(1);
      expect(fitSpy).toHaveBeenCalledWith(transformExtent(bounds, 'EPSG:4326', 'EPSG:3857'), {
        maxZoom: 9,
      });
    });

    it('avoids feedback loops between [bounds] fitting and two-way [(center)] / [(zoom)] models', async () => {
      vi.spyOn(OLMap.prototype, 'getSize').mockReturnValue([800, 600]);

      @Component({
        imports: [OlMapComponent],
        providers: [OlMapService, OlZoneHelper],
        template: ` <ol-map [(center)]="center" [(zoom)]="zoom" [bounds]="bounds()" /> `,
      })
      class BoundsModelHostComponent {
        readonly center = signal<[number, number]>([0, 0]);
        readonly zoom = signal(2);
        readonly bounds = signal<Extent | undefined>([-10, 35, 5, 45]);
      }

      const fixture = TestBed.createComponent(BoundsModelHostComponent);
      fixture.detectChanges();

      const map = fixture.debugElement.injector.get(OlMapService).getMap()!;
      const view = map.getView();
      const setCenterSpy = vi.spyOn(view, 'setCenter');
      const setZoomSpy = vi.spyOn(view, 'setZoom');

      map.dispatchEvent('moveend');
      fixture.detectChanges();

      // Models updated to the fitted center/zoom without triggering view.setCenter/setZoom back
      expect(fixture.componentInstance.center()[0]).toBeCloseTo(-2.5, 1);
      expect(fixture.componentInstance.zoom()).toBeGreaterThan(2);
      expect(setCenterSpy).not.toHaveBeenCalled();
      expect(setZoomSpy).not.toHaveBeenCalled();
    });
  });

  describe('lazy pointerMove and contextMenu outputs', () => {
    it('attaches zero pointermove or contextmenu listeners when templates do not subscribe', async () => {
      const { component, fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 4,
        },
      });

      const map = fixture.debugElement.injector.get(OlMapService).getMap()!;
      const viewport = map.getViewport();
      const addEventSpy = vi.spyOn(viewport, 'addEventListener');
      const removeEventSpy = vi.spyOn(viewport, 'removeEventListener');

      // Zero pointermove listeners attached before subscribing
      expect(map.getListeners('pointermove')).toBeUndefined();
      // Zero additional contextmenu listeners attached before subscribing
      expect(addEventSpy).not.toHaveBeenCalled();

      // Subscribing lazily attaches exactly one contextmenu listener; unsubscribing detaches it
      const sub = component.contextMenu.subscribe(() => {});
      expect(addEventSpy.mock.calls.filter(([type]) => type === 'contextmenu')).toHaveLength(1);
      sub.unsubscribe();
      expect(removeEventSpy.mock.calls.filter(([type]) => type === 'contextmenu')).toHaveLength(1);
    });

    it('lazily attaches pointermove outside Angular, emits in coordinateProjection inside Angular, and detaches on unsubscribe', async () => {
      const zoneHelper = {
        runOutsideAngular: vi.fn(<T>(fn: () => T): T => fn()),
        runInsideAngular: vi.fn(<T>(fn: () => T): T => fn()),
      };

      const { component, fixture } = await render(OlMapComponent, {
        providers: [OlMapService, { provide: OlZoneHelper, useValue: zoneHelper }],
        inputs: {
          center: [0, 0],
          zoom: 4,
          projection: 'EPSG:3857',
          coordinateProjection: 'EPSG:4326',
        },
      });

      const map = fixture.debugElement.injector.get(OlMapService).getMap()!;
      expect(map.getListeners('pointermove')).toBeUndefined();

      const events: MapPointerEvent[] = [];
      zoneHelper.runInsideAngular.mockClear();

      const sub = component.pointerMove.subscribe((e) => events.push(e));
      expect(map.getListeners('pointermove')).toHaveLength(1);

      const projectedCoord = transform([2.17, 41.38], 'EPSG:4326', 'EPSG:3857');
      const originalEvent = new MouseEvent('pointermove');
      map.dispatchEvent({
        type: 'pointermove',
        coordinate: projectedCoord,
        pixel: [120, 80],
        dragging: false,
        originalEvent,
      } as any);

      expect(events).toHaveLength(1);
      expect(events[0].coordinate[0]).toBeCloseTo(2.17, 4);
      expect(events[0].coordinate[1]).toBeCloseTo(41.38, 4);
      expect(events[0].pixel).toEqual([120, 80]);
      expect(events[0].dragging).toBe(false);
      expect(events[0].originalEvent).toBe(originalEvent);
      expect(zoneHelper.runInsideAngular).toHaveBeenCalledTimes(1);

      // Unsubscribing detaches the underlying OpenLayers listener
      sub.unsubscribe();
      expect(map.getListeners('pointermove')).toBeUndefined();
      map.dispatchEvent({
        type: 'pointermove',
        coordinate: projectedCoord,
        pixel: [150, 90],
        dragging: true,
        originalEvent,
      } as any);

      expect(events).toHaveLength(1);
    });

    it('lazily attaches viewport contextmenu listener, emits in coordinateProjection inside Angular, and detaches on unsubscribe and destroy', async () => {
      const zoneHelper = {
        runOutsideAngular: vi.fn(<T>(fn: () => T): T => fn()),
        runInsideAngular: vi.fn(<T>(fn: () => T): T => fn()),
      };
      const events: MapPointerEvent[] = [];

      const { fixture } = await render(OlMapComponent, {
        providers: [OlMapService, { provide: OlZoneHelper, useValue: zoneHelper }],
        inputs: {
          center: [0, 0],
          zoom: 4,
          projection: 'EPSG:3857',
          coordinateProjection: 'EPSG:4326',
        },
        outputs: {
          contextMenu: (e: MapPointerEvent) => events.push(e),
        },
      });

      const map = fixture.debugElement.injector.get(OlMapService).getMap()!;
      const viewport = map.getViewport();
      const removeListenerSpy = vi.spyOn(viewport, 'removeEventListener');

      const projectedCoord = transform([-58.3816, -34.6037], 'EPSG:4326', 'EPSG:3857');
      vi.spyOn(map, 'getEventPixel').mockReturnValue([240, 180]);
      vi.spyOn(map, 'getCoordinateFromPixel').mockReturnValue(projectedCoord);
      zoneHelper.runInsideAngular.mockClear();

      const ctxEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      viewport.dispatchEvent(ctxEvent);

      expect(events).toHaveLength(1);
      expect(events[0].coordinate[0]).toBeCloseTo(-58.3816, 4);
      expect(events[0].coordinate[1]).toBeCloseTo(-34.6037, 4);
      expect(events[0].pixel).toEqual([240, 180]);
      expect(events[0].originalEvent).toBe(ctxEvent);
      expect(zoneHelper.runInsideAngular).toHaveBeenCalledTimes(1);

      // Destroying the component removes the contextmenu listener cleanly
      fixture.destroy();
      expect(
        removeListenerSpy.mock.calls.filter(([type]) => type === 'contextmenu').length,
      ).toBeGreaterThanOrEqual(1);

      viewport.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
      expect(events).toHaveLength(1);
    });
  });

  describe('interactions configuration input', () => {
    it('keeps all default OpenLayers navigation interactions active when [interactions] is omitted', async () => {
      const { fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 4,
        },
      });

      const map = fixture.debugElement.injector.get(OlMapService).getMap()!;
      const interactions = map.getInteractions().getArray();

      expect(interactions.some((i) => i instanceof MouseWheelZoom)).toBe(true);
      expect(interactions.some((i) => i instanceof DragPan)).toBe(true);
      expect(interactions.some((i) => i instanceof DoubleClickZoom)).toBe(true);
      expect(interactions.some((i) => i instanceof PinchZoom)).toBe(true);
      expect(interactions.some((i) => i instanceof PinchRotate)).toBe(true);
      expect(interactions.some((i) => i instanceof DragRotate)).toBe(true);
      expect(interactions.some((i) => i instanceof DragZoom)).toBe(true);
      expect(interactions.some((i) => i instanceof KeyboardPan)).toBe(true);
      expect(interactions.some((i) => i instanceof KeyboardZoom)).toBe(true);
      expect(interactions.every((i) => i.getActive())).toBe(true);
    });

    it('deactivates all default navigation interactions on initialization when [interactions]="false"', async () => {
      const { fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 4,
          interactions: false,
        },
      });

      const map = fixture.debugElement.injector.get(OlMapService).getMap()!;
      const interactions = map.getInteractions().getArray();

      expect(interactions.length).toBeGreaterThan(0);
      expect(interactions.every((i) => !i.getActive())).toBe(true);
    });

    it('deactivates only MouseWheelZoom while keeping DragPan and other omitted defaults active', async () => {
      const { fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 4,
          interactions: { mouseWheelZoom: false, dragPan: true },
        },
      });

      const map = fixture.debugElement.injector.get(OlMapService).getMap()!;
      const interactions = map.getInteractions().getArray();

      const wheel = interactions.find((i) => i instanceof MouseWheelZoom)!;
      const dragPan = interactions.find((i) => i instanceof DragPan)!;
      const dblClick = interactions.find((i) => i instanceof DoubleClickZoom)!;
      const keyboardPan = interactions.find((i) => i instanceof KeyboardPan)!;

      expect(wheel.getActive()).toBe(false);
      expect(dragPan.getActive()).toBe(true);
      expect(dblClick.getActive()).toBe(true);
      expect(keyboardPan.getActive()).toBe(true);
    });

    it('toggles getActive() on tracked default interactions at runtime without recreating OLMap or modifying custom interactions', async () => {
      const zoneHelper = {
        runOutsideAngular: vi.fn(<T>(fn: () => T): T => fn()),
        runInsideAngular: vi.fn(<T>(fn: () => T): T => fn()),
      };

      const { fixture } = await render(OlMapComponent, {
        providers: [OlMapService, { provide: OlZoneHelper, useValue: zoneHelper }],
        inputs: {
          center: [0, 0],
          zoom: 4,
          interactions: true,
        },
      });

      const mapService = fixture.debugElement.injector.get(OlMapService);
      const initialMap = mapService.getMap()!;
      const customInteraction = new Interaction({
        handleEvent: () => true,
      });
      initialMap.addInteraction(customInteraction);
      expect(customInteraction.getActive()).toBe(true);

      const initialWheel = initialMap
        .getInteractions()
        .getArray()
        .find((i) => i instanceof MouseWheelZoom)!;
      const initialDragPan = initialMap
        .getInteractions()
        .getArray()
        .find((i) => i instanceof DragPan)!;

      zoneHelper.runOutsideAngular.mockClear();

      // Disable all default interactions at runtime
      fixture.componentRef.setInput('interactions', false);
      fixture.detectChanges();

      expect(mapService.getMap()).toBe(initialMap);
      expect(zoneHelper.runOutsideAngular).toHaveBeenCalledTimes(1);
      expect(initialWheel.getActive()).toBe(false);
      expect(initialDragPan.getActive()).toBe(false);
      // Custom interaction added via map.addInteraction(...) remains untouched
      expect(initialMap.getInteractions().getArray()).toContain(customInteraction);
      expect(customInteraction.getActive()).toBe(true);

      // Re-enable selectively at runtime
      fixture.componentRef.setInput('interactions', {
        mouseWheelZoom: false,
        dragPan: true,
        keyboard: false,
      });
      fixture.detectChanges();

      expect(mapService.getMap()).toBe(initialMap);
      expect(initialWheel.getActive()).toBe(false);
      expect(initialDragPan.getActive()).toBe(true);
      const keyboardInteractions = initialMap
        .getInteractions()
        .getArray()
        .filter((i) => i instanceof KeyboardPan || i instanceof KeyboardZoom);
      expect(keyboardInteractions).toHaveLength(2);
      expect(keyboardInteractions.every((i) => !i.getActive())).toBe(true);
      expect(customInteraction.getActive()).toBe(true);

      // Binding a new inline object literal with identical normalized values is a no-op
      const setActiveSpy = vi.spyOn(initialDragPan, 'setActive');
      zoneHelper.runOutsideAngular.mockClear();
      fixture.componentRef.setInput('interactions', {
        mouseWheelZoom: false,
        dragPan: true,
        keyboard: false,
      });
      fixture.detectChanges();

      expect(setActiveSpy).not.toHaveBeenCalled();
      expect(zoneHelper.runOutsideAngular).not.toHaveBeenCalled();
    });

    it('keeps rotation interactions inactive when enableRotation is false', async () => {
      const { fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 4,
          enableRotation: false,
          interactions: { altShiftDragRotate: true, pinchRotate: true },
        },
      });

      const map = fixture.debugElement.injector.get(OlMapService).getMap()!;
      const interactions = map.getInteractions().getArray();
      const dragRotate = interactions.find((i) => i instanceof DragRotate)!;
      const pinchRotate = interactions.find((i) => i instanceof PinchRotate)!;
      const dragPan = interactions.find((i) => i instanceof DragPan)!;

      expect(dragRotate.getActive()).toBe(false);
      expect(pinchRotate.getActive()).toBe(false);
      expect(dragPan.getActive()).toBe(true);

      // Enabling rotation at runtime activates rotation interactions when allowed by interactions config
      fixture.componentRef.setInput('enableRotation', true);
      fixture.detectChanges();

      expect(dragRotate.getActive()).toBe(true);
      expect(pinchRotate.getActive()).toBe(true);
    });

    it('forwards onFocusOnly: true to OpenLayers default interactions and supports runtime toggling without disturbing custom interactions', async () => {
      const { fixture } = await render(OlMapComponent, {
        providers: [OlMapService, OlZoneHelper],
        inputs: {
          center: [0, 0],
          zoom: 4,
          interactions: { onFocusOnly: true },
        },
      });

      const map = fixture.debugElement.injector.get(OlMapService).getMap()!;
      const container = fixture.nativeElement.querySelector('.ol-map-container') as HTMLDivElement;

      const getMouseWheel = () =>
        map
          .getInteractions()
          .getArray()
          .find((i) => i instanceof MouseWheelZoom)! as MouseWheelZoom & {
          condition_: (event: { map: OLMap }) => boolean;
        };
      const getDragPan = () =>
        map
          .getInteractions()
          .getArray()
          .find((i) => i instanceof DragPan)! as DragPan & {
          condition_: (event: {
            map: OLMap;
            originalEvent: { pointerId: number; isPrimary: boolean; button: number };
          }) => boolean;
        };

      // When map container is NOT focused, onFocusOnly: true blocks wheel/drag conditions
      container.blur();
      expect(getMouseWheel().condition_({ map })).toBe(false);
      expect(
        getDragPan().condition_({
          map,
          originalEvent: { pointerId: 1, isPrimary: true, button: 0 },
        }),
      ).toBe(false);

      // When map container HAS focus, onFocusOnly: true allows wheel/drag conditions
      container.focus();
      expect(getMouseWheel().condition_({ map })).toBe(true);
      expect(
        getDragPan().condition_({
          map,
          originalEvent: { pointerId: 1, isPrimary: true, button: 0 },
        }),
      ).toBe(true);

      // Add a custom interaction and toggle onFocusOnly to false at runtime
      const customInteraction = new Interaction({ handleEvent: () => true });
      map.addInteraction(customInteraction);
      const prevWheel = getMouseWheel();

      fixture.componentRef.setInput('interactions', { onFocusOnly: false });
      fixture.detectChanges();

      const nextWheel = getMouseWheel();
      expect(nextWheel).not.toBe(prevWheel);
      container.blur();
      expect(nextWheel.condition_({ map })).toBe(true);
      // Custom interaction remains intact
      expect(map.getInteractions().getArray()).toContain(customInteraction);
      expect(customInteraction.getActive()).toBe(true);
    });
  });
});
