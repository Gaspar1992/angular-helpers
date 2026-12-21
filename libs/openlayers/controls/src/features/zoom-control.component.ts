// OlZoomControlComponent

import { Component, inject, input } from '@angular/core';
import { OlMapService } from '@angular-helpers/openlayers/core';
import Zoom from 'ol/control/Zoom';
import { registerOlControl } from './control-lifecycle.helper';

@Component({
  selector: 'ol-zoom-control',
  template: '',
})
export class OlZoomControlComponent {
  private mapService = inject(OlMapService);

  delta = input<number>(1);
  duration = input<number>(250);

  constructor() {
    registerOlControl(
      this.mapService,
      () => new Zoom({ delta: this.delta(), duration: this.duration() }),
    );
  }
}
