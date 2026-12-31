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
import Collection from 'ol/Collection';
import OLFeature from 'ol/Feature';
import VectorLayer from 'ol/layer/Vector';
import ClusterSource from 'ol/source/Cluster';
import VectorSource from 'ol/source/Vector';
import { Circle as CircleGeom, LineString, Point, Polygon } from 'ol/geom';
import Translate, { TranslateEvent } from 'ol/interaction/Translate';
import type { EventsKey } from 'ol/events';
import { fromLonLat } from 'ol/proj';
import type OLMap from 'ol/Map';
import {
  type Coordinate,
  type Feature,
  type OlFeatureDragEvent,
  type OlFeatureEvent,
  type Style,
  OlMapService,
  OlZoneHelper,
  type olFeatureToFeature as OlFeatureToFeatureFn,
} from '@angular-helpers/openlayers/core';

const { olFeatureToFeatureSpy } = vi.hoisted(() => ({
  olFeatureToFeatureSpy: vi.fn<typeof OlFeatureToFeatureFn>(),
}));

vi.mock('@angular-helpers/openlayers/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/openlayers/core')>();
  olFeatureToFeatureSpy.mockImplementation((...args) => actual.olFeatureToFeature(...args));
  return {
    ...actual,
    olFeatureToFeature: (...args: Parameters<typeof OlFeatureToFeatureFn>) =>
      olFeatureToFeatureSpy(...args),
  };
});
import { OlLayerService } from '../services/layer.service';
import { OlVectorLayerComponent } from './vector-layer.component';
import { OlClusterComponent } from './cluster.component';
import { OlMarkerComponent } from './marker.component';
import { OlPolylineComponent } from './polyline.component';
import { OlPolygonComponent } from './polygon.component';
import { OlCircleComponent } from './circle.component';

@Component({ selector: 'ol-declarative-features-test-root', template: '' })
class RootComponent {}

