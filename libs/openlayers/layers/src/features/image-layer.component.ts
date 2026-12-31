// OlImageLayerComponent

import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import { OlLayerService } from '../services/layer.service';
import type { ImageLayerConfig, ImageSourceConfig } from '../models/layer.types';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-image-layer',
  template: '',
})
export class OlImageLayerComponent {
  private layerService = inject(OlLayerService);
  private destroyRef = inject(DestroyRef);

  id = input.required<string>();
  sourceType = input.required<'wms' | 'static'>();
  url = input.required<string>();
  params = input<Record<string, unknown>>();
  imageExtent = input<[number, number, number, number]>();
  zIndex = input<number>(0);
  opacity = input<number>(1);
  visible = input<boolean>(true);

  private initialized = false;
  private registeredId: string | null = null;

  constructor() {
    // Initialize layer after DOM is ready
    afterNextRender(() => {
      this.initialized = true;
      this.addOrReplaceLayer();
    });

    effect(() => {
      const currentId = this.id();
      const sourceConfig: ImageSourceConfig = {
        type: this.sourceType(),
        url: this.url(),
        params: this.params(),
        imageExtent: this.imageExtent(),
      };
      if (!this.initialized) return;

      if (this.registeredId !== currentId) {
        if (this.registeredId !== null) {
          this.layerService.removeLayer(this.registeredId);
        }
        this.addOrReplaceLayer();
        return;
      }

      this.layerService.updateImageLayerSource(currentId, sourceConfig);
    });

    effect(() => {
      this.layerService.setOpacity(this.id(), this.opacity());
    });

    effect(() => {
      this.layerService.setVisibility(this.id(), this.visible());
    });

    effect(() => {
      this.layerService.setZIndex(this.id(), this.zIndex());
    });

    // Cleanup when component is destroyed
    this.destroyRef.onDestroy(() => {
      const idToRemove = this.registeredId ?? this.id();
      this.layerService.removeLayer(idToRemove);
      this.registeredId = null;
    });
  }

  private addOrReplaceLayer(): void {
    const id = this.id();
    this.registeredId = id;
    this.layerService.addLayer({
      id,
      type: 'image',
      source: {
        type: this.sourceType(),
        url: this.url(),
        params: this.params(),
        imageExtent: this.imageExtent(),
      },
      zIndex: untracked(() => this.zIndex()),
      opacity: untracked(() => this.opacity()),
      visible: untracked(() => this.visible()),
    } as ImageLayerConfig);
  }
}
