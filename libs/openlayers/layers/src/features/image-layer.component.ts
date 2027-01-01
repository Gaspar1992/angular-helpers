// OlImageLayerComponent

import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { connectSourceLayerLifecycle } from './source-layer-lifecycle';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-image-layer',
  template: '',
})
export class OlImageLayerComponent {
  id = input.required<string>();
  sourceType = input.required<'wms' | 'static'>();
  url = input.required<string>();
  params = input<Record<string, unknown>>();
  imageExtent = input<[number, number, number, number]>();
  zIndex = input<number>(0);
  opacity = input<number>(1);
  visible = input<boolean>(true);

  constructor() {
    connectSourceLayerLifecycle({
      id: this.id,
      zIndex: this.zIndex,
      opacity: this.opacity,
      visible: this.visible,
      layerType: 'image',
      readSource: () => ({
        type: this.sourceType(),
        url: this.url(),
        params: this.params(),
        imageExtent: this.imageExtent(),
      }),
      updateSource: (layerService, id, source) => layerService.updateImageLayerSource(id, source),
    });
  }
}