let rootInjector: EnvironmentInjector | null = null;
const ensureRootInjector = async (): Promise<EnvironmentInjector> => {
  if (rootInjector) return rootInjector;
  const host = document.createElement('ol-declarative-features-test-root');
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

describe('Declarative Vector Feature Components', () => {
  let zoneHelperMock: {
    runOutsideAngular: ReturnType<typeof vi.fn>;
    runInsideAngular: ReturnType<typeof vi.fn>;
  };
  let fitSpy: ReturnType<typeof vi.fn>;
  let mockMap: OLMap;
  let mapServiceMock: {
    getMap: ReturnType<typeof vi.fn>;
    onReady: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    zoneHelperMock = {
      runOutsideAngular: vi.fn(<T>(fn: () => T) => fn()),
      runInsideAngular: vi.fn(<T>(fn: () => T) => fn()),
    };
    fitSpy = vi.fn();
    mockMap = {
      addLayer: vi.fn(),
      removeLayer: vi.fn(),
      getView: vi.fn().mockReturnValue({
        getProjection: () => ({ getCode: () => 'EPSG:3857' }),
        fit: fitSpy,
      }),
    } as unknown as OLMap;
    mapServiceMock = {
      getMap: vi.fn().mockReturnValue(mockMap),
      onReady: vi.fn((cb: (m: OLMap) => void) => cb(mockMap)),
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
      destroy: () => {
        componentRef.destroy();
        env.destroy();
        host.remove();
      },
    };
  };

  it('produces reactive Feature models with stable default IDs for all four declarative components', async () => {
    @Component({
      imports: [OlMarkerComponent, OlPolylineComponent, OlPolygonComponent, OlCircleComponent],
      template: `
        <ol-marker
          [position]="markerPos()"
          [icon]="markerIcon()"
          [label]="markerLabel()"
          [style]="markerStyle()"
          [properties]="{ name: 'HQ' }"
        />
        <ol-polyline
          [coordinates]="lineCoords()"
          [style]="{ stroke: { color: '#2563eb', width: 3 } }"
        />
        <ol-polygon [coordinates]="polyCoords()" [properties]="{ zone: 'A' }" />
        <ol-circle [center]="circleCenter()" [radius]="circleRadius()" />
      `,
    })
    class PrimitivesHost {
      markerPos = signal<Coordinate>([-3.7038, 40.4168]);
      markerIcon = signal<string | Style['icon'] | undefined>('/pin.svg');
      markerLabel = signal<string | Style['text'] | undefined>('Madrid');
      markerStyle = signal<Style | undefined>({ text: { font: '12px sans-serif' } });
      lineCoords = signal<Coordinate[]>([
        [-3.7, 40.4],
        [-3.6, 40.5],
      ]);
      polyCoords = signal<Coordinate[][] | Coordinate[]>([
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ]);
      circleCenter = signal<Coordinate>([2.1734, 41.3851]);
      circleRadius = signal<number>(2500);

      marker = viewChild.required(OlMarkerComponent);
      polyline = viewChild.required(OlPolylineComponent);
      polygon = viewChild.required(OlPolygonComponent);
      circle = viewChild.required(OlCircleComponent);
    }

    const { instance, appRef, componentRef, destroy } = await mountHost(PrimitivesHost);

    const initialMarker = instance.marker().feature();
    expect(initialMarker.id).toMatch(/^ol-marker-\d+$/);
    expect(initialMarker.geometry).toEqual({
      type: 'Point',
      coordinates: [-3.7038, 40.4168],
    });
    expect(initialMarker.properties).toEqual({ name: 'HQ' });
    expect(initialMarker.style).toEqual({
      icon: { src: '/pin.svg' },
      text: { font: '12px sans-serif', text: 'Madrid' },
    });

    // Updating position keeps the same stable default ID
    instance.markerPos.set([-3.71, 40.42]);
    instance.markerIcon.set({ src: '/pin-2.svg', size: [24, 24], anchor: [0.5, 1] });
    await flush(appRef, componentRef.changeDetectorRef);

    const updatedMarker = instance.marker().feature();
    expect(updatedMarker.id).toBe(initialMarker.id);
    expect(updatedMarker.geometry.coordinates).toEqual([-3.71, 40.42]);
    expect(updatedMarker.style?.icon).toEqual({
      src: '/pin-2.svg',
      size: [24, 24],
      anchor: [0.5, 1],
    });

    // Polyline
    const lineFeature = instance.polyline().feature();
    expect(lineFeature.id).toMatch(/^ol-polyline-\d+$/);
    expect(lineFeature.geometry).toEqual({
      type: 'LineString',
      coordinates: [
        [-3.7, 40.4],
        [-3.6, 40.5],
      ],
    });

    // Polygon single-ring normalization
    const polyFeature = instance.polygon().feature();
    expect(polyFeature.id).toMatch(/^ol-polygon-\d+$/);
    expect(polyFeature.geometry).toEqual({
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
        ],
      ],
    });

    // Circle
    const circleFeature = instance.circle().feature();
    expect(circleFeature.id).toMatch(/^ol-circle-\d+$/);
    expect(circleFeature.geometry).toEqual({
      type: 'Circle',
      coordinates: [2.1734, 41.3851],
      radius: 2500,
    });

    destroy();
  });

  it('falls back to stable default IDs for empty-string id="" and omits undefined style and properties', async () => {
    @Component({
      imports: [OlMarkerComponent, OlPolylineComponent, OlPolygonComponent, OlCircleComponent],
      template: `
        <ol-marker [id]="markerId()" [position]="markerPos()" />
        <ol-polyline id="" [coordinates]="lineCoords()" />
        <ol-polygon id="" [coordinates]="polyCoords()" />
        <ol-circle [id]="circleId()" [center]="circleCenter()" [radius]="1500" />
      `,
    })
    class FallbackAndOmissionHost {
      markerId = signal<string | undefined>('');
      markerPos = signal<Coordinate>([-3.7038, 40.4168]);
      lineCoords = signal<Coordinate[]>([
        [0, 0],
        [1, 1],
      ]);
      polyCoords = signal<Coordinate[]>([
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ]);
      circleId = signal<string | undefined>('');
      circleCenter = signal<Coordinate>([2.1734, 41.3851]);

      marker = viewChild.required(OlMarkerComponent);
      polyline = viewChild.required(OlPolylineComponent);
      polygon = viewChild.required(OlPolygonComponent);
      circle = viewChild.required(OlCircleComponent);
    }

    const { instance, appRef, componentRef, destroy } = await mountHost(FallbackAndOmissionHost);

    const markerFeature = instance.marker().feature()!;
    const lineFeature = instance.polyline().feature()!;
    const polyFeature = instance.polygon().feature()!;
    const circleFeature = instance.circle().feature()!;

    expect(markerFeature.id).toMatch(/^ol-marker-\d+$/);
    expect(lineFeature.id).toMatch(/^ol-polyline-\d+$/);
    expect(polyFeature.id).toMatch(/^ol-polygon-\d+$/);
    expect(circleFeature.id).toMatch(/^ol-circle-\d+$/);

    for (const feature of [markerFeature, lineFeature, polyFeature, circleFeature]) {
      expect('style' in feature).toBe(false);
      expect('properties' in feature).toBe(false);
    }

    // Explicit non-empty ID overrides default, and returning to "" restores the same default ID
    instance.markerId.set('custom-marker');
    instance.circleId.set('custom-circle');
    await flush(appRef, componentRef.changeDetectorRef);

    expect(instance.marker().feature()!.id).toBe('custom-marker');
    expect(instance.circle().feature()!.id).toBe('custom-circle');

    instance.markerId.set('');
    instance.circleId.set(undefined);
    await flush(appRef, componentRef.changeDetectorRef);

    expect(instance.marker().feature()!.id).toBe(markerFeature.id);
    expect(instance.circle().feature()!.id).toBe(circleFeature.id);

    destroy();
  });

  it('renders marker, polyline, polygon, and circle inside <ol-vector-layer> with projection conversion', async () => {
    @Component({
      imports: [
        OlVectorLayerComponent,
        OlMarkerComponent,
        OlPolylineComponent,
        OlPolygonComponent,
        OlCircleComponent,
      ],
      template: `
        <ol-vector-layer id="shapes">
          <ol-marker id="m1" [position]="[-3.7038, 40.4168]" label="Madrid" />
          <ol-polyline
            id="l1"
            [coordinates]="[
              [-3.7, 40.4],
              [-3.6, 40.5],
            ]"
          />
          <ol-polygon
            id="p1"
            [coordinates]="[
              [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 0],
              ],
            ]"
          />
          <ol-circle id="c1" [center]="[2.1734, 41.3851]" [radius]="5000" />
        </ol-vector-layer>
      `,
    })
    class ShapesHost {}

    const { layerService, destroy } = await mountHost(ShapesHost);

    const layer = layerService.getLayer('shapes') as VectorLayer;
    expect(layer).toBeInstanceOf(VectorLayer);
    const source = layer.getSource() as VectorSource;
    expect(source.getFeatures()).toHaveLength(4);

    const markerGeom = source.getFeatureById('m1')?.getGeometry() as Point;
    expect(markerGeom).toBeInstanceOf(Point);
    const expectedMadrid = fromLonLat([-3.7038, 40.4168]);
    expect(markerGeom.getCoordinates()[0]).toBeCloseTo(expectedMadrid[0], 4);
    expect(markerGeom.getCoordinates()[1]).toBeCloseTo(expectedMadrid[1], 4);

    const lineGeom = source.getFeatureById('l1')?.getGeometry() as LineString;
    expect(lineGeom).toBeInstanceOf(LineString);
    expect(lineGeom.getCoordinates()).toHaveLength(2);

    const polyGeom = source.getFeatureById('p1')?.getGeometry() as Polygon;
    expect(polyGeom).toBeInstanceOf(Polygon);

    const circleGeom = source.getFeatureById('c1')?.getGeometry() as CircleGeom;
    expect(circleGeom).toBeInstanceOf(CircleGeom);
    expect(circleGeom.getRadius()).toBe(5000);

    destroy();
  });

  it('incrementally updates only the changed declarative feature without clearing unrelated features and runs outside Angular zone', async () => {
    @Component({
      imports: [OlVectorLayerComponent, OlMarkerComponent],
      template: `
        <ol-vector-layer id="diff-layer">
          <ol-marker [position]="pos1()" label="A" />
          <ol-marker [position]="pos2()" label="B" />
          <ol-marker [position]="pos3()" label="C" />
        </ol-vector-layer>
      `,
    })
    class IncrementalDiffHost {
      pos1 = signal<Coordinate>([0, 0]);
      pos2 = signal<Coordinate>([1, 1]);
      pos3 = signal<Coordinate>([2, 2]);
    }

    const { instance, layerService, appRef, componentRef, destroy } =
      await mountHost(IncrementalDiffHost);

    const layer = layerService.getLayer('diff-layer') as VectorLayer;
    const source = layer.getSource() as VectorSource;
    const initialFeatures = source.getFeatures();
    expect(initialFeatures).toHaveLength(3);

    const [feat1, feat2, feat3] = initialFeatures;
    const clearSpy = vi.spyOn(source, 'clear');
    zoneHelperMock.runOutsideAngular.mockClear();

    // Update only the first marker (1/3 <= 0.5 churn threshold -> incremental diff)
    instance.pos1.set([5, 5]);
    await flush(appRef, componentRef.changeDetectorRef);

    expect(clearSpy).not.toHaveBeenCalled();
    expect(zoneHelperMock.runOutsideAngular).toHaveBeenCalled();
    expect(source.getFeatures()).toHaveLength(3);
    expect(source.getFeatureById(feat2.getId()!)).toBe(feat2);
    expect(source.getFeatureById(feat3.getId()!)).toBe(feat3);
    const replacedFeat1 = source.getFeatureById(feat1.getId()!);
    expect(replacedFeat1).not.toBeNull();
    expect(replacedFeat1).not.toBe(feat1);

    const expectedCoords = fromLonLat([5, 5]);
    const updatedCoords = (replacedFeat1!.getGeometry() as Point).getCoordinates();
    expect(updatedCoords[0]).toBeCloseTo(expectedCoords[0], 4);
    expect(updatedCoords[1]).toBeCloseTo(expectedCoords[1], 4);

    destroy();
  });

  it('clusters <ol-marker> children with <ol-cluster> and fits map extent when [autoFit]="true"', async () => {
    @Component({
      imports: [OlVectorLayerComponent, OlClusterComponent, OlMarkerComponent],
      template: `
        <ol-vector-layer id="clustered-layer" [autoFit]="true">
          <ol-cluster [distance]="60" [minDistance]="25" />
          @for (pin of pins(); track pin.id) {
            <ol-marker [id]="pin.id" [position]="pin.coords" [label]="pin.label" />
          }
        </ol-vector-layer>
      `,
    })
    class ClusteredHost {
      pins = signal([
        { id: 'pin-1', coords: [-3.7038, 40.4168] as Coordinate, label: 'Madrid' },
        { id: 'pin-2', coords: [2.1734, 41.3851] as Coordinate, label: 'Barcelona' },
      ]);
    }

    const { layerService, destroy } = await mountHost(ClusteredHost);

    const layer = layerService.getLayer('clustered-layer') as VectorLayer;
    const clusterSource = layer.getSource() as ClusterSource;
    expect(clusterSource).toBeInstanceOf(ClusterSource);
    expect(clusterSource.getDistance()).toBe(60);
    expect(clusterSource.getMinDistance()).toBe(25);

    const underlyingSource = clusterSource.getSource() as VectorSource;
    expect(underlyingSource.getFeatures()).toHaveLength(2);
    expect(fitSpy).toHaveBeenCalled();

    destroy();
  });

  it('combines imperative [features] input with declarative child components', async () => {
    @Component({
      imports: [OlVectorLayerComponent, OlMarkerComponent],
      template: `
        <ol-vector-layer id="hybrid-layer" [features]="imperativeFeatures()">
          <ol-marker id="declarative-1" [position]="[1, 1]" />
        </ol-vector-layer>
      `,
    })
    class HybridHost {
      imperativeFeatures = signal<Feature[]>([
        { id: 'imperative-1', geometry: { type: 'Point', coordinates: [0, 0] } },
      ]);
    }

    const { layerService, destroy } = await mountHost(HybridHost);

    const layer = layerService.getLayer('hybrid-layer') as VectorLayer;
    const source = layer.getSource() as VectorSource;
    expect(source.getFeatures()).toHaveLength(2);
    expect(source.getFeatureById('imperative-1')).not.toBeNull();
    expect(source.getFeatureById('declarative-1')).not.toBeNull();

    destroy();
  });

  it('removes features outside Angular zone when @if or @for declarative children are destroyed, including the last child', async () => {
    @Component({
      imports: [OlVectorLayerComponent, OlMarkerComponent],
      template: `
        <ol-vector-layer id="cleanup-layer">
          @if (showSingle()) {
            <ol-marker id="single-m" [position]="[0, 0]" />
          }
          @for (item of items(); track item.id) {
            <ol-marker [id]="item.id" [position]="item.pos" />
          }
        </ol-vector-layer>
      `,
    })
    class CleanupHost {
      showSingle = signal(true);
      items = signal([
        { id: 'list-1', pos: [1, 1] as Coordinate },
        { id: 'list-2', pos: [2, 2] as Coordinate },
      ]);
    }

    const { instance, layerService, appRef, componentRef, destroy } = await mountHost(CleanupHost);

    const layer = layerService.getLayer('cleanup-layer') as VectorLayer;
    const source = layer.getSource() as VectorSource;
    expect(source.getFeatures()).toHaveLength(3);

    // Remove one @for item
    zoneHelperMock.runOutsideAngular.mockClear();
    instance.items.set([{ id: 'list-1', pos: [1, 1] }]);
    await flush(appRef, componentRef.changeDetectorRef);

    expect(zoneHelperMock.runOutsideAngular).toHaveBeenCalled();
    expect(source.getFeatures()).toHaveLength(2);
    expect(source.getFeatureById('list-2')).toBeNull();

    // Remove all remaining declarative children
    zoneHelperMock.runOutsideAngular.mockClear();
    instance.showSingle.set(false);
    instance.items.set([]);
    await flush(appRef, componentRef.changeDetectorRef);

    expect(zoneHelperMock.runOutsideAngular).toHaveBeenCalled();
    expect(source.getFeatures()).toHaveLength(0);

    destroy();
  });

  describe('Delegated shape events, hover, cluster/spiderfy unwrapping, and drag support', () => {
    let listeners: Map<string, Array<(e: unknown) => void>>;
    let interactions: unknown[];
    let hitFeatures: Array<{ feature: OLFeature; layer: unknown }>;
    let interactiveMap: OLMap;
    let rafQueue: Array<{ id: number; cb: FrameRequestCallback }>;
    let nextRafId: number;
    let rafSpy: ReturnType<typeof vi.fn>;
    let cafSpy: ReturnType<typeof vi.fn>;

    const flushAnimationFrame = () => {
      const batch = rafQueue;
      rafQueue = [];
      for (const entry of batch) {
        entry.cb(16);
      }
    };

    const emitMapEvent = (type: string, event: unknown) => {
      const registered = listeners.get(type)?.slice() ?? [];
      for (const listener of registered) {
        listener(event);
      }
    };

    beforeEach(() => {
      olFeatureToFeatureSpy.mockClear();
      listeners = new Map();
      interactions = [];
      hitFeatures = [];
      rafQueue = [];
      nextRafId = 1;
      rafSpy = vi.fn((cb: FrameRequestCallback) => {
        const id = nextRafId++;
        rafQueue.push({ id, cb });
        return id;
      });
      cafSpy = vi.fn((id: number) => {
        rafQueue = rafQueue.filter((entry) => entry.id !== id);
      });
      vi.stubGlobal('requestAnimationFrame', rafSpy);
      vi.stubGlobal('cancelAnimationFrame', cafSpy);

      interactiveMap = {
        addLayer: vi.fn(),
        removeLayer: vi.fn(),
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
          return { target: interactiveMap, type, listener } as unknown as EventsKey;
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
            for (const hit of hitFeatures) {
              if (opts?.layerFilter && !opts.layerFilter(hit.layer)) continue;
              const result = cb(hit.feature, hit.layer);
              if (result) return result;
            }
            return undefined;
          },
        ),
        getView: vi.fn().mockReturnValue({
          getProjection: () => ({ getCode: () => 'EPSG:3857' }),
          fit: fitSpy,
        }),
      } as unknown as OLMap;

      mockMap = interactiveMap;
      mapServiceMock.getMap.mockReturnValue(interactiveMap);
      mapServiceMock.onReady.mockImplementation((cb: (m: OLMap) => void) => cb(interactiveMap));
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('registers zero map listeners and zero Translate interactions when no outputs or draggable inputs are active', async () => {
      @Component({
        imports: [OlVectorLayerComponent, OlMarkerComponent, OlPolygonComponent],
        template: `
          <ol-vector-layer id="passive-layer">
            <ol-marker id="m1" [position]="[0, 0]" />
            <ol-marker id="m2" [position]="[1, 1]" />
            <ol-polygon
              id="p1"
              [coordinates]="[
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 0],
              ]"
            />
          </ol-vector-layer>
        `,
      })
      class PassiveHost {}

      const { destroy } = await mountHost(PassiveHost);

      expect(interactiveMap.on).not.toHaveBeenCalled();
      expect(interactiveMap.addInteraction).not.toHaveBeenCalled();

      destroy();
    });

    it('registers at most one delegated listener per active event type across multiple markers and cleans up on destroy', async () => {
      @Component({
        imports: [OlVectorLayerComponent, OlMarkerComponent],
        template: `
          <ol-vector-layer id="many-markers">
            @for (pin of pins(); track pin.id) {
              <ol-marker
                [id]="pin.id"
                [position]="pin.pos"
                (featureClick)="clicks.push($event)"
                (featureDblClick)="dblClicks.push($event)"
                (pointerEnter)="enters.push($event)"
                (pointerLeave)="leaves.push($event)"
              />
            }
          </ol-vector-layer>
        `,
      })
      class ManyMarkersHost {
        pins = signal(
          Array.from({ length: 25 }, (_, i) => ({
            id: `pin-${i}`,
            pos: [i * 0.1, i * 0.1] as Coordinate,
          })),
        );
        clicks: OlFeatureEvent[] = [];
        dblClicks: OlFeatureEvent[] = [];
        enters: OlFeatureEvent[] = [];
        leaves: OlFeatureEvent[] = [];
      }

      const { destroy } = await mountHost(ManyMarkersHost);

      expect(listeners.get('click') ?? []).toHaveLength(1);
      expect(listeners.get('dblclick') ?? []).toHaveLength(1);
      expect(listeners.get('pointermove') ?? []).toHaveLength(1);
      expect(interactions).toHaveLength(0);

      destroy();

      expect(listeners.get('click') ?? []).toHaveLength(0);
      expect(listeners.get('dblclick') ?? []).toHaveLength(0);
      expect(listeners.get('pointermove') ?? []).toHaveLength(0);
    });

    it('emits featureClick and featureDblClick with feature payload and external coordinate on all four shape types', async () => {
      @Component({
        imports: [
          OlVectorLayerComponent,
          OlMarkerComponent,
          OlPolygonComponent,
          OlPolylineComponent,
          OlCircleComponent,
        ],
        template: `
          <ol-vector-layer id="interactive-shapes">
            <ol-marker
              id="m1"
              [position]="[-3.7038, 40.4168]"
              (featureClick)="events.push({ type: 'marker-click', e: $event })"
              (featureDblClick)="events.push({ type: 'marker-dblclick', e: $event })"
            />
            <ol-polygon
              id="p1"
              [coordinates]="[
                [0, 0],
                [2, 0],
                [2, 2],
                [0, 0],
              ]"
              (featureClick)="events.push({ type: 'polygon-click', e: $event })"
            />
            <ol-polyline
              id="l1"
              [coordinates]="[
                [0, 0],
                [1, 1],
              ]"
              (featureClick)="events.push({ type: 'polyline-click', e: $event })"
            />
            <ol-circle
              id="c1"
              [center]="[2.1734, 41.3851]"
              [radius]="5000"
              (featureClick)="events.push({ type: 'circle-click', e: $event })"
            />
          </ol-vector-layer>
        `,
      })
      class AllShapesEventsHost {
        events: Array<{ type: string; e: OlFeatureEvent }> = [];
      }

      const { instance, layerService, destroy } = await mountHost(AllShapesEventsHost);

      const layer = layerService.getLayer('interactive-shapes') as VectorLayer;
      const source = layer.getSource() as VectorSource;

      // Click marker
      const m1 = source.getFeatureById('m1') as OLFeature;
      hitFeatures = [{ feature: m1, layer }];
      emitMapEvent('click', { pixel: [10, 20], coordinate: fromLonLat([-3.7038, 40.4168]) });
      emitMapEvent('dblclick', { pixel: [10, 20], coordinate: fromLonLat([-3.7038, 40.4168]) });

      // Click polygon, polyline, circle
      hitFeatures = [{ feature: source.getFeatureById('p1') as OLFeature, layer }];
      emitMapEvent('click', { pixel: [30, 40], coordinate: fromLonLat([1, 1]) });

      hitFeatures = [{ feature: source.getFeatureById('l1') as OLFeature, layer }];
      emitMapEvent('click', { pixel: [50, 60], coordinate: fromLonLat([0.5, 0.5]) });

      hitFeatures = [{ feature: source.getFeatureById('c1') as OLFeature, layer }];
      emitMapEvent('click', { pixel: [70, 80], coordinate: fromLonLat([2.1734, 41.3851]) });

      expect(instance.events.map((x) => x.type)).toEqual([
        'marker-click',
        'marker-dblclick',
        'polygon-click',
        'polyline-click',
        'circle-click',
      ]);
      expect(instance.events[0].e.feature.id).toBe('m1');
      expect(instance.events[0].e.coordinate[0]).toBeCloseTo(-3.7038, 4);
      expect(instance.events[0].e.coordinate[1]).toBeCloseTo(40.4168, 4);
      expect(instance.events[0].e.pixel).toEqual([10, 20]);
      expect(instance.events[2].e.feature.id).toBe('p1');
      expect(instance.events[3].e.feature.id).toBe('l1');
      expect(instance.events[4].e.feature.id).toBe('c1');
      destroy();
    });

    it('emits pointerEnter and pointerLeave once per transition without re-entering Angular on unrelated pointer moves', async () => {
      @Component({
        imports: [OlVectorLayerComponent, OlMarkerComponent],
        template: `
          <ol-vector-layer id="hover-layer">
            <ol-marker
              id="m1"
              [position]="[0, 0]"
              (pointerEnter)="enters.push($event.feature.id)"
              (pointerLeave)="leaves.push($event.feature.id)"
            />
            <ol-marker id="m2" [position]="[1, 1]" />
          </ol-vector-layer>
        `,
      })
      class HoverHost {
        enters: string[] = [];
        leaves: string[] = [];
      }

      const { instance, layerService, destroy } = await mountHost(HoverHost);
      const layer = layerService.getLayer('hover-layer') as VectorLayer;
      const source = layer.getSource() as VectorSource;
      const m1 = source.getFeatureById('m1') as OLFeature;
      const m2 = source.getFeatureById('m2') as OLFeature;

      zoneHelperMock.runInsideAngular.mockClear();

      // Unrelated pointer moves over empty map -> never enters Angular
      hitFeatures = [];
      emitMapEvent('pointermove', { pixel: [1, 1], coordinate: [0, 0], dragging: false });
      emitMapEvent('pointermove', { pixel: [2, 2], coordinate: [0, 0], dragging: false });
      flushAnimationFrame();
      expect(zoneHelperMock.runInsideAngular).not.toHaveBeenCalled();

      // Moving onto unobserved m2 -> never enters Angular
      hitFeatures = [{ feature: m2, layer }];
      emitMapEvent('pointermove', {
        pixel: [5, 5],
        coordinate: fromLonLat([1, 1]),
        dragging: false,
      });
      flushAnimationFrame();
      expect(zoneHelperMock.runInsideAngular).not.toHaveBeenCalled();

      // Enter m1 -> emits pointerEnter once
      hitFeatures = [{ feature: m1, layer }];
      emitMapEvent('pointermove', {
        pixel: [10, 10],
        coordinate: fromLonLat([0, 0]),
        dragging: false,
      });
      flushAnimationFrame();
      expect(instance.enters).toEqual(['m1']);
      expect(zoneHelperMock.runInsideAngular).toHaveBeenCalledTimes(1);

      // Repeated moves within m1 -> no extra emit, no Angular re-entry
      emitMapEvent('pointermove', {
        pixel: [11, 11],
        coordinate: fromLonLat([0, 0]),
        dragging: false,
      });
      emitMapEvent('pointermove', {
        pixel: [12, 12],
        coordinate: fromLonLat([0, 0]),
        dragging: false,
      });
      flushAnimationFrame();
      expect(instance.enters).toEqual(['m1']);
      expect(zoneHelperMock.runInsideAngular).toHaveBeenCalledTimes(1);

      // Leave m1 onto empty map -> emits pointerLeave once
      hitFeatures = [];
      emitMapEvent('pointermove', { pixel: [20, 20], coordinate: [0, 0], dragging: false });
      flushAnimationFrame();
      expect(instance.leaves).toEqual(['m1']);
      expect(zoneHelperMock.runInsideAngular).toHaveBeenCalledTimes(2);

      destroy();
    });

    it('coalesces multiple pointermove events per frame and skips olFeatureToFeature during steady-state hover', async () => {
      @Component({
        imports: [OlVectorLayerComponent, OlPolygonComponent],
        template: `
          <ol-vector-layer id="steady-hover-layer">
            <ol-polygon
              id="poly-1"
              [coordinates]="[
                [0, 0],
                [2, 0],
                [2, 2],
                [0, 2],
                [0, 0],
              ]"
              (pointerEnter)="enters.push($event)"
              (pointerLeave)="leaves.push($event)"
            />
          </ol-vector-layer>
        `,
      })
      class SteadyHoverHost {
        enters: OlFeatureEvent[] = [];
        leaves: OlFeatureEvent[] = [];
      }

      const { instance, layerService, destroy } = await mountHost(SteadyHoverHost);
      const layer = layerService.getLayer('steady-hover-layer') as VectorLayer;
      const source = layer.getSource() as VectorSource;
      const poly = source.getFeatureById('poly-1') as OLFeature;
      const hitTestSpy = interactiveMap.forEachFeatureAtPixel as ReturnType<typeof vi.fn>;

      hitFeatures = [{ feature: poly, layer }];
      hitTestSpy.mockClear();
      olFeatureToFeatureSpy.mockClear();

      // Multiple pointermove events in a single frame coalesce to one hit test and one conversion
      emitMapEvent('pointermove', {
        pixel: [10, 10],
        coordinate: fromLonLat([0.5, 0.5]),
        dragging: false,
      });
      emitMapEvent('pointermove', {
        pixel: [11, 11],
        coordinate: fromLonLat([0.6, 0.6]),
        dragging: false,
      });
      emitMapEvent('pointermove', {
        pixel: [12, 12],
        coordinate: fromLonLat([0.7, 0.7]),
        dragging: false,
      });
      expect(hitTestSpy).not.toHaveBeenCalled();
      expect(olFeatureToFeatureSpy).not.toHaveBeenCalled();

      flushAnimationFrame();
      expect(hitTestSpy).toHaveBeenCalledTimes(1);
      expect(olFeatureToFeatureSpy).toHaveBeenCalledTimes(1);
      expect(instance.enters).toHaveLength(1);
      expect(instance.enters[0].pixel).toEqual([12, 12]);

      // Steady-state hover across multiple frames -> 0 conversions, at most 1 hit test per frame
      hitTestSpy.mockClear();
      olFeatureToFeatureSpy.mockClear();

      for (let frame = 0; frame < 4; frame++) {
        emitMapEvent('pointermove', {
          pixel: [13 + frame, 13],
          coordinate: fromLonLat([1, 1]),
          dragging: false,
        });
        emitMapEvent('pointermove', {
          pixel: [14 + frame, 14],
          coordinate: fromLonLat([1, 1]),
          dragging: false,
        });
        flushAnimationFrame();
      }

      expect(hitTestSpy).toHaveBeenCalledTimes(4);
      expect(olFeatureToFeatureSpy).not.toHaveBeenCalled();
      expect(instance.enters).toHaveLength(1);

      destroy();
    });

    it('does not invoke olFeatureToFeature for unobserved features on hover, click, or dblclick', async () => {
      @Component({
        imports: [OlVectorLayerComponent, OlMarkerComponent],
        template: `
          <ol-vector-layer id="unobserved-conversion-layer">
            <ol-marker
              id="observed"
              [position]="[0, 0]"
              (featureClick)="events.push('click')"
              (featureDblClick)="events.push('dblclick')"
              (pointerEnter)="events.push('enter')"
            />
            <ol-marker
              id="leave-only"
              [position]="[0.5, 0.5]"
              (pointerLeave)="events.push('leave-only')"
            />
            <ol-marker id="unobserved" [position]="[1, 1]" />
          </ol-vector-layer>
        `,
      })
      class UnobservedConversionHost {
        events: string[] = [];
      }

      const { instance, layerService, destroy } = await mountHost(UnobservedConversionHost);
      const layer = layerService.getLayer('unobserved-conversion-layer') as VectorLayer;
      const source = layer.getSource() as VectorSource;
      const unobserved = source.getFeatureById('unobserved') as OLFeature;
      const leaveOnly = source.getFeatureById('leave-only') as OLFeature;

      olFeatureToFeatureSpy.mockClear();

      // Hover, click, and dblclick on completely unobserved feature
      hitFeatures = [{ feature: unobserved, layer }];
      emitMapEvent('pointermove', {
        pixel: [10, 10],
        coordinate: fromLonLat([1, 1]),
        dragging: false,
      });
      flushAnimationFrame();
      emitMapEvent('click', { pixel: [10, 10], coordinate: fromLonLat([1, 1]) });
      emitMapEvent('dblclick', { pixel: [10, 10], coordinate: fromLonLat([1, 1]) });

      // Hover onto feature with only pointerLeave (no pointerEnter)
      hitFeatures = [{ feature: leaveOnly, layer }];
      emitMapEvent('pointermove', {
        pixel: [15, 15],
        coordinate: fromLonLat([0.5, 0.5]),
        dragging: false,
      });
      flushAnimationFrame();

      expect(olFeatureToFeatureSpy).not.toHaveBeenCalled();
      expect(instance.events).toEqual([]);

      destroy();
    });

    it('emits pointerLeave before pointerEnter when transitioning between features with full event payloads', async () => {
      @Component({
        imports: [OlVectorLayerComponent, OlMarkerComponent],
        template: `
          <ol-vector-layer id="transition-layer">
            <ol-marker
              id="a"
              [position]="[-3.7038, 40.4168]"
              (pointerEnter)="log.push({ type: 'enter-a', event: $event })"
              (pointerLeave)="log.push({ type: 'leave-a', event: $event })"
            />
            <ol-marker
              id="b"
              [position]="[2.1734, 41.3851]"
              (pointerEnter)="log.push({ type: 'enter-b', event: $event })"
              (pointerLeave)="log.push({ type: 'leave-b', event: $event })"
            />
          </ol-vector-layer>
        `,
      })
      class TransitionHost {
        log: Array<{ type: string; event: OlFeatureEvent }> = [];
      }

      const { instance, layerService, destroy } = await mountHost(TransitionHost);
      const layer = layerService.getLayer('transition-layer') as VectorLayer;
      const source = layer.getSource() as VectorSource;
      const featA = source.getFeatureById('a') as OLFeature;
      const featB = source.getFeatureById('b') as OLFeature;

      const enterOriginal = new PointerEvent('pointermove');
      hitFeatures = [{ feature: featA, layer }];
      emitMapEvent('pointermove', {
        pixel: [10, 20],
        coordinate: fromLonLat([-3.7038, 40.4168]),
        dragging: false,
        originalEvent: enterOriginal,
      });
      flushAnimationFrame();

      const transitionOriginal = new PointerEvent('pointermove');
      hitFeatures = [{ feature: featB, layer }];
      emitMapEvent('pointermove', {
        pixel: [30, 40],
        coordinate: fromLonLat([2.1734, 41.3851]),
        dragging: false,
        originalEvent: transitionOriginal,
      });
      flushAnimationFrame();

      expect(instance.log.map((entry) => entry.type)).toEqual(['enter-a', 'leave-a', 'enter-b']);

      const leaveA = instance.log[1].event;
      expect(leaveA.feature.id).toBe('a');
      expect(leaveA.pixel).toEqual([30, 40]);
      expect(leaveA.coordinate[0]).toBeCloseTo(2.1734, 4);
      expect(leaveA.coordinate[1]).toBeCloseTo(41.3851, 4);
      expect(leaveA.originalEvent).toBe(transitionOriginal);

      const enterB = instance.log[2].event;
      expect(enterB.feature.id).toBe('b');
      expect(enterB.pixel).toEqual([30, 40]);
      expect(enterB.coordinate[0]).toBeCloseTo(2.1734, 4);
      expect(enterB.coordinate[1]).toBeCloseTo(41.3851, 4);
      expect(enterB.originalEvent).toBe(transitionOriginal);

      destroy();
    });

    it('cancels queued requestAnimationFrame on drag start and on layer destroy without emitting trailing hover events', async () => {
      @Component({
        imports: [OlVectorLayerComponent, OlMarkerComponent],
        template: `
          <ol-vector-layer id="cancel-raf-layer">
            <ol-marker
              id="m1"
              [position]="[0, 0]"
              (pointerEnter)="enters.push($event.feature.id)"
              (pointerLeave)="leaves.push($event.feature.id)"
            />
          </ol-vector-layer>
        `,
      })
      class CancelRafHost {
        enters: string[] = [];
        leaves: string[] = [];
      }

      const { instance, layerService, destroy } = await mountHost(CancelRafHost);
      const layer = layerService.getLayer('cancel-raf-layer') as VectorLayer;
      const source = layer.getSource() as VectorSource;
      const m1 = source.getFeatureById('m1') as OLFeature;

      rafSpy.mockClear();
      cafSpy.mockClear();

      // Queue hover frame then start dragging before frame flushes
      hitFeatures = [{ feature: m1, layer }];
      emitMapEvent('pointermove', {
        pixel: [10, 10],
        coordinate: fromLonLat([0, 0]),
        dragging: false,
      });
      expect(rafSpy).toHaveBeenCalledTimes(1);

      emitMapEvent('pointermove', {
        pixel: [12, 12],
        coordinate: fromLonLat([0, 0]),
        dragging: true,
      });
      expect(cafSpy).toHaveBeenCalledTimes(1);

      flushAnimationFrame();
      expect(instance.enters).toEqual([]);
      expect(olFeatureToFeatureSpy).not.toHaveBeenCalled();

      // Queue another hover frame then destroy layer before frame flushes
      emitMapEvent('pointermove', {
        pixel: [15, 15],
        coordinate: fromLonLat([0, 0]),
        dragging: false,
      });
      expect(rafSpy).toHaveBeenCalledTimes(2);

      destroy();
      expect(cafSpy).toHaveBeenCalledTimes(2);

      flushAnimationFrame();
      expect(instance.enters).toEqual([]);
      expect(instance.leaves).toEqual([]);
      expect(olFeatureToFeatureSpy).not.toHaveBeenCalled();
    });

    it('falls back to synchronous hover processing when requestAnimationFrame is unavailable', async () => {
      vi.stubGlobal('requestAnimationFrame', undefined);

      @Component({
        imports: [OlVectorLayerComponent, OlMarkerComponent],
        template: `
          <ol-vector-layer id="ssr-hover-layer">
            <ol-marker
              id="m1"
              [position]="[0, 0]"
              (pointerEnter)="enters.push($event.feature.id)"
              (pointerLeave)="leaves.push($event.feature.id)"
            />
          </ol-vector-layer>
        `,
      })
      class SsrHoverHost {
        enters: string[] = [];
        leaves: string[] = [];
      }

      const { instance, layerService, destroy } = await mountHost(SsrHoverHost);
      const layer = layerService.getLayer('ssr-hover-layer') as VectorLayer;
      const source = layer.getSource() as VectorSource;
      const m1 = source.getFeatureById('m1') as OLFeature;

      hitFeatures = [{ feature: m1, layer }];
      emitMapEvent('pointermove', {
        pixel: [10, 10],
        coordinate: fromLonLat([0, 0]),
        dragging: false,
      });
      expect(instance.enters).toEqual(['m1']);

      hitFeatures = [];
      emitMapEvent('pointermove', { pixel: [20, 20], coordinate: [0, 0], dragging: false });
      expect(instance.leaves).toEqual(['m1']);

      destroy();
    });

    it('unwraps single-item cluster and spider features before dispatching and ignores multi-item clusters', async () => {
      @Component({
        imports: [OlVectorLayerComponent, OlMarkerComponent],
        template: `
          <ol-vector-layer id="cluster-events-layer">
            <ol-marker
              id="m1"
              [position]="[-3.7, 40.4]"
              (featureClick)="clickedIds.push($event.feature.id)"
            />
            <ol-marker
              id="m2"
              [position]="[-3.8, 40.5]"
              (featureClick)="clickedIds.push($event.feature.id)"
            />
          </ol-vector-layer>
        `,
      })
      class ClusterEventsHost {
        clickedIds: string[] = [];
      }

      const { instance, layerService, destroy } = await mountHost(ClusterEventsHost);
      const layer = layerService.getLayer('cluster-events-layer') as VectorLayer;
      const source = layer.getSource() as VectorSource;
      const m1 = source.getFeatureById('m1') as OLFeature;
      const m2 = source.getFeatureById('m2') as OLFeature;

      // Single-item cluster -> unwraps to m1
      const singleCluster = new OLFeature({ features: [m1] });
      hitFeatures = [{ feature: singleCluster, layer }];
      emitMapEvent('click', { pixel: [10, 10], coordinate: fromLonLat([-3.7, 40.4]) });
      expect(instance.clickedIds).toEqual(['m1']);

      // Multi-item cluster -> ignored
      const multiCluster = new OLFeature({ features: [m1, m2] });
      hitFeatures = [{ feature: multiCluster, layer }];
      emitMapEvent('click', { pixel: [10, 10], coordinate: fromLonLat([-3.7, 40.4]) });
      expect(instance.clickedIds).toEqual(['m1']);

      // Spider feature on spider layer belonging to this vector layer -> unwraps to m2
      const spiderLayer = { get: (key: string) => (key === 'is-spider-layer' ? true : undefined) };
      const spiderFeature = new OLFeature();
      spiderFeature.set('spider-feature', m2);
      spiderFeature.set('cluster-layer-id', 'cluster-events-layer');
      hitFeatures = [{ feature: spiderFeature, layer: spiderLayer }];
      emitMapEvent('click', { pixel: [15, 15], coordinate: fromLonLat([-3.8, 40.5]) });
      expect(instance.clickedIds).toEqual(['m1', 'm2']);

      // Spider feature belonging to a different vector layer -> ignored
      const otherSpiderFeature = new OLFeature();
      otherSpiderFeature.set('spider-feature', m1);
      otherSpiderFeature.set('cluster-layer-id', 'other-layer');
      hitFeatures = [{ feature: otherSpiderFeature, layer: spiderLayer }];
      emitMapEvent('click', { pixel: [15, 15], coordinate: fromLonLat([-3.7, 40.4]) });
      expect(instance.clickedIds).toEqual(['m1', 'm2']);

      destroy();
    });

    it('drags a marker with [draggable]="true", emits dragStart/drag/dragEnd in coordinateProjection, and does not snap back on feature sync', async () => {
      @Component({
        imports: [OlVectorLayerComponent, OlMarkerComponent],
        template: `
          <ol-vector-layer id="drag-layer">
            <ol-marker
              id="drag-m1"
              [position]="[-3.7038, 40.4168]"
              [draggable]="isDraggable()"
              (dragStart)="dragStarts.push($event)"
              (drag)="drags.push($event)"
              (dragEnd)="dragEnds.push($event)"
            />
            <ol-marker id="static-m2" [position]="otherPos()" />
          </ol-vector-layer>
        `,
      })
      class DragHost {
        isDraggable = signal(true);
        otherPos = signal<Coordinate>([0, 0]);
        dragStarts: OlFeatureDragEvent[] = [];
        drags: OlFeatureDragEvent[] = [];
        dragEnds: OlFeatureDragEvent[] = [];
      }

      const { instance, layerService, appRef, componentRef, destroy } = await mountHost(DragHost);
      const layer = layerService.getLayer('drag-layer') as VectorLayer;
      const source = layer.getSource() as VectorSource;
      const m1 = source.getFeatureById('drag-m1') as OLFeature;

      // Single Translate interaction registered
      expect(interactions).toHaveLength(1);
      const translate = interactions[0] as Translate;
      expect(translate).toBeInstanceOf(Translate);

      const startProj = fromLonLat([-3.7038, 40.4168]);
      const midProj = fromLonLat([-2.0, 41.0]);
      const endProj = fromLonLat([2.1734, 41.3851]);

      translate.dispatchEvent(
        new TranslateEvent(
          'translatestart',
          new Collection([m1]),
          startProj,
          startProj,
          {} as never,
        ),
      );
      (m1.getGeometry() as Point).setCoordinates(midProj);
      translate.dispatchEvent(
        new TranslateEvent('translating', new Collection([m1]), midProj, startProj, {} as never),
      );
      (m1.getGeometry() as Point).setCoordinates(endProj);
      translate.dispatchEvent(
        new TranslateEvent('translateend', new Collection([m1]), endProj, startProj, {} as never),
      );
      await flush(appRef, componentRef.changeDetectorRef);

      expect(instance.dragStarts).toHaveLength(1);
      expect(instance.drags).toHaveLength(1);
      expect(instance.dragEnds).toHaveLength(1);
      expect(instance.dragEnds[0].coordinate[0]).toBeCloseTo(2.1734, 4);
      expect(instance.dragEnds[0].coordinate[1]).toBeCloseTo(41.3851, 4);

      // Trigger another feature sync by moving static-m2 -> drag-m1 must NOT snap back!
      instance.otherPos.set([5, 5]);
      await flush(appRef, componentRef.changeDetectorRef);

      const syncedM1 = source.getFeatureById('drag-m1') as OLFeature;
      const syncedCoords = (syncedM1.getGeometry() as Point).getCoordinates();
      expect(syncedCoords[0]).toBeCloseTo(endProj[0], 4);
      expect(syncedCoords[1]).toBeCloseTo(endProj[1], 4);

      // Disabling draggable removes the Translate interaction
      instance.isDraggable.set(false);
      await flush(appRef, componentRef.changeDetectorRef);
      expect(interactions).toHaveLength(0);
      destroy();
    });

    it('drags a circle with [draggable]="true", keeps updated center across feature sync, and falls back to anchorCoordinate on mismatched geometry', async () => {
      @Component({
        imports: [OlVectorLayerComponent, OlCircleComponent, OlMarkerComponent],
        template: `
          <ol-vector-layer id="circle-drag-layer">
            <ol-circle
              id="drag-c1"
              [center]="[2.1734, 41.3851]"
              [radius]="2500"
              [draggable]="true"
              (dragEnd)="dragEnds.push($event)"
            />
            <ol-marker id="static-m" [position]="otherPos()" />
          </ol-vector-layer>
        `,
      })
      class CircleDragHost {
        otherPos = signal<Coordinate>([0, 0]);
        dragEnds: OlFeatureDragEvent[] = [];
        circle = viewChild.required(OlCircleComponent);
      }

      const { instance, layerService, appRef, componentRef, destroy } =
        await mountHost(CircleDragHost);
      const layer = layerService.getLayer('circle-drag-layer') as VectorLayer;
      const source = layer.getSource() as VectorSource;
      const c1 = source.getFeatureById('drag-c1') as OLFeature;

      expect(interactions).toHaveLength(1);
      const translate = interactions[0] as Translate;

      const startProj = fromLonLat([2.1734, 41.3851]);
      const endProj = fromLonLat([3.0, 42.0]);

      (c1.getGeometry() as CircleGeom).setCenter(endProj);
      translate.dispatchEvent(
        new TranslateEvent('translateend', new Collection([c1]), endProj, startProj, {} as never),
      );
      await flush(appRef, componentRef.changeDetectorRef);

      expect(instance.dragEnds).toHaveLength(1);
      expect(instance.dragEnds[0].coordinate[0]).toBeCloseTo(3.0, 4);
      expect(instance.dragEnds[0].coordinate[1]).toBeCloseTo(42.0, 4);

      // Trigger another sync -> dragged circle must not snap back
      instance.otherPos.set([4, 4]);
      await flush(appRef, componentRef.changeDetectorRef);

      const syncedCircle = source.getFeatureById('drag-c1') as OLFeature;
      const syncedCenter = (syncedCircle.getGeometry() as CircleGeom).getCenter();
      expect(syncedCenter[0]).toBeCloseTo(endProj[0], 4);
      expect(syncedCenter[1]).toBeCloseTo(endProj[1], 4);

      // Mismatched geometry type falls back to anchorCoordinate
      instance.circle().commitDraggedGeometry(
        {
          type: 'Point',
          coordinates: [9, 9],
        },
        [5.5, 43.5],
      );
      await flush(appRef, componentRef.changeDetectorRef);

      expect(instance.circle().feature()!.geometry).toEqual({
        type: 'Circle',
        coordinates: [5.5, 43.5],
        radius: 2500,
      });

      destroy();
    });
  });

  describe('pre-ready deferred map initialization', () => {
    let currentMap: OLMap | null;
    let readyCallbacks: Array<(m: OLMap) => void>;

    beforeEach(() => {
      currentMap = null;
      readyCallbacks = [];
      mapServiceMock = {
        getMap: vi.fn(() => currentMap),
        onReady: vi.fn((cb: (m: OLMap) => void) => {
          if (currentMap) {
            cb(currentMap);
          } else {
            readyCallbacks.push(cb);
          }
        }),
      };
    });

    const markMapReady = () => {
      currentMap = mockMap;
      const callbacks = readyCallbacks.splice(0);
      for (const cb of callbacks) {
        cb(mockMap);
      }
    };

    it('preserves async [features] updates before map readiness and fits extent on ready when [autoFit]="true"', async () => {
      @Component({
        imports: [OlVectorLayerComponent],
        template: `<ol-vector-layer id="async-autofit" [features]="features()" [autoFit]="true" />`,
      })
      class AsyncAutoFitHost {
        features = signal<Feature[]>([]);
      }

      const { instance, layerService, appRef, componentRef, destroy } =
        await mountHost(AsyncAutoFitHost);

      expect(layerService.getLayer('async-autofit')).toBeUndefined();
      expect(fitSpy).not.toHaveBeenCalled();

      instance.features.set([
        { id: 'f1', geometry: { type: 'Point', coordinates: [-3.7038, 40.4168] } },
        { id: 'f2', geometry: { type: 'Point', coordinates: [2.1734, 41.3851] } },
      ]);
      await flush(appRef, componentRef.changeDetectorRef);

      expect(layerService.getLayer('async-autofit')).toBeUndefined();
      expect(fitSpy).not.toHaveBeenCalled();

      markMapReady();

      const layer = layerService.getLayer('async-autofit') as VectorLayer;
      expect(layer).toBeInstanceOf(VectorLayer);
      const source = layer.getSource() as VectorSource;
      expect(source.getFeatures()).toHaveLength(2);
      expect(source.getFeatureById('f1')).not.toBeNull();
      expect(source.getFeatureById('f2')).not.toBeNull();
      expect(fitSpy).toHaveBeenCalledOnce();

      destroy();
    });

    it('preserves projected <ol-marker>, <ol-circle>, and <ol-cluster> updates made before map readiness', async () => {
      @Component({
        imports: [OlVectorLayerComponent, OlClusterComponent, OlMarkerComponent, OlCircleComponent],
        template: `
          <ol-vector-layer id="deferred-declarative">
            <ol-cluster [distance]="clusterDistance()" [minDistance]="clusterMinDistance()" />
            @for (pin of pins(); track pin.id) {
              <ol-marker [id]="pin.id" [position]="pin.coords" [label]="pin.label" />
            }
            <ol-circle id="c-deferred" [center]="circleCenter()" [radius]="circleRadius()" />
          </ol-vector-layer>
        `,
      })
      class DeferredDeclarativeHost {
        clusterDistance = signal(40);
        clusterMinDistance = signal(20);
        pins = signal([{ id: 'pin-1', coords: [0, 0] as Coordinate, label: 'Initial' }]);
        circleCenter = signal<Coordinate>([1, 1]);
        circleRadius = signal(1000);
      }

      const { instance, layerService, appRef, componentRef, destroy } =
        await mountHost(DeferredDeclarativeHost);

      expect(layerService.getLayer('deferred-declarative')).toBeUndefined();

      instance.clusterDistance.set(75);
      instance.clusterMinDistance.set(30);
      instance.pins.set([
        { id: 'pin-1', coords: [5, 5] as Coordinate, label: 'Moved' },
        { id: 'pin-2', coords: [6, 6] as Coordinate, label: 'Added' },
      ]);
      instance.circleRadius.set(3500);
      await flush(appRef, componentRef.changeDetectorRef);

      markMapReady();

      const layer = layerService.getLayer('deferred-declarative') as VectorLayer;
      const clusterSource = layer.getSource() as ClusterSource;
      expect(clusterSource).toBeInstanceOf(ClusterSource);
      expect(clusterSource.getDistance()).toBe(75);
      expect(clusterSource.getMinDistance()).toBe(30);

      const underlyingSource = clusterSource.getSource() as VectorSource;
      expect(underlyingSource.getFeatures()).toHaveLength(3);
      expect(underlyingSource.getFeatureById('pin-2')).not.toBeNull();

      const movedPin = underlyingSource.getFeatureById('pin-1');
      expect(movedPin).not.toBeNull();
      const movedPinCoords = (movedPin!.getGeometry() as Point).getCoordinates();
      const expectedMoved = fromLonLat([5, 5]);
      expect(movedPinCoords[0]).toBeCloseTo(expectedMoved[0], 4);
      expect(movedPinCoords[1]).toBeCloseTo(expectedMoved[1], 4);

      const circleFeature = underlyingSource.getFeatureById('c-deferred');
      expect(circleFeature).not.toBeNull();
      const circleGeom = circleFeature!.getGeometry() as CircleGeom;
      expect(circleGeom.getRadius()).toBe(3500);

      destroy();
    });
  });
});
