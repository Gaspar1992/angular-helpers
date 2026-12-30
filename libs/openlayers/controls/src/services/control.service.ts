// OlControlService

import { DestroyRef, inject, Injectable, type ProviderToken } from '@angular/core';
import Control from 'ol/control/Control';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import type { ControlPosition } from '../models/control.types';

interface ManagedCustomControl {
  control: Control;
  unsubscribeReady?: () => void;
  removed: boolean;
}

@Injectable()
export class OlControlService {
  private readonly mapService = safeInject(OlMapService);
  private readonly zoneHelper = safeInject(OlZoneHelper);
  private readonly destroyRef = safeInject(DestroyRef);
  private readonly customControls = new Map<HTMLElement, ManagedCustomControl>();
  private destroyed = false;

  constructor() {
    this.destroyRef?.onDestroy(() => {
      this.destroyed = true;
      for (const element of Array.from(this.customControls.keys())) {
        this.removeCustomControl(element);
      }
    });
  }

  addCustomControl(element: HTMLElement, position: ControlPosition = 'top-right'): void {
    this.removeCustomControl(element);
    if (this.destroyed || this.destroyRef?.destroyed) return;
    element.classList.add('ol-control', 'ol-unselectable', position);
    if (!this.mapService || !this.zoneHelper) return;
    const control = new Control({ element });
    const entry: ManagedCustomControl = { control, removed: false };
    this.customControls.set(element, entry);
    const cleanup = this.mapService.onReady((map) => {
      entry.unsubscribeReady = undefined;
      if (this.destroyed || entry.removed || this.customControls.get(element) !== entry) {
        return;
      }
      this.zoneHelper!.runOutsideAngular(() => map.addControl(control));
    }, this.destroyRef ?? undefined);
    if (typeof cleanup === 'function') {
      if (this.destroyed || entry.removed || this.customControls.get(element) !== entry) {
        cleanup();
      } else {
        entry.unsubscribeReady = cleanup;
      }
    }
  }

  removeCustomControl(element: HTMLElement): void {
    const entry = this.customControls.get(element);
    if (!entry) return;
    entry.removed = true;
    entry.unsubscribeReady?.();
    entry.unsubscribeReady = undefined;
    this.customControls.delete(element);
    const map = this.mapService?.getMap();
    if (this.zoneHelper) {
      this.zoneHelper.runOutsideAngular(() => {
        if (map) map.removeControl(entry.control);
        entry.control.dispose();
      });
    } else {
      if (map) map.removeControl(entry.control);
      entry.control.dispose();
    }
  }
}

function safeInject<T>(token: ProviderToken<T>): T | null {
  try {
    return inject(token, { optional: true });
  } catch {
    return null;
  }
}
