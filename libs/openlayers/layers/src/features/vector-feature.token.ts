import { InjectionToken, type Signal } from '@angular/core';
import type { Feature } from '@angular-helpers/openlayers/core';

export interface OlVectorFeatureProvider {
  readonly feature: Signal<Feature | null>;
}

export const OL_VECTOR_FEATURE = new InjectionToken<OlVectorFeatureProvider>('OL_VECTOR_FEATURE');

let nextDeclarativeFeatureId = 0;

export function createDeclarativeFeatureId(prefix: string): string {
  nextDeclarativeFeatureId += 1;
  return `ol-${prefix}-${nextDeclarativeFeatureId}`;
}

/**
 * Safely reads a required signal input during early parent contentChildren evaluation
 * (e.g. when a child is mounted inside `@for` or `@if` before its template bindings run).
 * Calling the input still registers the signal dependency before Angular throws NG0950.
 */
export function tryReadRequiredInput<T>(inputSignal: () => T): T | undefined {
  try {
    return inputSignal();
  } catch {
    return undefined;
  }
}
