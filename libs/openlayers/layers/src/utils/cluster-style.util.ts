import { Style, Circle as CircleStyle, Fill, Stroke, Text } from 'ol/style';
import type OLFeature from 'ol/Feature';
import type Geometry from 'ol/geom/Geometry';
import type { ClusterConfig } from '../models/layer.types';

const MAX_CLUSTER_BADGE_CACHE_SIZE = 256;

const CLUSTER_BADGE_FILL = new Fill({ color: 'rgba(255, 100, 100, 0.8)' });
const CLUSTER_BADGE_STROKE = new Stroke({ color: '#fff', width: 2 });
const CLUSTER_TEXT_FILL = new Fill({ color: '#fff' });

interface CachedSingleFeatureStyle {
  baseStyle: Style;
  geometry: Geometry;
  clonedStyle: Style;
}

export function createClusterStyleFn(
  clusterCfg: ClusterConfig | undefined,
  styleFn: ((olFeature: any, resolution: number) => any) | undefined,
  defaultStyle: Style,
) {
  const clusterBadgeCache = new Map<string, Style>();
  const singleFeatureStyleCache = new WeakMap<OLFeature, CachedSingleFeatureStyle>();

  const getClonedSingleFeatureStyle = (
    originalFeature: OLFeature,
    baseStyle: Style,
    origGeom: Geometry,
  ): Style => {
    const cached = singleFeatureStyleCache.get(originalFeature);
    if (cached && cached.baseStyle === baseStyle && cached.geometry === origGeom) {
      return cached.clonedStyle;
    }

    const clonedStyle = baseStyle.clone();
    clonedStyle.setGeometry(origGeom);
    singleFeatureStyleCache.set(originalFeature, {
      baseStyle,
      geometry: origGeom,
      clonedStyle,
    });
    return clonedStyle;
  };

  return (olFeature: OLFeature, resolution: number): any => {
    const features = olFeature.get('features') as OLFeature[] | undefined;
    const size = features ? features.length : 0;

    // Render cluster badge
    if (size > 1) {
      const showCount = clusterCfg?.showCount ?? true;
      const cacheKey = `${size}:${showCount ? 1 : 0}`;
      const cachedBadge = clusterBadgeCache.get(cacheKey);
      if (cachedBadge) {
        return cachedBadge;
      }

      const badgeStyle = new Style({
        image: new CircleStyle({
          radius: 15 + Math.min(size * 2, 15),
          fill: CLUSTER_BADGE_FILL,
          stroke: CLUSTER_BADGE_STROKE,
        }),
        text: showCount
          ? new Text({
              text: String(size),
              fill: CLUSTER_TEXT_FILL,
            })
          : undefined,
      });

      if (clusterBadgeCache.size >= MAX_CLUSTER_BADGE_CACHE_SIZE) {
        const oldestKey = clusterBadgeCache.keys().next().value;
        if (oldestKey !== undefined) {
          clusterBadgeCache.delete(oldestKey);
        }
      }
      clusterBadgeCache.set(cacheKey, badgeStyle);
      return badgeStyle;
    }

    // Single feature in cluster: unwrap and call styleFn
    const originalFeature = features?.[0];
    if (originalFeature) {
      // 1. Feature level override
      if (clusterCfg?.featureStyle) {
        // OpenLayers styles are mutable. Clone before modifying geometry to prevent global breakage.
        const style = clusterCfg.featureStyle as any; // Cast since it might be abstract
        if (style instanceof Style) {
          const origGeom = originalFeature.getGeometry();
          if (origGeom) {
            return getClonedSingleFeatureStyle(originalFeature, style, origGeom);
          }
        }
        return style;
      }

      // 2. Original Layer style
      if (styleFn) {
        const style = styleFn(originalFeature, resolution);
        if (style instanceof Style) {
          const origGeom = originalFeature.getGeometry();
          if (origGeom) {
            return getClonedSingleFeatureStyle(originalFeature, style, origGeom);
          }
        }
        return style;
      }
    }

    // 3. Fallback to styleFn or default
    return styleFn ? styleFn(olFeature, resolution) : defaultStyle;
  };
}
