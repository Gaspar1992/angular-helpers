// OlPopupComponent unit tests
import '@angular/compiler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApplicationRef,
  Component,
  EnvironmentInjector,
  createComponent,
  createEnvironmentInjector,
  signal,
} from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { Subject } from 'rxjs';
import type OLMap from 'ol/Map';
import type Overlay from 'ol/Overlay';
import { transform } from 'ol/proj';
import {
  OL_FEATURE_ANCHOR,
  OlMapService,
  OlZoneHelper,
  type Coordinate,
  type OlFeatureAnchor,
  type OlFeatureEvent,
} from '@angular-helpers/openlayers/core';
import { OlPopupComponent } from './popup.component';

@Component({ selector: 'ol-popup-test-root', template: '' })
class RootComponent {}

let rootInjector: EnvironmentInjector | null = null;
const ensureRootInjector = async (): Promise<EnvironmentInjector> => {
  if (rootInjector) return rootInjector;
  const host = document.createElement('ol-popup-test-root');
  document.body.appendChild(host);
  const appRef = await bootstrapApplication(RootComponent);
  rootInjector = appRef.injector as EnvironmentInjector;
  return rootInjector;
};

const passthroughZone = {
  runOutsideAngular: <T>(f: () => T) => f(),
  runInsideAngular: <T>(f: () => T) => f(),
};

const createMapStub = (viewProjection?: string) => {
  let stored: OLMap | null = null;
  let onReadyCb: ((m: OLMap) => void) | null = null;
  const map = {
    overlays: [] as Overlay[],
    ...(viewProjection
      ? {
          getView: () => ({
            getProjection: () => ({ getCode: () => viewProjection }),
          }),
        }
      : {}),
    addOverlay: vi.fn((o: Overlay) => {
      map.overlays.push(o);
    }),
    removeOverlay: vi.fn((o: Overlay) => {
      const idx = map.overlays.indexOf(o);
      if (idx >= 0) map.overlays.splice(idx, 1);
    }),
  } as unknown as OLMap & { overlays: Overlay[] };
  const mapService = {
    getMap: () => stored,
    onReady: (cb: (m: OLMap) => void) => {
      if (stored) cb(stored);
      else onReadyCb = cb;
    },
    setReady: (m: OLMap) => {
      stored = m;
      onReadyCb?.(m);
    },
  };
  return { map, mapService };
};

const buildHarness = async (viewProjection?: string) => {
  const stub = createMapStub(viewProjection);
  const parent = await ensureRootInjector();
  const env = createEnvironmentInjector(
    [
      { provide: OlMapService, useValue: stub.mapService },
      { provide: OlZoneHelper, useValue: passthroughZone },
    ],
    parent,
  );
  stub.mapService.setReady(stub.map);

  const appRef = parent.get(ApplicationRef);
  const host = document.createElement('div');
  document.body.appendChild(host);

  const componentRef = createComponent(OlPopupComponent, {
    environmentInjector: env,
    hostElement: host,
  });
  appRef.attachView(componentRef.hostView);
  componentRef.changeDetectorRef.detectChanges();

  return { stub, componentRef, host };
};

