// Select interaction creation service

import { inject, Injectable } from '@angular/core';
import type OLMap from 'ol/Map';
import Select from 'ol/interaction/Select';
import { click, pointerMove } from 'ol/events/condition';
import type BaseLayer from 'ol/layer/Base';
import type { Feature as OLFeature } from 'ol';
import { Style, Circle as CircleStyle, Fill, Icon, Stroke } from 'ol/style';
import { OlZoneHelper, type Style as AbstractStyle } from '@angular-helpers/openlayers/core';
import type { SelectConfig } from '../models/interaction.types';
import type { ManagedInteraction } from './types';
import { InteractionStateService } from './interaction-state.service';
import { olFeatureToFeature } from '@angular-helpers/openlayers/core';
import { OlAccessibleInteractionBridge } from './accessible-interaction-bridge.service';

const MAX_CUSTOM_STYLE_CACHE_SIZE = 256;

const DEFAULT_SELECT_FEATURE_STYLE = new Style({
  fill: new Fill({ color: 'rgba(25, 118, 210, 0.3)' }),
  stroke: new Stroke({ color: '#1976d2', width: 2 }),
  image: new CircleStyle({
    radius: 8,
    fill: new Fill({ color: '#1976d2' }),
    stroke: new Stroke({ color: '#d32f2f', width: 2 }),
  }),
});

const POINT_SELECT_HIGHLIGHT_STYLE = new Style({
  image: new CircleStyle({
    radius: 12,
    stroke: new Stroke({
      color: 'rgba(59, 130, 246, 0.8)',
      width: 2,
      lineDash: [4, 4],
    }),
  }),
});

const SHAPE_SELECT_HIGHLIGHT_STYLE = new Style({
  stroke: new Stroke({
    color: 'rgba(59, 130, 246, 0.9)',
    width: 3,
    lineDash: [6, 4],
  }),
  fill: new Fill({
    color: 'rgba(59, 130, 246, 0.05)',
  }),
});

function getAbstractStyleCacheKey(abstractStyle: AbstractStyle): string | null {
  const { icon, fill, stroke } = abstractStyle;
  const hasIcon = Boolean(icon?.src);
  if (!hasIcon && !fill && !stroke) {
    return null;
  }

  const iconKey = hasIcon
    ? `1:${icon?.src}:${icon?.size ? `${icon.size[0]},${icon.size[1]}` : ''}:${icon?.anchor ? `${icon.anchor[0]},${icon.anchor[1]}` : ''}`
    : '0';
  const fillKey = fill ? `1:${fill.color ?? ''}` : '0';
  const strokeKey = stroke ? `1:${stroke.color ?? ''}:${stroke.width ?? ''}` : '0';
  return `${iconKey}\0${fillKey}\0${strokeKey}`;
}

/**
 * Service responsible for creating and managing Select interactions.
 */
@Injectable()
export class SelectInteractionService {
  private stateService = inject(InteractionStateService);
  private zoneHelper = inject(OlZoneHelper);
  private accessibleBridge = inject(OlAccessibleInteractionBridge, { optional: true });

