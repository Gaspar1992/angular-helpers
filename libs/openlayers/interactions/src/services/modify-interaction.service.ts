// Modify interaction creation service

import { inject, Injectable } from '@angular/core';
import type OLMap from 'ol/Map';
import { OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlLayerService } from '@angular-helpers/openlayers/layers';
import type { ModifyConfig } from '../models/interaction.types';
import { InteractionStateService } from './interaction-state.service';
import { createModifyInteractionImpl } from './modify-interaction.impl';

/**
 * Service responsible for creating and managing Modify interactions.
 */
@Injectable()
export class ModifyInteractionService {
  private layerService = inject(OlLayerService);
  private stateService = inject(InteractionStateService);
  private zoneHelper = inject(OlZoneHelper);

  /**
   * Creates and configures a Modify interaction.
   * @param id - Unique identifier for the interaction
   * @param config - Modify interaction configuration
   * @param map - OpenLayers map instance
   */
  createModifyInteraction(id: string, config: ModifyConfig, map: OLMap): void {
    createModifyInteractionImpl(
      {
        layerService: this.layerService,
        stateService: this.stateService,
        zoneHelper: this.zoneHelper,
      },
      id,
      config,
      map,
    );
  }
}
