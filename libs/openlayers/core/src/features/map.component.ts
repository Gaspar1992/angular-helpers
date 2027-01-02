// OlMapComponent

import {
  ChangeDetectionStrategy,
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  isDevMode,
  model,
  untracked,
  viewChild,
  type Signal,
  type InputSignal,
  type ModelSignal,
  type OutputRef,
} from '@angular/core';
import { outputFromObservable } from '@angular/core/rxjs-interop';
import { BehaviorSubject, EMPTY, Observable, Subject, share, switchMap } from 'rxjs';
import OLMap from 'ol/Map';
import View, { type FitOptions as OLFitOptions } from 'ol/View';
import type Collection from 'ol/Collection';
import { defaults as defaultInteractions } from 'ol/interaction/defaults';
import type Interaction from 'ol/interaction/Interaction';
import DoubleClickZoom from 'ol/interaction/DoubleClickZoom';
import DragPan from 'ol/interaction/DragPan';
import DragRotate from 'ol/interaction/DragRotate';
import DragZoom from 'ol/interaction/DragZoom';
import KeyboardPan from 'ol/interaction/KeyboardPan';
import KeyboardZoom from 'ol/interaction/KeyboardZoom';
import MouseWheelZoom from 'ol/interaction/MouseWheelZoom';
import PinchRotate from 'ol/interaction/PinchRotate';
import PinchZoom from 'ol/interaction/PinchZoom';
import { unByKey } from 'ol/Observable';
import type { EventsKey } from 'ol/events';
import { get as getProjection, transform, transformExtent } from 'ol/proj';
import type { Coordinate, Extent, Pixel, ViewState } from '../models/types';
import type { FitOptions, MapInteractionOptions } from '../models/map.types';
import { OlMapService } from '../services/map.service';
import { OlZoneHelper } from '../services/zone-helper.service';

interface NormalizedMapInteractions {
  mouseWheelZoom: boolean;
  dragPan: boolean;
  doubleClickZoom: boolean;
  pinchZoom: boolean;
  pinchRotate: boolean;
  altShiftDragRotate: boolean;
  shiftDragZoom: boolean;
  keyboard: boolean;
  onFocusOnly: boolean;
}

type ToggleableInteractionKey = Exclude<keyof NormalizedMapInteractions, 'onFocusOnly'>;

interface ManagedDefaultInteraction {
  key: ToggleableInteractionKey;
  interaction: Interaction;
}

export interface MapClickEvent {
  coordinate: Coordinate;
  pixel: Pixel;
}

export interface MapPointerEvent {
  coordinate: Coordinate;
  pixel: Pixel;
  dragging?: boolean;
  originalEvent?: Event;
}

let nextMapHintId = 0;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-map',
  providers: [OlMapService],
  template: `<div
      class="ol-map-container"
      #mapContainer
      tabindex="0"
      role="region"
      [attr.aria-label]="ariaLabelledBy() ? null : ariaLabel()"
      [attr.aria-labelledby]="ariaLabelledBy()"
      [attr.aria-describedby]="hintId"
    ></div>
    <span class="ol-sr-only" [id]="hintId">{{ keyboardHint() }}</span>
    <div
      class="ol-sr-only ol-live-region"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-ol-live-region
    ></div>
    <ng-content />`,
  styles: [
    `
      :host {
        display: block;
        width: 100%;
        height: 100%;
        position: relative;
      }
      .ol-map-container {
        width: 100%;
        height: 100%;
      }
      .ol-map-container:focus-visible {
        outline: 2px solid #0b57d0;
        outline-offset: -2px;
        box-shadow: inset 0 0 0 4px #ffffff;
      }
      .ol-sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }
    `,
  ],
})
export class OlMapComponent {
  private readonly localMapService = inject(OlMapService, { self: true });
  private readonly parentMapService = inject(OlMapService, { skipSelf: true, optional: true });
  private readonly zoneHelper = inject(OlZoneHelper);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly hintId = `ol-map-hint-${++nextMapHintId}`;

