import type OLMap from 'ol/Map';
import Draw from 'ol/interaction/Draw';
import Snap from 'ol/interaction/Snap';
import VectorSource from 'ol/source/Vector';
import type VectorLayer from 'ol/layer/Vector';
import { Polygon } from 'ol/geom';
import type { Feature as OLFeature } from 'ol';
import { olFeatureToFeature, type OlZoneHelper } from '@angular-helpers/openlayers/core';
import type { OlLayerService } from '@angular-helpers/openlayers/layers';
import type { DrawConfig, DrawEndEvent } from '../models/interaction.types';
import type { ManagedInteraction } from './types';
import type { InteractionStateService } from './interaction-state.service';

export interface DrawInteractionDeps {
  layerService: OlLayerService;
  stateService: InteractionStateService;
  zoneHelper: OlZoneHelper;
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
      geometryFunction = (coords: any, geom: any) => {
        if (!geom) {
          geom = new Polygon([]);
        }
        const center = coords[0];
        const last = coords[1];
        const dx = last[0] - center[0];
        const dy = last[1] - center[1];
        const semiMajor = Math.sqrt(dx * dx + dy * dy);
        const semiMinor = semiMajor * 0.7;
        const rotation = Math.atan2(dy, dx);

        const ring = [];
        const segments = 64;
        for (let i = 0; i < segments; i++) {
          const theta = (i / segments) * Math.PI * 2;
          const ax = Math.cos(theta) * semiMajor;
          const ay = Math.sin(theta) * semiMinor;
          const rx = ax * Math.cos(rotation) - ay * Math.sin(rotation);
          const ry = ax * Math.sin(rotation) + ay * Math.cos(rotation);
          ring.push([center[0] + rx, center[1] + ry]);
        }
        ring.push(ring[0]);
        geom.setCoordinates([ring]);
        return geom;
      };
    } else if (config.type === 'Donut') {
      drawType = 'Circle';
      geometryFunction = (coords: any, geom: any) => {
        if (!geom) {
          geom = new Polygon([]);
        }
        const center = coords[0];
        const last = coords[1];
        const dx = last[0] - center[0];
        const dy = last[1] - center[1];
        const outerRadius = Math.sqrt(dx * dx + dy * dy);
        const innerRadius = outerRadius * 0.6;

        const outer = [];
        const inner = [];
        const segments = 64;
        for (let i = 0; i < segments; i++) {
          const theta = (i / segments) * Math.PI * 2;
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);
          outer.push([center[0] + cosT * outerRadius, center[1] + sinT * outerRadius]);
          inner.push([center[0] + cosT * innerRadius, center[1] + sinT * innerRadius]);
        }
        inner.reverse();
        outer.push(outer[0]);
        inner.push(inner[0]);
        geom.setCoordinates([outer, inner]);
        return geom;
      };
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
        const uniqueId = `drawn-${Date.now()}`;
        e.feature.setId(uniqueId);

        e.feature.set('name', 'Sketch');
        const defaultStyle = {
          fill: { color: 'rgba(59, 130, 246, 0.2)' },
          stroke: { color: '#3b82f6', width: 2 },
        };
        e.feature.set('__angular_helpers_style__', defaultStyle);

        const feature = olFeatureToFeature(e.feature);
        feature.id = uniqueId;
        feature.properties = {
          ...feature.properties,
          name: 'Sketch',
          strokeColor: '#3b82f6',
          strokeWidth: 2,
          fillColor: '#3b82f6',
          fillOpacity: 0.2,
        };
        feature.style = defaultStyle;

        const event: DrawEndEvent = { interactionId: id, feature, type: config.type };
        deps.stateService.emitDrawEnd(event);
      });
    });

    map.addInteraction(draw);
    map.addInteraction(snap);

    const managed: ManagedInteraction = {
      id,
      type: 'draw',
      olInteraction: draw,
      config,
      cleanup: () => {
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
