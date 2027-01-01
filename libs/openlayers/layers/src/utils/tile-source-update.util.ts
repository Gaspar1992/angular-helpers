import { ATTRIBUTION as OSM_ATTRIBUTION } from 'ol/source/OSM';
import type Source from 'ol/source/Source';
import { expandUrl } from 'ol/uri';

export function hasUrlChanged(currentUrls: string[] | null, nextUrl: string | undefined): boolean {
  if (nextUrl === undefined) return false;
  const expandedNext = expandUrl(nextUrl);
  if (!currentUrls || currentUrls.length !== expandedNext.length) return true;
  for (let i = 0; i < expandedNext.length; i++) {
    if (currentUrls[i] !== expandedNext[i]) return true;
  }
  return false;
}

export function normalizeAttributions(
  value: string | string[] | null | undefined,
  isOsm: boolean,
): string[] | null {
  if (value === undefined) {
    return isOsm ? [OSM_ATTRIBUTION] : null;
  }
  if (!value) {
    return null;
  }
  return Array.isArray(value) ? value : [value];
}

export function getCurrentAttributions(source: Source): string[] | null {
  const attrFn = source.getAttributions();
  if (!attrFn) return null;
  const resolved = attrFn({} as never);
  if (!resolved) return null;
  return Array.isArray(resolved) ? resolved : [resolved];
}

export function areAttributionsEqual(current: string[] | null, next: string[] | null): boolean {
  if (current === null && next === null) return true;
  if (current === null || next === null) return false;
  if (current.length !== next.length) return false;
  for (let i = 0; i < current.length; i++) {
    if (current[i] !== next[i]) return false;
  }
  return true;
}
