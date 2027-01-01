import { afterNextRender, DestroyRef, effect, inject, untracked, type Signal } from '@angular/core';
import { OlLayerService } from '../services/layer.service';
import type {
  ImageLayerConfig,
  ImageSourceConfig,
  SourceConfig,
  TileLayerConfig,
} from '../models/layer.types';

interface SourceLayerConfigMap {
  image: {
    layer: ImageLayerConfig;
    source: ImageSourceConfig;
  };
  tile: {
    layer: TileLayerConfig;
    source: SourceConfig;
  };
}

interface SourceLayerLifecycleOptions<TLayerType extends keyof SourceLayerConfigMap> {
  id: Signal<string>;
  zIndex: Signal<number>;
  opacity: Signal<number>;
  visible: Signal<boolean>;
  layerType: TLayerType;
  readSource: () => SourceLayerConfigMap[TLayerType]['source'];
  updateSource: (
    layerService: OlLayerService,
    id: string,
    source: SourceLayerConfigMap[TLayerType]['source'],
  ) => void;
}

export function connectSourceLayerLifecycle<TLayerType extends keyof SourceLayerConfigMap>(
  options: SourceLayerLifecycleOptions<TLayerType>,
): void {
  const layerService = inject(OlLayerService);
  const destroyRef = inject(DestroyRef);

  let initialized = false;
  let registeredId: string | null = null;

  const addOrReplaceLayer = (): void => {
    const id = options.id();
    registeredId = id;
    layerService.addLayer({
      id,
      type: options.layerType,
      source: options.readSource(),
      zIndex: untracked(() => options.zIndex()),
      opacity: untracked(() => options.opacity()),
      visible: untracked(() => options.visible()),
    } as SourceLayerConfigMap[TLayerType]['layer']);
  };

  // Initialize layer after DOM is ready
  afterNextRender(() => {
    initialized = true;
    addOrReplaceLayer();
  });

  effect(() => {
    const currentId = options.id();
    const sourceConfig = options.readSource();
    if (!initialized) return;

    if (registeredId !== currentId) {
      if (registeredId !== null) {
        layerService.removeLayer(registeredId);
      }
      addOrReplaceLayer();
      return;
    }

    options.updateSource(layerService, currentId, sourceConfig);
  });

  effect(() => {
    layerService.setOpacity(options.id(), options.opacity());
  });

  effect(() => {
    layerService.setVisibility(options.id(), options.visible());
  });

  effect(() => {
    layerService.setZIndex(options.id(), options.zIndex());
  });

  // Cleanup when component is destroyed
  destroyRef.onDestroy(() => {
    const idToRemove = registeredId ?? options.id();
    layerService.removeLayer(idToRemove);
    registeredId = null;
  });
}
