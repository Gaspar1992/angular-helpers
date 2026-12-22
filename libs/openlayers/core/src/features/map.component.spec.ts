import { describe, it, expect, vi, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { render } from '@angular-helpers/testing';
import { OlMapComponent, type MapClickEvent } from './map.component';
import { OlMapService } from '../services/map.service';
import { OlZoneHelper } from '../services/zone-helper.service';
import type { ViewState } from '../models/types';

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

  it('should share parent OlMapService instance and initialize without default controls', async () => {
    const { fixture } = await render(OlMapComponent, {
      providers: [OlMapService, OlZoneHelper],
      inputs: {
        center: [0, 0],
        zoom: 2,
      },
    });

    const parentMapService = TestBed.inject(OlMapService);
    const componentMapService = fixture.debugElement.injector.get(OlMapService);

    expect(componentMapService).toBe(parentMapService);
    const map = parentMapService.getMap();
    expect(map).toBeTruthy();
    expect(map?.getControls().getLength()).toBe(0);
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
});