describe('OlPopupComponent', () => {
  let harness: Awaited<ReturnType<typeof buildHarness>>;

  beforeEach(async () => {
    harness = await buildHarness();
  });

  it('does NOT register an overlay when position starts as null', () => {
    expect(harness.stub.map.addOverlay).not.toHaveBeenCalled();
  });

  it('adds the overlay when position becomes non-null', () => {
    harness.componentRef.setInput('position', [1, 2]);
    harness.componentRef.changeDetectorRef.detectChanges();

    expect(harness.stub.map.addOverlay).toHaveBeenCalledOnce();
    const overlay = (harness.stub.map as unknown as { overlays: Overlay[] }).overlays[0];
    expect(overlay.getPosition()).toEqual(transform([1, 2], 'EPSG:4326', 'EPSG:3857'));
    expect(overlay.getElement()).toBe(harness.host);
  });

  it('updates position, offset and positioning reactively', () => {
    harness.componentRef.setInput('position', [0, 0]);
    harness.componentRef.changeDetectorRef.detectChanges();

    harness.componentRef.setInput('position', [10, 20]);
    harness.componentRef.setInput('offset', [5, -5]);
    harness.componentRef.setInput('positioning', 'top-left');
    harness.componentRef.changeDetectorRef.detectChanges();

    const overlay = (harness.stub.map as unknown as { overlays: Overlay[] }).overlays[0];
    expect(overlay.getPosition()).toEqual(transform([10, 20], 'EPSG:4326', 'EPSG:3857'));
    expect(overlay.getOffset()).toEqual([5, -5]);
    expect(overlay.getPositioning()).toBe('top-left');
  });

  it('emits closed and removes the overlay when position transitions to null', () => {
    const onClose = vi.fn();
    harness.componentRef.instance.closed.subscribe(onClose);

    harness.componentRef.setInput('position', [0, 0]);
    harness.componentRef.changeDetectorRef.detectChanges();

    harness.componentRef.setInput('position', null);
    harness.componentRef.changeDetectorRef.detectChanges();

    expect(onClose).toHaveBeenCalledOnce();
    expect(harness.stub.map.removeOverlay).toHaveBeenCalledOnce();
  });

  it('renders the close button when closeButton is true and emits closed on click', () => {
    const onClose = vi.fn();
    harness.componentRef.instance.closed.subscribe(onClose);
    harness.componentRef.setInput('position', [0, 0]);
    harness.componentRef.setInput('closeButton', true);
    harness.componentRef.changeDetectorRef.detectChanges();

    const btn = harness.host.querySelector('button.ol-popup-close') as HTMLButtonElement | null;
    expect(btn).toBeTruthy();
    btn!.click();

    expect(onClose).toHaveBeenCalledOnce();
  });

  it('does NOT render the close button by default', () => {
    harness.componentRef.setInput('position', [0, 0]);
    harness.componentRef.changeDetectorRef.detectChanges();

    expect(harness.host.querySelector('button.ol-popup-close')).toBeNull();
  });

  it('removes the overlay on destroy and disposes of it', () => {
    harness.componentRef.setInput('position', [0, 0]);
    harness.componentRef.changeDetectorRef.detectChanges();

    const overlay = (harness.stub.map as unknown as { overlays: Overlay[] }).overlays[0];
    const disposeSpy = vi.spyOn(overlay, 'dispose');

    harness.componentRef.destroy();
    expect(harness.stub.map.removeOverlay).toHaveBeenCalled();
    expect(disposeSpy).toHaveBeenCalledOnce();
  });

  it('leaves zero overlays and zero keydown listeners when destroyed before setMap runs', async () => {
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [OlMapService, { provide: OlZoneHelper, useValue: passthroughZone }],
      parent,
    );
    const mapService = env.get(OlMapService);
    const appRef = parent.get(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const addDocListenerSpy = vi.spyOn(document, 'addEventListener');
    const stub = createMapStub();

    const componentRef = createComponent(OlPopupComponent, {
      environmentInjector: env,
      hostElement: host,
    });
    appRef.attachView(componentRef.hostView);
    componentRef.setInput('position', [1, 2]);
    componentRef.changeDetectorRef.detectChanges();

    expect((mapService as unknown as { readyCallbacks: unknown[] }).readyCallbacks).toHaveLength(1);

    componentRef.destroy();
    expect((mapService as unknown as { readyCallbacks: unknown[] }).readyCallbacks).toHaveLength(0);

    addDocListenerSpy.mockClear();
    mapService.setMap({ ...stub.map, getView: () => null } as unknown as OLMap);

    expect(stub.map.addOverlay).not.toHaveBeenCalled();
    expect(stub.map.overlays).toHaveLength(0);
    expect(addDocListenerSpy).not.toHaveBeenCalledWith('keydown', expect.any(Function));

    addDocListenerSpy.mockRestore();
    host.remove();
  });

  it('exposes accessible dialog name via ariaLabel and ariaLabelledBy and enforces >=24px close button', () => {
    expect(harness.host.getAttribute('role')).toBe('dialog');
    expect(harness.host.getAttribute('aria-label')).toBe('Map popup');
    expect(harness.host.getAttribute('aria-labelledby')).toBeNull();

    harness.componentRef.setInput('ariaLabel', 'City details');
    harness.componentRef.changeDetectorRef.detectChanges();
    expect(harness.host.getAttribute('aria-label')).toBe('City details');

    harness.componentRef.setInput('ariaLabelledBy', 'popup-heading-id');
    harness.componentRef.changeDetectorRef.detectChanges();
    expect(harness.host.getAttribute('aria-labelledby')).toBe('popup-heading-id');
    expect(harness.host.getAttribute('aria-label')).toBeNull();

    const styles = ((OlPopupComponent as any).ɵcmp?.styles ?? []).join('\n');
    expect(styles).toContain('min-width: 24px');
    expect(styles).toContain('min-height: 24px');
    expect(styles).toContain(':focus-visible');
  });

  it('emits closed on Escape when visible, moves focus in on open, and restores focus on close', () => {
    // OpenLayers Overlay wraps the host element in an unattached container until
    // a real Map mounts it; attach the wrapper to document.body so jsdom focus works.
    if (harness.host.parentElement && !harness.host.parentElement.isConnected) {
      document.body.appendChild(harness.host.parentElement);
    }

    // Configure closeButton before opening (matching <ol-popup [closeButton]="true" [position]="pos()">)
    harness.componentRef.setInput('closeButton', true);
    harness.componentRef.changeDetectorRef.detectChanges();

    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const onClose = vi.fn();
    harness.componentRef.instance.closed.subscribe(onClose);

    // Escape while hidden does not emit
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();

    // Open popup -> focus moves into popup close button
    harness.componentRef.setInput('position', [10, 20]);
    harness.componentRef.changeDetectorRef.detectChanges();

    const closeBtn = harness.host.querySelector('button.ol-popup-close') as HTMLButtonElement;
    expect(document.activeElement).toBe(closeBtn);

    // Escape while visible emits closed
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onClose).toHaveBeenCalledOnce();

    // Transition position to null -> focus restores to trigger
    harness.componentRef.setInput('position', null);
    harness.componentRef.changeDetectorRef.detectChanges();
    expect(document.activeElement).toBe(trigger);

    trigger.remove();
  });

  it('projects EPSG:4326 position to map view projection (EPSG:3857)', async () => {
    const projectedHarness = await buildHarness('EPSG:3857');
    const barcelona: [number, number] = [2.1734, 41.3851];

    projectedHarness.componentRef.setInput('position', barcelona);
    projectedHarness.componentRef.changeDetectorRef.detectChanges();

    const overlay = (projectedHarness.stub.map as unknown as { overlays: Overlay[] }).overlays[0];
    expect(overlay.getPosition()).toEqual(transform(barcelona, 'EPSG:4326', 'EPSG:3857'));

    projectedHarness.componentRef.destroy();
  });

  it('passes position through unchanged when coordinateProjection matches the map view projection', async () => {
    const preProjected: [number, number] = [241941.78, 5069231.12];
    const webMercatorHarness = await buildHarness('EPSG:3857');

    webMercatorHarness.componentRef.setInput('coordinateProjection', 'EPSG:3857');
    webMercatorHarness.componentRef.setInput('position', preProjected);
    webMercatorHarness.componentRef.changeDetectorRef.detectChanges();

    const wmOverlay = (webMercatorHarness.stub.map as unknown as { overlays: Overlay[] })
      .overlays[0];
    expect(wmOverlay.getPosition()).toEqual(preProjected);
    webMercatorHarness.componentRef.destroy();

    const geographicCoord: [number, number] = [2.1734, 41.3851];
    const geographicHarness = await buildHarness('EPSG:4326');
    geographicHarness.componentRef.setInput('position', geographicCoord);
    geographicHarness.componentRef.changeDetectorRef.detectChanges();

    const geoOverlay = (geographicHarness.stub.map as unknown as { overlays: Overlay[] })
      .overlays[0];
    expect(geoOverlay.getPosition()).toEqual(geographicCoord);
    geographicHarness.componentRef.destroy();
  });

  it('re-projects position reactively when coordinateProjection changes', async () => {
    const reactiveHarness = await buildHarness('EPSG:3857');
    const coord: [number, number] = [10, 20];

    reactiveHarness.componentRef.setInput('position', coord);
    reactiveHarness.componentRef.changeDetectorRef.detectChanges();

    const overlay = (reactiveHarness.stub.map as unknown as { overlays: Overlay[] }).overlays[0];
    expect(overlay.getPosition()).toEqual(transform(coord, 'EPSG:4326', 'EPSG:3857'));

    reactiveHarness.componentRef.setInput('coordinateProjection', 'EPSG:3857');
    reactiveHarness.componentRef.changeDetectorRef.detectChanges();
    expect(overlay.getPosition()).toEqual(coord);

    reactiveHarness.componentRef.destroy();
  });

  describe('OL_FEATURE_ANCHOR nested mode', () => {
    const buildAnchoredHarness = async (options?: {
      initialCoord?: Coordinate | null;
      anchorProjection?: string;
      viewProjection?: string;
    }) => {
      const stub = createMapStub(options?.viewProjection ?? 'EPSG:3857');
      const anchorCoord = signal<Coordinate | null>(options?.initialCoord ?? [-3.7038, 40.4168]);
      const anchorProj = signal<string>(options?.anchorProjection ?? 'EPSG:4326');
      const click$ = new Subject<OlFeatureEvent>();
      const setAnchorActive = vi.fn();

      const anchor: OlFeatureAnchor = {
        anchorCoordinate: anchorCoord.asReadonly(),
        coordinateProjection: anchorProj.asReadonly(),
        featureClick$: click$.asObservable(),
        setAnchorActive,
      };

      const parent = await ensureRootInjector();
      const env = createEnvironmentInjector(
        [
          { provide: OlMapService, useValue: stub.mapService },
          { provide: OlZoneHelper, useValue: passthroughZone },
          { provide: OL_FEATURE_ANCHOR, useValue: anchor },
        ],
        parent,
      );
      stub.mapService.setReady(stub.map);

      const appRef = parent.get(ApplicationRef);
      const host = document.createElement('div');
      document.body.appendChild(host);

      const componentRef = createComponent(OlPopupComponent, {
        environmentInjector: env,
        hostElement: host,
      });
      appRef.attachView(componentRef.hostView);
      componentRef.changeDetectorRef.detectChanges();

      return { stub, componentRef, host, anchorCoord, anchorProj, click$, setAnchorActive };
    };

    const fakeFeatureClick = (): OlFeatureEvent => ({
      feature: { id: 'm1', geometry: { type: 'Point', coordinates: [-3.7038, 40.4168] } },
      coordinate: [-3.7038, 40.4168],
      pixel: [10, 10],
    });

    it('starts closed, toggles on parent click, tracks anchor coordinate updates, and closes on Escape / close button', async () => {
      const anchored = await buildAnchoredHarness();
      if (anchored.host.parentElement && !anchored.host.parentElement.isConnected) {
        document.body.appendChild(anchored.host.parentElement);
      }
      anchored.componentRef.setInput('closeButton', true);
      anchored.componentRef.changeDetectorRef.detectChanges();

      const onClose = vi.fn();
      anchored.componentRef.instance.closed.subscribe(onClose);

      // Initially closed
      expect(anchored.stub.map.addOverlay).not.toHaveBeenCalled();

      // Click parent -> opens at anchor coordinate
      anchored.click$.next(fakeFeatureClick());
      anchored.componentRef.changeDetectorRef.detectChanges();
      expect(anchored.stub.map.overlays).toHaveLength(1);
      expect(anchored.setAnchorActive).toHaveBeenCalledWith(true);
      const overlay = anchored.stub.map.overlays[0];
      expect(overlay.getPosition()).toEqual(
        transform([-3.7038, 40.4168], 'EPSG:4326', 'EPSG:3857'),
      );

      // Drag updates anchorCoordinate -> popup follows live
      anchored.anchorCoord.set([2.1734, 41.3851]);
      anchored.componentRef.changeDetectorRef.detectChanges();
      expect(overlay.getPosition()).toEqual(transform([2.1734, 41.3851], 'EPSG:4326', 'EPSG:3857'));

      // Escape closes popup, restores state, and emits closed once
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      anchored.componentRef.changeDetectorRef.detectChanges();
      expect(anchored.stub.map.overlays).toHaveLength(0);
      expect(anchored.setAnchorActive).toHaveBeenCalledWith(false);
      expect(onClose).toHaveBeenCalledTimes(1);

      // Click parent again -> reopens; click close button -> closes
      anchored.click$.next(fakeFeatureClick());
      anchored.componentRef.changeDetectorRef.detectChanges();
      expect(anchored.stub.map.overlays).toHaveLength(1);

      const closeBtn = anchored.host.querySelector('button.ol-popup-close') as HTMLButtonElement;
      closeBtn.click();
      anchored.componentRef.changeDetectorRef.detectChanges();
      expect(anchored.stub.map.overlays).toHaveLength(0);
      expect(onClose).toHaveBeenCalledTimes(2);

      anchored.componentRef.destroy();
    });

    it('uses parent anchor coordinateProjection when coordinateProjection input is omitted and respects explicit [position] override', async () => {
      const preProjected: Coordinate = [241941.78, 5069231.12];
      const anchored = await buildAnchoredHarness({
        initialCoord: preProjected,
        anchorProjection: 'EPSG:3857',
        viewProjection: 'EPSG:3857',
      });

      anchored.click$.next(fakeFeatureClick());
      anchored.componentRef.changeDetectorRef.detectChanges();
      expect(anchored.stub.map.overlays[0].getPosition()).toEqual(preProjected);

      // Explicit [position] overrides anchored mode
      anchored.componentRef.setInput('position', [10, 20]);
      anchored.componentRef.changeDetectorRef.detectChanges();
      expect(anchored.stub.map.overlays[0].getPosition()).toEqual(
        transform([10, 20], 'EPSG:4326', 'EPSG:3857'),
      );

      anchored.componentRef.destroy();
    });
  });
});
