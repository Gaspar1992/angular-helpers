// OlInteractionService - Main orchestrator for OpenLayers interactions

import { DestroyRef, inject, Injectable, Injector, runInInjectionContext } from '@angular/core';
import type OLMap from 'ol/Map';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlLayerService } from '@angular-helpers/openlayers/layers';
import type { SelectConfig, DrawConfig, ModifyConfig } from '../models/interaction.types';
import { InteractionStateService } from './interaction-state.service';
import { SelectInteractionService } from './select-interaction.service';
import { OlAccessibleInteractionBridge } from './accessible-interaction-bridge.service';

interface PendingActivation {
  cancelled: boolean;
  unsubscribeReady?: () => void;
}

interface LazyInteractionDeps {
  layerService: OlLayerService;
  stateService: InteractionStateService;
  zoneHelper: OlZoneHelper;
  accessibleBridge?: OlAccessibleInteractionBridge;
}

function createLazyLoader<T>(load: () => Promise<T>): () => Promise<T> {
  let promise: Promise<T> | null = null;
  return () => {
    if (!promise) {
      promise = load().catch((err: unknown) => {
        promise = null;
        throw err;
      });
    }
    return promise;
  };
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
  private injectedBridge = inject(OlAccessibleInteractionBridge, { optional: true });
  private accessibleBridge: OlAccessibleInteractionBridge =
    this.injectedBridge ??
    runInInjectionContext(this.injector, () => new OlAccessibleInteractionBridge());

  // Specialized interaction services — Draw and Modify are loaded lazily on demand
  private selectService = inject(SelectInteractionService);
  private loadDrawImpl = createLazyLoader(() =>
    import('./draw-interaction.impl').then((m) => m.createDrawInteractionImpl),
  );
  private loadModifyImpl = createLazyLoader(() =>
    import('./modify-interaction.impl').then((m) => m.createModifyInteractionImpl),
  );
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
        pending.unsubscribeReady?.();
        pending.unsubscribeReady = undefined;
      }
      this.pendingActivations.clear();
    });
  }

  private activateLazyInteraction<TImpl>(
    id: string,
    loadImpl: () => Promise<TImpl>,
    attach: (impl: TImpl, deps: LazyInteractionDeps, map: OLMap) => void,
  ): { cleanup: () => void } {
    const cleanup = () => this.disableInteraction(id);
    if (this.stateService.findInteraction(id) || this.pendingActivations.has(id)) {
      return { cleanup };
    }

    const activation: PendingActivation = { cancelled: false };
    this.pendingActivations.set(id, activation);

    const clearPending = () => {
      if (this.pendingActivations.get(id) === activation) {
        this.pendingActivations.delete(id);
      }
    };

    void loadImpl()
      .then((impl) => {
        if (activation.cancelled || this.stateService.findInteraction(id)) {
          clearPending();
          return;
        }
        const layerService = this.injector.get(OlLayerService);
        const unsub = this.mapService.onReady((map: OLMap) => {
          clearPending();
          if (activation.cancelled || this.stateService.findInteraction(id)) {
            return;
          }
          attach(
            impl,
            {
              layerService,
              stateService: this.stateService,
              zoneHelper: this.zoneHelper,
              accessibleBridge: this.accessibleBridge ?? undefined,
            },
            map,
          );
        }, this.destroyRef ?? undefined);
        if (typeof unsub === 'function') {
          if (activation.cancelled || this.pendingActivations.get(id) !== activation) {
            unsub();
          } else {
            activation.unsubscribeReady = unsub;
          }
        }
      })
      .catch(() => {
        clearPending();
      });

    return { cleanup };
  }

  /**
   * Enable a select interaction on the map.
   * @param id - Unique identifier for this interaction
   * @param config - Selection configuration
   * @returns Object with cleanup method
   */
  enableSelect(id: string, config: SelectConfig = {}): { cleanup: () => void } {
    const cleanup = () => this.disableInteraction(id);
    if (
      this.destroyRef?.destroyed ||
      this.stateService.findInteraction(id) ||
      this.pendingActivations.has(id)
    ) {
      return { cleanup };
    }

    const activation: PendingActivation = { cancelled: false };
    this.pendingActivations.set(id, activation);

    const clearPending = () => {
      if (this.pendingActivations.get(id) === activation) {
        this.pendingActivations.delete(id);
      }
    };

    const unsub = this.mapService.onReady((map: OLMap) => {
      clearPending();
      if (activation.cancelled || this.stateService.findInteraction(id)) {
        return;
      }
      if (this.injectedBridge) {
        this.selectService.createSelectInteraction(id, config, map);
      } else {
        this.selectService.createSelectInteraction(id, config, map, this.accessibleBridge);
      }
    }, this.destroyRef ?? undefined);

    if (typeof unsub === 'function') {
      if (activation.cancelled || this.pendingActivations.get(id) !== activation) {
        unsub();
      } else {
        activation.unsubscribeReady = unsub;
      }
    }

    return { cleanup };
  }

  /**
   * Enable a draw interaction on the map.
   * @param id - Unique identifier for this interaction
   * @param config - Draw configuration
   * @returns Object with cleanup method and isActive signal
   */
  enableDraw(id: string, config: DrawConfig): { cleanup: () => void; isActive: () => boolean } {
    let isActive = false;
    const { cleanup } = this.activateLazyInteraction(
      id,
      this.loadDrawImpl,
      (createDraw, deps, map) => {
        isActive = createDraw(deps, id, config, map);
      },
    );

    return {
      cleanup,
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
    return this.activateLazyInteraction(id, this.loadModifyImpl, (createModify, deps, map) => {
      createModify(deps, id, config, map);
    });
  }

  /**
   * Disable and remove an interaction by id.
   * @param id - The interaction identifier
   */
  disableInteraction(id: string): void {
    const pending = this.pendingActivations.get(id);
    if (pending) {
      pending.cancelled = true;
      pending.unsubscribeReady?.();
      pending.unsubscribeReady = undefined;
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
      pending.unsubscribeReady?.();
      pending.unsubscribeReady = undefined;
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
