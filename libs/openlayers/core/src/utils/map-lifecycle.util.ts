// Tree-shakeable map-ready lifecycle and projection helpers for OpenLayers components

import { afterNextRender, DestroyRef, inject } from '@angular/core';
import type OLMap from 'ol/Map';

export interface MapReadyService {
  getMap(): OLMap | null;
  onReady?(callback: (map: OLMap) => void, destroyRef?: DestroyRef): (() => void) | void;
}

/**
 * Resolves the active map view projection code, defaulting to `'EPSG:3857'`
 * when the map, view, or projection is unavailable.
 */
export function getMapViewProjection(
  map: OLMap | null | undefined,
  fallback = 'EPSG:3857',
): string {
  return (
    (map && typeof map.getView === 'function'
      ? map.getView()?.getProjection()?.getCode()
      : undefined) ?? fallback
  );
}

/**
 * Runs `onReady` once after the next render when the OpenLayers `Map` instance
 * becomes available, and guarantees cleanup via `DestroyRef`.
 *
 * If the calling component or directive is destroyed before the map initializes,
 * pending `OlMapService.onReady` subscriptions are cancelled and `onReady` is
 * never invoked.
 */
export function onMapReady(
  mapService: MapReadyService | null | undefined,
  onReady: (map: OLMap) => void,
  onDestroy?: (map: OLMap | null) => void,
): void {
  const destroyRef = inject(DestroyRef);

  let destroyed = false;
  let readyCalled = false;
  let attachedMap: OLMap | null = null;
  let unsubscribeReady: (() => void) | undefined;

  const invokeReady = (map: OLMap): void => {
    if (destroyed || readyCalled) return;
    readyCalled = true;
    attachedMap = map;
    onReady(map);
  };

  destroyRef.onDestroy(() => {
    destroyed = true;
    unsubscribeReady?.();
    unsubscribeReady = undefined;
    const map = attachedMap ?? mapService?.getMap() ?? null;
    attachedMap = null;
    onDestroy?.(map);
  });

  if (!mapService) return;

  afterNextRender(() => {
    if (destroyed) return;
    const existingMap = mapService.getMap();
    if (existingMap) {
      invokeReady(existingMap);
      return;
    }

    if (typeof mapService.onReady === 'function') {
      const cleanup = mapService.onReady((map) => {
        invokeReady(map);
      }, destroyRef);
      if (typeof cleanup === 'function') {
        if (destroyed || readyCalled) {
          cleanup();
        } else {
          unsubscribeReady = cleanup;
        }
      }
    }
  });
}
