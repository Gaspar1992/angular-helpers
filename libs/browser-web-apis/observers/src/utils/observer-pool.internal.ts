import { Observable } from 'rxjs';

export interface PoolableObserver {
  unobserve(target: Element): void;
  disconnect(): void;
}

export interface TargetedObserverEntry {
  readonly target?: Element | null;
}

export type PooledObserverEntriesSubscriber<TEntry> = (entries: TEntry[]) => void;

export interface PooledObserverEntry<TObserver extends PoolableObserver, TEntry> {
  readonly observer: TObserver;
  readonly targets: Map<Element, Set<PooledObserverEntriesSubscriber<TEntry>>>;
  readonly latestEntries?: Map<Element, TEntry[]>;
  totalSubscribers: number;
}

export interface PooledObserverStreamConfig<
  TObserver extends PoolableObserver,
  TEntry extends TargetedObserverEntry,
> {
  readonly element: Element;
  readonly getPoolEntry: () => PooledObserverEntry<TObserver, TEntry> | undefined;
  readonly setPoolEntry: (entry: PooledObserverEntry<TObserver, TEntry>) => void;
  readonly deletePoolEntry: (entry: PooledObserverEntry<TObserver, TEntry>) => void;
  readonly createObserver: (onEntries: (entries: TEntry[]) => void) => TObserver;
  readonly observe: (observer: TObserver, element: Element) => void;
}

export function dispatchPooledObserverEntries<TEntry extends TargetedObserverEntry>(
  poolEntry: Pick<PooledObserverEntry<PoolableObserver, TEntry>, 'targets' | 'latestEntries'>,
  entries: TEntry[],
): void {
  if (entries.length === 0) {
    return;
  }

  const groupedByTarget = new Map<Element, TEntry[]>();
  const untargeted: TEntry[] = [];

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
    poolEntry.latestEntries?.set(target, targetEntries);
    for (const subscriber of Array.from(subscribers)) {
      subscriber(targetEntries);
    }
  }

  // Fallback for minimal unit-test mocks that omit `entry.target` on a single observed element.
  if (untargeted.length > 0 && poolEntry.targets.size === 1) {
    const onlyEntry = poolEntry.targets.entries().next().value;
    if (onlyEntry) {
      const [onlyTarget, onlySubscribers] = onlyEntry;
      poolEntry.latestEntries?.set(onlyTarget, untargeted);
      for (const subscriber of Array.from(onlySubscribers)) {
        subscriber(untargeted);
      }
    }
  }
}

export function createPooledObserverEntriesStream<
  TObserver extends PoolableObserver,
  TEntry extends TargetedObserverEntry,
>(config: PooledObserverStreamConfig<TObserver, TEntry>): Observable<TEntry[]> {
  const { element, getPoolEntry, setPoolEntry, deletePoolEntry, createObserver, observe } = config;

  return new Observable<TEntry[]>((observer) => {
    let poolEntry = getPoolEntry();
    const isNewPoolEntry = !poolEntry;

    if (!poolEntry) {
      const targets = new Map<Element, Set<PooledObserverEntriesSubscriber<TEntry>>>();
      const latestEntries = new Map<Element, TEntry[]>();
      const poolView = { targets, latestEntries };
      const nativeObserver = createObserver((entries) => {
        dispatchPooledObserverEntries(poolView, entries);
      });
      poolEntry = {
        observer: nativeObserver,
        targets,
        latestEntries,
        totalSubscribers: 0,
      };
      setPoolEntry(poolEntry);
    }

    const activePoolEntry = poolEntry;
    let targetSubscribers = activePoolEntry.targets.get(element);
    const isNewTarget = !targetSubscribers;

    if (!targetSubscribers) {
      targetSubscribers = new Set();
      activePoolEntry.targets.set(element, targetSubscribers);
    }

    let tornDown = false;
    let hasEmitted = false;
    const onEntries: PooledObserverEntriesSubscriber<TEntry> = (entries) => {
      hasEmitted = true;
      observer.next(entries);
    };
    targetSubscribers.add(onEntries);
    activePoolEntry.totalSubscribers++;

    if (isNewTarget) {
      try {
        observe(activePoolEntry.observer, element);
      } catch (err) {
        targetSubscribers.delete(onEntries);
        activePoolEntry.totalSubscribers--;
        if (targetSubscribers.size === 0) {
          activePoolEntry.targets.delete(element);
          activePoolEntry.latestEntries?.delete(element);
        }
        if (isNewPoolEntry && activePoolEntry.totalSubscribers <= 0) {
          activePoolEntry.observer.disconnect();
          deletePoolEntry(activePoolEntry);
        }
        throw err;
      }
    } else {
      const cachedEntries = activePoolEntry.latestEntries?.get(element);
      if (cachedEntries && cachedEntries.length > 0) {
        queueMicrotask(() => {
          if (tornDown || observer.closed || hasEmitted) {
            return;
          }
          hasEmitted = true;
          observer.next(cachedEntries);
        });
      }
    }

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
          activePoolEntry.latestEntries?.delete(element);
          activePoolEntry.observer.unobserve(element);
        }
      }

      activePoolEntry.totalSubscribers--;
      if (activePoolEntry.totalSubscribers <= 0) {
        activePoolEntry.observer.disconnect();
        deletePoolEntry(activePoolEntry);
      }
    };
  });
}