  readonly center: ModelSignal<Coordinate> = model<Coordinate>([0, 0]);
  readonly zoom: ModelSignal<number> = model<number>(0);
  readonly rotation: ModelSignal<number> = model<number>(0);
  projection: InputSignal<string> = input<string>('EPSG:3857');
  coordinateProjection: InputSignal<string> = input<string>('EPSG:4326'); // Dynamic input for coordinate systems
  minZoom: InputSignal<number | undefined> = input<number | undefined>(undefined);
  maxZoom: InputSignal<number | undefined> = input<number | undefined>(undefined);
  extent: InputSignal<Extent | undefined> = input<Extent | undefined>(undefined);
  readonly bounds: InputSignal<Extent | undefined> = input<Extent | undefined>(undefined);
  readonly boundsOptions: InputSignal<FitOptions | undefined> = input<FitOptions | undefined>(
    undefined,
  );
  enableRotation: InputSignal<boolean> = input<boolean>(true);
  /** Controls default OpenLayers navigation interactions (`true`/omitted for defaults, `false` to disable all, or granular options). */
  readonly interactions: InputSignal<boolean | MapInteractionOptions | undefined> = input<
    boolean | MapInteractionOptions | undefined
  >(undefined);
  useRootService: InputSignal<boolean | 'auto'> = input<boolean | 'auto'>('auto');
  /** Accessible label for the map region when `ariaLabelledBy` is not provided. */
  readonly ariaLabel: InputSignal<string> = input<string>('Interactive map');
  /** Optional element id that labels the map region. */
  readonly ariaLabelledBy: InputSignal<string | null> = input<string | null>(null);
  keyboardHint: InputSignal<string> = input<string>(
    'Use arrow or bracket keys to navigate active map interactions, Enter or Space to activate, and Escape to cancel.',
  );

  private readonly mapInstance$ = new BehaviorSubject<OLMap | null>(null);

  private readonly mapReady$ = new Subject<OLMap>();
  readonly mapReady: OutputRef<OLMap> = outputFromObservable(this.mapReady$);

  private readonly viewChange$ = new Subject<ViewState>();
  readonly viewChange: OutputRef<ViewState> = outputFromObservable(this.viewChange$);

  private readonly moveEnd$ = new Subject<ViewState>();
  readonly moveEnd: OutputRef<ViewState> = outputFromObservable(this.moveEnd$);

  private readonly boundsChange$ = new Subject<Extent>();
  readonly boundsChange: OutputRef<Extent> = outputFromObservable(this.boundsChange$);

  private readonly mapClick$ = new Subject<MapClickEvent>();
  readonly mapClick: OutputRef<MapClickEvent> = outputFromObservable(this.mapClick$);

  private readonly mapDblClick$ = new Subject<MapClickEvent>();
  readonly mapDblClick: OutputRef<MapClickEvent> = outputFromObservable(this.mapDblClick$);

  private readonly pointerMove$: Observable<MapPointerEvent> = this.mapInstance$.pipe(
    switchMap((map) => {
      if (!map) return EMPTY;
      return new Observable<MapPointerEvent>((subscriber) => {
        let key: EventsKey | undefined;
        this.zoneHelper.runOutsideAngular(() => {
          key = map.on('pointermove', (e) => {
            const coordinate = this.getExternalCoordinate(e.coordinate) as Coordinate;
            const pixel = e.pixel as Pixel;
            const event: MapPointerEvent = {
              coordinate,
              pixel,
              dragging: e.dragging,
              originalEvent: e.originalEvent,
            };
            this.zoneHelper.runInsideAngular(() => {
              subscriber.next(event);
            });
          });
        });

        return () => {
          if (key !== undefined) {
            this.zoneHelper.runOutsideAngular(() => {
              unByKey(key!);
            });
            key = undefined;
          }
        };
      });
    }),
    share(),
  );
  readonly pointerMove: OutputRef<MapPointerEvent> = outputFromObservable(this.pointerMove$);

