import '@angular/compiler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApplicationRef,
  Component,
  createComponent,
  createEnvironmentInjector,
  EnvironmentInjector,
  provideZonelessChangeDetection,
  viewChild,
} from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import Collection from 'ol/Collection';
import type OLFeature from 'ol/Feature';
import type OLMap from 'ol/Map';
import type Overlay from 'ol/Overlay';
import type { EventsKey } from 'ol/events';
import { Point } from 'ol/geom';
import Translate, { TranslateEvent } from 'ol/interaction/Translate';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { fromLonLat } from 'ol/proj';
import {
  OlMapService,
  OlZoneHelper,
  type OlFeatureDragEvent,
  type OlFeatureEvent,
} from '@angular-helpers/openlayers/core';
import {
  OlLayerService,
  OlMarkerComponent,
  OlPolygonComponent,
  OlVectorLayerComponent,
} from '@angular-helpers/openlayers/layers';
import { OlPopupComponent } from '@angular-helpers/openlayers/overlays';

@Component({ selector: 'ol-nested-popup-test-root', template: '' })
class RootComponent {}

let rootInjector: EnvironmentInjector | null = null;
const ensureRootInjector = async (): Promise<EnvironmentInjector> => {
  if (rootInjector) return rootInjector;
  const host = document.createElement('ol-nested-popup-test-root');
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

interface InteractiveMockMap {
  map: OLMap;
  overlays: Overlay[];
  interactions: unknown[];
  listeners: Map<string, Array<(e: unknown) => void>>;
  setHitFeatures: (hits: Array<{ feature: OLFeature; layer: unknown }>) => void;
  emitMapEvent: (type: string, event: unknown) => void;
}

function createInteractiveMockMap(): InteractiveMockMap {
  const overlays: Overlay[] = [];
  const interactions: unknown[] = [];
  const listeners = new Map<string, Array<(e: unknown) => void>>();
  let currentHits: Array<{ feature: OLFeature; layer: unknown }> = [];

  const map = {
    addLayer: vi.fn(),
    removeLayer: vi.fn(),
    addOverlay: vi.fn((o: Overlay) => {
      overlays.push(o);
    }),
    removeOverlay: vi.fn((o: Overlay) => {
      const idx = overlays.indexOf(o);
      if (idx >= 0) overlays.splice(idx, 1);
    }),
    addInteraction: vi.fn((interaction: unknown) => {
      interactions.push(interaction);
    }),
    removeInteraction: vi.fn((interaction: unknown) => {
      const idx = interactions.indexOf(interaction);
      if (idx >= 0) interactions.splice(idx, 1);
    }),
    on: vi.fn((type: string, listener: (e: unknown) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
      return { target: map, type, listener } as unknown as EventsKey;
    }),
    un: vi.fn((type: string, listener: (e: unknown) => void) => {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(listener);
      if (idx >= 0) list.splice(idx, 1);
    }),
    removeEventListener: vi.fn((type: string, listener: (e: unknown) => void) => {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(listener);
      if (idx >= 0) list.splice(idx, 1);
    }),
    forEachFeatureAtPixel: vi.fn(
      (
        _pixel: number[],
        cb: (f: OLFeature, l: unknown) => unknown,
        opts?: { layerFilter?: (l: unknown) => boolean },
      ) => {
        for (const hit of currentHits) {
          if (opts?.layerFilter && !opts.layerFilter(hit.layer)) continue;
          const result = cb(hit.feature, hit.layer);
          if (result) return result;
        }
        return undefined;
      },
    ),
    getView: vi.fn().mockReturnValue({
      getProjection: () => ({ getCode: () => 'EPSG:3857' }),
      fit: vi.fn(),
    }),
  } as unknown as OLMap;

  return {
    map,
    overlays,
    interactions,
    listeners,
    setHitFeatures: (hits) => {
      currentHits = hits;
    },
    emitMapEvent: (type, event) => {
      const list = [...(listeners.get(type) ?? [])];
      for (const fn of list) fn(event);
    },
  };
}

describe('Nested <ol-popup> inside declarative shapes (integration)', () => {
  let zoneHelperMock: {
    runOutsideAngular: ReturnType<typeof vi.fn>;
    runInsideAngular: ReturnType<typeof vi.fn>;
  };
  let mock: InteractiveMockMap;
  let mapServiceMock: {
    getMap: ReturnType<typeof vi.fn>;
    onReady: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    zoneHelperMock = {
      runOutsideAngular: vi.fn(<T>(fn: () => T) => fn()),
      runInsideAngular: vi.fn(<T>(fn: () => T) => fn()),
    };
    mock = createInteractiveMockMap();
    mapServiceMock = {
      getMap: vi.fn().mockReturnValue(mock.map),
      onReady: vi.fn((cb: (m: OLMap) => void) => cb(mock.map)),
    };
  });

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
      appRef,
      host,
      destroy: () => {
        componentRef.destroy();
        env.destroy();
        host.remove();
      },
    };
  };

  it('opens nested <ol-popup> on marker click, tracks marker during drag, and closes on Escape or close button', async () => {
    @Component({
      imports: [OlVectorLayerComponent, OlMarkerComponent, OlPopupComponent],
      template: `
        <ol-vector-layer id="markers">
          <ol-marker
            id="hq"
            [position]="[-3.7038, 40.4168]"
            [draggable]="true"
            (featureClick)="clicks.push($event)"
            (dragEnd)="dragEnds.push($event)"
          >
            <ol-popup [closeButton]="true" (closed)="closedCount = closedCount + 1">
              <h3>Madrid HQ</h3>
            </ol-popup>
          </ol-marker>
        </ol-vector-layer>
      `,
    })
    class NestedMarkerPopupHost {
      clicks: OlFeatureEvent[] = [];
      dragEnds: OlFeatureDragEvent[] = [];
      closedCount = 0;
      popup = viewChild.required(OlPopupComponent);
    }

    const { instance, layerService, appRef, componentRef, destroy } =
      await mountHost(NestedMarkerPopupHost);

    const layer = layerService.getLayer('markers') as VectorLayer;
    const source = layer.getSource() as VectorSource;
    const olFeature = source.getFeatureById('hq') as OLFeature;
    expect(olFeature).toBeTruthy();

    // Popup starts closed (no overlay added yet)
    expect(mock.overlays).toHaveLength(0);
    // One delegated click listener and one Translate interaction registered
    expect(mock.listeners.get('click') ?? []).toHaveLength(1);
    expect(mock.interactions).toHaveLength(1);

    // Click the marker -> opens nested popup at marker coordinate AND emits (featureClick)
    mock.setHitFeatures([{ feature: olFeature, layer }]);
    mock.emitMapEvent('click', {
      pixel: [120, 80],
      coordinate: fromLonLat([-3.7038, 40.4168]),
    });
    await flush(appRef, componentRef.changeDetectorRef);

    expect(instance.clicks).toHaveLength(1);
    expect(mock.overlays).toHaveLength(1);
    const overlay = mock.overlays[0];
    const initialProjected = fromLonLat([-3.7038, 40.4168]);
    expect(overlay.getPosition()?.[0]).toBeCloseTo(initialProjected[0], 4);
    expect(overlay.getPosition()?.[1]).toBeCloseTo(initialProjected[1], 4);

    // Drag the marker to Barcelona -> open popup tracks live coordinate
    const translate = mock.interactions[0] as Translate;
    const midProjected = fromLonLat([0.5, 41.0]);
    (olFeature.getGeometry() as Point).setCoordinates(midProjected);
    translate.dispatchEvent(
      new TranslateEvent(
        'translating',
        new Collection([olFeature]),
        midProjected,
        initialProjected,
        {} as never,
      ),
    );
    await flush(appRef, componentRef.changeDetectorRef);

    expect(overlay.getPosition()?.[0]).toBeCloseTo(midProjected[0], 4);
    expect(overlay.getPosition()?.[1]).toBeCloseTo(midProjected[1], 4);

    // Finish drag at Barcelona
    const endProjected = fromLonLat([2.1734, 41.3851]);
    (olFeature.getGeometry() as Point).setCoordinates(endProjected);
    translate.dispatchEvent(
      new TranslateEvent(
        'translateend',
        new Collection([olFeature]),
        endProjected,
        initialProjected,
        {} as never,
      ),
    );
    await flush(appRef, componentRef.changeDetectorRef);

    expect(instance.dragEnds).toHaveLength(1);
    expect(instance.dragEnds[0].coordinate[0]).toBeCloseTo(2.1734, 4);
    expect(instance.dragEnds[0].coordinate[1]).toBeCloseTo(41.3851, 4);
    expect(overlay.getPosition()?.[0]).toBeCloseTo(endProjected[0], 4);
    expect(overlay.getPosition()?.[1]).toBeCloseTo(endProjected[1], 4);

    // Dismiss via Escape -> closes overlay and emits closed once
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush(appRef, componentRef.changeDetectorRef);
    expect(mock.overlays).toHaveLength(0);
    expect(instance.closedCount).toBe(1);

    // Re-open on click and dismiss via close button
    mock.emitMapEvent('click', {
      pixel: [140, 90],
      coordinate: endProjected,
    });
    await flush(appRef, componentRef.changeDetectorRef);
    expect(mock.overlays).toHaveLength(1);

    const closeBtn = overlay
      .getElement()
      ?.querySelector('button.ol-popup-close') as HTMLButtonElement | null;
    expect(closeBtn).toBeTruthy();
    closeBtn!.click();
    await flush(appRef, componentRef.changeDetectorRef);
    expect(mock.overlays).toHaveLength(0);
    expect(instance.closedCount).toBe(2);

    destroy();
    expect(mock.listeners.get('click') ?? []).toHaveLength(0);
    expect(mock.interactions).toHaveLength(0);
  });

  it('activates click delegation for nested <ol-popup> inside <ol-polygon> even without (featureClick) binding', async () => {
    @Component({
      imports: [OlVectorLayerComponent, OlPolygonComponent, OlPopupComponent],
      template: `
        <ol-vector-layer id="zones">
          <ol-polygon
            id="zone-a"
            [coordinates]="[
              [0, 0],
              [2, 0],
              [2, 2],
              [0, 2],
              [0, 0],
            ]"
          >
            <ol-popup>Zone A Details</ol-popup>
          </ol-polygon>
        </ol-vector-layer>
      `,
    })
    class NestedPolygonPopupHost {}

    const { layerService, appRef, componentRef, destroy } = await mountHost(NestedPolygonPopupHost);

    const layer = layerService.getLayer('zones') as VectorLayer;
    const source = layer.getSource() as VectorSource;
    const polyFeature = source.getFeatureById('zone-a') as OLFeature;

    expect(mock.listeners.get('click') ?? []).toHaveLength(1);
    expect(mock.overlays).toHaveLength(0);

    mock.setHitFeatures([{ feature: polyFeature, layer }]);
    mock.emitMapEvent('click', { pixel: [50, 50], coordinate: fromLonLat([1, 1]) });
    await flush(appRef, componentRef.changeDetectorRef);

    expect(mock.overlays).toHaveLength(1);
    const expectedCenter = fromLonLat([1, 1]);
    expect(mock.overlays[0].getPosition()?.[0]).toBeCloseTo(expectedCenter[0], 4);
    expect(mock.overlays[0].getPosition()?.[1]).toBeCloseTo(expectedCenter[1], 4);

    destroy();
  });

  it('toggles nested <ol-popup> via keyboard Enter and tracks keyboard move mode nudges and Escape rollback', async () => {
    const mapHost = document.createElement('div');
    const container = document.createElement('div');
    container.setAttribute('tabindex', '0');
    const liveRegion = document.createElement('div');
    liveRegion.setAttribute('role', 'status');
    liveRegion.setAttribute('data-ol-live-region', '');
    mapHost.appendChild(container);
    mapHost.appendChild(liveRegion);
    document.body.appendChild(mapHost);

    // Attach target element & resolution/rotation on the mock map so coordinator can bind keydown
    (mock.map as unknown as Record<string, unknown>)['getTargetElement'] = () => container;
    (mock.map.getView as ReturnType<typeof vi.fn>).mockReturnValue({
      getProjection: () => ({ getCode: () => 'EPSG:3857' }),
      getResolution: () => 1000,
      getRotation: () => 0,
      fit: vi.fn(),
    });

    @Component({
      imports: [OlVectorLayerComponent, OlMarkerComponent, OlPopupComponent],
      template: `
        <ol-vector-layer id="kb-popup-markers" coordinateProjection="EPSG:3857">
          <ol-marker
            id="kb-hq"
            [position]="[1000, 2000]"
            ariaLabel="Keyboard HQ"
            [draggable]="true"
            (dragEnd)="dragEnds.push($event)"
          >
            <ol-popup [closeButton]="true">
              <h3>Keyboard HQ</h3>
            </ol-popup>
          </ol-marker>
        </ol-vector-layer>
      `,
    })
    class KeyboardPopupHost {
      dragEnds: OlFeatureDragEvent[] = [];
    }

    const { instance, appRef, componentRef, destroy } = await mountHost(KeyboardPopupHost);

    try {
      container.focus();

      // Cycle to marker and open popup with Enter
      container.dispatchEvent(
        new KeyboardEvent('keydown', { key: ']', bubbles: true, cancelable: true }),
      );
      expect(liveRegion.textContent).toContain('Keyboard HQ');

      container.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      await flush(appRef, componentRef.changeDetectorRef);
      expect(mock.overlays).toHaveLength(1);
      expect(mock.overlays[0].getPosition()).toEqual([1000, 2000]);

      // Return focus to the map container (mock addOverlay does not attach popup inside container)
      container.focus();

      // Enter move mode with M and nudge right -> open popup tracks live coordinate
      container.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'm', bubbles: true, cancelable: true }),
      );
      container.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
      );
      await flush(appRef, componentRef.changeDetectorRef);
      expect(mock.overlays[0].getPosition()?.[0]).toBeCloseTo(11000, 2);
      expect(mock.overlays[0].getPosition()?.[1]).toBeCloseTo(2000, 2);

      // Escape cancels move mode and restores popup to original position
      container.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      await flush(appRef, componentRef.changeDetectorRef);
      expect(mock.overlays[0].getPosition()?.[0]).toBeCloseTo(1000, 2);
      expect(mock.overlays[0].getPosition()?.[1]).toBeCloseTo(2000, 2);

      // Move again and commit with Enter
      container.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'm', bubbles: true, cancelable: true }),
      );
      container.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }),
      );
      container.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
      await flush(appRef, componentRef.changeDetectorRef);
      expect(instance.dragEnds).toHaveLength(1);
      expect(instance.dragEnds[0].coordinate[0]).toBeCloseTo(1000, 2);
      expect(instance.dragEnds[0].coordinate[1]).toBeCloseTo(12000, 2);
      expect(mock.overlays[0].getPosition()?.[1]).toBeCloseTo(12000, 2);
    } finally {
      destroy();
      mapHost.remove();
    }
  });
});
