import '@angular/compiler';
import { createEnvironmentInjector, EnvironmentInjector, Injector } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OLMap from 'ol/Map';
import View from 'ol/View';
import Feature from 'ol/Feature';
import {
  Circle as CircleGeom,
  LineString,
  MultiLineString,
  MultiPoint,
  MultiPolygon,
  Point,
  Polygon,
} from 'ol/geom';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import Select from 'ol/interaction/Select';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlLayerService } from '@angular-helpers/openlayers/layers';
import { OlAccessibleInteractionBridge } from './accessible-interaction-bridge.service';
import { InteractionStateService } from './interaction-state.service';
import { OlInteractionService } from './interaction.service';
import { SelectInteractionService } from './select-interaction.service';
import type {
  DrawEndEvent,
  DrawStartEvent,
  ModifyEvent,
  SelectEvent,
} from '../models/interaction.types';

function createMapHarness(options?: { withLiveRegion?: boolean; resolution?: number }) {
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

  const cleanupDom = () => {
    map.setTarget(undefined);
    map.dispose();
    host.remove();
  };

  return { host, container, liveRegion, map, view, cleanupDom };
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

describe('OlAccessibleInteractionBridge', () => {
  let stateService: InteractionStateService;
  let zoneHelper: {
    runOutsideAngular: ReturnType<typeof vi.fn>;
    runInsideAngular: ReturnType<typeof vi.fn>;
  };
  let envInjector: EnvironmentInjector;
  let injectorDestroyed = false;
  let bridge: OlAccessibleInteractionBridge;
  let harness: ReturnType<typeof createMapHarness>;

  beforeEach(() => {
    injectorDestroyed = false;
    stateService = new InteractionStateService();
    zoneHelper = {
      runOutsideAngular: vi.fn(<T>(fn: () => T): T => fn()),
      runInsideAngular: vi.fn(<T>(fn: () => T): T => fn()),
    };
    const parent = Injector.create({ providers: [] }) as EnvironmentInjector;
    envInjector = createEnvironmentInjector(
      [
        { provide: InteractionStateService, useValue: stateService },
        { provide: OlZoneHelper, useValue: zoneHelper },
        OlAccessibleInteractionBridge,
      ],
      parent,
    );
    bridge = envInjector.get(OlAccessibleInteractionBridge);
    harness = createMapHarness();
  });

  afterEach(() => {
    bridge.detachAll();
    if (!injectorDestroyed) {
      envInjector.destroy();
      injectorDestroyed = true;
    }
    harness.cleanupDom();
    vi.restoreAllMocks();
  });

  describe('keyboard feature selection (SC 2.1.1)', () => {
    it('cycles features, toggles single and multi selection, syncs Select.getFeatures() and InteractionStateService, and clears on Escape', () => {
      const f1 = new Feature({ geometry: new Point([10, 20]), name: 'Alpha' });
      f1.setId('f-1');
      const f2 = new Feature({ geometry: new Point([30, 40]), name: 'Beta' });
      f2.setId('f-2');

      const layer = new VectorLayer({ source: new VectorSource({ features: [f1, f2] }) });
      layer.set('id', 'cities');
      harness.map.addLayer(layer);

      const select = new Select();
      harness.map.addInteraction(select);

      const events: SelectEvent[] = [];
      stateService.select$.subscribe((e) => events.push(e));

      const detach = bridge.attachSelect('sel-1', harness.map, select, {
        layers: ['cities'],
        multi: false,
      });

      // Ignored when map container does not have focus
      const unfocusedEvent = dispatchKey(harness.container, ']');
      expect(unfocusedEvent.defaultPrevented).toBe(false);

      // Focus map container and cycle forward
      harness.container.focus();
      const nextEvent = dispatchKey(harness.container, ']');
      expect(nextEvent.defaultPrevented).toBe(true);
      expect(harness.liveRegion?.textContent).toContain('Alpha');
      expect(harness.liveRegion?.textContent).toContain('1 of 2');

      // Activate with Enter
      dispatchKey(harness.container, 'Enter');
      expect(select.getFeatures().getArray()).toEqual([f1]);
      expect(stateService.selectedFeatures().map((f) => f.id)).toEqual(['f-1']);
      expect(events).toHaveLength(1);
      expect(events[0].selected.map((f) => f.id)).toEqual(['f-1']);
      expect(events[0].deselected).toEqual([]);
      expect(harness.liveRegion?.textContent).toContain('Selected Alpha');

      // Cycle to second feature with ArrowRight and select (single mode deselects Alpha)
      dispatchKey(harness.container, 'ArrowRight');
      expect(harness.liveRegion?.textContent).toContain('Beta');
      dispatchKey(harness.container, ' ');
      expect(select.getFeatures().getArray()).toEqual([f2]);
      expect(stateService.selectedFeatures().map((f) => f.id)).toEqual(['f-2']);
      expect(events[1].selected.map((f) => f.id)).toEqual(['f-2']);
      expect(events[1].deselected.map((f) => f.id)).toEqual(['f-1']);

      // Toggle off Beta
      dispatchKey(harness.container, 'Enter');
      expect(select.getFeatures().getArray()).toEqual([]);
      expect(stateService.selectedFeatures()).toEqual([]);
      expect(harness.liveRegion?.textContent).toContain('Deselected Beta');

      // Select Beta again then clear with Escape
      dispatchKey(harness.container, 'Enter');
      expect(select.getFeatures().getLength()).toBe(1);
      dispatchKey(harness.container, 'Escape');
      expect(select.getFeatures().getLength()).toBe(0);
      expect(stateService.selectedFeatures()).toEqual([]);
      expect(harness.liveRegion?.textContent).toContain('Selection cleared');

      detach();

      // After detach, keydown is no longer consumed
      const afterDetach = dispatchKey(harness.container, ']');
      expect(afterDetach.defaultPrevented).toBe(false);
    });

    it('accumulates selected features when multi is true and respects layer filtering', () => {
      const f1 = new Feature({ geometry: new Point([1, 1]), name: 'Included' });
      f1.setId('inc-1');
      const f2 = new Feature({ geometry: new Point([2, 2]), name: 'Included Two' });
      f2.setId('inc-2');
      const fExcluded = new Feature({ geometry: new Point([3, 3]), name: 'Excluded' });
      fExcluded.setId('exc-1');

      const includedLayer = new VectorLayer({ source: new VectorSource({ features: [f1, f2] }) });
      includedLayer.set('id', 'target-layer');
      const excludedLayer = new VectorLayer({
        source: new VectorSource({ features: [fExcluded] }),
      });
      excludedLayer.set('id', 'other-layer');
      harness.map.addLayer(includedLayer);
      harness.map.addLayer(excludedLayer);

      const select = new Select({ multi: true });
      harness.map.addInteraction(select);

      const detach = bridge.attachSelect('sel-multi', harness.map, select, {
        layers: ['target-layer'],
        multi: true,
      });

      harness.container.focus();
      dispatchKey(harness.container, ']');
      dispatchKey(harness.container, 'Enter');
      dispatchKey(harness.container, ']');
      dispatchKey(harness.container, 'Enter');

      expect(select.getFeatures().getArray()).toEqual([f1, f2]);
      expect(stateService.selectedFeatures().map((f) => f.id)).toEqual(['inc-1', 'inc-2']);

      // Cycle backward wraps to f1, never visiting Excluded
      dispatchKey(harness.container, '[');
      expect(harness.liveRegion?.textContent).toContain('Included, feature 1 of 2, selected');

      detach();
    });

    it('does not attach keyboard interception for pointerMove hover select or when disabled', () => {
      const select = new Select();
      harness.map.addInteraction(select);

      const detachHover = bridge.attachSelect('hover', harness.map, select, {
        condition: 'pointerMove',
      });
      harness.container.focus();
      expect(dispatchKey(harness.container, ']').defaultPrevented).toBe(false);
      detachHover();

      const detachDisabled = bridge.attachSelect('disabled', harness.map, select, {
        accessibility: { enabled: false },
      });
      expect(dispatchKey(harness.container, ']').defaultPrevented).toBe(false);
      detachDisabled();
    });
  });

  describe('keyboard discrete geometry drawing (SC 2.1.1)', () => {
    it('draws Point, LineString, Polygon, Circle, Ellipse, and Donut without pointer input', () => {
      const source = new VectorSource();
      const starts: DrawStartEvent[] = [];
      const ends: DrawEndEvent[] = [];
      stateService.drawStart$.subscribe((e) => starts.push(e));
      stateService.drawEnd$.subscribe((e) => ends.push(e));

      harness.container.focus();

      // 1. Point
      let detach = bridge.attachDraw('draw-point', harness.map, source, { type: 'Point' });
      dispatchKey(harness.container, 'ArrowRight'); // [110, 200]
      dispatchKey(harness.container, 'Enter');
      expect(starts).toHaveLength(1);
      expect(ends).toHaveLength(1);
      expect(ends[0].type).toBe('Point');
      expect(ends[0].feature.geometry.coordinates).toEqual([110, 200]);
      detach();

      // 2. LineString with Shift large step + Backspace undo + F finish
      detach = bridge.attachDraw('draw-line', harness.map, source, { type: 'LineString' });
      dispatchKey(harness.container, 'Enter'); // [100, 200]
      dispatchKey(harness.container, 'ArrowRight', { shiftKey: true }); // [140, 200]
      dispatchKey(harness.container, ' '); // vertex 2
      dispatchKey(harness.container, 'ArrowUp'); // [140, 210]
      dispatchKey(harness.container, 'Enter'); // vertex 3
      dispatchKey(harness.container, 'Backspace'); // undo vertex 3
      expect(harness.liveRegion?.textContent).toContain('2 remaining');
      dispatchKey(harness.container, 'f');
      expect(ends).toHaveLength(2);
      expect(ends[1].type).toBe('LineString');
      expect(ends[1].feature.geometry.coordinates).toEqual([
        [100, 200],
        [140, 200],
      ]);
      detach();

      // 3. Polygon finished with double-Enter
      detach = bridge.attachDraw('draw-poly', harness.map, source, { type: 'Polygon' });
      dispatchKey(harness.container, 'Enter'); // [100, 200]
      dispatchKey(harness.container, 'ArrowRight', { shiftKey: true }); // [140, 200]
      dispatchKey(harness.container, 'Enter');
      dispatchKey(harness.container, 'ArrowUp', { shiftKey: true }); // [140, 240]
      dispatchKey(harness.container, 'Enter');
      dispatchKey(harness.container, 'Enter'); // double-Enter finishes
      expect(ends).toHaveLength(3);
      expect(ends[2].type).toBe('Polygon');
      const polyCoords = ends[2].feature.geometry.coordinates as number[][][];
      expect(polyCoords[0]).toHaveLength(4);
      expect(polyCoords[0][0]).toEqual(polyCoords[0][3]);
      detach();

      // 4. Circle
      detach = bridge.attachDraw('draw-circle', harness.map, source, { type: 'Circle' });
      dispatchKey(harness.container, 'Enter'); // center [100, 200]
      dispatchKey(harness.container, 'ArrowRight', { shiftKey: true }); // edge [140, 200]
      dispatchKey(harness.container, 'Enter');
      expect(ends).toHaveLength(4);
      expect(ends[3].type).toBe('Circle');
      const drawnCircle = source.getFeatures()[3].getGeometry() as CircleGeom;
      expect(drawnCircle.getCenter()).toEqual([100, 200]);
      expect(drawnCircle.getRadius()).toBe(40);
      detach();

      // 5. Ellipse
      detach = bridge.attachDraw('draw-ellipse', harness.map, source, { type: 'Ellipse' });
      dispatchKey(harness.container, 'Enter');
      dispatchKey(harness.container, 'ArrowRight', { shiftKey: true });
      dispatchKey(harness.container, 'Enter');
      expect(ends).toHaveLength(5);
      expect(ends[4].type).toBe('Ellipse');
      expect(source.getFeatures()[4].getGeometry()?.getType()).toBe('Polygon');
      detach();

      // 6. Donut
      detach = bridge.attachDraw('draw-donut', harness.map, source, { type: 'Donut' });
      dispatchKey(harness.container, 'Enter');
      dispatchKey(harness.container, 'ArrowRight', { shiftKey: true });
      dispatchKey(harness.container, 'Enter');
      expect(ends).toHaveLength(6);
      expect(ends[5].type).toBe('Donut');
      const donutGeom = source.getFeatures()[5].getGeometry() as Polygon;
      expect(donutGeom.getCoordinates()).toHaveLength(2); // outer + inner hole ring
      detach();
    });

    it('cancels in-progress drawing on Escape and respects freehand: true exception', () => {
      const source = new VectorSource();
      const ends: DrawEndEvent[] = [];
      stateService.drawEnd$.subscribe((e) => ends.push(e));
      harness.container.focus();

      const detach = bridge.attachDraw('draw-cancel', harness.map, source, { type: 'LineString' });
      dispatchKey(harness.container, 'Enter');
      dispatchKey(harness.container, 'Escape');
      expect(ends).toHaveLength(0);
      expect(source.getFeatures()).toHaveLength(0);
      expect(harness.liveRegion?.textContent).toContain('Cancelled drawing LineString');
      detach();

      // freehand: true must not intercept keyboard events
      const detachFreehand = bridge.attachDraw('draw-freehand', harness.map, source, {
        type: 'LineString',
        freehand: true,
      });
      expect(dispatchKey(harness.container, 'Enter').defaultPrevented).toBe(false);
      detachFreehand();
    });

    it('invokes attachDraw lifecycle callbacks on move, vertex placement, undo, finish, and cancel', () => {
      const source = new VectorSource();
      const sketchChanges: Array<{ type: string | null; reason: string; vertexCount: number }> = [];
      const drawEnds: Array<{ type: string | undefined }> = [];
      const onDrawCancel = vi.fn();

      harness.container.focus();

      const detachLine = bridge.attachDraw(
        'draw-line-cb',
        harness.map,
        source,
        { type: 'LineString' },
        {
          onSketchChange: (geom, ctx) => {
            sketchChanges.push({
              type: geom?.getType() ?? null,
              reason: ctx.reason,
              vertexCount: ctx.vertexCount,
            });
          },
          onDrawEnd: (_feature, geom) => {
            drawEnds.push({ type: geom.getType() });
          },
          onDrawCancel,
        },
      );

      // Moving before first vertex should not emit onSketchChange
      dispatchKey(harness.container, 'ArrowRight');
      expect(sketchChanges).toHaveLength(0);

      // Place vertex 1
      dispatchKey(harness.container, 'Enter');
      expect(sketchChanges.at(-1)).toEqual({
        type: 'LineString',
        reason: 'vertex',
        vertexCount: 1,
      });

      // Move crosshair after first vertex emits move preview
      dispatchKey(harness.container, 'ArrowRight', { shiftKey: true });
      expect(sketchChanges.at(-1)).toEqual({
        type: 'LineString',
        reason: 'move',
        vertexCount: 1,
      });

      // Place vertex 2
      dispatchKey(harness.container, 'Enter');
      expect(sketchChanges.at(-1)).toEqual({
        type: 'LineString',
        reason: 'vertex',
        vertexCount: 2,
      });

      // Undo back to 1 vertex
      dispatchKey(harness.container, 'Backspace');
      expect(sketchChanges.at(-1)).toEqual({
        type: 'LineString',
        reason: 'undo',
        vertexCount: 1,
      });

      // Undo back to 0 vertices passes null geometry
      dispatchKey(harness.container, 'Backspace');
      expect(sketchChanges.at(-1)).toEqual({
        type: null,
        reason: 'undo',
        vertexCount: 0,
      });

      // Place 2 vertices and finish with F
      dispatchKey(harness.container, 'Enter');
      dispatchKey(harness.container, 'ArrowUp', { shiftKey: true });
      dispatchKey(harness.container, 'Enter');
      dispatchKey(harness.container, 'f');
      expect(drawEnds).toEqual([{ type: 'LineString' }]);

      // Start another sketch and cancel with Escape
      dispatchKey(harness.container, 'Enter');
      dispatchKey(harness.container, 'Escape');
      expect(onDrawCancel).toHaveBeenCalledTimes(1);

      detachLine();
    });
  });

  describe('single-pointer & keyboard vertex modification (SC 2.5.7 & SC 2.1.1)', () => {
    it('relocates polygon vertex with two discrete singleclicks without dragging and keeps ring closed', () => {
      const polygon = new Polygon([
        [
          [0, 0],
          [100, 0],
          [100, 100],
          [0, 0],
        ],
      ]);
      const feature = new Feature({ geometry: polygon, name: 'Parcel' });
      feature.setId('poly-1');
      const source = new VectorSource({ features: [feature] });

      const modifyEvents: ModifyEvent[] = [];
      stateService.modify$.subscribe((e) => modifyEvents.push(e));

      const detach = bridge.attachModify('mod-1', harness.map, source, {});

      // Click 1: pick vertex 0 ([0, 0]) within tolerance
      harness.map.dispatchEvent({
        type: 'singleclick',
        coordinate: [2, 2],
        pixel: [2, 2],
      } as never);

      expect(modifyEvents).toHaveLength(1);
      expect(modifyEvents[0].type).toBe('modifystart');
      expect(harness.liveRegion?.textContent).toContain('Picked vertex 1 on Parcel');

      // Click 2: place vertex at [25, 35]
      harness.map.dispatchEvent({
        type: 'singleclick',
        coordinate: [25, 35],
        pixel: [25, 35],
      } as never);

      expect(modifyEvents).toHaveLength(2);
      expect(modifyEvents[1].type).toBe('modifyend');
      const ring = polygon.getCoordinates()[0];
      expect(ring[0]).toEqual([25, 35]);
      expect(ring[ring.length - 1]).toEqual([25, 35]); // ring remains closed
      expect(harness.liveRegion?.textContent).toContain('Placed vertex at 25, 35');

      detach();
    });

    it('reverts picked vertex on Escape during single-pointer click-to-pick', () => {
      const line = new LineString([
        [0, 0],
        [50, 50],
      ]);
      const feature = new Feature({ geometry: line, name: 'Route' });
      const source = new VectorSource({ features: [feature] });

      const detach = bridge.attachModify('mod-esc', harness.map, source, {});

      harness.map.dispatchEvent({
        type: 'singleclick',
        coordinate: [0, 0],
        pixel: [0, 0],
      } as never);

      harness.container.focus();
      dispatchKey(harness.container, 'ArrowRight');
      expect(line.getCoordinates()[0]).toEqual([10, 0]);

      dispatchKey(harness.container, 'Escape');
      expect(line.getCoordinates()[0]).toEqual([0, 0]);
      expect(harness.liveRegion?.textContent).toContain('Vertex move cancelled');

      detach();
    });

    it('cycles vertices with bracket keys, nudges with Arrow keys, and commits with Enter', () => {
      const point = new Point([10, 20]);
      const feature = new Feature({ geometry: point, name: 'Marker' });
      feature.setId('pt-1');
      const source = new VectorSource({ features: [feature] });

      const modifyEvents: ModifyEvent[] = [];
      stateService.modify$.subscribe((e) => modifyEvents.push(e));

      const detach = bridge.attachModify('mod-kbd', harness.map, source, {
        accessibility: { stepPixels: 5, largeStepPixels: 25 },
      });

      harness.container.focus();
      dispatchKey(harness.container, ']');
      expect(harness.liveRegion?.textContent).toContain('Focused vertex 1 of 1 on Marker');

      dispatchKey(harness.container, 'ArrowRight'); // +5
      expect(modifyEvents).toHaveLength(1);
      expect(modifyEvents[0].type).toBe('modifystart');
      expect(point.getCoordinates()).toEqual([15, 20]);

      dispatchKey(harness.container, 'ArrowUp', { shiftKey: true }); // +25
      expect(point.getCoordinates()).toEqual([15, 45]);

      dispatchKey(harness.container, 'Enter');
      expect(modifyEvents).toHaveLength(2);
      expect(modifyEvents[1].type).toBe('modifyend');
      expect(harness.liveRegion?.textContent).toContain('Placed vertex at 15, 45');

      detach();
    });

    it('edits MultiPoint, MultiLineString, MultiPolygon, and Circle vertices and handles empty sources and rotation', () => {
      const emptySource = new VectorSource();
      const detachEmpty = bridge.attachModify('mod-empty', harness.map, emptySource, {});
      harness.container.focus();

      // Empty source announcements for cycle, nudge, activate, and singleclick
      dispatchKey(harness.container, ']');
      expect(harness.liveRegion?.textContent).toContain('No editable vertices');
      dispatchKey(harness.container, 'ArrowLeft');
      expect(harness.liveRegion?.textContent).toContain('No editable vertices');
      dispatchKey(harness.container, 'Enter');
      expect(harness.liveRegion?.textContent).toContain('No editable vertices');
      harness.map.dispatchEvent({
        type: 'singleclick',
        coordinate: [0, 0],
        pixel: [0, 0],
      } as never);
      expect(harness.liveRegion?.textContent).toContain('No editable vertices');
      // Unhandled key returns false
      expect(dispatchKey(harness.container, 'x').defaultPrevented).toBe(false);
      detachEmpty();

      // MultiPoint with rotated view
      const mp = new MultiPoint([[10, 10]]);
      const mpSource = new VectorSource({ features: [new Feature({ geometry: mp })] });
      harness.view.setRotation(Math.PI / 2);
      let detach = bridge.attachModify('mod-mp', harness.map, mpSource, {});
      dispatchKey(harness.container, ']');
      dispatchKey(harness.container, 'Enter'); // pick
      dispatchKey(harness.container, 'ArrowDown'); // rotated nudge
      dispatchKey(harness.container, 'Enter'); // commit
      expect(mp.getCoordinates()[0]).not.toEqual([10, 10]);
      detach();
      harness.view.setRotation(0);

      // MultiLineString
      const mls = new MultiLineString([
        [
          [20, 20],
          [30, 30],
        ],
      ]);
      const mlsSource = new VectorSource({ features: [new Feature({ geometry: mls })] });
      detach = bridge.attachModify('mod-mls', harness.map, mlsSource, {});
      dispatchKey(harness.container, ']');
      dispatchKey(harness.container, 'ArrowRight');
      dispatchKey(harness.container, 'Enter');
      expect(mls.getCoordinates()[0][0]).toEqual([30, 20]);
      detach();

      // MultiPolygon (moving vertex 0 preserves closed ring)
      const mpoly = new MultiPolygon([
        [
          [
            [40, 40],
            [50, 40],
            [50, 50],
            [40, 40],
          ],
        ],
      ]);
      const mpolySource = new VectorSource({ features: [new Feature({ geometry: mpoly })] });
      detach = bridge.attachModify('mod-mpoly', harness.map, mpolySource, {});
      dispatchKey(harness.container, ']');
      dispatchKey(harness.container, 'ArrowLeft');
      dispatchKey(harness.container, 'Enter');
      const mpolyRing = mpoly.getCoordinates()[0][0];
      expect(mpolyRing[0]).toEqual([30, 40]);
      expect(mpolyRing[mpolyRing.length - 1]).toEqual([30, 40]);
      detach();

      // Circle (center and radius handle + backward cycle + Escape focus clear)
      const circle = new CircleGeom([100, 100], 25);
      const circleSource = new VectorSource({ features: [new Feature({ geometry: circle })] });
      detach = bridge.attachModify('mod-circle', harness.map, circleSource, {});
      dispatchKey(harness.container, '['); // wraps to CircleRadius (index 1)
      dispatchKey(harness.container, 'ArrowRight'); // radius 25 -> 35
      dispatchKey(harness.container, 'Enter');
      expect(circle.getRadius()).toBeCloseTo(35, 3);

      dispatchKey(harness.container, '['); // CircleCenter (index 0)
      dispatchKey(harness.container, 'ArrowUp'); // [100, 100] -> [100, 110]
      dispatchKey(harness.container, 'Enter');
      expect(circle.getCenter()).toEqual([100, 110]);

      dispatchKey(harness.container, 'Escape');
      expect(harness.liveRegion?.textContent).toContain('Vertex editing cancelled');
      detach();

      // Also cover empty select list, unhandled keys in select/draw, and Backspace to 0 vertices
      const emptySelect = new Select();
      harness.map.addInteraction(emptySelect);
      const detachEmptySelect = bridge.attachSelect('sel-empty', harness.map, emptySelect, {});
      dispatchKey(harness.container, ']');
      expect(harness.liveRegion?.textContent).toContain('No selectable features');
      dispatchKey(harness.container, 'Enter');
      expect(harness.liveRegion?.textContent).toContain('No selectable features');
      expect(dispatchKey(harness.container, 'x').defaultPrevented).toBe(false);
      detachEmptySelect();

      const drawSource = new VectorSource();
      const detachDraw = bridge.attachDraw('draw-edge', harness.map, drawSource, {
        type: 'LineString',
      });
      dispatchKey(harness.container, 'ArrowLeft');
      dispatchKey(harness.container, 'ArrowDown');
      dispatchKey(harness.container, 'Enter');
      dispatchKey(harness.container, 'Backspace'); // back to 0 vertices
      expect(harness.liveRegion?.textContent).toContain('0 remaining');
      expect(dispatchKey(harness.container, 'x').defaultPrevented).toBe(false);
      detachDraw();
    });
  });

  describe('live region announcements, customization, and cleanup', () => {
    it('mutates repeated identical status messages with non-empty text for Safari VoiceOver', () => {
      bridge.announce(harness.map, 'Moved vertex');
      const firstText = harness.liveRegion?.textContent;
      expect(firstText).toBe('Moved vertex');

      bridge.announce(harness.map, 'Moved vertex');
      const secondText = harness.liveRegion?.textContent;
      expect(secondText).not.toBe(firstText);
      expect(secondText?.trim().length).toBeGreaterThan(0);

      bridge.announce(harness.map, 'Moved vertex');
      expect(harness.liveRegion?.textContent).toBe('Moved vertex');
    });

    it('creates and removes a fallback polite live region when map has no pre-existing live region', () => {
      const bareHarness = createMapHarness({ withLiveRegion: false });
      try {
        const source = new VectorSource();
        const detach = bridge.attachDraw('bare-draw', bareHarness.map, source, { type: 'Point' });

        const fallback = bareHarness.host.querySelector('[data-ol-live-region="bridge"]');
        expect(fallback).not.toBeNull();
        expect(fallback?.getAttribute('role')).toBe('status');
        expect(fallback?.getAttribute('aria-live')).toBe('polite');

        detach();
        expect(bareHarness.host.querySelector('[data-ol-live-region="bridge"]')).toBeNull();
      } finally {
        bareHarness.cleanupDom();
      }
    });

    it('supports custom keybindings and localized live-region messages', () => {
      const f1 = new Feature({ geometry: new Point([0, 0]), name: 'Madrid' });
      const layer = new VectorLayer({ source: new VectorSource({ features: [f1] }) });
      harness.map.addLayer(layer);
      const select = new Select();
      harness.map.addInteraction(select);

      const detach = bridge.attachSelect('sel-i18n', harness.map, select, {
        accessibility: {
          keybindings: { next: ['n'], activate: ['s'] },
          messages: {
            selectModeActive: 'Selección activa',
            featureFocused: (label, idx, total) => `${label} (${idx}/${total})`,
            featureSelected: (label) => `Seleccionado: ${label}`,
          },
        },
      });

      expect(harness.liveRegion?.textContent).toBe('Selección activa');
      harness.container.focus();
      dispatchKey(harness.container, 'n');
      expect(harness.liveRegion?.textContent).toBe('Madrid (1/1)');
      dispatchKey(harness.container, 's');
      expect(harness.liveRegion?.textContent).toBe('Seleccionado: Madrid');

      detach();
    });

    it('cleans up all listeners and overlays on DestroyRef destroy and integrates with OlInteractionService', async () => {
      const source = new VectorSource({
        features: [new Feature({ geometry: new Point([5, 5]), name: 'City' })],
      });
      const vectorLayer = new VectorLayer({ source });
      vectorLayer.set('id', 'cities');
      harness.map.addLayer(vectorLayer);

      const mapServiceStub = {
        getMap: () => harness.map,
        onReady: (cb: (m: OLMap) => void) => cb(harness.map),
      };
      const layerServiceStub = {
        getLayer: (id: string) => (id === 'cities' ? vectorLayer : undefined),
      };

      const integrationInjector = Injector.create({
        providers: [
          { provide: OlMapService, useValue: mapServiceStub },
          { provide: OlZoneHelper, useValue: zoneHelper },
          { provide: OlLayerService, useValue: layerServiceStub },
          InteractionStateService,
          OlAccessibleInteractionBridge,
          SelectInteractionService,
          OlInteractionService,
        ],
      });

      const interactionService = integrationInjector.get(OlInteractionService);
      interactionService.enableSelect('sel-int', { layers: ['cities'] });

      harness.container.focus();
      dispatchKey(harness.container, ']');
      dispatchKey(harness.container, 'Enter');
      expect(interactionService.selectionCount()).toBe(1);

      // Switching to exclusive draw automatically cleans up select's bridge listeners
      interactionService.enableDraw('draw-int', { type: 'Point', source: 'cities' });
      await vi.waitFor(() => {
        expect(interactionService.isActive('draw-int')).toBe(true);
      });
      expect(interactionService.isActive('sel-int')).toBe(false);

      // Disable draw cleans up all bridge listeners & overlay layer
      interactionService.disableInteraction('draw-int');
      expect(dispatchKey(harness.container, 'Enter').defaultPrevented).toBe(false);

      // Verify DestroyRef callback detaches active modes when injector is destroyed
      bridge.attachDraw('destroy-test', harness.map, source, { type: 'Point' });
      expect(dispatchKey(harness.container, 'Enter').defaultPrevented).toBe(true);
      envInjector.destroy();
      injectorDestroyed = true;
      expect(dispatchKey(harness.container, 'Enter').defaultPrevented).toBe(false);
    });
  });
});