  private readonly contextMenu$: Observable<MapPointerEvent> = this.mapInstance$.pipe(
    switchMap((map) => {
      if (!map) return EMPTY;
      return new Observable<MapPointerEvent>((subscriber) => {
        const viewport =
          (typeof map.getViewport === 'function' ? map.getViewport() : undefined) ??
          this.mapContainerRef().nativeElement;
        const listener = (event: MouseEvent): void => {
          const rawPixel =
            typeof map.getEventPixel === 'function'
              ? map.getEventPixel(event)
              : [event.offsetX, event.offsetY];
          const pixel: Pixel = [rawPixel[0], rawPixel[1]];
          const rawCoord = (typeof map.getCoordinateFromPixel === 'function'
            ? map.getCoordinateFromPixel(pixel)
            : null) ??
            map.getView()?.getCenter() ?? [0, 0];
          const coordinate = this.getExternalCoordinate(rawCoord) as Coordinate;
          const payload: MapPointerEvent = {
            coordinate,
            pixel,
            originalEvent: event,
          };
          this.zoneHelper.runInsideAngular(() => {
            subscriber.next(payload);
          });
        };

        this.zoneHelper.runOutsideAngular(() => {
          viewport.addEventListener('contextmenu', listener);
        });

        return () => {
          this.zoneHelper.runOutsideAngular(() => {
            viewport.removeEventListener('contextmenu', listener);
          });
        };
      });
    }),
    share(),
  );
  readonly contextMenu: OutputRef<MapPointerEvent> = outputFromObservable(this.contextMenu$);

  mapContainerRef: Signal<ElementRef<HTMLDivElement>> =
    viewChild.required<ElementRef<HTMLDivElement>>('mapContainer');
  private map?: OLMap;
  private syncParentMapService: OlMapService | null = null;
  private resizeObserver?: ResizeObserver;
  private resizeRafId: number | null = null;
  private viewChangeRafId: number | null = null;
  private readonly listenerKeys: EventsKey[] = [];
  private readonly recentEmittedViews: ViewState[] = [];
  private prevAppliedInput: { center: Coordinate; zoom: number; rotation: number } | null = null;
  private prevAppliedBounds: Extent | null = null;
  private pendingBounds: { bounds: Extent; options?: FitOptions } | null = null;
  private managedDefaultInteractions: ManagedDefaultInteraction[] = [];
  private prevAppliedInteractions: NormalizedMapInteractions | null = null;

  /** Readonly accessor for this map component's active OlMapService instance. */
  get mapService(): OlMapService {
    return this.syncParentMapService ?? this.localMapService;
  }

  constructor() {
    afterNextRender(() => this.initMap());

    effect(() => {
      const center = this.center();
      const zoom = this.zoom();
      const rotation = this.rotation();
      if (!this.map) return;

      untracked(() => {
        const prev = this.prevAppliedInput;
        const centerTolerance = this.getExternalCoordinateTolerance();
        const centerChanged = !prev || !this.isSameCoordinate(prev.center, center, centerTolerance);
        const zoomChanged = !prev || Math.abs(prev.zoom - zoom) > 1e-4;
        const rotationChanged = !prev || Math.abs(prev.rotation - rotation) > 1e-4;

        if (centerChanged && !this.isRecentCenterEcho(center)) {
          this.updateCenter(center);
        }
        if (zoomChanged && !this.isRecentZoomEcho(zoom)) {
          this.updateZoom(zoom);
        }
        if (rotationChanged && !this.isRecentRotationEcho(rotation)) {
          this.updateRotation(rotation);
        }

        this.prevAppliedInput = {
          center: [...center] as Coordinate,
          zoom,
          rotation,
        };
      });
    });
    effect(() => {
      const minZoom = this.minZoom();
      if (this.map && minZoom !== undefined) this.updateMinZoom(minZoom);
    });
    effect(() => {
      const maxZoom = this.maxZoom();
      if (this.map && maxZoom !== undefined) this.updateMaxZoom(maxZoom);
    });
    effect(() => {
      const bounds = this.bounds();
      if (!bounds) {
        untracked(() => {
          this.prevAppliedBounds = null;
          this.pendingBounds = null;
        });
        return;
      }
      if (!this.map) return;

      untracked(() => {
        if (this.prevAppliedBounds && this.isSameExtent(this.prevAppliedBounds, bounds)) {
          return;
        }
        this.prevAppliedBounds = [...bounds] as Extent;
        this.applyBounds(bounds, this.boundsOptions());
      });
    });
    effect(() => {
      const config = this.interactions();
      const enableRotation = this.enableRotation();
      if (!this.map) return;

      untracked(() => {
        const next = this.normalizeInteractions(config, enableRotation);
        const prev = this.prevAppliedInteractions;
        if (prev && this.isSameInteractions(prev, next)) {
          return;
        }
        this.applyInteractions(next, prev);
      });
    });
    effect(() => {
      const coordProj = this.coordinateProjection();
      this.localMapService.setCoordinateProjection(coordProj);
      if (this.syncParentMapService && this.syncParentMapService.getMap() === this.map) {
        this.syncParentMapService.setCoordinateProjection(coordProj);
      }
    });

    // Cleanup when component is destroyed
    this.destroyRef.onDestroy(() => this.destroyMap());
  }

