import { map, type Observable } from 'rxjs';

import { type ElementSize, type ResizeObserverOptions } from '../services/resize-observer.service';
import {
  createPooledObserverEntriesStream,
  type PooledObserverEntry,
} from './observer-pool.internal';
import { applyObserverTiming, splitObserverTimingOptions } from './observer-timing.internal';

const resizeObserverPool = new Map<
  ResizeObserverBoxOptions,
  PooledObserverEntry<ResizeObserver, ResizeObserverEntry>
>();

function createPooledResizeEntriesStream(
  element: Element,
  nativeOptions: globalThis.ResizeObserverOptions,
): Observable<ResizeObserverEntry[]> {
  const boxKey: ResizeObserverBoxOptions = nativeOptions.box ?? 'content-box';

  return createPooledObserverEntriesStream({
    element,
    getPoolEntry: () => resizeObserverPool.get(boxKey),
    setPoolEntry: (entry) => {
      resizeObserverPool.set(boxKey, entry);
    },
    deletePoolEntry: (entry) => {
      if (resizeObserverPool.get(boxKey) === entry) {
        resizeObserverPool.delete(boxKey);
      }
    },
    createObserver: (onEntries) => new ResizeObserver(onEntries),
    observe: (observer, target) => observer.observe(target, nativeOptions),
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
