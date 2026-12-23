// Draw interaction creation service

import { inject, Injectable } from '@angular/core';
import type OLMap from 'ol/Map';
import { OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlLayerService } from '@angular-helpers/openlayers/layers';
import type { DrawConfig } from '../models/interaction.types';
import { InteractionStateService } from './interaction-state.service';
import { createDrawInteractionImpl } from './draw-interaction.impl';

/**
 * Service responsible for creating and managing Draw interactions.
 */
@Injectable()
export class DrawInteractionService {
  private layerService = inject(OlLayerService);
  private stateService = inject(InteractionStateService);
  private zoneHelper = inject(OlZoneHelper);

  /**
   * Creates and configures a Draw interaction.
   * @param id - Unique identifier for the interaction
   * @param config - Draw interaction configuration
   * @param map - OpenLayers map instance
   * @returns True if the interaction was created successfully
   */
  createDrawInteraction(id: string, config: DrawConfig, map: OLMap): boolean {
    return createDrawInteractionImpl(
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
