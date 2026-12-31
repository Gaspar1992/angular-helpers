// OlRotateControlComponent

import { ChangeDetectionStrategy, Component, inject, input, InjectionToken } from '@angular/core';
import { OlMapService } from '@angular-helpers/openlayers/core';
import type OLMap from 'ol/Map';
import Rotate from 'ol/control/Rotate';
import { registerOlControl } from './control-lifecycle.helper';

/**
 * Interface for map service that rotate control needs
 * Implement this or provide your OlMapService using this token
 */
export interface RotateControlMapService {
  getMap(): OLMap | null;
  onReady(callback: (map: OLMap) => void): (() => void) | void;
}

/**
 * Injection token for map service used by rotate control
 * Consumers should provide their OlMapService using this token:
 * ```ts
 * { provide: ROTATE_CONTROL_MAP_SERVICE, useExisting: OlMapService }
 * ```
 */
export const ROTATE_CONTROL_MAP_SERVICE = new InjectionToken<RotateControlMapService>(
  'ROTATE_CONTROL_MAP_SERVICE',
);

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-rotate-control',
  template: '',
})
export class OlRotateControlComponent {
  private mapService =
    inject(OlMapService, { optional: true }) ??
    inject(ROTATE_CONTROL_MAP_SERVICE, { optional: true });

  autoHide = input<boolean>(true);
  duration = input<number>(250);
  tipLabel = input<string>('Reset rotation');

  constructor() {
    registerOlControl(
      this.mapService,
      () =>
        new Rotate({
          autoHide: this.autoHide(),
          duration: this.duration(),
          tipLabel: this.tipLabel(),
        }),
    );
  }
}
