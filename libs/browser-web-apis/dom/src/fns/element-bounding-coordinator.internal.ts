import { type NgZone } from '@angular/core';

export interface BoundingRectSnapshot {
  readonly x: number;
  readonly y: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

export const ZERO_BOUNDING_RECT: BoundingRectSnapshot = {
  x: 0,
  y: 0,
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  width: 0,
  height: 0,
};

export function rectsEqual(a: BoundingRectSnapshot, b: BoundingRectSnapshot): boolean {
  return (
    a.x === b.x &&
    a.y === b.y &&
    a.top === b.top &&
    a.right === b.right &&
    a.bottom === b.bottom &&
    a.left === b.left &&
    a.width === b.width &&
    a.height === b.height
  );
}

export function snapshotDomRect(rect: DOMRect): BoundingRectSnapshot {
  return {
    x: rect.x,
    y: rect.y,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    left: rect.left,
    width: rect.width,
    height: rect.height,
  };
}

export interface ElementBoundingSubscriber {
  readonly windowScroll: boolean;
  readonly windowResize: boolean;
  readonly coalesce: boolean;
  readonly runOutsideAngular: boolean;
  readonly ngZone: NgZone | null;
  readonly readIfChanged: () => BoundingRectSnapshot | null;
  readonly apply: (next: BoundingRectSnapshot) => void;
}

export interface ElementBoundingCoordinator {
  readonly subscribe: (subscriber: ElementBoundingSubscriber) => () => void;
  readonly schedule: (subscriber: ElementBoundingSubscriber) => void;
  readonly flushSubscriber: (
    subscriber: ElementBoundingSubscriber,
    ranOutsideZone: boolean,
  ) => void;
}

const SCROLL_LISTENER_OPTIONS: AddEventListenerOptions = { capture: true, passive: true };
const RESIZE_LISTENER_OPTIONS: AddEventListenerOptions = { passive: true };

const coordinatorCache = new WeakMap<Window, ElementBoundingCoordinator>();

function scheduleAnimationFrame(win: Window, callback: FrameRequestCallback): number | null {
  if (typeof win.requestAnimationFrame === 'function') {
    return win.requestAnimationFrame(callback);
  }
  if (typeof globalThis.requestAnimationFrame === 'function') {
    return globalThis.requestAnimationFrame(callback);
  }
  return null;
}

function cancelScheduledAnimationFrame(win: Window, id: number): void {
  if (typeof win.cancelAnimationFrame === 'function') {
    win.cancelAnimationFrame(id);
    return;
  }
  if (typeof globalThis.cancelAnimationFrame === 'function') {
    globalThis.cancelAnimationFrame(id);
  }
}

interface PendingWrite {
  readonly subscriber: ElementBoundingSubscriber;
  readonly next: BoundingRectSnapshot;
}

function flushBatch(
  subscribers: Iterable<ElementBoundingSubscriber>,
  ranOutsideZone: boolean,
): void {
  const pendingWrites: PendingWrite[] = [];

  // Read phase: measure all dirty subscribers before writing any signals.
  for (const subscriber of subscribers) {
    const next = subscriber.readIfChanged();
    if (next !== null) {
      pendingWrites.push({ subscriber, next });
    }
  }

  if (pendingWrites.length === 0) {
    return;
  }

  // Write phase: group by NgZone so each active zone is entered at most once per batch.
  let directWrites: PendingWrite[] | null = null;
  let zonedWrites: Map<NgZone, PendingWrite[]> | null = null;

  for (const write of pendingWrites) {
    const { ngZone, runOutsideAngular } = write.subscriber;
    if (ngZone && (runOutsideAngular || ranOutsideZone)) {
      if (!zonedWrites) {
        zonedWrites = new Map();
      }
      let list = zonedWrites.get(ngZone);
      if (!list) {
        list = [];
        zonedWrites.set(ngZone, list);
      }
      list.push(write);
    } else {
      if (!directWrites) {
        directWrites = [];
      }
      directWrites.push(write);
    }
  }

  if (directWrites) {
    for (const { subscriber, next } of directWrites) {
      subscriber.apply(next);
    }
  }

  if (zonedWrites) {
    for (const [zone, writes] of zonedWrites) {
      zone.run(() => {
        for (const { subscriber, next } of writes) {
          subscriber.apply(next);
        }
      });
    }
  }
}

function createCoordinator(win: Window): ElementBoundingCoordinator {
  const allSubscribers = new Set<ElementBoundingSubscriber>();
  const scrollSubscribers = new Set<ElementBoundingSubscriber>();
  const resizeSubscribers = new Set<ElementBoundingSubscriber>();
  const dirtySubscribers = new Set<ElementBoundingSubscriber>();

  let scrollAttached = false;
  let resizeAttached = false;
  let scrollOutsideZone = false;
  let resizeOutsideZone = false;
  let rafId: number | null = null;
  let rafOutsideZone = false;

  const findOutsideZone = (candidates: Iterable<ElementBoundingSubscriber>): NgZone | null => {
    for (const sub of candidates) {
      if (sub.runOutsideAngular && sub.ngZone) {
        return sub.ngZone;
      }
    }
    return null;
  };

  const cancelPendingFrame = (): void => {
    if (rafId !== null) {
      cancelScheduledAnimationFrame(win, rafId);
      rafId = null;
      rafOutsideZone = false;
    }
  };

  const flushDirty = (): void => {
    const outside = rafOutsideZone;
    rafId = null;
    rafOutsideZone = false;

    if (dirtySubscribers.size === 0) {
      return;
    }

    const batch = Array.from(dirtySubscribers);
    dirtySubscribers.clear();
    flushBatch(batch, outside);
  };

  const ensureFrameScheduled = (): void => {
    if (rafId !== null || dirtySubscribers.size === 0) {
      return;
    }

    const zone = findOutsideZone(dirtySubscribers) ?? findOutsideZone(allSubscribers);
    const schedule = (outside: boolean): void => {
      if (rafId !== null || dirtySubscribers.size === 0) {
        return;
      }
      rafOutsideZone = outside;
      const scheduledId = scheduleAnimationFrame(win, flushDirty);
      if (scheduledId === null) {
        flushDirty();
      } else {
        rafId = scheduledId;
      }
    };

    if (zone) {
      zone.runOutsideAngular(() => schedule(true));
    } else {
      schedule(false);
    }
  };

  const handleWindowEvent = (
    subscribers: Set<ElementBoundingSubscriber>,
    ranOutsideZone: boolean,
  ): void => {
    let syncSubscribers: ElementBoundingSubscriber[] | null = null;

    for (const subscriber of subscribers) {
      if (subscriber.coalesce) {
        dirtySubscribers.add(subscriber);
      } else {
        if (!syncSubscribers) {
          syncSubscribers = [];
        }
        syncSubscribers.push(subscriber);
      }
    }

    if (syncSubscribers) {
      flushBatch(syncSubscribers, ranOutsideZone);
    }

    if (dirtySubscribers.size > 0) {
      ensureFrameScheduled();
    }
  };

  const onScroll: EventListener = () => {
    handleWindowEvent(scrollSubscribers, scrollOutsideZone);
  };

  const onResize: EventListener = () => {
    handleWindowEvent(resizeSubscribers, resizeOutsideZone);
  };

  const attachScrollIfNeeded = (subscriber: ElementBoundingSubscriber): void => {
    if (scrollAttached || typeof win.addEventListener !== 'function') {
      return;
    }
    scrollAttached = true;
    const zone = subscriber.runOutsideAngular ? subscriber.ngZone : null;
    if (zone) {
      scrollOutsideZone = true;
      zone.runOutsideAngular(() => {
        win.addEventListener('scroll', onScroll, SCROLL_LISTENER_OPTIONS);
      });
    } else {
      scrollOutsideZone = false;
      win.addEventListener('scroll', onScroll, SCROLL_LISTENER_OPTIONS);
    }
  };

  const detachScrollIfUnused = (): void => {
    if (!scrollAttached || scrollSubscribers.size > 0) {
      return;
    }
    scrollAttached = false;
    scrollOutsideZone = false;
    if (typeof win.removeEventListener === 'function') {
      win.removeEventListener('scroll', onScroll, SCROLL_LISTENER_OPTIONS);
    }
  };

  const attachResizeIfNeeded = (subscriber: ElementBoundingSubscriber): void => {
    if (resizeAttached || typeof win.addEventListener !== 'function') {
      return;
    }
    resizeAttached = true;
    const zone = subscriber.runOutsideAngular ? subscriber.ngZone : null;
    if (zone) {
      resizeOutsideZone = true;
      zone.runOutsideAngular(() => {
        win.addEventListener('resize', onResize, RESIZE_LISTENER_OPTIONS);
      });
    } else {
      resizeOutsideZone = false;
      win.addEventListener('resize', onResize, RESIZE_LISTENER_OPTIONS);
    }
  };

  const detachResizeIfUnused = (): void => {
    if (!resizeAttached || resizeSubscribers.size > 0) {
      return;
    }
    resizeAttached = false;
    resizeOutsideZone = false;
    if (typeof win.removeEventListener === 'function') {
      win.removeEventListener('resize', onResize, RESIZE_LISTENER_OPTIONS);
    }
  };

  const coordinator: ElementBoundingCoordinator = {
    subscribe: (subscriber: ElementBoundingSubscriber): (() => void) => {
      allSubscribers.add(subscriber);

      if (subscriber.windowScroll) {
        scrollSubscribers.add(subscriber);
        attachScrollIfNeeded(subscriber);
      }

      if (subscriber.windowResize) {
        resizeSubscribers.add(subscriber);
        attachResizeIfNeeded(subscriber);
      }

      let unsubscribed = false;
      return () => {
        if (unsubscribed) {
          return;
        }
        unsubscribed = true;

        allSubscribers.delete(subscriber);
        dirtySubscribers.delete(subscriber);

        if (subscriber.windowScroll) {
          scrollSubscribers.delete(subscriber);
          detachScrollIfUnused();
        }

        if (subscriber.windowResize) {
          resizeSubscribers.delete(subscriber);
          detachResizeIfUnused();
        }

        if (dirtySubscribers.size === 0) {
          cancelPendingFrame();
        }

        if (allSubscribers.size === 0) {
          cancelPendingFrame();
          if (coordinatorCache.get(win) === coordinator) {
            coordinatorCache.delete(win);
          }
        }
      };
    },

    schedule: (subscriber: ElementBoundingSubscriber): void => {
      if (!allSubscribers.has(subscriber)) {
        return;
      }
      dirtySubscribers.add(subscriber);
      ensureFrameScheduled();
    },

    flushSubscriber: (subscriber: ElementBoundingSubscriber, ranOutsideZone: boolean): void => {
      if (!allSubscribers.has(subscriber)) {
        return;
      }
      flushBatch([subscriber], ranOutsideZone);
    },
  };

  return coordinator;
}

export function getElementBoundingCoordinator(win: Window): ElementBoundingCoordinator {
  let coordinator = coordinatorCache.get(win);
  if (!coordinator) {
    coordinator = createCoordinator(win);
    coordinatorCache.set(win, coordinator);
  }
  return coordinator;
}
