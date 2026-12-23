import { DestroyRef, inject, NgZone, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { type InjectorOptions, WINDOW } from '@angular-helpers/core';

export interface SharedWindowEventOptions extends InjectorOptions {
  /**
   * Coalesce rapid window events to at most one signal update per animation frame.
   * Defaults to `true`. Set to `false` for synchronous delivery inside each event tick.
   */
  coalesce?: boolean;
  /**
   * Register the shared window listener and schedule animation-frame callbacks outside `NgZone`
   * when `NgZone` is available. Defaults to `true`.
   */
  runOutsideAngular?: boolean;
}

export interface SharedWindowEventConfig<TEvent, TValue> {
  readonly eventName: 'mousemove' | 'scroll';
  readonly getServerInitialValue: () => TValue;
  readonly getBrowserInitialValue: (win: Window) => TValue;
  readonly createSnapshotter: (win: Window) => {
    readonly captureEvent: (event: TEvent) => void;
    readonly resolveIfChanged: (previous: TValue) => TValue | null;
  };
}

interface SharedWindowSignalEntry<TValue> {
  readonly readonlySignal: Signal<TValue>;
  readonly zones: Map<NgZone, number>;
  refCount: number;
  attach: () => void;
  detach: () => void;
}

const windowSignalCache = new WeakMap<Window, Map<string, SharedWindowSignalEntry<unknown>>>();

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

function createEntry<TEvent, TValue>(
  win: Window,
  config: SharedWindowEventConfig<TEvent, TValue>,
  coalesce: boolean,
  runOutsideAngular: boolean,
): SharedWindowSignalEntry<TValue> {
  const stateSignal = signal<TValue>(config.getBrowserInitialValue(win));
  let lastEmitted = stateSignal();
  const snapshotter = config.createSnapshotter(win);
  const zones = new Map<NgZone, number>();

  let rafId: number | null = null;
  let disposed = false;

  const getActiveZone = (): NgZone | null => zones.keys().next().value ?? null;

  const runOutside = (fn: () => void): void => {
    const zone = getActiveZone();
    if (runOutsideAngular && zone) {
      zone.runOutsideAngular(fn);
    } else {
      fn();
    }
  };

  const emitValue = (nextValue: TValue): void => {
    lastEmitted = nextValue;
    if (runOutsideAngular && zones.size > 0) {
      let updated = false;
      for (const zone of zones.keys()) {
        zone.run(() => {
          if (!updated) {
            updated = true;
            stateSignal.set(nextValue);
          }
        });
      }
    } else {
      stateSignal.set(nextValue);
    }
  };

  const flush = (): void => {
    rafId = null;
    if (disposed) {
      return;
    }
    const nextValue = snapshotter.resolveIfChanged(lastEmitted);
    if (nextValue !== null) {
      emitValue(nextValue);
    }
  };

  const listener: EventListener = (event: Event) => {
    snapshotter.captureEvent(event as TEvent);
    if (!coalesce) {
      flush();
      return;
    }
    if (rafId === null) {
      runOutside(() => {
        if (disposed || rafId !== null) {
          return;
        }
        const scheduledId = scheduleAnimationFrame(win, flush);
        if (scheduledId === null) {
          flush();
        } else {
          rafId = scheduledId;
        }
      });
    }
  };

  return {
    readonlySignal: stateSignal.asReadonly(),
    zones,
    refCount: 0,
    attach: () => {
      runOutside(() => {
        win.addEventListener(config.eventName, listener, { passive: true });
      });
    },
    detach: () => {
      disposed = true;
      if (rafId !== null) {
        cancelScheduledAnimationFrame(win, rafId);
        rafId = null;
      }
      win.removeEventListener(config.eventName, listener);
    },
  };
}

export function createSharedWindowSignal<TEvent, TValue>(
  config: SharedWindowEventConfig<TEvent, TValue>,
  options?: SharedWindowEventOptions,
): Signal<TValue> {
  const platformId = inject(PLATFORM_ID);
  if (!isPlatformBrowser(platformId)) {
    return signal<TValue>(config.getServerInitialValue()).asReadonly();
  }

  const win = inject(WINDOW);
  if (!win || typeof win.addEventListener !== 'function') {
    return signal<TValue>(config.getServerInitialValue()).asReadonly();
  }

  const ngZone = inject(NgZone, { optional: true });
  const destroyRef = inject(DestroyRef);

  const coalesce = options?.coalesce !== false;
  const runOutsideAngular = options?.runOutsideAngular !== false;
  const cacheKey = `${config.eventName}:${coalesce ? 'raf' : 'sync'}:${runOutsideAngular ? 'out' : 'in'}`;

  let windowEntries = windowSignalCache.get(win);
  if (!windowEntries) {
    windowEntries = new Map();
    windowSignalCache.set(win, windowEntries);
  }

  let entry = windowEntries.get(cacheKey) as SharedWindowSignalEntry<TValue> | undefined;
  const isNewEntry = !entry;
  if (!entry) {
    entry = createEntry(win, config, coalesce, runOutsideAngular);
    windowEntries.set(cacheKey, entry as SharedWindowSignalEntry<unknown>);
  }

  entry.refCount++;
  if (ngZone) {
    entry.zones.set(ngZone, (entry.zones.get(ngZone) ?? 0) + 1);
  }

  if (isNewEntry) {
    entry.attach();
  }

  const activeEntry = entry;
  let released = false;
  destroyRef.onDestroy(() => {
    if (released) {
      return;
    }
    released = true;

    activeEntry.refCount--;
    if (ngZone) {
      const remaining = (activeEntry.zones.get(ngZone) ?? 1) - 1;
      if (remaining <= 0) {
        activeEntry.zones.delete(ngZone);
      } else {
        activeEntry.zones.set(ngZone, remaining);
      }
    }

    if (activeEntry.refCount <= 0) {
      activeEntry.detach();
      const entries = windowSignalCache.get(win);
      if (entries?.get(cacheKey) === activeEntry) {
        entries.delete(cacheKey);
        if (entries.size === 0) {
          windowSignalCache.delete(win);
        }
      }
    }
  });

  return activeEntry.readonlySignal;
}
