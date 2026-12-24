// Provider functions

import { Optional, type Provider } from '@angular/core';
import { OlMapService, type OlFeature } from '@angular-helpers/openlayers/core';
import { OlControlService } from '../services/control.service';
import { ROTATE_CONTROL_MAP_SERVICE } from '../features/rotate-control.component';

/**
 * Component-scoped provider helper for controls services bound to a map host or `<ol-map>` injector.
 */
export function provideMapControls(): Provider[] {
  return [
    OlControlService,
    {
      provide: ROTATE_CONTROL_MAP_SERVICE,
      useFactory: (mapService: OlMapService | null) =>
        mapService ?? { getMap: () => null, onReady: () => () => {} },
      deps: [[new Optional(), OlMapService]],
    },
  ];
}

/**
 * Provides control services and configures the rotate control map service alias.
 * Uses OlMapService when provided at the application level, falling back to a null-map stub in isolated tests.
 */
export function withControls(): OlFeature<'controls'> {
  return {
    kind: 'controls',
    providers: provideMapControls(),
  };
}
export function provideControls(): OlFeature<'controls'> {
  return withControls();
}
