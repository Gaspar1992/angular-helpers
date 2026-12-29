import '@angular/compiler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
import VectorLayer from 'ol/layer/Vector';
import ClusterSource from 'ol/source/Cluster';
import VectorSource from 'ol/source/Vector';
import { Circle as CircleGeom, LineString, Point, Polygon } from 'ol/geom';
import { fromLonLat } from 'ol/proj';
import type OLMap from 'ol/Map';
import {
  type Coordinate,
  type Feature,
  type Style,
  OlMapService,
  OlZoneHelper,
} from '@angular-helpers/openlayers/core';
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
