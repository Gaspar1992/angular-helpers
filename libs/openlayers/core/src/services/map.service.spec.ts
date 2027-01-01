// OlMapService unit tests
import '@angular/compiler';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { type DestroyRef, Injector, runInInjectionContext } from '@angular/core';
import type OLMap from 'ol/Map';
import { transform, transformExtent } from 'ol/proj';
import { OlMapService } from './map.service';
import { OlZoneHelper } from './zone-helper.service';

const createView = () => ({
  getCenter: vi.fn(() => [10, 20] as [number, number]),
  getZoom: vi.fn(() => 5),
  getRotation: vi.fn(() => 0),
  getResolution: vi.fn(() => 1),
  setCenter: vi.fn(),
  setZoom: vi.fn(),
  fit: vi.fn(),
  animate: vi.fn((_opts: unknown, cb?: () => void) => cb?.()),
});

const createMap = (view = createView()) =>
  ({
    getView: vi.fn(() => view),
    updateSize: vi.fn(),
  }) as unknown as OLMap;

const makeService = (): OlMapService => {
  // Provide a passthrough OlZoneHelper so we don't need NgZone
  const zoneHelper = {
    runOutsideAngular: <T>(f: () => T) => f(),
    runInsideAngular: <T>(f: () => T) => f(),
  };
  const injector = Injector.create({
    providers: [{ provide: OlZoneHelper, useValue: zoneHelper }],
  });
  return runInInjectionContext(injector, () => new OlMapService());
};

