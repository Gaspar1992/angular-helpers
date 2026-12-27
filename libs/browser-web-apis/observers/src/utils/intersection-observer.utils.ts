import { map, Observable } from 'rxjs';

import { type IntersectionObserverOptions } from '../services/intersection-observer.service';
import { applyObserverTiming, splitObserverTimingOptions } from './observer-timing.internal';

type IntersectionEntriesSubscriber = (entries: IntersectionObserverEntry[]) => void;

interface PooledIntersectionObserver {
  readonly observer: IntersectionObserver;
  readonly targets: Map<Element, Set<IntersectionEntriesSubscriber>>;
  totalSubscribers: number;
}

const elementRootPools = new WeakMap<Element | Document, Map<string, PooledIntersectionObserver>>();
const viewportRootPool = new Map<string, PooledIntersectionObserver>();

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
): Map<string, PooledIntersectionObserver> | undefined {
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

function dispatchIntersectionEntries(
  poolEntry: PooledIntersectionObserver,
  entries: IntersectionObserverEntry[],
): void {
  if (entries.length === 0) {
    return;
  }

  const groupedByTarget = new Map<Element, IntersectionObserverEntry[]>();
  const untargeted: IntersectionObserverEntry[] = [];

  for (const entry of entries) {
    const target = entry.target;
    if (target) {
      let bucket = groupedByTarget.get(target);
      if (!bucket) {
        bucket = [];
        groupedByTarget.set(target, bucket);
      }
      bucket.push(entry);
    } else {
      untargeted.push(entry);
    }
  }

  for (const [target, targetEntries] of groupedByTarget) {
    const subscribers = poolEntry.targets.get(target);
    if (!subscribers) {
      continue;
    }
    for (const subscriber of Array.from(subscribers)) {
      subscriber(targetEntries);
    }
  }

  // Fallback for minimal unit-test mocks that omit `entry.target` on a single observed element.
  if (untargeted.length > 0 && poolEntry.targets.size === 1) {
    const onlySubscribers = poolEntry.targets.values().next().value;
    if (onlySubscribers) {
      for (const subscriber of Array.from(onlySubscribers)) {
        subscriber(untargeted);
      }
    }
  }
}

function createPooledIntersectionEntriesStream(
  element: Element,
  nativeOptions: IntersectionObserverInit,
): Observable<IntersectionObserverEntry[]> {
  const root = nativeOptions.root ?? null;
  const optionKey = `${normalizeRootMargin(nativeOptions.rootMargin)}|${normalizeThreshold(nativeOptions.threshold).join(',')}`;

  return new Observable<IntersectionObserverEntry[]>((observer) => {
    const rootPool = getPoolForRoot(root, true)!;
    let poolEntry = rootPool.get(optionKey);
    const isNewPoolEntry = !poolEntry;

    if (!poolEntry) {
      const createdEntry: PooledIntersectionObserver = {
        observer: null as unknown as IntersectionObserver,
        targets: new Map(),
        totalSubscribers: 0,
      };
      (createdEntry as { observer: IntersectionObserver }).observer = new IntersectionObserver(
        (entries) => {
          dispatchIntersectionEntries(createdEntry, entries);
        },
        nativeOptions,
      );
      poolEntry = createdEntry;
      rootPool.set(optionKey, poolEntry);
    }

    const activePoolEntry = poolEntry;
    let targetSubscribers = activePoolEntry.targets.get(element);
    const isNewTarget = !targetSubscribers;

    if (!targetSubscribers) {
      targetSubscribers = new Set();
      activePoolEntry.targets.set(element, targetSubscribers);
    }

    const onEntries: IntersectionEntriesSubscriber = (entries) => observer.next(entries);
    targetSubscribers.add(onEntries);
    activePoolEntry.totalSubscribers++;

    if (isNewTarget) {
      try {
        activePoolEntry.observer.observe(element);
      } catch (err) {
        targetSubscribers.delete(onEntries);
        activePoolEntry.totalSubscribers--;
        if (targetSubscribers.size === 0) {
          activePoolEntry.targets.delete(element);
        }
        if (isNewPoolEntry && activePoolEntry.totalSubscribers <= 0) {
          activePoolEntry.observer.disconnect();
          if (rootPool.get(optionKey) === activePoolEntry) {
            rootPool.delete(optionKey);
            if (root !== null && rootPool.size === 0) {
              elementRootPools.delete(root);
            }
          }
        }
        throw err;
      }
    }

    let tornDown = false;
    return () => {
      if (tornDown) {
        return;
      }
      tornDown = true;

      const subscribersForTarget = activePoolEntry.targets.get(element);
      if (subscribersForTarget) {
        subscribersForTarget.delete(onEntries);
        if (subscribersForTarget.size === 0) {
          activePoolEntry.targets.delete(element);
          activePoolEntry.observer.unobserve(element);
        }
      }

      activePoolEntry.totalSubscribers--;
      if (activePoolEntry.totalSubscribers <= 0) {
        activePoolEntry.observer.disconnect();
        const currentPool = getPoolForRoot(root, false);
        if (currentPool?.get(optionKey) === activePoolEntry) {
          currentPool.delete(optionKey);
          if (root !== null && currentPool.size === 0) {
            elementRootPools.delete(root);
          }
        }
      }
    };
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
