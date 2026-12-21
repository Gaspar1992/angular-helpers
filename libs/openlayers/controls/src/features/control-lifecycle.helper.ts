// Private lifecycle helper for standalone OpenLayers native control components

import { afterNextRender, DestroyRef, inject } from '@angular/core';
import { OlZoneHelper } from '@angular-helpers/openlayers/core';
import type OLMap from 'ol/Map';
import type Control from 'ol/control/Control';

interface ControlMapService {
  getMap(): OLMap | null;
}

export function registerOlControl(
  mapService: ControlMapService | null | undefined,
  createControl: () => Control,
): void {
  if (!mapService) return;

  const destroyRef = inject(DestroyRef);
  const zoneHelper = inject(OlZoneHelper);

  let control: Control | undefined;
  let destroyed = false;

  destroyRef.onDestroy(() => {
    if (control) {
      const currentControl = control;
      const map = mapService.getMap();
      zoneHelper.runOutsideAngular(() => {
        if (map) map.removeControl(currentControl);
        currentControl.dispose();
      });
    }
    destroyed = true;
  });

  afterNextRender(() => {
    if (destroyed) return;
    const map = mapService.getMap();
    if (!map) return;
    zoneHelper.runOutsideAngular(() => {
      control = createControl();
      map.addControl(control);
    });
  });
}
