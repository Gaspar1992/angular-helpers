// OlScaleLineControlComponent

import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { OlMapService } from '@angular-helpers/openlayers/core';
import ScaleLine from 'ol/control/ScaleLine';
import { registerOlControl } from './control-lifecycle.helper';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-scale-line-control',
  template: '',
})
export class OlScaleLineControlComponent {
  private mapService = inject(OlMapService);

  units = input<'metric' | 'imperial' | 'nautical' | 'us'>('metric');
  bar = input<boolean>(false);
  steps = input<number>(4);

  constructor() {
    registerOlControl(
      this.mapService,
      () =>
        new ScaleLine({
          units: this.units(),
          bar: this.bar(),
          steps: this.steps(),
        }),
    );
  }
}
