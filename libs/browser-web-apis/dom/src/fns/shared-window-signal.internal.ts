import { DestroyRef, inject, NgZone, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  createPausable,
  type InjectorOptions,
  type Pausable,
  type PausableOptions,
  WINDOW,
} from '@angular-helpers/core';

export interface SharedWindowEventOptions extends InjectorOptions, PausableOptions {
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
  /**
   * When `true`, returns a ref object with `Pausable` controls (`isActive`, `pause`, `resume`, `stop`)
   * instead of a plain `Signal`.
   */
  controls?: boolean;
}

export interface SharedWindowEventRef<TValue> extends Pausable {
  /** Readonly signal reflecting the latest event value. */
  readonly value: Signal<TValue>;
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
  readonly subscribers: Set<(value: TValue) => void>;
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
  const subscribers = new Set<(value: TValue) => void>();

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

  const notifyAll = (nextValue: TValue): void => {
    stateSignal.set(nextValue);
    for (const subscriber of subscribers) {
      subscriber(nextValue);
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
            notifyAll(nextValue);
          }
        });
      }
    } else {
      notifyAll(nextValue);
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
    subscribers,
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

function acquireSharedEntry<TEvent, TValue>(
  win: Window,
  config: SharedWindowEventConfig<TEvent, TValue>,
  coalesce: boolean,
  runOutsideAngular: boolean,
  ngZone: NgZone | null,
  onValue?: (value: TValue) => void,
): { entry: SharedWindowSignalEntry<TValue>; release: () => void } {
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
  if (onValue) {
    entry.subscribers.add(onValue);
  }

  if (isNewEntry) {
    entry.attach();
  }

  const activeEntry = entry;
  let released = false;
  const release = (): void => {
    if (released) {
      return;
    }
    released = true;

    if (onValue) {
      activeEntry.subscribers.delete(onValue);
    }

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
  };

  return { entry: activeEntry, release };
}

export function createSharedWindowSignal<TEvent, TValue>(
  config: SharedWindowEventConfig<TEvent, TValue>,
  options: SharedWindowEventOptions & { controls: true },
): SharedWindowEventRef<TValue>;
export function createSharedWindowSignal<TEvent, TValue>(
  config: SharedWindowEventConfig<TEvent, TValue>,
  options?: SharedWindowEventOptions & { controls?: false },
): Signal<TValue>;
export function createSharedWindowSignal<TEvent, TValue>(
  config: SharedWindowEventConfig<TEvent, TValue>,
  options?: SharedWindowEventOptions,
): Signal<TValue> | SharedWindowEventRef<TValue> {
  const platformId = inject(PLATFORM_ID);
  const win = inject(WINDOW);
  const destroyRef = inject(DestroyRef);
  const supported =
    isPlatformBrowser(platformId) && !!win && typeof win.addEventListener === 'function';

  const coalesce = options?.coalesce !== false;
  const runOutsideAngular = options?.runOutsideAngular !== false;
  const immediate = options?.immediate ?? true;

  if (!options?.controls && immediate) {
    if (!supported) {
      return signal<TValue>(config.getServerInitialValue()).asReadonly();
    }
    const ngZone = inject(NgZone, { optional: true });
    const { entry, release } = acquireSharedEntry(win, config, coalesce, runOutsideAngular, ngZone);
    destroyRef.onDestroy(release);
    return entry.readonlySignal;
  }

  const ngZone = supported ? inject(NgZone, { optional: true }) : null;
  const initialValue = supported
    ? config.getBrowserInitialValue(win)
    : config.getServerInitialValue();
  const localSig = signal<TValue>(initialValue);

  const controller = createPausable({
    enabled: supported,
    immediate,
    destroyRef,
    onStart: () => {
      const { entry, release } = acquireSharedEntry(
        win!,
        config,
        coalesce,
        runOutsideAngular,
        ngZone,
        (nextValue) => localSig.set(nextValue),
      );
      localSig.set(entry.readonlySignal());
      return release;
    },
  });

  const value = localSig.asReadonly();
  if (options?.controls) {
    return {
      value,
      isActive: controller.isActive,
      pause: controller.pause,
      resume: controller.resume,
      stop: controller.stop,
    };
  }

  return value;
}
