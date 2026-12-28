// OlMapComponent

import {
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  isDevMode,
  viewChild,
  type Signal,
  type InputSignal,
  type OutputRef,
} from '@angular/core';
import { outputFromObservable } from '@angular/core/rxjs-interop';
import { Subject } from 'rxjs';
import OLMap from 'ol/Map';
import View from 'ol/View';
import { unByKey } from 'ol/Observable';
import type { EventsKey } from 'ol/events';
import { get as getProjection, transform, transformExtent } from 'ol/proj';
import type { Coordinate, Extent, Pixel, ViewState } from '../models/types';
import { OlMapService } from '../services/map.service';
import { OlZoneHelper } from '../services/zone-helper.service';

export interface MapClickEvent {
  coordinate: Coordinate;
  pixel: Pixel;
}

let nextMapHintId = 0;

@Component({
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

  center: InputSignal<Coordinate> = input<Coordinate>([0, 0]);
  zoom: InputSignal<number> = input<number>(0);
  rotation: InputSignal<number> = input<number>(0);
  projection: InputSignal<string> = input<string>('EPSG:3857');
  coordinateProjection: InputSignal<string> = input<string>('EPSG:4326'); // Dynamic input for coordinate systems
  minZoom: InputSignal<number | undefined> = input<number | undefined>(undefined);
  maxZoom: InputSignal<number | undefined> = input<number | undefined>(undefined);
  extent: InputSignal<Extent | undefined> = input<Extent | undefined>(undefined);
  enableRotation: InputSignal<boolean> = input<boolean>(true);
  useRootService: InputSignal<boolean | 'auto'> = input<boolean | 'auto'>('auto');
  /** Accessible label for the map region when `ariaLabelledBy` is not provided. */
  readonly ariaLabel: InputSignal<string> = input<string>('Interactive map');
  /** Optional element id that labels the map region. */
  readonly ariaLabelledBy: InputSignal<string | null> = input<string | null>(null);
  /** Screen-reader keyboard navigation hint referenced by `aria-describedby`. */
  readonly keyboardHint: InputSignal<string> = input<string>(
    'Use arrow or bracket keys to navigate active map interactions, Enter or Space to activate, and Escape to cancel.',
  );

  private readonly mapReady$ = new Subject<OLMap>();
  readonly mapReady: OutputRef<OLMap> = outputFromObservable(this.mapReady$);

  private readonly viewChange$ = new Subject<ViewState>();
  readonly viewChange: OutputRef<ViewState> = outputFromObservable(this.viewChange$);

  private readonly mapClick$ = new Subject<MapClickEvent>();
  readonly mapClick: OutputRef<MapClickEvent> = outputFromObservable(this.mapClick$);

  private readonly mapDblClick$ = new Subject<MapClickEvent>();
  readonly mapDblClick: OutputRef<MapClickEvent> = outputFromObservable(this.mapDblClick$);

  mapContainerRef: Signal<ElementRef<HTMLDivElement>> =
    viewChild.required<ElementRef<HTMLDivElement>>('mapContainer');
  private map?: OLMap;
  private syncParentMapService: OlMapService | null = null;
  private resizeObserver?: ResizeObserver;
  private resizeRafId: number | null = null;
  private viewChangeRafId: number | null = null;
  private readonly listenerKeys: EventsKey[] = [];

  /** Readonly accessor for this map component's active OlMapService instance. */
  get mapService(): OlMapService {
    return this.syncParentMapService ?? this.localMapService;
  }

  constructor() {
    afterNextRender(() => this.initMap());

    effect(() => {
      const center = this.center();
      if (this.map) this.updateCenter(center);
    });
    effect(() => {
      const zoom = this.zoom();
      if (this.map) this.updateZoom(zoom);
    });
    effect(() => {
      const rotation = this.rotation();
      if (this.map) this.updateRotation(rotation);
    });
    effect(() => {
      const minZoom = this.minZoom();
      if (this.map && minZoom !== undefined) this.updateMinZoom(minZoom);
    });
    effect(() => {
      const maxZoom = this.maxZoom();
      if (this.map && maxZoom !== undefined) this.updateMaxZoom(maxZoom);
    });

    // Cleanup when component is destroyed
    this.destroyRef.onDestroy(() => this.destroyMap());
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
      this.map = new OLMap({ target: container, view, layers: [], controls: [] });
      this.localMapService.setMap(this.map);
      this.syncParentMapService?.setMap(this.map);

      // Add ResizeObserver to handle container size changes (e.g. sidebars, window resize)
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => {
          if (this.map && this.resizeRafId === null) {
            this.resizeRafId = requestAnimationFrame(() => {
              this.resizeRafId = null;
              if (this.map) this.map.updateSize();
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
    // Only update if zoom is different (prevents interfering with animations)
    if (currentZoom !== zoom) {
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

  private emitViewChange(): void {
    const view = this.map?.getView();
    if (!view) return;

    const projectedCenter = view.getCenter() ?? [0, 0];
    const externalCenter = this.getExternalCoordinate(projectedCenter) as Coordinate;
    const zoom = view.getZoom() ?? 0;
    const rotation = view.getRotation() ?? 0;

    this.localMapService.updateViewState(externalCenter, zoom, rotation);
    if (this.syncParentMapService && this.syncParentMapService.getMap() === this.map) {
      this.syncParentMapService.updateViewState(externalCenter, zoom, rotation);
    }

    if (this.viewChange$.observed) {
      this.zoneHelper.runInsideAngular(() => {
        this.viewChange$.next({
          center: externalCenter,
          zoom,
          rotation,
        });
      });
    }
  }
}
