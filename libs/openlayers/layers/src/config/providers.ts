// Provider functions

import type { Provider } from '@angular/core';
import type { OlFeature } from '@angular-helpers/openlayers/core';
import { OlLayerService } from '../services/layer.service';

/**
 * Component-scoped provider helper for layer services bound to a map host or `<ol-map>` injector.
 */
export function provideMapLayers(): Provider[] {
  return [OlLayerService];
}

export function withLayers(): OlFeature<'layers'> {
  return { kind: 'layers', providers: provideMapLayers() };
}
export function provideLayers(): OlFeature<'layers'> {
  return withLayers();
}
