// OlMapComponent

import {
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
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
import { get as getProjection, transform } from 'ol/proj';
import type { Coordinate, Pixel, ViewState } from '../models/types';
import { OlMapService } from '../services/map.service';
import { OlZoneHelper } from '../services/zone-helper.service';

export interface MapClickEvent {
  coordinate: Coordinate;
  pixel: Pixel;
}

@Component({
  selector: 'ol-map',
  template: `<div class="ol-map-container" #mapContainer></div>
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
    `,
  ],
})
export class OlMapComponent {
  private mapService = inject(OlMapService);
  private zoneHelper = inject(OlZoneHelper);
  private destroyRef = inject(DestroyRef);

  center: InputSignal<Coordinate> = input<Coordinate>([0, 0]);
  zoom: InputSignal<number> = input<number>(0);
  rotation: InputSignal<number> = input<number>(0);
  projection: InputSignal<string> = input<string>('EPSG:3857');
  coordinateProjection: InputSignal<string> = input<string>('EPSG:4326'); // Dynamic input for coordinate systems

  private readonly viewChange$ = new Subject<ViewState>();
  readonly viewChange: OutputRef<ViewState> = outputFromObservable(this.viewChange$);

  private readonly mapClick$ = new Subject<MapClickEvent>();
  readonly mapClick: OutputRef<MapClickEvent> = outputFromObservable(this.mapClick$);

  private readonly mapDblClick$ = new Subject<MapClickEvent>();
  readonly mapDblClick: OutputRef<MapClickEvent> = outputFromObservable(this.mapDblClick$);

  mapContainerRef: Signal<ElementRef<HTMLDivElement>> =
    viewChild.required<ElementRef<HTMLDivElement>>('mapContainer');
  private map?: OLMap;
  private resizeObserver?: ResizeObserver;
  private resizeRafId: number | null = null;
  private viewChangeRafId: number | null = null;
  private readonly listenerKeys: EventsKey[] = [];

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

    // Cleanup when component is destroyed
    this.destroyRef.onDestroy(() => this.destroyMap());
  }

  private getProjectedCoordinate(coord: number[] | Coordinate): Coordinate {
    const coordProj = this.coordinateProjection();
    const mapProj = this.projection();
    if (coordProj === mapProj) return coord as Coordinate;
    return transform(coord, coordProj, mapProj) as Coordinate;
  }

  private getExternalCoordinate(coord: number[] | Coordinate): Coordinate {
    const coordProj = this.coordinateProjection();
    const mapProj = this.projection();
    if (coordProj === mapProj) return coord as Coordinate;
    return transform(coord, mapProj, coordProj) as Coordinate;
  }

  private initMap(): void {
    const container = this.mapContainerRef().nativeElement;
    this.zoneHelper.runOutsideAngular(() => {
      const view = new View({
        center: this.getProjectedCoordinate(this.center()),
        zoom: this.zoom(),
        rotation: this.rotation(),
        projection: this.projection(),
      });
      this.map = new OLMap({ target: container, view, layers: [], controls: [] });
      this.mapService.setMap(this.map);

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
          this.mapService.setResolution(view.getResolution() ?? 1);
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
      this.zoneHelper.runOutsideAngular(() => {
        this.map!.setTarget(undefined);
        this.map!.dispose();
      });
      this.map = undefined;
      this.mapService.setMap(null);
    }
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

    this.mapService.updateViewState(externalCenter, zoom, rotation);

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
