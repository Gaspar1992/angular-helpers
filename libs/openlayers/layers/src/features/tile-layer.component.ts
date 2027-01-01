// OlTileLayerComponent

import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { connectSourceLayerLifecycle } from './source-layer-lifecycle';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-tile-layer',
  template: '',
})
export class OlTileLayerComponent {
  id = input.required<string>();
  source = input.required<'osm' | 'xyz' | 'wms'>();
  url = input<string>();
  attributions = input<string | string[]>();
  params = input<Record<string, unknown>>();
  zIndex = input<number>(0);
  opacity = input<number>(1);
  visible = input<boolean>(true);

  constructor() {
    connectSourceLayerLifecycle({
      id: this.id,
      zIndex: this.zIndex,
      opacity: this.opacity,
      visible: this.visible,
      layerType: 'tile',
      readSource: () => ({
        type: this.source(),
        url: this.url(),
        attributions: this.attributions(),
        params: this.params(),
      }),
      updateSource: (layerService, id, source) => layerService.updateTileLayerSource(id, source),
    });
  }
}
