// OlMapService

import { type DestroyRef, Injectable, inject, signal, type Signal } from '@angular/core';
import type OLMap from 'ol/Map';
import type { View } from 'ol';
import type { Coordinate as OLCoordinate } from 'ol/coordinate';
import type { Extent as OLExtent } from 'ol/extent';
import { transform, transformExtent } from 'ol/proj';
import type { AnimationOptions as OLAnimationOptions, FitOptions as OLFitOptions } from 'ol/View';
import type { Coordinate, Extent } from '../models/types';
import { OlZoneHelper } from './zone-helper.service';
import type { AnimationOptions, FitOptions } from '../models/map.types';
export { type AnimationOptions, type FitOptions, type MapViewOptions } from '../models/map.types';

@Injectable()
export class OlMapService {
  private zoneHelper = inject(OlZoneHelper);
  private map: OLMap | null = null;
  private coordinateProjection: string | null = null;
  private readyCallbacks: Array<(map: OLMap) => void> = [];

  private _center = signal<Coordinate>([0, 0]);
  private _zoom = signal<number>(0);
  private _rotation = signal<number>(0);
  private _resolution = signal<number>(1);
  private _extent = signal<Extent | null>(null);

  readonly center: Signal<Coordinate> = this._center.asReadonly();
  readonly zoom: Signal<number> = this._zoom.asReadonly();
  readonly rotation: Signal<number> = this._rotation.asReadonly();
  /** Signal that emits the current map resolution in meters per pixel */
  readonly resolution: Signal<number> = this._resolution.asReadonly();
  /** Signal that emits the current visible viewport extent in `coordinateProjection`, or `null` when unavailable */
  readonly extent: Signal<Extent | null> = this._extent.asReadonly();

  setCoordinateProjection(projection: string | null): void {
    this.coordinateProjection = projection;
  }

  getCoordinateProjection(): string | null {
    return this.coordinateProjection;
  }

  private getViewProjectionCode(): string | null {
    const view = this.getView();
    if (!view || typeof view.getProjection !== 'function') return null;
    return view.getProjection()?.getCode() ?? null;
  }

  private toViewCoordinate(coord: Coordinate): Coordinate {
    const coordProj = this.coordinateProjection;
    const viewProj = this.getViewProjectionCode();
    if (!coordProj || !viewProj || coordProj === viewProj) return coord;
    return transform(coord, coordProj, viewProj) as Coordinate;
  }

  private fromViewCoordinate(coord: Coordinate): Coordinate {
    const coordProj = this.coordinateProjection;
    const viewProj = this.getViewProjectionCode();
    if (!coordProj || !viewProj || coordProj === viewProj) return coord;
    return transform(coord, viewProj, coordProj) as Coordinate;
  }

  private toViewExtent(extent: Extent): Extent {
    const coordProj = this.coordinateProjection;
    const viewProj = this.getViewProjectionCode();
    if (!coordProj || !viewProj || coordProj === viewProj) return extent;
    return transformExtent(extent, coordProj, viewProj) as Extent;
  }

  private fromViewExtent(extent: Extent): Extent {
    const coordProj = this.coordinateProjection;
    const viewProj = this.getViewProjectionCode();
    if (!coordProj || !viewProj || coordProj === viewProj) return extent;
    return transformExtent(extent, viewProj, coordProj) as Extent;
  }

  setMap(map: OLMap | null): void {
    this.map = map;
    if (map) {
      const view = map.getView();
      if (view) {
        const rawCenter = (view.getCenter() ?? [0, 0]) as Coordinate;
        this._center.set(this.fromViewCoordinate(rawCenter));
        this._zoom.set(view.getZoom() ?? 0);
        this._rotation.set(view.getRotation() ?? 0);
        this._resolution.set(view.getResolution() ?? 1);
        this._extent.set(this.getExtent());
      } else {
        this._resolution.set(1);
        this._extent.set(null);
      }
      const callbacks = this.readyCallbacks.splice(0);
      for (const cb of callbacks) {
        cb(map);
      }
    } else {
      this._extent.set(null);
      this.readyCallbacks.length = 0;
    }
  }

  setResolution(resolution: number): void {
    this._resolution.set(resolution);
  }

  updateViewState(
    center: Coordinate,
    zoom: number,
    rotation: number,
    extent?: Extent | null,
  ): void {
    this._center.set(center);
    this._zoom.set(zoom);
    this._rotation.set(rotation);
    if (extent !== undefined) {
      this._extent.set(extent);
    }
  }