  /** Fits the map view to the given bounding box in `coordinateProjection`. */
  fitBounds(bounds: Extent, options?: FitOptions): void {
    this.prevAppliedBounds = [...bounds] as Extent;
    this.applyBounds(bounds, options);
  }

  /** Returns the currently visible viewport extent in `coordinateProjection`, or `null` if unavailable. */
  getBounds(): Extent | null {
    if (!this.map || !this.hasValidMapSize(this.map)) return null;
    const view = this.map.getView();
    if (!view || typeof view.calculateExtent !== 'function') return null;
    const rawExtent = view.calculateExtent(this.map.getSize());
    if (!this.isFiniteExtent(rawExtent)) return null;
    return this.getExternalExtent(rawExtent);
  }

  private getProjectedCoordinate(coord: number[] | Coordinate): Coordinate {
    const coordProj = this.coordinateProjection();
    const mapProj = this.projection();
    if (coordProj === mapProj) return coord as Coordinate;
    return transform(coord, coordProj, mapProj) as Coordinate;
  }

  private getProjectedExtent(extent: Extent): Extent {
    const coordProj = this.coordinateProjection();
    const mapProj = this.projection();
    if (coordProj === mapProj) return extent;
    return transformExtent(extent, coordProj, mapProj) as Extent;
  }

  private getExternalCoordinate(coord: number[] | Coordinate): Coordinate {
    const coordProj = this.coordinateProjection();
    const mapProj = this.projection();
    if (coordProj === mapProj) return coord as Coordinate;
    return transform(coord, mapProj, coordProj) as Coordinate;
  }

  private getExternalExtent(extent: Extent): Extent {
    const coordProj = this.coordinateProjection();
    const mapProj = this.projection();
    if (coordProj === mapProj) return extent;
    return transformExtent(extent, mapProj, coordProj) as Extent;
  }

  private hasValidMapSize(map: OLMap): boolean {
    const size = typeof map.getSize === 'function' ? map.getSize() : undefined;
    return (
      Array.isArray(size) &&
      size.length >= 2 &&
      Number.isFinite(size[0]) &&
      Number.isFinite(size[1]) &&
      size[0] > 0 &&
      size[1] > 0
    );
  }

  private isFiniteExtent(extent: unknown): extent is Extent {
    return (
      Array.isArray(extent) &&
      extent.length === 4 &&
      extent.every((value) => typeof value === 'number' && Number.isFinite(value))
    );
  }

  private isSameExtent(a: Extent, b: Extent): boolean {
    const tolerance = this.getExternalCoordinateTolerance();
    return (
      Math.abs(a[0] - b[0]) <= tolerance &&
      Math.abs(a[1] - b[1]) <= tolerance &&
      Math.abs(a[2] - b[2]) <= tolerance &&
      Math.abs(a[3] - b[3]) <= tolerance
    );
  }

  private applyBounds(bounds: Extent, options?: FitOptions): void {
    const map = this.map;
    if (!map) return;

    this.zoneHelper.runOutsideAngular(() => {
      if (!this.hasValidMapSize(map) && typeof map.updateSize === 'function') {
        map.updateSize();
      }
      if (!this.hasValidMapSize(map)) {
        this.pendingBounds = { bounds: [...bounds] as Extent, options };
        return;
      }
      this.pendingBounds = null;
      const projectedExtent = this.getProjectedExtent(bounds);
      map.getView().fit(projectedExtent, options as OLFitOptions);
    });
  }

  private flushPendingBounds(): void {
    const pending = this.pendingBounds;
    const map = this.map;
    if (!pending || !map || !this.hasValidMapSize(map)) return;
    this.pendingBounds = null;
    const projectedExtent = this.getProjectedExtent(pending.bounds);
    map.getView().fit(projectedExtent, pending.options as OLFitOptions);
  }

