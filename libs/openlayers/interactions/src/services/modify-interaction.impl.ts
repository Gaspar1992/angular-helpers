import type OLMap from 'ol/Map';
import Modify from 'ol/interaction/Modify';
import Snap from 'ol/interaction/Snap';
import type VectorSource from 'ol/source/Vector';
import type VectorLayer from 'ol/layer/Vector';
import type { Feature as OLFeature } from 'ol';
import { olFeatureToFeature, type OlZoneHelper } from '@angular-helpers/openlayers/core';
import type { OlLayerService } from '@angular-helpers/openlayers/layers';
import type { ModifyConfig, ModifyEvent } from '../models/interaction.types';
import type { ManagedInteraction } from './types';
import type { InteractionStateService } from './interaction-state.service';
import type { OlAccessibleInteractionBridge } from './accessible-interaction-bridge.service';

export interface ModifyInteractionDeps {
  layerService: OlLayerService;
  stateService: InteractionStateService;
  zoneHelper: OlZoneHelper;
  accessibleBridge?: OlAccessibleInteractionBridge;
}

export function createModifyInteractionImpl(
  deps: ModifyInteractionDeps,
  id: string,
  config: ModifyConfig,
  map: OLMap,
): void {
  deps.zoneHelper.runOutsideAngular(() => {
    let source: VectorSource | undefined;

    if (config.source) {
      const layer = deps.layerService.getLayer(config.source) as
        | VectorLayer<VectorSource>
        | undefined;
      source = layer?.getSource() ?? undefined;
    }

    if (!source) {
      return;
    }

    const modify = new Modify({
      source,
      pixelTolerance: config.snapTolerance ?? 10,
    });

    const snap = new Snap({ source });

    modify.on('modifystart', (e: { features: { getArray: () => OLFeature[] } }) => {
      deps.zoneHelper.runInsideAngular(() => {
        const features = e.features.getArray().map((f) => olFeatureToFeature(f));
        const event: ModifyEvent = { interactionId: id, features, type: 'modifystart' };
        deps.stateService.emitModify(event);
      });
    });

    modify.on('modifyend', (e: { features: { getArray: () => OLFeature[] } }) => {
      deps.zoneHelper.runInsideAngular(() => {
        const features = e.features.getArray().map((f) => olFeatureToFeature(f));
        const event: ModifyEvent = { interactionId: id, features, type: 'modifyend' };
        deps.stateService.emitModify(event);
      });
    });

    map.addInteraction(modify);
    map.addInteraction(snap);

    const detachBridge = deps.accessibleBridge?.attachModify(id, map, source, config);

    const managed: ManagedInteraction = {
      id,
      type: 'modify',
      olInteraction: modify,
      config,
      cleanup: () => {
        detachBridge?.();
        map.removeInteraction(modify);
        map.removeInteraction(snap);
        modify.dispose();
        snap.dispose();
      },
    };

    deps.stateService.addInteraction(managed);
  });
}