  getMap(): OLMap | null {
    return this.map;
  }

  onReady(callback: (map: OLMap) => void, destroyRef?: DestroyRef): () => void {
    if (destroyRef?.destroyed) {
      return () => {};
    }
    if (this.map) {
      callback(this.map);
      return () => {};
    }

    let unregisterDestroy: (() => void) | undefined;
    let active = true;

    const entry = (map: OLMap): void => {
      if (!active) return;
      active = false;
      const unreg = unregisterDestroy;
      unregisterDestroy = undefined;
      unreg?.();
      callback(map);
    };

    const unsubscribe = (): void => {
      if (!active) return;
      active = false;
      const unreg = unregisterDestroy;
      unregisterDestroy = undefined;
      unreg?.();
      const idx = this.readyCallbacks.indexOf(entry);
      if (idx !== -1) {
        this.readyCallbacks.splice(idx, 1);
      }
    };

    this.readyCallbacks.push(entry);
    if (destroyRef) {
      unregisterDestroy = destroyRef.onDestroy(() => {
        unregisterDestroy = undefined;
        unsubscribe();
      });
    }

    return unsubscribe;
  }
  getView(): View | null {
    return this.map?.getView() ?? null;
  }

  getExtent(): Extent | null {
    const map = this.map;
    const view = this.getView();
    if (
      !map ||
      !view ||
      typeof map.getSize !== 'function' ||
      typeof view.calculateExtent !== 'function'
    ) {
      return null;
    }
    const size = map.getSize();
    if (
      !Array.isArray(size) ||
      size.length < 2 ||
      !Number.isFinite(size[0]) ||
      !Number.isFinite(size[1]) ||
      size[0] <= 0 ||
      size[1] <= 0
    ) {
      return null;
    }
    const rawExtent = view.calculateExtent(size);
    if (
      !Array.isArray(rawExtent) ||
      rawExtent.length !== 4 ||
      !rawExtent.every((value) => typeof value === 'number' && Number.isFinite(value))
    ) {
      return null;
    }
    return this.fromViewExtent(rawExtent as Extent);
  }

  setCenter(coordinate: Coordinate): void {
    const view = this.getView();
    if (view) {
      const projected = this.toViewCoordinate(coordinate);
      this.zoneHelper.runOutsideAngular(() => view.setCenter(projected as OLCoordinate));
    }
  }

  setZoom(level: number): void {
    const view = this.getView();
    if (view) this.zoneHelper.runOutsideAngular(() => view.setZoom(level));
  }

  fitExtent(extent: Extent, options?: FitOptions): void {
    const map = this.map;
    const view = this.getView();
    if (!map || !view) return;

    // Defer to next macrotask to ensure DOM layout is complete
    setTimeout(() => {
      if (this.map !== map) return;
      const projectedExtent = this.toViewExtent(extent);
      this.zoneHelper.runOutsideAngular(() => {
        // Force size recalculation before fitting
        map.updateSize();
        view.fit(projectedExtent as OLExtent, options as OLFitOptions);
      });
    }, 0);
  }

  animateView(options: AnimationOptions): Promise<void> {
    const view = this.getView();
    if (!view) return Promise.resolve();
    const projectedCenter = options.center
      ? (this.toViewCoordinate(options.center) as OLCoordinate)
      : undefined;
    return new Promise((resolve) => {
      this.zoneHelper.runOutsideAngular(() => {
        view.animate(
          {
            center: projectedCenter,
            zoom: options.zoom,
            rotation: options.rotation,
            duration: options.duration ?? 250,
          } as OLAnimationOptions,
          () => this.zoneHelper.runInsideAngular(() => resolve()),
        );
      });
    });
  }

  getViewState(): { center: Coordinate; zoom: number; rotation: number; extent?: Extent } {
    const view = this.getView();
    if (!view) return { center: [0, 0], zoom: 0, rotation: 0 };
    const rawCenter = (view.getCenter() ?? [0, 0]) as Coordinate;
    const extent = this.getExtent();
    return {
      center: this.fromViewCoordinate(rawCenter),
      zoom: view.getZoom() ?? 0,
      rotation: view.getRotation() ?? 0,
      ...(extent ? { extent } : {}),
    };
  }
}
