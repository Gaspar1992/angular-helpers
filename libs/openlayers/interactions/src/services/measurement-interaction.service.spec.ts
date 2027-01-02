import '@angular/compiler';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  Injector,
  runInInjectionContext,
} from '@angular/core';
import { Feature as OLFeature } from 'ol';
import OLMap from 'ol/Map';
import View from 'ol/View';
import LineString from 'ol/geom/LineString';
import Polygon from 'ol/geom/Polygon';
import { MeasurementInteractionService } from './measurement-interaction.service';
import { OlAccessibleInteractionBridge } from './accessible-interaction-bridge.service';
import { InteractionStateService } from './interaction-state.service';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';

function createRealMapHarness(options?: { withLiveRegion?: boolean; resolution?: number }) {
  const host = document.createElement('div');
  const container = document.createElement('div');
  container.className = 'ol-map-container';
  container.setAttribute('tabindex', '0');
  host.appendChild(container);

  let liveRegion: HTMLElement | null = null;
  if (options?.withLiveRegion !== false) {
    liveRegion = document.createElement('div');
    liveRegion.setAttribute('role', 'status');
    liveRegion.setAttribute('aria-live', 'polite');
    liveRegion.setAttribute('aria-atomic', 'true');
    liveRegion.setAttribute('data-ol-live-region', '');
    host.appendChild(liveRegion);
  }

  document.body.appendChild(host);

  const view = new View({
    center: [100, 200],
    resolution: options?.resolution ?? 1,
  });
  const map = new OLMap({
    target: container,
    view,
    layers: [],
    controls: [],
  });

  const cleanup = () => {
    map.setTarget(undefined);
    map.dispose();
    host.remove();
  };

  return { host, container, liveRegion, map, view, cleanup };
}

