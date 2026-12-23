// OlInteractionService - Main orchestrator for OpenLayers interactions

import { DestroyRef, inject, Injectable, Injector } from '@angular/core';
import type OLMap from 'ol/Map';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlLayerService } from '@angular-helpers/openlayers/layers';
import type { SelectConfig, DrawConfig, ModifyConfig } from '../models/interaction.types';
import { InteractionStateService } from './interaction-state.service';
import { SelectInteractionService } from './select-interaction.service';
import type { createDrawInteractionImpl } from './draw-interaction.impl';
import type { createModifyInteractionImpl } from './modify-interaction.impl';

interface PendingActivation {
  cancelled: boolean;
}

/**
 * Main service for managing OpenLayers map interactions.
 * Orchestrates specialized interaction services and exposes unified API.
 *
 * @example
 * ```typescript
 * const interactionService = inject(OlInteractionService);
 *
 * // Enable select interaction
 * interactionService.enableSelect('select-1', { layers: ['cities'], multi: true });
 *
 * // React to selection changes
 * effect(() => {
 *   const selected = interactionService.selectedFeatures();
 *   console.log('Selected:', selected);
 * });
 * ```
 */
@Injectable()
export class OlInteractionService {
  private mapService = inject(OlMapService);
  private stateService = inject(InteractionStateService);
  private zoneHelper = inject(OlZoneHelper);
  private injector = inject(Injector);
  private destroyRef = inject(DestroyRef, { optional: true });

  // Specialized interaction services — Draw and Modify are loaded lazily on demand
  private selectService = inject(SelectInteractionService);
  private drawImplPromise: Promise<typeof createDrawInteractionImpl> | null = null;
  private modifyImplPromise: Promise<typeof createModifyInteractionImpl> | null = null;
  private pendingActivations = new Map<string, PendingActivation>();

  // Public signals and observables delegated to state service
  readonly selectedFeatures = this.stateService.selectedFeatures;
  readonly hoveredFeature = this.stateService.hoveredFeature;
  readonly selectionCount = this.stateService.selectionCount;
  readonly hasSelection = this.stateService.hasSelection;
  readonly activeInteractions = this.stateService.activeInteractions;
  readonly drawStart$ = this.stateService.drawStart$;
  readonly drawEnd$ = this.stateService.drawEnd$;
  readonly modify$ = this.stateService.modify$;
  readonly select$ = this.stateService.select$;
  readonly hover$ = this.stateService.hover$;

  constructor() {
    this.destroyRef?.onDestroy(() => {
      for (const pending of this.pendingActivations.values()) {
        pending.cancelled = true;
      }
      this.pendingActivations.clear();
    });
  }

  private loadDrawImpl(): Promise<typeof createDrawInteractionImpl> {
    if (!this.drawImplPromise) {
      this.drawImplPromise = import('./draw-interaction.impl')
        .then((m) => m.createDrawInteractionImpl)
        .catch((err) => {
          this.drawImplPromise = null;
          throw err;
        });
    }
    return this.drawImplPromise;
  }

  private loadModifyImpl(): Promise<typeof createModifyInteractionImpl> {
    if (!this.modifyImplPromise) {
      this.modifyImplPromise = import('./modify-interaction.impl')
        .then((m) => m.createModifyInteractionImpl)
        .catch((err) => {
          this.modifyImplPromise = null;
          throw err;
        });
    }
    return this.modifyImplPromise;
  }

  /**
   * Enable a select interaction on the map.
   * @param id - Unique identifier for this interaction
   * @param config - Selection configuration
   * @returns Object with cleanup method
   */
  enableSelect(id: string, config: SelectConfig = {}): { cleanup: () => void } {
    if (this.stateService.findInteraction(id)) {
      return { cleanup: () => this.disableInteraction(id) };
    }

    this.mapService.onReady((map: OLMap) => {
      this.selectService.createSelectInteraction(id, config, map);
    });

    return { cleanup: () => this.disableInteraction(id) };
  }

