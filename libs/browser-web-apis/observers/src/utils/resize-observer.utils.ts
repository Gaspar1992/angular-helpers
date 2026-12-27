import { map, Observable } from 'rxjs';

import { type ElementSize, type ResizeObserverOptions } from '../services/resize-observer.service';
import { applyObserverTiming, splitObserverTimingOptions } from './observer-timing.internal';

type ResizeEntriesSubscriber = (entries: ResizeObserverEntry[]) => void;

interface PooledResizeObserver {
  readonly observer: ResizeObserver;
  readonly targets: Map<Element, Set<ResizeEntriesSubscriber>>;
  totalSubscribers: number;
}

const resizeObserverPool = new Map<ResizeObserverBoxOptions, PooledResizeObserver>();

function dispatchResizeEntries(
  poolEntry: PooledResizeObserver,
  entries: ResizeObserverEntry[],
): void {
  if (entries.length === 0) {
    return;
  }

  const groupedByTarget = new Map<Element, ResizeObserverEntry[]>();
  const untargeted: ResizeObserverEntry[] = [];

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

function createPooledResizeEntriesStream(
  element: Element,
  nativeOptions: globalThis.ResizeObserverOptions,
): Observable<ResizeObserverEntry[]> {
  const boxKey: ResizeObserverBoxOptions = nativeOptions.box ?? 'content-box';

  return new Observable<ResizeObserverEntry[]>((observer) => {
    let poolEntry = resizeObserverPool.get(boxKey);
    const isNewPoolEntry = !poolEntry;

    if (!poolEntry) {
      const createdEntry: PooledResizeObserver = {
        observer: null as unknown as ResizeObserver,
        targets: new Map(),
        totalSubscribers: 0,
      };
      (createdEntry as { observer: ResizeObserver }).observer = new ResizeObserver((entries) => {
        dispatchResizeEntries(createdEntry, entries);
      });
      poolEntry = createdEntry;
      resizeObserverPool.set(boxKey, poolEntry);
    }

    const activePoolEntry = poolEntry;
    let targetSubscribers = activePoolEntry.targets.get(element);
    const isNewTarget = !targetSubscribers;

    if (!targetSubscribers) {
      targetSubscribers = new Set();
      activePoolEntry.targets.set(element, targetSubscribers);
    }

    const onEntries: ResizeEntriesSubscriber = (entries) => observer.next(entries);
    targetSubscribers.add(onEntries);
    activePoolEntry.totalSubscribers++;

    if (isNewTarget) {
      try {
        activePoolEntry.observer.observe(element, nativeOptions);
      } catch (err) {
        targetSubscribers.delete(onEntries);
        activePoolEntry.totalSubscribers--;
        if (targetSubscribers.size === 0) {
          activePoolEntry.targets.delete(element);
        }
        if (isNewPoolEntry && activePoolEntry.totalSubscribers <= 0) {
          activePoolEntry.observer.disconnect();
          if (resizeObserverPool.get(boxKey) === activePoolEntry) {
            resizeObserverPool.delete(boxKey);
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
        if (resizeObserverPool.get(boxKey) === activePoolEntry) {
          resizeObserverPool.delete(boxKey);
        }
      }
    };
  });
}

function toElementSize(entries: ResizeObserverEntry[]): ElementSize {
  const entry = entries[entries.length - 1];
  const contentRect = entry.contentRect;
  const borderBoxSize = entry.borderBoxSize?.[0];

  return {
    width: contentRect.width,
    height: contentRect.height,
    inlineSize: borderBoxSize?.inlineSize ?? contentRect.width,
    blockSize: borderBoxSize?.blockSize ?? contentRect.height,
  };
}

export function isResizeObserverSupported(): boolean {
  return typeof window !== 'undefined' && 'ResizeObserver' in window;
}

export function resizeObserverStream(
  element: Element,
  options: ResizeObserverOptions = {},
): Observable<ElementSize> {
  const { nativeOptions, timing } = splitObserverTimingOptions(options);
  return applyObserverTiming(createPooledResizeEntriesStream(element, nativeOptions), timing).pipe(
    map(toElementSize),
  );
}

export function resizeObserverEntriesStream(
  element: Element,
  options: ResizeObserverOptions = {},
): Observable<ResizeObserverEntry[]> {
  const { nativeOptions, timing } = splitObserverTimingOptions(options);
  return applyObserverTiming(createPooledResizeEntriesStream(element, nativeOptions), timing);
}
