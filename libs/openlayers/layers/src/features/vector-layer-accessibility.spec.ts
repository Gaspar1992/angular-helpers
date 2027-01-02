import '@angular/compiler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApplicationRef,
  Component,
  createComponent,
  createEnvironmentInjector,
  EnvironmentInjector,
  provideZonelessChangeDetection,
  signal,
  viewChild,
} from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import type OLFeature from 'ol/Feature';
import OLMap from 'ol/Map';
import View from 'ol/View';
import { Circle as CircleGeom, LineString, Point, Polygon } from 'ol/geom';
import type VectorLayer from 'ol/layer/Vector';
import type VectorSource from 'ol/source/Vector';
import { fromLonLat } from 'ol/proj';
import {
  type Coordinate,
  OL_A11Y_PRIORITY_INTERACTION,
  OL_ACCESSIBILITY_OVERLAY_FLAG,
  type OlFeatureDragEvent,
  type OlFeatureEvent,
  OlMapAccessibilityCoordinator,
  OlMapService,
  OlZoneHelper,
} from '@angular-helpers/openlayers/core';
import { OlLayerService } from '../services/layer.service';
import type { VectorLayerAccessibilityConfig } from '../models/layer.types';
import { OlVectorLayerComponent } from './vector-layer.component';
import { OlMarkerComponent } from './marker.component';
import { OlPolygonComponent } from './polygon.component';
import { OlPolylineComponent } from './polyline.component';
import { OlCircleComponent } from './circle.component';

@Component({ selector: 'ol-vector-a11y-test-root', template: '' })
class RootComponent {}

let rootInjector: EnvironmentInjector | null = null;
const ensureRootInjector = async (): Promise<EnvironmentInjector> => {
  if (rootInjector) return rootInjector;
  const host = document.createElement('ol-vector-a11y-test-root');
  document.body.appendChild(host);
  const appRef = await bootstrapApplication(RootComponent, {
    providers: [provideZonelessChangeDetection()],
  });
  rootInjector = appRef.injector as EnvironmentInjector;
  return rootInjector;
};