  /**
   * Enable a draw interaction on the map.
   * @param id - Unique identifier for this interaction
   * @param config - Draw configuration
   * @returns Object with cleanup method and isActive signal
   */
  enableDraw(id: string, config: DrawConfig): { cleanup: () => void; isActive: () => boolean } {
    if (this.stateService.findInteraction(id) || this.pendingActivations.has(id)) {
      return { cleanup: () => this.disableInteraction(id), isActive: () => false };
    }

    let isActive = false;
    const activation: PendingActivation = { cancelled: false };
    this.pendingActivations.set(id, activation);

    void this.loadDrawImpl()
      .then((createDraw) => {
        if (this.pendingActivations.get(id) === activation) {
          this.pendingActivations.delete(id);
        }
        if (activation.cancelled || this.stateService.findInteraction(id)) {
          return;
        }
        const layerService = this.injector.get(OlLayerService);
        this.mapService.onReady((map: OLMap) => {
          if (activation.cancelled || this.stateService.findInteraction(id)) {
            return;
          }
          isActive = createDraw(
            {
              layerService,
              stateService: this.stateService,
              zoneHelper: this.zoneHelper,
            },
            id,
            config,
            map,
          );
        });
      })
      .catch(() => {
        if (this.pendingActivations.get(id) === activation) {
          this.pendingActivations.delete(id);
        }
      });

    return {
      cleanup: () => this.disableInteraction(id),
      isActive: () => isActive,
    };
  }

  /**
   * Enable a modify interaction on the map.
   * @param id - Unique identifier for this interaction
   * @param config - Modify configuration
   * @returns Object with cleanup method
   */
  enableModify(id: string, config: ModifyConfig = {}): { cleanup: () => void } {
    if (this.stateService.findInteraction(id) || this.pendingActivations.has(id)) {
      return { cleanup: () => this.disableInteraction(id) };
    }

    const activation: PendingActivation = { cancelled: false };
    this.pendingActivations.set(id, activation);

    void this.loadModifyImpl()
      .then((createModify) => {
        if (this.pendingActivations.get(id) === activation) {
          this.pendingActivations.delete(id);
        }
        if (activation.cancelled || this.stateService.findInteraction(id)) {
          return;
        }
        const layerService = this.injector.get(OlLayerService);
        this.mapService.onReady((map: OLMap) => {
          if (activation.cancelled || this.stateService.findInteraction(id)) {
            return;
          }
          createModify(
            {
              layerService,
              stateService: this.stateService,
              zoneHelper: this.zoneHelper,
            },
            id,
            config,
            map,
          );
        });
      })
      .catch(() => {
        if (this.pendingActivations.get(id) === activation) {
          this.pendingActivations.delete(id);
        }
      });

    return { cleanup: () => this.disableInteraction(id) };
  }

  /**
   * Disable and remove an interaction by id.
   * @param id - The interaction identifier
   */
  disableInteraction(id: string): void {
    const pending = this.pendingActivations.get(id);
    if (pending) {
      pending.cancelled = true;
      this.pendingActivations.delete(id);
    }

    const interaction = this.stateService.findInteraction(id);
    if (!interaction) return;

    // Run cleanup outside Angular zone
    this.zoneHelper.runOutsideAngular(() => {
      interaction.cleanup();
    });

    // Remove from state
    this.stateService.removeInteraction(id);

    // Clear selection if this was a select interaction
    if (interaction.type === 'select') {
      this.stateService.clearSelection();
    }
  }

  /**
   * Disable all active interactions.
   */
  disableAll(): void {
    for (const pending of this.pendingActivations.values()) {
      pending.cancelled = true;
    }
    this.pendingActivations.clear();

    const ids = this.stateService.getInteractions().map((i) => i.id);
    for (const id of ids) {
      this.disableInteraction(id);
    }
  }

  /**
   * Clear the current selection.
   * Also clears the OL Select interaction's internal feature collection so the
   * visual selection is removed from the map.
   */
  clearSelection(): void {
    const interactions = this.stateService.getInteractions();
    for (const managed of interactions) {
      if (managed.type === 'select') {
        this.zoneHelper.runOutsideAngular(() => {
          const olSelect = managed.olInteraction as unknown as {
            getFeatures(): { clear(): void } | undefined;
          };
          olSelect.getFeatures?.()?.clear();
        });
      }
    }
    this.stateService.clearSelection();
  }

  /**
   * Check if an interaction is currently active.
   * @param id - The interaction identifier
   * @returns True if active, false otherwise
   */
  isActive(id: string): boolean {
    return this.stateService.isActive(id);
  }

  /**
   * Get current interaction state.
   * @returns Array of interaction state summaries
   */
  getInteractionState() {
    return this.stateService.getInteractionState();
  }
}
