import type { Feature as OLFeature } from 'ol';
import type VectorSource from 'ol/source/Vector';
import { featureToOlFeature } from './feature-utils';
import type { Feature } from '../models/types';

export interface SyncFeaturesOptions {
  sourceProjection: string;
  targetProjection: string;
  styleProp?: string;
  /**
   * When the ratio of removed + replaced features to previously synced features
   * exceeds this threshold, falls back to `vectorSource.clear(true)` + bulk
   * `addFeatures()` instead of individual `removeFeature()` calls.
   * Defaults to `0.5`.
   */
  fullReplaceThreshold?: number;
}

interface SyncedFeatureEntry {
  feature: Feature;
  olFeature: OLFeature;
}

interface FeatureSyncCache {
  byId: Map<string | number, SyncedFeatureEntry>;
  sourceProjection: string;
  targetProjection: string;
}

const DEFAULT_FULL_REPLACE_THRESHOLD = 0.5;
const sourceCaches = new WeakMap<object, FeatureSyncCache>();

function isValidFeatureId(id: unknown): id is string | number {
  if (typeof id === 'string') return id.length > 0;
  if (typeof id === 'number') return !Number.isNaN(id);
  return false;
}

function isValueEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }

  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!isValueEqual(a[i], b[i])) return false;
    }
    return true;
  }

  if (Array.isArray(b)) return false;

  const aObj = a as Record<string, unknown>;
  const bObj = b as Record<string, unknown>;
  const aKeys = Object.keys(aObj);
  const bKeys = Object.keys(bObj);
  if (aKeys.length !== bKeys.length) return false;

  for (let i = 0; i < aKeys.length; i++) {
    const key = aKeys[i];
    if (!Object.prototype.hasOwnProperty.call(bObj, key)) return false;
    if (!isValueEqual(aObj[key], bObj[key])) return false;
  }

  return true;
}

function isFeatureUnchanged(prev: Feature, next: Feature): boolean {
  if (prev === next) return true;
  if (prev.id !== next.id) return false;
  if (!isValueEqual(prev.geometry, next.geometry)) return false;
  if (!isValueEqual(prev.properties, next.properties)) return false;
  if (!isValueEqual(prev.style, next.style)) return false;
  return true;
}

function projectFeature(feature: Feature, options: SyncFeaturesOptions): OLFeature {
  const olFeature = featureToOlFeature(feature, {
    sourceProjection: options.sourceProjection,
    targetProjection: options.targetProjection,
  });
  if (options.styleProp && feature.style) {
    olFeature.set(options.styleProp, feature.style);
  }
  return olFeature;
}

function replaceAllFeatures(
  vectorSource: VectorSource,
  features: Feature[],
  options: SyncFeaturesOptions,
  recordCache: boolean,
  needsClear: boolean,
): void {
  if (needsClear) {
    vectorSource.clear(true);
  }

  if (features.length === 0) {
    if (recordCache) {
      sourceCaches.set(vectorSource, {
        byId: new Map(),
        sourceProjection: options.sourceProjection,
        targetProjection: options.targetProjection,
      });
    } else {
      sourceCaches.delete(vectorSource);
    }
    return;
  }

  const nextById = recordCache ? new Map<string | number, SyncedFeatureEntry>() : null;
  const olFeatures: OLFeature[] = [];

  for (let i = 0; i < features.length; i++) {
    const feature = features[i];
    const olFeature = projectFeature(feature, options);
    olFeatures.push(olFeature);
    if (nextById) {
      nextById.set(feature.id, { feature, olFeature });
    }
  }

  vectorSource.addFeatures(olFeatures);

  if (nextById) {
    sourceCaches.set(vectorSource, {
      byId: nextById,
      sourceProjection: options.sourceProjection,
      targetProjection: options.targetProjection,
    });
  } else {
    sourceCaches.delete(vectorSource);
  }
}

/**
 * Clears the cached feature diff state for a `VectorSource` (or a `ClusterSource`
 * wrapping a `VectorSource`). Must be called whenever a source is cleared or disposed.
 */
export function clearFeatureSyncCache(source: unknown): void {
  if (!source || typeof source !== 'object') return;
  sourceCaches.delete(source);

  const maybeWrapper = source as { getSource?: () => unknown };
  if (typeof maybeWrapper.getSource === 'function') {
    const underlying = maybeWrapper.getSource();
    if (underlying && typeof underlying === 'object') {
      sourceCaches.delete(underlying);
    }
  }
}

