import type OLMap from 'ol/Map';
import Draw from 'ol/interaction/Draw';
import Snap from 'ol/interaction/Snap';
import VectorSource from 'ol/source/Vector';
import type VectorLayer from 'ol/layer/Vector';
import type { Polygon } from 'ol/geom';
import type { Feature as OLFeature } from 'ol';
import { olFeatureToFeature, type OlZoneHelper } from '@angular-helpers/openlayers/core';
import type { OlLayerService } from '@angular-helpers/openlayers/layers';
import type { DrawConfig } from '../models/interaction.types';
import type { ManagedInteraction } from './types';
import type { InteractionStateService } from './interaction-state.service';
import type { OlAccessibleInteractionBridge } from './accessible-interaction-bridge.service';
import {
  createDonutGeometry,
  createEllipseGeometry,
  finalizeDrawnFeature,
} from './draw-geometry.util';

export interface DrawInteractionDeps {
  layerService: OlLayerService;
  stateService: InteractionStateService;
  zoneHelper: OlZoneHelper;
  accessibleBridge?: OlAccessibleInteractionBridge;
}

export function createDrawInteractionImpl(
  deps: DrawInteractionDeps,
  id: string,
  config: DrawConfig,
  map: OLMap,
): boolean {
  let source: VectorSource | undefined;

  if (config.source) {
    const layer = deps.layerService.getLayer(config.source) as
      | VectorLayer<VectorSource>
      | undefined;
    source = layer?.getSource() ?? undefined;
  }

  if (!source) {
    source = new VectorSource();
  }

  deps.zoneHelper.runOutsideAngular(() => {
    let drawType = config.type as any;
    let geometryFunction: any;

    if (config.type === 'Ellipse') {
      drawType = 'Circle';
      geometryFunction = (coords: number[][], geom?: Polygon) =>
        createEllipseGeometry(coords[0], coords[1], geom);
    } else if (config.type === 'Donut') {
      drawType = 'Circle';
      geometryFunction = (coords: number[][], geom?: Polygon) =>
        createDonutGeometry(coords[0], coords[1], geom);
    }

    const draw = new Draw({
      source,
      type: drawType,
      geometryFunction,
      freehand: config.freehand ?? false,
      snapTolerance: config.snapTolerance ?? 12,
    });

    const snap = new Snap({ source });

    draw.on('drawstart', (e: { feature: OLFeature }) => {
      deps.zoneHelper.runInsideAngular(() => {
        const feature = olFeatureToFeature(e.feature);
        deps.stateService.emitDrawStart({ interactionId: id, feature });
      });
    });

    draw.on('drawend', (e: { feature: OLFeature }) => {
      deps.zoneHelper.runInsideAngular(() => {
        const event = finalizeDrawnFeature(e.feature, id, config.type);
        deps.stateService.emitDrawEnd(event);
      });
    });

    map.addInteraction(draw);
    map.addInteraction(snap);

    const detachBridge = deps.accessibleBridge?.attachDraw(id, map, source, config);

    const managed: ManagedInteraction = {
      id,
      type: 'draw',
      olInteraction: draw,
      config,
      cleanup: () => {
        detachBridge?.();
        map.removeInteraction(draw);
        map.removeInteraction(snap);
        draw.dispose();
        snap.dispose();
      },
    };

    deps.stateService.addInteraction(managed);
  });

  return true;
}