describe('OlMapService', () => {
  let svc: OlMapService;

  beforeEach(() => {
    svc = makeService();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns null map and view before setMap', () => {
    expect(svc.getMap()).toBeNull();
    expect(svc.getView()).toBeNull();
    expect(svc.getViewState()).toEqual({ center: [0, 0], zoom: 0, rotation: 0 });
  });

  it('queues onReady callbacks and flushes them when setMap is called', () => {
    const cb1 = vi.fn();
    const cb2 = vi.fn();
    svc.onReady(cb1);
    svc.onReady(cb2);
    expect(cb1).not.toHaveBeenCalled();

    const map = createMap();
    svc.setMap(map);

    expect(cb1).toHaveBeenCalledWith(map);
    expect(cb2).toHaveBeenCalledWith(map);
  });

  it('invokes onReady callbacks immediately when map is already set', () => {
    const map = createMap();
    svc.setMap(map);
    const cb = vi.fn();
    svc.onReady(cb);
    expect(cb).toHaveBeenCalledWith(map);
  });

  it('cancels queued onReady callback and empties readyCallbacks when destroyRef destroys before setMap', () => {
    let destroyCallback: (() => void) | null = null;
    const unregister = vi.fn();
    const destroyRef: DestroyRef = {
      destroyed: false,
      onDestroy: vi.fn((cb: () => void) => {
        destroyCallback = cb;
        return unregister;
      }),
    };

    const cb = vi.fn();
    svc.onReady(cb, destroyRef);
    expect((svc as unknown as { readyCallbacks: unknown[] }).readyCallbacks).toHaveLength(1);

    (destroyRef as { destroyed: boolean }).destroyed = true;
    destroyCallback?.();

    expect((svc as unknown as { readyCallbacks: unknown[] }).readyCallbacks).toHaveLength(0);

    svc.setMap(createMap());
    expect(cb).not.toHaveBeenCalled();
  });

  it('skips registration and invocation when destroyRef is already destroyed', () => {
    const destroyRef: DestroyRef = {
      destroyed: true,
      onDestroy: vi.fn(() => vi.fn()),
    };

    const pendingCb = vi.fn();
    const unsubPending = svc.onReady(pendingCb, destroyRef);
    expect(destroyRef.onDestroy).not.toHaveBeenCalled();
    expect((svc as unknown as { readyCallbacks: unknown[] }).readyCallbacks).toHaveLength(0);
    expect(() => unsubPending()).not.toThrow();

    const map = createMap();
    svc.setMap(map);
    expect(pendingCb).not.toHaveBeenCalled();

    const immediateCb = vi.fn();
    const unsubImmediate = svc.onReady(immediateCb, destroyRef);
    expect(immediateCb).not.toHaveBeenCalled();
    expect(() => unsubImmediate()).not.toThrow();
  });

  it('unregisters destroyRef.onDestroy listener when setMap runs', () => {
    const unregister = vi.fn();
    const destroyRef: DestroyRef = {
      destroyed: false,
      onDestroy: vi.fn(() => unregister),
    };

    const cb = vi.fn();
    svc.onReady(cb, destroyRef);
    expect(unregister).not.toHaveBeenCalled();

    const map = createMap();
    svc.setMap(map);

    expect(cb).toHaveBeenCalledWith(map);
    expect(unregister).toHaveBeenCalledOnce();
  });

  it('unregisters destroyRef.onDestroy listener when manual unsubscribe is invoked', () => {
    const unregister = vi.fn();
    const destroyRef: DestroyRef = {
      destroyed: false,
      onDestroy: vi.fn(() => unregister),
    };

    const cb = vi.fn();
    const unsubscribe = svc.onReady(cb, destroyRef);
    unsubscribe();
    unsubscribe();

    expect(unregister).toHaveBeenCalledOnce();
    expect((svc as unknown as { readyCallbacks: unknown[] }).readyCallbacks).toHaveLength(0);

    svc.setMap(createMap());
    expect(cb).not.toHaveBeenCalled();
  });

  it('setCenter and setZoom delegate to the current view', () => {
    const view = createView();
    svc.setMap(createMap(view));

    svc.setCenter([1, 2]);
    svc.setZoom(8);

    expect(view.setCenter).toHaveBeenCalledWith([1, 2]);
    expect(view.setZoom).toHaveBeenCalledWith(8);
  });

  it('setCenter and setZoom are no-ops when there is no map', () => {
    expect(() => svc.setCenter([0, 0])).not.toThrow();
    expect(() => svc.setZoom(1)).not.toThrow();
  });

  it('fitExtent updates size and fits the view on next macrotask', () => {
    const view = createView();
    const map = createMap(view);
    svc.setMap(map);

    svc.fitExtent([0, 0, 10, 10], { maxZoom: 18, duration: 250 });
    expect(view.fit).not.toHaveBeenCalled();

    vi.runAllTimers();

    expect(map.updateSize).toHaveBeenCalled();
    expect(view.fit).toHaveBeenCalledWith([0, 0, 10, 10], { maxZoom: 18, duration: 250 });
  });

  it('fitExtent is a no-op when no map is present', () => {
    expect(() => svc.fitExtent([0, 0, 1, 1])).not.toThrow();
    vi.runAllTimers();
  });

  it('animateView resolves via the callback after view.animate completes', async () => {
    const view = createView();
    svc.setMap(createMap(view));

    const promise = svc.animateView({ center: [3, 4], zoom: 9, duration: 100 });
    await promise;

    expect(view.animate).toHaveBeenCalledOnce();
  });

  it('animateView resolves immediately when there is no view', async () => {
    await expect(svc.animateView({ center: [0, 0], zoom: 0 })).resolves.toBeUndefined();
  });

  it('animateView uses default duration of 250ms when not provided', async () => {
    const view = createView();
    svc.setMap(createMap(view));

    await svc.animateView({ center: [0, 0], zoom: 1 });

    expect(view.animate).toHaveBeenCalledWith(
      expect.objectContaining({ duration: 250 }),
      expect.any(Function),
    );
  });

  it('getViewState returns center, zoom and rotation from the view', () => {
    const view = createView();
    svc.setMap(createMap(view));

    expect(svc.getViewState()).toEqual({ center: [10, 20], zoom: 5, rotation: 0 });
  });

  it('getViewState falls back to defaults when view returns nullish values', () => {
    const view = createView();
    view.getCenter.mockReturnValue(undefined as never);
    view.getZoom.mockReturnValue(undefined as never);
    view.getRotation.mockReturnValue(undefined as never);
    svc.setMap(createMap(view));

    expect(svc.getViewState()).toEqual({ center: [0, 0], zoom: 0, rotation: 0 });
  });

  it('updates resolution signal when setMap or setResolution is called', () => {
    const view = { ...createView(), getResolution: vi.fn(() => 152.87) };
    const map = createMap(view as any);

    svc.setMap(map);
    expect(svc.resolution()).toBe(152.87);

    svc.setResolution(76.43);
    expect(svc.resolution()).toBe(76.43);
  });

  describe('extent tracking and coordinateProjection conversion', () => {
    const createProjectedView = (
      projectionCode: string,
      rawCenter: [number, number],
      rawExtent: [number, number, number, number],
    ) => ({
      getCenter: vi.fn(() => rawCenter),
      getZoom: vi.fn(() => 6),
      getRotation: vi.fn(() => 0),
      getResolution: vi.fn(() => 100),
      getProjection: vi.fn(() => ({ getCode: () => projectionCode })),
      calculateExtent: vi.fn(() => rawExtent),
      setCenter: vi.fn(),
      setZoom: vi.fn(),
      fit: vi.fn(),
      animate: vi.fn((_opts: unknown, cb?: () => void) => cb?.()),
    });

    const createSizedMap = (
      view: ReturnType<typeof createProjectedView>,
      size: [number, number] | null = [800, 600],
    ) =>
      ({
        getView: vi.fn(() => view),
        getSize: vi.fn(() => size ?? undefined),
        updateSize: vi.fn(),
      }) as unknown as OLMap;

    it('tracks extent signal via setMap, updateViewState, and resets to null when map is cleared', () => {
      expect(svc.extent()).toBeNull();
      expect(svc.getExtent()).toBeNull();

      const view = createProjectedView('EPSG:3857', [0, 0], [-1000, -500, 1000, 500]);
      svc.setMap(createSizedMap(view));
      expect(svc.extent()).toEqual([-1000, -500, 1000, 500]);
      expect(svc.getExtent()).toEqual([-1000, -500, 1000, 500]);

      svc.updateViewState([1, 2], 7, 0.1, [-10, -20, 10, 20]);
      expect(svc.extent()).toEqual([-10, -20, 10, 20]);

      // Calling updateViewState without extent leaves current extent untouched
      svc.updateViewState([3, 4], 8, 0.2);
      expect(svc.extent()).toEqual([-10, -20, 10, 20]);

      svc.setMap(null);
      expect(svc.extent()).toBeNull();
    });

    it('returns null from getExtent() when map size is zero/missing or calculated extent is non-finite', () => {
      const view = createProjectedView('EPSG:3857', [0, 0], [-1000, -500, 1000, 500]);
      svc.setMap(createSizedMap(view, [0, 0]));
      expect(svc.getExtent()).toBeNull();
      expect(svc.extent()).toBeNull();

      svc.setMap(createSizedMap(view, null));
      expect(svc.getExtent()).toBeNull();

      const nanView = createProjectedView('EPSG:3857', [0, 0], [NaN, 0, Infinity, 10]);
      svc.setMap(createSizedMap(nanView, [800, 600]));
      expect(svc.getExtent()).toBeNull();
    });

    it('converts coordinates and extents between EPSG:4326 and EPSG:3857 across navigation and query methods', async () => {
      const center4326: [number, number] = [2.17, 41.38];
      const center3857 = transform(center4326, 'EPSG:4326', 'EPSG:3857') as [number, number];
      const extent4326: [number, number, number, number] = [-10, 35, 5, 45];
      const extent3857 = transformExtent(extent4326, 'EPSG:4326', 'EPSG:3857') as [
        number,
        number,
        number,
        number,
      ];

      const view = createProjectedView('EPSG:3857', center3857, extent3857);
      svc.setCoordinateProjection('EPSG:4326');
      svc.setMap(createSizedMap(view));

      // setMap initializes center and extent in coordinateProjection
      expect(svc.center()[0]).toBeCloseTo(2.17, 4);
      expect(svc.center()[1]).toBeCloseTo(41.38, 4);
      expect(svc.extent()![0]).toBeCloseTo(-10, 4);
      expect(svc.extent()![1]).toBeCloseTo(35, 4);
      expect(svc.extent()![2]).toBeCloseTo(5, 4);
      expect(svc.extent()![3]).toBeCloseTo(45, 4);

      // setCenter transforms EPSG:4326 -> EPSG:3857
      svc.setCenter([-3.7, 40.42]);
      const expectedMadrid = transform([-3.7, 40.42], 'EPSG:4326', 'EPSG:3857');
      expect(view.setCenter).toHaveBeenCalledWith(expectedMadrid);

      // fitExtent transforms EPSG:4326 -> EPSG:3857
      svc.fitExtent(extent4326, { maxZoom: 12 });
      vi.runAllTimers();
      expect(view.fit).toHaveBeenCalledWith(extent3857, { maxZoom: 12 });

      // animateView transforms center EPSG:4326 -> EPSG:3857
      await svc.animateView({ center: [-3.7, 40.42], zoom: 11, duration: 150 });
      expect(view.animate).toHaveBeenCalledWith(
        expect.objectContaining({ center: expectedMadrid, zoom: 11, duration: 150 }),
        expect.any(Function),
      );

      // getViewState converts center and extent back to EPSG:4326
      const viewState = svc.getViewState();
      expect(viewState.center[0]).toBeCloseTo(2.17, 4);
      expect(viewState.center[1]).toBeCloseTo(41.38, 4);
      expect(viewState.extent![0]).toBeCloseTo(-10, 4);
      expect(viewState.extent![3]).toBeCloseTo(45, 4);
    });

    it('skips conversion when coordinateProjection matches the view projection', async () => {
      const view = createProjectedView('EPSG:3857', [100, 200], [-500, -400, 500, 400]);
      svc.setCoordinateProjection('EPSG:3857');
      svc.setMap(createSizedMap(view));

      expect(svc.center()).toEqual([100, 200]);
      expect(svc.extent()).toEqual([-500, -400, 500, 400]);

      svc.setCenter([300, 400]);
      expect(view.setCenter).toHaveBeenCalledWith([300, 400]);

      svc.fitExtent([-10, -20, 10, 20]);
      vi.runAllTimers();
      expect(view.fit).toHaveBeenCalledWith([-10, -20, 10, 20], undefined);

      await svc.animateView({ center: [500, 600], zoom: 8 });
      expect(view.animate).toHaveBeenCalledWith(
        expect.objectContaining({ center: [500, 600], zoom: 8 }),
        expect.any(Function),
      );
    });
  });
});