/**
 * Synchronizes an OpenLayers `VectorSource` with an incoming `Feature[]` array
 * using keyed incremental diffing by `feature.id`, with an automatic fast-clear
 * (`vectorSource.clear(true)`) + bulk `addFeatures()` fallback for unkeyed arrays
 * or bulk replacements.
 */
export function syncVectorSourceFeatures(
  vectorSource: VectorSource,
  features: Feature[],
  options: SyncFeaturesOptions,
): void {
  const threshold = options.fullReplaceThreshold ?? DEFAULT_FULL_REPLACE_THRESHOLD;
  const cache = sourceCaches.get(vectorSource);

  // Detect external clears on the underlying VectorSource
  if (cache && cache.byId.size > 0 && vectorSource.isEmpty()) {
    cache.byId.clear();
  }

  // Empty target list: fast-clear only if source currently has features
  if (features.length === 0) {
    const hasExisting = (cache !== undefined && cache.byId.size > 0) || !vectorSource.isEmpty();
    replaceAllFeatures(vectorSource, features, options, true, hasExisting);
    return;
  }

  // Validate unique non-empty IDs in the incoming feature array
  const incomingById = new Map<string | number, Feature>();
  let hasValidUniqueIds = true;
  for (let i = 0; i < features.length; i++) {
    const feature = features[i];
    const id = feature?.id;
    if (!isValidFeatureId(id) || incomingById.has(id)) {
      hasValidUniqueIds = false;
      break;
    }
    incomingById.set(id, feature);
  }

  if (!hasValidUniqueIds) {
    const hasExisting = (cache !== undefined && cache.byId.size > 0) || !vectorSource.isEmpty();
    replaceAllFeatures(vectorSource, features, options, false, hasExisting);
    return;
  }

  // Initial sync or projection changed: bulk populate (fast-clearing if non-empty)
  if (
    !cache ||
    cache.sourceProjection !== options.sourceProjection ||
    cache.targetProjection !== options.targetProjection
  ) {
    const needsClear = !vectorSource.isEmpty();
    replaceAllFeatures(vectorSource, features, options, true, needsClear);
    return;
  }

  const prevById = cache.byId;
  const prevCount = prevById.size;

  // Empty cache with empty source: simple bulk add without clear
  if (prevCount === 0) {
    const needsClear = !vectorSource.isEmpty();
    replaceAllFeatures(vectorSource, features, options, true, needsClear);
    return;
  }

  // Compute diff before mutating vectorSource
  const toRemove: Array<{ id: string | number; olFeature: OLFeature }> = [];
  for (const [id, entry] of prevById) {
    if (!incomingById.has(id)) {
      toRemove.push({ id, olFeature: entry.olFeature });
    }
  }

  const toAdd: Feature[] = [];
  const toReplace: Array<{ id: string | number; oldOlFeature: OLFeature; nextFeature: Feature }> =
    [];

  for (let i = 0; i < features.length; i++) {
    const nextFeature = features[i];
    const prevEntry = prevById.get(nextFeature.id);
    if (!prevEntry) {
      toAdd.push(nextFeature);
    } else if (!isFeatureUnchanged(prevEntry.feature, nextFeature)) {
      toReplace.push({
        id: nextFeature.id,
        oldOlFeature: prevEntry.olFeature,
        nextFeature,
      });
    }
  }

  // Fast-clear fallback when churn ratio exceeds threshold
  const churnCount = toRemove.length + toReplace.length;
  if (churnCount / prevCount > threshold) {
    replaceAllFeatures(vectorSource, features, options, true, true);
    return;
  }

  // Incremental diff: remove absent and modified features, then bulk-add new/replaced ones
  for (let i = 0; i < toRemove.length; i++) {
    const item = toRemove[i];
    vectorSource.removeFeature(item.olFeature);
    prevById.delete(item.id);
  }

  const olFeaturesToAdd: OLFeature[] = [];

  for (let i = 0; i < toReplace.length; i++) {
    const item = toReplace[i];
    vectorSource.removeFeature(item.oldOlFeature);
    const olFeature = projectFeature(item.nextFeature, options);
    olFeaturesToAdd.push(olFeature);
    prevById.set(item.id, { feature: item.nextFeature, olFeature });
  }

  for (let i = 0; i < toAdd.length; i++) {
    const feature = toAdd[i];
    const olFeature = projectFeature(feature, options);
    olFeaturesToAdd.push(olFeature);
    prevById.set(feature.id, { feature, olFeature });
  }

  if (olFeaturesToAdd.length > 0) {
    vectorSource.addFeatures(olFeaturesToAdd);
  }
}
