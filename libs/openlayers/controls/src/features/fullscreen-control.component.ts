// OlFullscreenControlComponent

import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { OlMapService } from '@angular-helpers/openlayers/core';
import FullScreen from 'ol/control/FullScreen';
import { registerOlControl } from './control-lifecycle.helper';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-fullscreen-control',
  template: '',
})
export class OlFullscreenControlComponent {
  private mapService = inject(OlMapService);

  source = input<HTMLElement>();
  label = input<string>('⤢');
  labelActive = input<string>('⤡');
  tipLabel = input<string>('Toggle full-screen');

  constructor() {
    registerOlControl(
      this.mapService,
      () =>
        new FullScreen({
          source: this.source(),
          label: this.label(),
          labelActive: this.labelActive(),
          tipLabel: this.tipLabel(),
        }),
    );
  }
}
