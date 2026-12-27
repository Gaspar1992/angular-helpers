// Private lifecycle helper for standalone OpenLayers native control components

import { afterNextRender, DestroyRef, inject } from '@angular/core';
import { OlZoneHelper } from '@angular-helpers/openlayers/core';
import type OLMap from 'ol/Map';
import type Control from 'ol/control/Control';

interface ControlMapService {
  getMap(): OLMap | null;
  onReady?(callback: (map: OLMap) => void): (() => void) | void;
}

export function registerOlControl(
  mapService: ControlMapService | null | undefined,
  createControl: () => Control,
): void {
  if (!mapService) return;

  const destroyRef = inject(DestroyRef);
  const zoneHelper = inject(OlZoneHelper);

  let control: Control | undefined;
  let attachedMap: OLMap | null = null;
  let unsubscribeReady: (() => void) | undefined;
  let destroyed = false;

  const attachControl = (map: OLMap): void => {
    if (destroyed || control) return;
    attachedMap = map;
    zoneHelper.runOutsideAngular(() => {
      control = createControl();
      map.addControl(control);
    });
  };

  destroyRef.onDestroy(() => {
    destroyed = true;
    unsubscribeReady?.();
    unsubscribeReady = undefined;
    if (control) {
      const currentControl = control;
      const map = attachedMap ?? mapService.getMap();
      control = undefined;
      attachedMap = null;
      zoneHelper.runOutsideAngular(() => {
        if (map) map.removeControl(currentControl);
        currentControl.dispose();
      });
    }
  });

  afterNextRender(() => {
    if (destroyed) return;
    if (typeof mapService.onReady === 'function') {
      const cleanup = mapService.onReady((map) => {
        attachControl(map);
      });
      if (typeof cleanup === 'function') {
        if (destroyed) {
          cleanup();
        } else {
          unsubscribeReady = cleanup;
        }
      }
      return;
    }
    const map = mapService.getMap();
    if (!map) return;
    attachControl(map);
  });
}