const flush = async (appRef: ApplicationRef, changeDetectorRef: { detectChanges(): void }) => {
  changeDetectorRef.detectChanges();
  appRef.tick();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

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

describe('OlVectorLayerComponent Keyboard & Single-Pointer Accessibility Bridge', () => {
  let hostEl: HTMLElement;
  let container: HTMLElement;
  let liveRegion: HTMLElement;
  let map: OLMap;
  let view: View;
  let zoneHelperMock: {
    runOutsideAngular: ReturnType<typeof vi.fn>;
    runInsideAngular: ReturnType<typeof vi.fn>;
  };
  let mapServiceMock: {
    getMap: ReturnType<typeof vi.fn>;
    onReady: ReturnType<typeof vi.fn>;
  };
  let hitFeatures: Array<{ feature: OLFeature; layer: unknown }>;
  let clickListeners: Array<(event: unknown) => void>;

  beforeEach(() => {
    hostEl = document.createElement('div');
    container = document.createElement('div');
    container.className = 'ol-map-container';
    container.setAttribute('tabindex', '0');
    hostEl.appendChild(container);

    liveRegion = document.createElement('div');
    liveRegion.setAttribute('role', 'status');
    liveRegion.setAttribute('aria-live', 'polite');
    liveRegion.setAttribute('aria-atomic', 'true');
    liveRegion.setAttribute('data-ol-live-region', '');
    hostEl.appendChild(liveRegion);
    document.body.appendChild(hostEl);

    view = new View({
      center: fromLonLat([0, 0]),
      resolution: 1000,
      projection: 'EPSG:3857',
    });
    map = new OLMap({
      target: container,
      view,
      layers: [],
      controls: [],
    });

    hitFeatures = [];
    clickListeners = [];

    const origOn = map.on.bind(map);
    vi.spyOn(map, 'on').mockImplementation(((type: string, listener: (e: unknown) => void) => {
      if (type === 'click') {
        clickListeners.push(listener);
      }
      return origOn(type as never, listener as never);
    }) as typeof map.on);

    vi.spyOn(map, 'forEachFeatureAtPixel').mockImplementation(
      (
        _pixel: number[],
        cb: (f: OLFeature, l: unknown) => unknown,
        opts?: { layerFilter?: (l: unknown) => boolean },
      ) => {
        for (const hit of hitFeatures) {
          if (opts?.layerFilter && !opts.layerFilter(hit.layer)) continue;
          const result = cb(hit.feature, hit.layer);
          if (result) return result;
        }
        return undefined;
      },
    );

    zoneHelperMock = {
      runOutsideAngular: vi.fn(<T>(fn: () => T) => fn()),
      runInsideAngular: vi.fn(<T>(fn: () => T) => fn()),
    };
    mapServiceMock = {
      getMap: vi.fn().mockReturnValue(map),
      onReady: vi.fn((cb: (m: OLMap) => void) => cb(map)),
    };
  });

  afterEach(() => {
    map.setTarget(undefined);
    map.dispose();
    hostEl.remove();
    vi.restoreAllMocks();
  });

  const emitMapClick = (pixel: [number, number], coordinate: [number, number]) => {
    for (const listener of clickListeners.slice()) {
      listener({ pixel, coordinate });
    }
  };

  const getOverlayFeatures = (): OLFeature[] => {
    const overlayLayers = map
      .getLayers()
      .getArray()
      .filter((l) => l.get(OL_ACCESSIBILITY_OVERLAY_FLAG) === true) as VectorLayer<VectorSource>[];
    return overlayLayers.flatMap((l) => l.getSource()?.getFeatures() ?? []);
  };

  const mountHost = async <T>(componentType: new () => T) => {
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [
        { provide: OlMapService, useValue: mapServiceMock },
        { provide: OlZoneHelper, useValue: zoneHelperMock },
        OlLayerService,
      ],
      parent,
    );

    const appRef = parent.get(ApplicationRef);
    const layerService = env.get(OlLayerService);
    const coordinator = env.get(OlMapAccessibilityCoordinator);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const componentRef = createComponent(componentType, {
      environmentInjector: env,
      hostElement: host,
    });
    appRef.attachView(componentRef.hostView);
    await flush(appRef, componentRef.changeDetectorRef);

    return {
      componentRef,
      instance: componentRef.instance,
      layerService,
      coordinator,
      appRef,
      destroy: () => {
        componentRef.destroy();
        env.destroy();
        host.remove();
      },
    };
  };

  it('resolves ariaLabel fallback chain and supports keyboard cycling, focus overlay, featureClick, and Shift+Enter featureDblClick across all 4 shapes', async () => {
    @Component({
      imports: [
        OlVectorLayerComponent,
        OlMarkerComponent,
        OlPolygonComponent,
        OlPolylineComponent,
        OlCircleComponent,
      ],
      template: `
        <ol-vector-layer id="a11y-shapes">
          <ol-marker
            id="m-aria"
            [position]="[0, 0]"
            ariaLabel="Headquarters Pin"
            label="Ignored Label"
            (featureClick)="clicks.push($event)"
            (featureDblClick)="dblClicks.push($event)"
          />
          <ol-marker
            id="m-label"
            [position]="[1, 1]"
            label="Branch Office"
            (featureClick)="clicks.push($event)"
          />
          <ol-polygon
            id="poly-prop"
            [coordinates]="[
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 0],
            ]"
            [properties]="{ name: 'Restricted Zone' }"
            (featureClick)="clicks.push($event)"
          />
          <ol-polyline
            id="line-title"
            [coordinates]="[
              [0, 0],
              [2, 2],
            ]"
            [properties]="{ title: 'Main Route' }"
            (featureClick)="clicks.push($event)"
          />
          <ol-circle
            id="circle-id-fallback"
            [center]="[2, 2]"
            [radius]="500"
            (featureClick)="clicks.push($event)"
          />
        </ol-vector-layer>
      `,
    })
    class AllShapesHost {
      clicks: OlFeatureEvent[] = [];
      dblClicks: OlFeatureEvent[] = [];
    }

    const { instance, destroy } = await mountHost(AllShapesHost);

    // Ignored when map container does not have focus
    expect(dispatchKey(container, ']').defaultPrevented).toBe(false);

    container.focus();

    // Cycle forward through all 5 features and verify ariaLabel fallback order + focus overlay
    const next1 = dispatchKey(container, ']');
    expect(next1.defaultPrevented).toBe(true);
    expect(liveRegion.textContent).toContain('Headquarters Pin');
    expect(liveRegion.textContent).toContain('1 of 5');
    expect(getOverlayFeatures()).toHaveLength(1);

    // Enter dispatches featureClick
    dispatchKey(container, 'Enter');
    expect(instance.clicks).toHaveLength(1);
    expect(instance.clicks[0].feature.id).toBe('m-aria');
    expect(liveRegion.textContent).toContain('Activated Headquarters Pin');

    // Shift+Enter dispatches featureDblClick
    dispatchKey(container, 'Enter', { shiftKey: true });
    expect(instance.dblClicks).toHaveLength(1);
    expect(instance.dblClicks[0].feature.id).toBe('m-aria');
    expect(liveRegion.textContent).toContain('Double-clicked Headquarters Pin');

    // ArrowRight cycles to marker with label fallback
    dispatchKey(container, 'ArrowRight');
    expect(liveRegion.textContent).toContain('Branch Office');
    expect(liveRegion.textContent).toContain('2 of 5');

    // Space activates Branch Office
    dispatchKey(container, ' ');
    expect(instance.clicks).toHaveLength(2);
    expect(instance.clicks[1].feature.id).toBe('m-label');

    // Cycle to polygon (properties.name), polyline (properties.title), circle (id fallback)
    dispatchKey(container, ']');
    expect(liveRegion.textContent).toContain('Restricted Zone');
    dispatchKey(container, ']');
    expect(liveRegion.textContent).toContain('Main Route');
    dispatchKey(container, ']');
    expect(liveRegion.textContent).toContain('circle-id-fallback');

    // Cycle backward wraps to Main Route
    dispatchKey(container, '[');
    expect(liveRegion.textContent).toContain('Main Route');

    // Escape clears focus and overlay
    const esc = dispatchKey(container, 'Escape');
    expect(esc.defaultPrevented).toBe(true);
    expect(getOverlayFeatures()).toHaveLength(0);
    expect(liveRegion.textContent).toContain('Feature focus cleared');

    destroy();
  });

  it('supports keyboard move mode (M, Arrow, Shift+Arrow, rotation, Enter commit, Escape cancel rollback) across draggable marker, polygon, polyline, and circle', async () => {
    @Component({
      imports: [
        OlVectorLayerComponent,
        OlMarkerComponent,
        OlPolygonComponent,
        OlPolylineComponent,
        OlCircleComponent,
      ],
      template: `
        <ol-vector-layer id="move-shapes" coordinateProjection="EPSG:3857">
          <ol-marker
            id="drag-marker"
            [position]="[1000, 2000]"
            ariaLabel="Delivery Pin"
            [draggable]="true"
            (dragStart)="dragStarts.push($event)"
            (drag)="drags.push($event)"
            (dragEnd)="dragEnds.push($event)"
          />
          <ol-polygon
            id="drag-poly"
            [coordinates]="[
              [0, 0],
              [100, 0],
              [100, 100],
              [0, 0],
            ]"
            ariaLabel="Delivery Area"
            [draggable]="true"
            (dragEnd)="dragEnds.push($event)"
          />
          <ol-polyline
            id="drag-line"
            [coordinates]="[
              [0, 0],
              [100, 0],
            ]"
            ariaLabel="Delivery Path"
            [draggable]="true"
            (dragEnd)="dragEnds.push($event)"
          />
          <ol-circle
            id="drag-circle"
            [center]="[500, 500]"
            [radius]="250"
            ariaLabel="Delivery Radius"
            [draggable]="true"
            (dragEnd)="dragEnds.push($event)"
          />
        </ol-vector-layer>
      `,
    })
    class KeyboardMoveHost {
      dragStarts: OlFeatureDragEvent[] = [];
      drags: OlFeatureDragEvent[] = [];
      dragEnds: OlFeatureDragEvent[] = [];
      marker = viewChild.required(OlMarkerComponent);
      polygon = viewChild.required(OlPolygonComponent);
      polyline = viewChild.required(OlPolylineComponent);
      circle = viewChild.required(OlCircleComponent);
    }

    const { instance, layerService, appRef, componentRef, destroy } =
      await mountHost(KeyboardMoveHost);
    const layer = layerService.getLayer('move-shapes') as VectorLayer<VectorSource>;
    const source = layer.getSource()!;

    container.focus();
    // Focus Delivery Pin
    dispatchKey(container, ']');
    expect(liveRegion.textContent).toContain('Delivery Pin');
    expect(liveRegion.textContent).toContain('draggable');

    // Enter move mode with M
    dispatchKey(container, 'm');
    expect(instance.dragStarts).toHaveLength(1);
    expect(liveRegion.textContent).toContain('Move mode active for Delivery Pin');

    // Nudge right by default 10px * 1000 resolution = +10000
    dispatchKey(container, 'ArrowRight');
    expect(instance.drags).toHaveLength(1);
    expect(instance.drags[0].coordinate[0]).toBeCloseTo(11000, 2);
    expect(instance.drags[0].coordinate[1]).toBeCloseTo(2000, 2);

    // Shift+ArrowUp nudges by 40px * 1000 resolution = +40000
    dispatchKey(container, 'ArrowUp', { shiftKey: true });
    expect(instance.drags).toHaveLength(2);
    expect(instance.drags[1].coordinate[0]).toBeCloseTo(11000, 2);
    expect(instance.drags[1].coordinate[1]).toBeCloseTo(42000, 2);

    // Escape cancels move mode and restores original position WITHOUT clearing focus
    dispatchKey(container, 'Escape');
    expect(liveRegion.textContent).toContain('Cancelled moving Delivery Pin');
    const revertedMarkerCoords = (
      source.getFeatureById('drag-marker')!.getGeometry() as Point
    ).getCoordinates();
    expect(revertedMarkerCoords[0]).toBeCloseTo(1000, 2);
    expect(revertedMarkerCoords[1]).toBeCloseTo(2000, 2);
    // Focus overlay is still rendered because Escape cancelled move mode before clearing focus
    expect(getOverlayFeatures()).toHaveLength(1);

    // Re-enter move mode, rotate view by 90 degrees, nudge ArrowRight -> moves +Y!
    view.setRotation(Math.PI / 2);
    dispatchKey(container, 'M');
    dispatchKey(container, 'ArrowRight');
    dispatchKey(container, 'Enter');
    await flush(appRef, componentRef.changeDetectorRef);

    expect(instance.dragEnds).toHaveLength(1);
    expect(instance.dragEnds[0].coordinate[0]).toBeCloseTo(1000, 2);
    expect(instance.dragEnds[0].coordinate[1]).toBeCloseTo(12000, 2);
    expect(instance.marker().feature()!.geometry.coordinates).toEqual([
      expect.closeTo(1000, 2),
      expect.closeTo(12000, 2),
    ]);
    expect(liveRegion.textContent).toContain('Placed Delivery Pin');

    // Reset rotation and test polygon, polyline, and circle keyboard moves
    view.setRotation(0);

    // Polygon
    dispatchKey(container, ']');
    dispatchKey(container, 'm');
    dispatchKey(container, 'ArrowRight');
    dispatchKey(container, 'Enter');
    await flush(appRef, componentRef.changeDetectorRef);
    const polyRings = (
      source.getFeatureById('drag-poly')!.getGeometry() as Polygon
    ).getCoordinates();
    expect(polyRings[0][0][0]).toBeCloseTo(10000, 2);
    expect(instance.polygon().feature()!.geometry.type).toBe('Polygon');

    // Polyline
    dispatchKey(container, ']');
    dispatchKey(container, 'm');
    dispatchKey(container, 'ArrowUp');
    dispatchKey(container, 'Enter');
    await flush(appRef, componentRef.changeDetectorRef);
    const lineCoords = (
      source.getFeatureById('drag-line')!.getGeometry() as LineString
    ).getCoordinates();
    expect(lineCoords[0][1]).toBeCloseTo(10000, 2);
    expect(instance.polyline().feature()!.geometry.type).toBe('LineString');

    // Circle
    dispatchKey(container, ']');
    dispatchKey(container, 'm');
    dispatchKey(container, 'ArrowLeft');
    dispatchKey(container, 'Enter');
    await flush(appRef, componentRef.changeDetectorRef);
    const circleCenter = (
      source.getFeatureById('drag-circle')!.getGeometry() as CircleGeom
    ).getCenter();
    expect(circleCenter[0]).toBeCloseTo(-9500, 2);
    expect(instance.circle().feature()!.geometry.type).toBe('Circle');

    destroy();
  });

  it('relocates a draggable feature via single-pointer click-to-pick and click-to-place without dragging (WCAG 2.5.7)', async () => {
    @Component({
      imports: [OlVectorLayerComponent, OlMarkerComponent],
      template: `
        <ol-vector-layer id="single-pointer-layer">
          <ol-marker
            id="sp-marker"
            [position]="[-3.7038, 40.4168]"
            ariaLabel="Madrid Pin"
            [draggable]="true"
            (dragStart)="dragStarts.push($event)"
            (drag)="drags.push($event)"
            (dragEnd)="dragEnds.push($event)"
          />
          <ol-marker
            id="static-marker"
            [position]="[0, 0]"
            (featureClick)="staticClicks.push($event)"
          />
        </ol-vector-layer>
      `,
    })
    class SinglePointerHost {
      dragStarts: OlFeatureDragEvent[] = [];
      drags: OlFeatureDragEvent[] = [];
      dragEnds: OlFeatureDragEvent[] = [];
      staticClicks: OlFeatureEvent[] = [];
      marker = viewChild.required(OlMarkerComponent);
    }

    const { instance, layerService, appRef, componentRef, destroy } =
      await mountHost(SinglePointerHost);
    const layer = layerService.getLayer('single-pointer-layer') as VectorLayer<VectorSource>;
    const source = layer.getSource()!;
    const spFeature = source.getFeatureById('sp-marker')!;
    const staticFeature = source.getFeatureById('static-marker')!;

    // Clicking non-draggable marker dispatches featureClick and does NOT enter pick mode
    hitFeatures = [{ feature: staticFeature, layer }];
    emitMapClick([10, 10], fromLonLat([0, 0]) as [number, number]);
    expect(instance.staticClicks).toHaveLength(1);
    expect(instance.dragStarts).toHaveLength(0);
    expect(getOverlayFeatures()).toHaveLength(0);

    // First discrete click on draggable marker picks it up
    hitFeatures = [{ feature: spFeature, layer }];
    emitMapClick([20, 20], fromLonLat([-3.7038, 40.4168]) as [number, number]);
    expect(instance.dragStarts).toHaveLength(1);
    expect(getOverlayFeatures()).toHaveLength(1);
    expect(liveRegion.textContent).toContain('Move mode active for Madrid Pin');

    // Second discrete click at destination places it and emits drag + dragEnd
    hitFeatures = [];
    const destination = fromLonLat([2.1734, 41.3851]) as [number, number];
    emitMapClick([150, 120], destination);
    await flush(appRef, componentRef.changeDetectorRef);

    expect(instance.drags).toHaveLength(1);
    expect(instance.dragEnds).toHaveLength(1);
    expect(instance.dragEnds[0].coordinate[0]).toBeCloseTo(2.1734, 4);
    expect(instance.dragEnds[0].coordinate[1]).toBeCloseTo(41.3851, 4);
    expect(liveRegion.textContent).toContain('Placed Madrid Pin');
    expect(getOverlayFeatures()).toHaveLength(0);

    // Committed geometry persists in component signal
    const committedCoords = instance.marker().feature()!.geometry.coordinates as Coordinate;
    expect(committedCoords[0]).toBeCloseTo(2.1734, 4);
    expect(committedCoords[1]).toBeCloseTo(41.3851, 4);

    destroy();
  });

  it('respects custom accessibility keybindings/steps, opt-out, and higher-priority interaction modes', async () => {
    @Component({
      imports: [OlVectorLayerComponent, OlMarkerComponent],
      template: `
        <ol-vector-layer
          id="custom-a11y"
          coordinateProjection="EPSG:3857"
          [accessibility]="a11yConfig()"
        >
          <ol-marker
            id="m1"
            [position]="[0, 0]"
            ariaLabel="Custom Pin"
            [draggable]="true"
            (dragEnd)="dragEnds.push($event)"
          />
        </ol-vector-layer>
      `,
    })
    class CustomConfigHost {
      a11yConfig = signal<boolean | VectorLayerAccessibilityConfig>({
        stepPixels: 5,
        largeStepPixels: 25,
        keybindings: { next: ['n'], move: ['g'], activate: ['Enter'] },
      });
      dragEnds: OlFeatureDragEvent[] = [];
    }

    const { instance, coordinator, appRef, componentRef, destroy } =
      await mountHost(CustomConfigHost);

    container.focus();

    // Default ']' is ignored because custom next is ['n']
    expect(dispatchKey(container, ']').defaultPrevented).toBe(false);
    expect(dispatchKey(container, 'n').defaultPrevented).toBe(true);
    expect(liveRegion.textContent).toContain('Custom Pin');

    // Register a higher-priority interaction mode (e.g. Select/Draw/Modify)
    const interactionHandler = vi.fn(() => true);
    const unregInteraction = coordinator.registerMode({
      id: 'interaction:active-draw',
      map,
      priority: OL_A11Y_PRIORITY_INTERACTION,
      onKeyDown: interactionHandler,
    });

    // Interaction takes precedence over declarative layer keybindings
    dispatchKey(container, 'g');
    expect(interactionHandler).toHaveBeenCalledTimes(1);
    expect(liveRegion.textContent).not.toContain('Move mode active');

    // Detach interaction -> custom 'g' enters move mode with 5px step
    unregInteraction();
    dispatchKey(container, 'g');
    dispatchKey(container, 'ArrowRight');
    dispatchKey(container, 'Enter');
    await flush(appRef, componentRef.changeDetectorRef);

    expect(instance.dragEnds).toHaveLength(1);
    expect(instance.dragEnds[0].coordinate[0]).toBeCloseTo(5000, 2);

    // Opting out via [accessibility]="false" disables keyboard handling
    instance.a11yConfig.set(false);
    await flush(appRef, componentRef.changeDetectorRef);
    expect(dispatchKey(container, 'n').defaultPrevented).toBe(false);

    destroy();
  });
});