  private initMap(): void {
    const container = this.mapContainerRef().nativeElement;
    const useRootMode = this.useRootService();
    if (useRootMode === true && this.parentMapService) {
      this.syncParentMapService = this.parentMapService;
    } else if (useRootMode === 'auto' && this.parentMapService) {
      if (this.parentMapService.getMap() === null) {
        this.syncParentMapService = this.parentMapService;
      } else {
        this.syncParentMapService = null;
        if (isDevMode()) {
          // oxlint-disable-next-line no-console
          console.warn(
            '[@angular-helpers/openlayers] Multiple <ol-map> instances detected while root OlMapService is already occupied. ' +
              'Falling back to an isolated local OlMapService for this map. ' +
              'For multi-map views, bind [useRootService]="false" and provide scoped feature helpers ' +
              '(provideMapLayers(), provideMapControls(), provideMapInteractions(), provideMapOverlays()).',
          );
        }
      }
    } else {
      this.syncParentMapService = null;
    }

    this.zoneHelper.runOutsideAngular(() => {
      const minZoom = this.minZoom();
      const maxZoom = this.maxZoom();
      const extent = this.extent();
      const view = new View({
        center: this.getProjectedCoordinate(this.center()),
        zoom: this.zoom(),
        rotation: this.rotation(),
        projection: this.projection(),
        enableRotation: this.enableRotation(),
        ...(minZoom !== undefined ? { minZoom } : {}),
        ...(maxZoom !== undefined ? { maxZoom } : {}),
        ...(extent !== undefined ? { extent: this.getProjectedExtent(extent) } : {}),
      });
      const initialInteractions = this.normalizeInteractions(
        this.interactions(),
        this.enableRotation(),
      );
      const mapInteractions = this.createManagedDefaultInteractions(initialInteractions);
      this.map = new OLMap({
        target: container,
        view,
        layers: [],
        controls: [],
        interactions: mapInteractions,
      });
      this.prevAppliedInteractions = initialInteractions;
      this.prevAppliedInput = {
        center: [...this.center()] as Coordinate,
        zoom: this.zoom(),
        rotation: this.rotation(),
      };
      const coordProj = this.coordinateProjection();
      this.localMapService.setCoordinateProjection(coordProj);
      this.syncParentMapService?.setCoordinateProjection(coordProj);
      this.localMapService.setMap(this.map);
      this.syncParentMapService?.setMap(this.map);
      this.mapInstance$.next(this.map);

      // Add ResizeObserver to handle container size changes (e.g. sidebars, window resize)
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => {
          if (this.map && this.resizeRafId === null) {
            this.resizeRafId = requestAnimationFrame(() => {
              this.resizeRafId = null;
              if (this.map) {
                this.map.updateSize();
                this.flushPendingBounds();
              }
            });
          }
        });
        this.resizeObserver.observe(container);
      }

      this.listenerKeys.push(
        view.on('change:center', () => {
          this.scheduleViewChange();
        }),
        view.on('change:resolution', () => {
          const resolution = view.getResolution() ?? 1;
          this.localMapService.setResolution(resolution);
          if (this.syncParentMapService && this.syncParentMapService.getMap() === this.map) {
            this.syncParentMapService.setResolution(resolution);
          }
          this.scheduleViewChange();
        }),
        view.on('change:rotation', () => {
          this.scheduleViewChange();
        }),
        this.map.on('moveend', () => {
          this.handleMoveEnd();
        }),
        this.map.on('click', (e) => {
          if (this.mapClick$.observed) {
            this.zoneHelper.runInsideAngular(() =>
              this.mapClick$.next({
                coordinate: this.getExternalCoordinate(e.coordinate) as Coordinate,
                pixel: e.pixel as Pixel,
              }),
            );
          }
        }),
        this.map.on('dblclick', (e) => {
          if (this.mapDblClick$.observed) {
            this.zoneHelper.runInsideAngular(() =>
              this.mapDblClick$.next({
                coordinate: this.getExternalCoordinate(e.coordinate) as Coordinate,
                pixel: e.pixel as Pixel,
              }),
            );
          }
        }),
      );

      const initialBounds = this.bounds();
      if (initialBounds) {
        this.prevAppliedBounds = [...initialBounds] as Extent;
        this.applyBounds(initialBounds, this.boundsOptions());
      }
    });

    const readyMap = this.map;
    if (readyMap && this.mapReady$.observed) {
      this.zoneHelper.runInsideAngular(() => this.mapReady$.next(readyMap));
    }
    this.emitViewChange();
  }

  private destroyMap(): void {
    if (this.resizeRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.resizeRafId);
      this.resizeRafId = null;
    }
    if (this.viewChangeRafId !== null) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this.viewChangeRafId);
      }
      this.viewChangeRafId = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = undefined;
    }
    if (this.listenerKeys.length > 0) {
      unByKey(this.listenerKeys);
      this.listenerKeys.length = 0;
    }
    this.pendingBounds = null;
    this.prevAppliedBounds = null;
    this.managedDefaultInteractions = [];
    this.prevAppliedInteractions = null;
    this.mapInstance$.next(null);
    this.mapInstance$.complete();
    if (this.map) {
      const disposedMap = this.map;
      this.zoneHelper.runOutsideAngular(() => {
        disposedMap.setTarget(undefined);
        disposedMap.dispose();
      });
      this.map = undefined;
      this.localMapService.setMap(null);
      if (this.syncParentMapService && this.syncParentMapService.getMap() === disposedMap) {
        this.syncParentMapService.setMap(null);
      }
      this.syncParentMapService = null;
    }
    this.mapReady$.complete();
    this.viewChange$.complete();
    this.moveEnd$.complete();
    this.boundsChange$.complete();
    this.mapClick$.complete();
    this.mapDblClick$.complete();
  }

  private updateCenter(center: Coordinate): void {
    if (!this.map) return;
    const view = this.map.getView();
    const projectedCenter = this.getProjectedCoordinate(center);
    const currentCenter = view.getCenter();
    const units = getProjection(this.projection())?.getUnits();
    const tolerance = units === 'degrees' ? 1e-6 : 1;
    // Only update if center is significantly different (prevents interfering with animations)
    if (
      !currentCenter ||
      Math.abs(currentCenter[0] - projectedCenter[0]) > tolerance ||
      Math.abs(currentCenter[1] - projectedCenter[1]) > tolerance
    ) {
      this.zoneHelper.runOutsideAngular(() => view.setCenter(projectedCenter));
    }
  }

  private updateZoom(zoom: number): void {
    if (!this.map) return;
    const view = this.map.getView();
    const currentZoom = view.getZoom();
    // Only update if zoom is significantly different (prevents interfering with animations)
    if (currentZoom === undefined || Math.abs(currentZoom - zoom) > 1e-4) {
      this.zoneHelper.runOutsideAngular(() => view.setZoom(zoom));
    }
  }

  private updateRotation(rotation: number): void {
    if (!this.map) return;
    const view = this.map.getView();
    const currentRotation = view.getRotation();
    // Only update if rotation is significantly different
    if (Math.abs(currentRotation - rotation) > 0.001) {
      this.zoneHelper.runOutsideAngular(() => view.setRotation(rotation));
    }
  }

  private updateMinZoom(minZoom: number): void {
    if (!this.map) return;
    const view = this.map.getView();
    if (view.getMinZoom() !== minZoom) {
      this.zoneHelper.runOutsideAngular(() => view.setMinZoom(minZoom));
    }
  }

  private updateMaxZoom(maxZoom: number): void {
    if (!this.map) return;
    const view = this.map.getView();
    if (view.getMaxZoom() !== maxZoom) {
      this.zoneHelper.runOutsideAngular(() => view.setMaxZoom(maxZoom));
    }
  }

  private normalizeInteractions(
    config: boolean | MapInteractionOptions | undefined,
    enableRotation: boolean,
  ): NormalizedMapInteractions {
    if (config === false) {
      return {
        mouseWheelZoom: false,
        dragPan: false,
        doubleClickZoom: false,
        pinchZoom: false,
        pinchRotate: false,
        altShiftDragRotate: false,
        shiftDragZoom: false,
        keyboard: false,
        onFocusOnly: false,
      };
    }

    if (config === undefined || config === true) {
      return {
        mouseWheelZoom: true,
        dragPan: true,
        doubleClickZoom: true,
        pinchZoom: true,
        pinchRotate: enableRotation,
        altShiftDragRotate: enableRotation,
        shiftDragZoom: true,
        keyboard: true,
        onFocusOnly: false,
      };
    }

    return {
      mouseWheelZoom: config.mouseWheelZoom ?? true,
      dragPan: config.dragPan ?? true,
      doubleClickZoom: config.doubleClickZoom ?? true,
      pinchZoom: config.pinchZoom ?? true,
      pinchRotate: (config.pinchRotate ?? true) && enableRotation,
      altShiftDragRotate: (config.altShiftDragRotate ?? true) && enableRotation,
      shiftDragZoom: config.shiftDragZoom ?? true,
      keyboard: config.keyboard ?? true,
      onFocusOnly: config.onFocusOnly ?? false,
    };
  }

  private isSameInteractions(a: NormalizedMapInteractions, b: NormalizedMapInteractions): boolean {
    return (
      a.mouseWheelZoom === b.mouseWheelZoom &&
      a.dragPan === b.dragPan &&
      a.doubleClickZoom === b.doubleClickZoom &&
      a.pinchZoom === b.pinchZoom &&
      a.pinchRotate === b.pinchRotate &&
      a.altShiftDragRotate === b.altShiftDragRotate &&
      a.shiftDragZoom === b.shiftDragZoom &&
      a.keyboard === b.keyboard &&
      a.onFocusOnly === b.onFocusOnly
    );
  }

  private getInteractionKey(interaction: Interaction): ToggleableInteractionKey | null {
    if (interaction instanceof MouseWheelZoom) return 'mouseWheelZoom';
    if (interaction instanceof DragPan) return 'dragPan';
    if (interaction instanceof DoubleClickZoom) return 'doubleClickZoom';
    if (interaction instanceof PinchZoom) return 'pinchZoom';
    if (interaction instanceof PinchRotate) return 'pinchRotate';
    if (interaction instanceof DragRotate) return 'altShiftDragRotate';
    if (interaction instanceof DragZoom) return 'shiftDragZoom';
    if (interaction instanceof KeyboardPan || interaction instanceof KeyboardZoom)
      return 'keyboard';
    return null;
  }

  private createManagedDefaultInteractions(
    normalized: NormalizedMapInteractions,
  ): Collection<Interaction> {
    const collection = defaultInteractions({ onFocusOnly: normalized.onFocusOnly });
    const tracked: ManagedDefaultInteraction[] = [];
    for (const interaction of collection.getArray()) {
      const key = this.getInteractionKey(interaction);
      if (key !== null) {
        interaction.setActive(normalized[key]);
        tracked.push({ key, interaction });
      }
    }
    this.managedDefaultInteractions = tracked;
    return collection;
  }

  private applyInteractions(
    next: NormalizedMapInteractions,
    prev: NormalizedMapInteractions | null,
  ): void {
    const map = this.map;
    if (!map) return;

    this.zoneHelper.runOutsideAngular(() => {
      if (prev && prev.onFocusOnly !== next.onFocusOnly) {
        for (const entry of this.managedDefaultInteractions) {
          map.removeInteraction(entry.interaction);
        }
        const replacement = this.createManagedDefaultInteractions(next);
        const mapInteractions = map.getInteractions();
        replacement.getArray().forEach((interaction, index) => {
          mapInteractions.insertAt(index, interaction);
        });
      } else {
        for (const entry of this.managedDefaultInteractions) {
          if (!prev || prev[entry.key] !== next[entry.key]) {
            entry.interaction.setActive(next[entry.key]);
          }
        }
      }
      this.prevAppliedInteractions = next;
    });
  }

  private scheduleViewChange(): void {
    if (this.viewChangeRafId !== null) return;

    if (typeof requestAnimationFrame !== 'function') {
      this.zoneHelper.runOutsideAngular(() => this.emitViewChange());
      return;
    }

    this.zoneHelper.runOutsideAngular(() => {
      this.viewChangeRafId = requestAnimationFrame(() => {
        this.viewChangeRafId = null;
        this.emitViewChange();
      });
    });
  }

  private getExternalCoordinateTolerance(): number {
    const units = getProjection(this.coordinateProjection())?.getUnits();
    return units === 'degrees' ? 1e-6 : 1;
  }

  private isSameCoordinate(a: Coordinate, b: Coordinate, tolerance: number): boolean {
    return Math.abs(a[0] - b[0]) <= tolerance && Math.abs(a[1] - b[1]) <= tolerance;
  }

  private recordEmittedView(state: ViewState): void {
    this.recentEmittedViews.push({
      center: [...state.center] as Coordinate,
      zoom: state.zoom,
      rotation: state.rotation,
    });
    if (this.recentEmittedViews.length > 16) {
      this.recentEmittedViews.shift();
    }
  }

  private isRecentCenterEcho(center: Coordinate): boolean {
    const tolerance = this.getExternalCoordinateTolerance();
    return this.recentEmittedViews.some((v) => this.isSameCoordinate(v.center, center, tolerance));
  }

  private isRecentZoomEcho(zoom: number): boolean {
    return this.recentEmittedViews.some((v) => Math.abs(v.zoom - zoom) <= 1e-5);
  }

  private isRecentRotationEcho(rotation: number): boolean {
    return this.recentEmittedViews.some((v) => Math.abs((v.rotation ?? 0) - rotation) <= 1e-4);
  }

  private emitViewChange(): void {
    const view = this.map?.getView();
    if (!view) return;

    const projectedCenter = view.getCenter() ?? [0, 0];
    const externalCenter = this.getExternalCoordinate(projectedCenter) as Coordinate;
    const zoom = view.getZoom() ?? 0;
    const rotation = view.getRotation() ?? 0;
    const externalExtent = this.getBounds();
    const viewState: ViewState = {
      center: externalCenter,
      zoom,
      rotation,
      ...(externalExtent ? { extent: externalExtent } : {}),
    };

    this.recordEmittedView(viewState);
    this.localMapService.updateViewState(externalCenter, zoom, rotation, externalExtent);
    if (this.syncParentMapService && this.syncParentMapService.getMap() === this.map) {
      this.syncParentMapService.updateViewState(externalCenter, zoom, rotation, externalExtent);
    }

    if (this.viewChange$.observed) {
      this.zoneHelper.runInsideAngular(() => {
        this.viewChange$.next(viewState);
      });
    }
  }

  private handleMoveEnd(): void {
    const view = this.map?.getView();
    if (!view) return;

    const projectedCenter = view.getCenter() ?? [0, 0];
    const externalCenter = this.getExternalCoordinate(projectedCenter) as Coordinate;
    const zoom = view.getZoom() ?? 0;
    const rotation = view.getRotation() ?? 0;
    const externalExtent = this.getBounds();
    const viewState: ViewState = {
      center: externalCenter,
      zoom,
      rotation,
      ...(externalExtent ? { extent: externalExtent } : {}),
    };

    this.recentEmittedViews.length = 0;
    this.recordEmittedView(viewState);

    this.localMapService.updateViewState(externalCenter, zoom, rotation, externalExtent);
    if (this.syncParentMapService && this.syncParentMapService.getMap() === this.map) {
      this.syncParentMapService.updateViewState(externalCenter, zoom, rotation, externalExtent);
    }

    untracked(() => {
      const centerTolerance = this.getExternalCoordinateTolerance();
      this.prevAppliedInput = {
        center: [...externalCenter] as Coordinate,
        zoom,
        rotation,
      };
      if (!this.isSameCoordinate(this.center(), externalCenter, centerTolerance)) {
        this.center.set(externalCenter);
      }
      if (Math.abs(this.zoom() - zoom) > 1e-5) {
        this.zoom.set(zoom);
      }
      if (Math.abs(this.rotation() - rotation) > 1e-4) {
        this.rotation.set(rotation);
      }
    });

    const emitMoveEnd = this.moveEnd$.observed;
    const emitBoundsChange = externalExtent !== null && this.boundsChange$.observed;
    if (emitMoveEnd || emitBoundsChange) {
      this.zoneHelper.runInsideAngular(() => {
        if (emitMoveEnd) {
          this.moveEnd$.next(viewState);
        }
        if (emitBoundsChange && externalExtent !== null) {
          this.boundsChange$.next(externalExtent);
        }
      });
    }
  }
}
