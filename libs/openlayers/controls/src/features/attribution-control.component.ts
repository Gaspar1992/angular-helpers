// OlAttributionControlComponent

import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { OlMapService } from '@angular-helpers/openlayers/core';
import Attribution from 'ol/control/Attribution';
import { registerOlControl } from './control-lifecycle.helper';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-attribution-control',
  template: '',
})
export class OlAttributionControlComponent {
  private mapService = inject(OlMapService);

  collapsible = input<boolean>(true);
  collapsed = input<boolean>(true);

  constructor() {
    registerOlControl(
      this.mapService,
      () =>
        new Attribution({
          collapsible: this.collapsible(),
          collapsed: this.collapsed(),
        }),
    );
  }
}