  /**
   * Creates and configures a Select interaction.
   * @param id - Unique identifier for the interaction
   * @param config - Select interaction configuration
   * @param map - OpenLayers map instance
   * @returns Promise that resolves when the interaction is created
   */
  createSelectInteraction(
    id: string,
    config: SelectConfig,
    map: OLMap,
    bridgeOverride?: OlAccessibleInteractionBridge,
  ): void {
    this.zoneHelper.runOutsideAngular(() => {
      const customStyleRefCache = new WeakMap<AbstractStyle, Style>();
      const customStyleCache = new Map<string, Style>();

      const resolveFeatureStyle = (abstractStyle: AbstractStyle | undefined): Style => {
        if (!abstractStyle) {
          return DEFAULT_SELECT_FEATURE_STYLE;
        }

        const refCached = customStyleRefCache.get(abstractStyle);
        if (refCached) {
          return refCached;
        }

        const cacheKey = getAbstractStyleCacheKey(abstractStyle);
        if (cacheKey === null) {
          customStyleRefCache.set(abstractStyle, DEFAULT_SELECT_FEATURE_STYLE);
          return DEFAULT_SELECT_FEATURE_STYLE;
        }

        let featureStyle = customStyleCache.get(cacheKey);
        if (!featureStyle) {
          featureStyle = new Style();
          const { icon, fill, stroke } = abstractStyle;
          if (icon?.src) {
            featureStyle.setImage(
              new Icon({
                src: icon.src,
                ...(icon.size ? { size: icon.size } : {}),
                ...(icon.anchor ? { anchor: icon.anchor } : {}),
              }),
            );
          }
          if (fill) {
            featureStyle.setFill(new Fill({ color: fill.color }));
          }
          if (stroke) {
            featureStyle.setStroke(new Stroke({ color: stroke.color, width: stroke.width }));
          }

          if (customStyleCache.size >= MAX_CUSTOM_STYLE_CACHE_SIZE) {
            const oldestKey = customStyleCache.keys().next().value;
            if (oldestKey !== undefined) {
              customStyleCache.delete(oldestKey);
            }
          }
          customStyleCache.set(cacheKey, featureStyle);
        }

        customStyleRefCache.set(abstractStyle, featureStyle);
        return featureStyle;
      };

      const select = new Select({
        layers: config.layers
          ? (layer: BaseLayer) => {
              const layerId = layer.get('id');
              return config.layers?.includes(layerId) ?? false;
            }
          : undefined,
        multi: config.multi ?? false,
        hitTolerance: config.hitTolerance ?? 0,
        condition: config.condition === 'pointerMove' ? pointerMove : click,
        style: (olFeature: any, _resolution: number) => {
          // 1. Resolve feature's own custom style (same as layer style Fn) or static fallback
          const abstractStyle = olFeature.get('__angular_helpers_style__') as
            | AbstractStyle
            | undefined;
          const featureStyle = resolveFeatureStyle(abstractStyle);

          // 2. Add high-fidelity premium selection highlight overlay
          const geometry = olFeature.getGeometry();
          if (geometry) {
            const overlayStyle =
              geometry.getType() === 'Point'
                ? POINT_SELECT_HIGHLIGHT_STYLE
                : SHAPE_SELECT_HIGHLIGHT_STYLE;
            return [featureStyle, overlayStyle];
          }

          return [featureStyle];
        },
      });

      let lastHoveredId: string | null = null;

      // Listen to selection changes — use getFeatures().getArray() for the full
      // accumulated collection, not e.selected which only contains newly added ones
      select.on('select', (e: { selected: OLFeature[]; deselected: OLFeature[] }) => {
        const allFeatures = select
          .getFeatures()
          .getArray()
          .map((f) => olFeatureToFeature(f));

        if (config.condition === 'pointerMove') {
          const hoveredFeature = allFeatures.length > 0 ? allFeatures[0] : null;
          const hoveredId = hoveredFeature ? (hoveredFeature.id as string) : null;
          if (hoveredId !== lastHoveredId) {
            lastHoveredId = hoveredId;
            this.stateService.setHoveredFeature(hoveredFeature);
            this.zoneHelper.runInsideAngular(() => {
              this.stateService.emitHover({
                interactionId: id,
                hoveredId,
                feature: hoveredFeature,
              });
            });
          }
        } else {
          this.zoneHelper.runInsideAngular(() => {
            this.stateService.setSelectedFeatures(allFeatures);
            this.stateService.emitSelect({
              interactionId: id,
              selected: e.selected.map((f) => olFeatureToFeature(f)),
              deselected: e.deselected.map((f) => olFeatureToFeature(f)),
            });
          });
        }
      });

      map.addInteraction(select);

      const bridge = bridgeOverride ?? this.accessibleBridge;
      const detachBridge = bridge?.attachSelect(id, map, select, config);

      const managed: ManagedInteraction = {
        id,
        type: 'select',
        olInteraction: select,
        config,
        cleanup: () => {
          detachBridge?.();
          map.removeInteraction(select);
          select.dispose();
        },
      };

      this.stateService.addInteraction(managed);
    });
  }
}
