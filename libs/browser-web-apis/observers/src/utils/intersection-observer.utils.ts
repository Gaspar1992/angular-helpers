import { map, type Observable } from 'rxjs';

import type { IntersectionObserverOptions } from '../services/intersection-observer.service';
import {
  createPooledObserverEntriesStream,
  type PooledObserverEntry,
} from './observer-pool.internal';
import { applyObserverTiming, splitObserverTimingOptions } from './observer-timing.internal';

const elementRootPools = new WeakMap<
  Element | Document,
  Map<string, PooledObserverEntry<IntersectionObserver, IntersectionObserverEntry>>
>();
const viewportRootPool = new Map<
  string,
  PooledObserverEntry<IntersectionObserver, IntersectionObserverEntry>
>();

function normalizeRootMargin(rootMargin?: string): string {
  const parts = (rootMargin ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => (part === '0' ? '0px' : part));

  if (parts.length === 0) {
    return '0px 0px 0px 0px';
  }
  if (parts.length === 1) {
    return `${parts[0]} ${parts[0]} ${parts[0]} ${parts[0]}`;
  }
  if (parts.length === 2) {
    return `${parts[0]} ${parts[1]} ${parts[0]} ${parts[1]}`;
  }
  if (parts.length === 3) {
    return `${parts[0]} ${parts[1]} ${parts[2]} ${parts[1]}`;
  }
  return parts.join(' ');
}

function normalizeThreshold(threshold?: number | number[]): number[] {
  if (threshold === undefined) {
    return [0];
  }
  const values = Array.isArray(threshold) ? threshold : [threshold];
  if (values.length === 0) {
    return [0];
  }
  return Array.from(new Set(values)).sort((a, b) => a - b);
}

function getPoolForRoot(
  root: Element | Document | null,
  createIfMissing: boolean,
): Map<string, PooledObserverEntry<IntersectionObserver, IntersectionObserverEntry>> | undefined {
  if (root === null) {
    return viewportRootPool;
  }
  let pool = elementRootPools.get(root);
  if (!pool && createIfMissing) {
    pool = new Map();
    elementRootPools.set(root, pool);
  }
  return pool;
}

function createPooledIntersectionEntriesStream(
  element: Element,
  nativeOptions: IntersectionObserverInit,
): Observable<IntersectionObserverEntry[]> {
  const root = nativeOptions.root ?? null;
  const optionKey = `${normalizeRootMargin(nativeOptions.rootMargin)}|${normalizeThreshold(nativeOptions.threshold).join(',')}`;

  return createPooledObserverEntriesStream({
    element,
    getPoolEntry: () => getPoolForRoot(root, false)?.get(optionKey),
    setPoolEntry: (entry) => {
      getPoolForRoot(root, true)!.set(optionKey, entry);
    },
    deletePoolEntry: (entry) => {
      const currentPool = getPoolForRoot(root, false);
      if (currentPool?.get(optionKey) === entry) {
        currentPool.delete(optionKey);
        if (root !== null && currentPool.size === 0) {
          elementRootPools.delete(root);
        }
      }
    },
    createObserver: (onEntries) => new IntersectionObserver(onEntries, nativeOptions),
    observe: (observer, target) => observer.observe(target),
  });
}

export function isIntersectionObserverSupported(): boolean {
  return typeof window !== 'undefined' && 'IntersectionObserver' in window;
}

export function intersectionObserverStream(
  element: Element,
  options: IntersectionObserverOptions = {},
): Observable<boolean> {
  const { nativeOptions, timing } = splitObserverTimingOptions(options);
  return applyObserverTiming(
    createPooledIntersectionEntriesStream(element, nativeOptions),
    timing,
  ).pipe(map((entries) => entries[entries.length - 1].isIntersecting));
}

export function intersectionObserverEntriesStream(
  element: Element,
  options: IntersectionObserverOptions = {},
): Observable<IntersectionObserverEntry[]> {
  const { nativeOptions, timing } = splitObserverTimingOptions(options);
  return applyObserverTiming(createPooledIntersectionEntriesStream(element, nativeOptions), timing);
}