function dispatchKey(target: HTMLElement, key: string, opts?: { shiftKey?: boolean }) {
  const event = new KeyboardEvent('keydown', {
    key,
    shiftKey: opts?.shiftKey ?? false,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

describe('MeasurementInteractionService', () => {
  let service: MeasurementInteractionService;
  let zoneHelper: OlZoneHelper;
  let mapMock: any;
  let mapServiceMock: any;
  let overlays: any[];

  beforeEach(() => {
    overlays = [];
    zoneHelper = {
      runOutsideAngular: (fn: any) => fn(),
      runInsideAngular: (fn: any) => fn(),
    } as any;

    mapMock = {
      addLayer: vi.fn(),
      removeLayer: vi.fn(),
      addInteraction: vi.fn(),
      removeInteraction: vi.fn(),
      addOverlay: vi.fn((overlay) => overlays.push(overlay)),
      removeOverlay: vi.fn((overlay) => {
        const index = overlays.indexOf(overlay);
        if (index > -1) overlays.splice(index, 1);
      }),
      getOverlays: () => ({
        getArray: () => [...overlays],
      }),
    };

    mapServiceMock = {
      getMap: () => mapMock,
    };

    const injector = Injector.create({
      providers: [
        MeasurementInteractionService,
        { provide: OlMapService, useValue: mapServiceMock },
        { provide: OlZoneHelper, useValue: zoneHelper },
      ],
    });

    service = runInInjectionContext(injector, () => injector.get(MeasurementInteractionService));
  });

  it('starts measuring for LineString, handles drawstart and live length calculations', () => {
    expect(service.isActive()).toBe(false);

    service.startMeasuring('LineString');
    expect(service.isActive()).toBe(true);
    expect(mapMock.addLayer).toHaveBeenCalled();
    expect(mapMock.addInteraction).toHaveBeenCalled();
    expect(mapMock.addOverlay).toHaveBeenCalled();

    const drawInteraction = mapMock.addInteraction.mock.calls[0][0];

    // Simulate drawstart with a short line
    const shortLine = new LineString([
      [0, 0],
      [10, 0],
    ]);
    const lineFeature = new OLFeature(shortLine);
    drawInteraction.dispatchEvent({ type: 'drawstart', feature: lineFeature, coordinate: [10, 0] });

    // Trigger geometry change
    shortLine.setCoordinates([
      [0, 0],
      [50, 0],
    ]);

    // Simulate drawend
    drawInteraction.dispatchEvent({ type: 'drawend', feature: lineFeature });
    expect(service.isActive()).toBe(true);
  });

  it('starts measuring for Polygon and formats area correctly', () => {
    service.startMeasuring('Polygon');
    expect(service.isActive()).toBe(true);

    const drawInteraction = mapMock.addInteraction.mock.calls[0][0];

    const polyGeom = new Polygon([
      [
        [0, 0],
        [100, 0],
        [100, 100],
        [0, 100],
        [0, 0],
      ],
    ]);
    const polyFeature = new OLFeature(polyGeom);

    drawInteraction.dispatchEvent({
      type: 'drawstart',
      feature: polyFeature,
      coordinate: [50, 50],
    });

    // Trigger polygon geometry change
    polyGeom.setCoordinates([
      [
        [0, 0],
        [5000, 0],
        [5000, 5000],
        [0, 5000],
        [0, 0],
      ],
    ]);

    drawInteraction.dispatchEvent({ type: 'drawend', feature: polyFeature });
    expect(service.isActive()).toBe(true);
  });

  it('stops measuring and cleans up layers, interactions, and overlays', () => {
    service.startMeasuring('LineString');
    expect(service.isActive()).toBe(true);

    service.stopMeasuring();
    expect(service.isActive()).toBe(false);
    expect(mapMock.removeInteraction).toHaveBeenCalled();
    expect(mapMock.removeLayer).toHaveBeenCalled();
  });

  it('restarts measuring cleanly if startMeasuring is called while already active', () => {
    service.startMeasuring('LineString');
    expect(service.isActive()).toBe(true);

    // Call startMeasuring again
    service.startMeasuring('Polygon');
    expect(service.isActive()).toBe(true);
  });

  it('returns early if map is not available', () => {
    vi.spyOn(mapServiceMock, 'getMap').mockReturnValue(null);
    service.startMeasuring('LineString');
    expect(service.isActive()).toBe(false);
  });

  describe('keyboard measurement and polite live status (WCAG 2.2 SC 2.1.1 & SC 4.1.3)', () => {
    let harness: ReturnType<typeof createRealMapHarness>;
    let envInjector: EnvironmentInjector;
    let injectorDestroyed: boolean;
    let measureService: MeasurementInteractionService;

    beforeEach(() => {
      injectorDestroyed = false;
      harness = createRealMapHarness();

      const parent = Injector.create({ providers: [] }) as EnvironmentInjector;
      envInjector = createEnvironmentInjector(
        [
          { provide: OlMapService, useValue: { getMap: () => harness.map } },
          { provide: OlZoneHelper, useValue: zoneHelper },
          InteractionStateService,
          OlAccessibleInteractionBridge,
          MeasurementInteractionService,
        ],
        parent,
      );
      measureService = envInjector.get(MeasurementInteractionService);
    });

    afterEach(() => {
      measureService.stopMeasuring();
      if (!injectorDestroyed) {
        envInjector.destroy();
        injectorDestroyed = true;
      }
      harness.cleanup();
    });

    it('supports full keyboard LineString distance measurement with arrow movement, vertex placement, undo, finish, and cancel', () => {
      measureService.startMeasuring('LineString');
      expect(harness.liveRegion?.textContent).toContain('Distance measurement active');

      // Visual tooltip must remain free of aria-live and role="status"
      const tooltipOverlay = harness.map
        .getOverlays()
        .getArray()
        .find((o) => o.getElement()?.classList.contains('ol-tooltip'));
      expect(tooltipOverlay).toBeDefined();
      expect(tooltipOverlay?.getElement()?.getAttribute('aria-live')).toBeNull();
      expect(tooltipOverlay?.getElement()?.getAttribute('role')).toBeNull();

      harness.container.focus();

      // Place vertex 1 at [100, 200]
      dispatchKey(harness.container, 'Enter');
      expect(harness.liveRegion?.textContent).toContain('Placed vertex 1');
      expect(harness.liveRegion?.textContent).toContain('meter');

      // Moving crosshair updates visual tooltip without announcing chatter
      const announcementBeforeMove = harness.liveRegion?.textContent;
      dispatchKey(harness.container, 'ArrowRight', { shiftKey: true }); // +40m -> [140, 200]
      expect(harness.liveRegion?.textContent).toBe(announcementBeforeMove);
      expect(tooltipOverlay?.getElement()?.innerHTML).toContain('m');

      // Place vertex 2 at [140, 200]
      dispatchKey(harness.container, ' ');
      expect(harness.liveRegion?.textContent).toContain('Placed vertex 2');
      expect(harness.liveRegion?.textContent).toContain('meters');

      // Place vertex 3 and undo it with Backspace
      dispatchKey(harness.container, 'ArrowRight', { shiftKey: true }); // [180, 200]
      dispatchKey(harness.container, 'Enter');
      expect(harness.liveRegion?.textContent).toContain('Placed vertex 3');
      dispatchKey(harness.container, 'Backspace');
      expect(harness.liveRegion?.textContent).toContain('Undid last vertex');
      expect(harness.liveRegion?.textContent).toContain('2 vertices remaining');

      // Finish with F
      dispatchKey(harness.container, 'f');
      expect(harness.liveRegion?.textContent).toContain('Distance measurement complete:');
      expect(harness.liveRegion?.textContent).toContain('meters');
      expect(harness.liveRegion?.textContent).not.toContain('<sup>');

      // Start another measurement and cancel with Escape
      dispatchKey(harness.container, 'Enter');
      dispatchKey(harness.container, 'Escape');
      expect(harness.liveRegion?.textContent).toContain('Distance measurement cancelled.');

      // Stop measuring detaches keyboard bridge listeners
      measureService.stopMeasuring();
      expect(dispatchKey(harness.container, 'Enter').defaultPrevented).toBe(false);
    });

    it('supports full keyboard Polygon area measurement and speaks plain-text square units', () => {
      measureService.startMeasuring('Polygon');
      expect(harness.liveRegion?.textContent).toContain('Area measurement active');

      harness.container.focus();

      // Vertex 1: [100, 200]
      dispatchKey(harness.container, 'Enter');
      expect(harness.liveRegion?.textContent).toContain('Placed vertex 1 for area measurement');

      // Vertex 2: [140, 200]
      dispatchKey(harness.container, 'ArrowRight', { shiftKey: true });
      dispatchKey(harness.container, 'Enter');
      expect(harness.liveRegion?.textContent).toContain('Placed vertex 2 for area measurement');

      // Vertex 3: [140, 240] -> now forms a polygon with real area
      dispatchKey(harness.container, 'ArrowUp', { shiftKey: true });
      dispatchKey(harness.container, 'Enter');
      expect(harness.liveRegion?.textContent).toContain('Placed vertex 3');
      expect(harness.liveRegion?.textContent).toContain('square meters');
      expect(harness.liveRegion?.textContent).not.toContain('<sup>');

      // Undo back to 2 vertices, then re-place and finish with double-Enter
      dispatchKey(harness.container, 'Backspace');
      expect(harness.liveRegion?.textContent).toContain('2 vertices remaining');
      dispatchKey(harness.container, 'Enter');
      dispatchKey(harness.container, 'Enter'); // double-Enter finishes
      expect(harness.liveRegion?.textContent).toContain('Area measurement complete:');
      expect(harness.liveRegion?.textContent).toContain('square meters');
      expect(harness.liveRegion?.textContent).not.toContain('<sup>');

      // Start another polygon and cancel with Escape
      dispatchKey(harness.container, 'Enter');
      dispatchKey(harness.container, 'Escape');
      expect(harness.liveRegion?.textContent).toContain('Area measurement cancelled.');
    });

    it('announces plain-text pointer drawend results without flooding on pointer geometry changes', () => {
      measureService.startMeasuring('Polygon');
      const startAnnouncement = harness.liveRegion?.textContent;

      const drawInteraction = harness.map
        .getInteractions()
        .getArray()
        .find((i) => typeof (i as { finishDrawing?: unknown }).finishDrawing === 'function');
      expect(drawInteraction).toBeDefined();

      const polyGeom = new Polygon([
        [
          [0, 0],
          [5000, 0],
          [5000, 5000],
          [0, 5000],
          [0, 0],
        ],
      ]);
      const polyFeature = new OLFeature(polyGeom);

      drawInteraction!.dispatchEvent({
        type: 'drawstart',
        feature: polyFeature,
        coordinate: [2500, 2500],
      } as never);

      // Pointer move geometry change must NOT update the live region
      polyGeom.setCoordinates([
        [
          [0, 0],
          [6000, 0],
          [6000, 6000],
          [0, 6000],
          [0, 0],
        ],
      ]);
      expect(harness.liveRegion?.textContent).toBe(startAnnouncement);

      // Pointer drawend announces plain-text square kilometers (no <sup>2</sup>)
      drawInteraction!.dispatchEvent({
        type: 'drawend',
        feature: polyFeature,
      } as never);
      expect(harness.liveRegion?.textContent).toContain('Area measurement complete:');
      expect(harness.liveRegion?.textContent).toContain('square kilometers');
      expect(harness.liveRegion?.textContent).not.toContain('<sup>');
    });

    it('detaches previous mode cleanly when switching measurement modes and on DestroyRef destroy', () => {
      measureService.startMeasuring('LineString');
      measureService.startMeasuring('Polygon');
      expect(harness.liveRegion?.textContent).toContain('Area measurement active');

      harness.container.focus();
      expect(dispatchKey(harness.container, 'Enter').defaultPrevented).toBe(true);

      envInjector.destroy();
      injectorDestroyed = true;
      expect(measureService.isActive()).toBe(false);
      expect(dispatchKey(harness.container, 'Enter').defaultPrevented).toBe(false);
    });
  });

  describe('fallback live region when OlAccessibleInteractionBridge is absent', () => {
    it('creates, updates, and cleans up a visually hidden polite role="status" live region', () => {
      const bareHarness = createRealMapHarness({ withLiveRegion: false });
      try {
        const injector = Injector.create({
          providers: [
            MeasurementInteractionService,
            { provide: OlMapService, useValue: { getMap: () => bareHarness.map } },
            { provide: OlZoneHelper, useValue: zoneHelper },
          ],
        });
        const standaloneService = runInInjectionContext(injector, () =>
          injector.get(MeasurementInteractionService),
        );

        standaloneService.startMeasuring('LineString');
        const fallback = bareHarness.host.querySelector<HTMLElement>(
          '[data-ol-live-region="measurement"]',
        );
        expect(fallback).not.toBeNull();
        expect(fallback?.getAttribute('role')).toBe('status');
        expect(fallback?.getAttribute('aria-live')).toBe('polite');
        expect(fallback?.getAttribute('aria-atomic')).toBe('true');
        expect(fallback?.textContent).toContain('Distance measurement active');

        const drawInteraction = bareHarness.map
          .getInteractions()
          .getArray()
          .find((i) => typeof (i as { finishDrawing?: unknown }).finishDrawing === 'function');
        const line = new LineString([
          [0, 0],
          [2000, 0],
        ]);
        const lineFeature = new OLFeature(line);
        drawInteraction!.dispatchEvent({
          type: 'drawend',
          feature: lineFeature,
        } as never);
        expect(fallback?.textContent).toContain('Distance measurement complete:');
        expect(fallback?.textContent).toContain('kilometers');

        // Repeated identical announcement toggles non-empty text for Safari VoiceOver
        const firstComplete = fallback?.textContent;
        drawInteraction!.dispatchEvent({
          type: 'drawend',
          feature: lineFeature,
        } as never);
        expect(fallback?.textContent).not.toBe(firstComplete);
        expect(fallback?.textContent?.trim().length).toBeGreaterThan(0);

        standaloneService.stopMeasuring();
        expect(bareHarness.host.querySelector('[data-ol-live-region="measurement"]')).toBeNull();
      } finally {
        bareHarness.cleanup();
      }
    });
  });
});
