import type { Provider } from '@angular/core';
import type { OlFeature } from '@angular-helpers/openlayers/core';
import { OlLayerService } from '@angular-helpers/openlayers/layers';
import { OlPopupService } from '../services/popup.service';

/**
 * Component-scoped provider helper for overlay services bound to a map host or `<ol-map>` injector.
 */
export function provideMapOverlays(): Provider[] {
  return [OlLayerService, OlPopupService];
}

export function withOverlays(): OlFeature<'overlays'> {
  return { kind: 'overlays', providers: provideMapOverlays() };
}
export function provideOverlays(): OlFeature<'overlays'> {
  return withOverlays();
}
