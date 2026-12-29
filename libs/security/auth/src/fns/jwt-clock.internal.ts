import { type NgZone, signal, type Signal, type WritableSignal } from '@angular/core';

export interface JwtClockConsumer {
  readonly ngZone: NgZone | null;
  readonly runOutsideAngular: boolean;
  readonly checkTransition: (nowMs: number) => boolean;
}

export interface JwtClockLease {
  readonly tick: Signal<number>;
  readonly release: () => void;
}

interface SharedJwtClockEntry {
  readonly tick: WritableSignal<number>;
  readonly readonlyTick: Signal<number>;
  readonly consumers: Set<JwtClockConsumer>;
  intervalId: ReturnType<typeof setInterval> | null;
}

const clockRegistry = new Map<number, SharedJwtClockEntry>();

function createClockEntry(
  refreshIntervalMs: number,
  initialZone: NgZone | null,
): SharedJwtClockEntry {
  const tick = signal(Date.now());
  const consumers = new Set<JwtClockConsumer>();

  const entry: SharedJwtClockEntry = {
    tick,
    readonlyTick: tick.asReadonly(),
    consumers,
    intervalId: null,
  };

  const onTick = (): void => {
    const now = Date.now();
    let zonesToEnter: Set<NgZone> | null = null;

    for (const consumer of entry.consumers) {
      const transitioned = consumer.checkTransition(now);
      if (consumer.ngZone && (!consumer.runOutsideAngular || transitioned)) {
        zonesToEnter ??= new Set<NgZone>();
        zonesToEnter.add(consumer.ngZone);
      }
    }

    if (zonesToEnter) {
      let updated = false;
      for (const zone of zonesToEnter) {
        zone.run(() => {
          if (!updated) {
            updated = true;
            entry.tick.set(now);
          }
        });
      }
    } else {
      entry.tick.set(now);
    }
  };

  const startTimer = (): void => {
    entry.intervalId = setInterval(onTick, refreshIntervalMs);
  };

  if (initialZone) {
    initialZone.runOutsideAngular(startTimer);
  } else {
    startTimer();
  }

  return entry;
}

/**
 * Acquires a reference-counted lease on a shared clock for `refreshIntervalMs`.
 * The underlying `setInterval` is registered outside `NgZone` (when available)
 * and automatically cleared when the last consumer releases its lease.
 */
export function acquireJwtClock(
  refreshIntervalMs: number,
  consumer: JwtClockConsumer,
): JwtClockLease {
  let entry = clockRegistry.get(refreshIntervalMs);
  if (!entry) {
    entry = createClockEntry(refreshIntervalMs, consumer.ngZone);
    clockRegistry.set(refreshIntervalMs, entry);
  }

  entry.consumers.add(consumer);

  const activeEntry = entry;
  let released = false;

  const release = (): void => {
    if (released) {
      return;
    }
    released = true;

    activeEntry.consumers.delete(consumer);

    if (activeEntry.consumers.size === 0) {
      if (activeEntry.intervalId !== null) {
        clearInterval(activeEntry.intervalId);
        activeEntry.intervalId = null;
      }
      if (clockRegistry.get(refreshIntervalMs) === activeEntry) {
        clockRegistry.delete(refreshIntervalMs);
      }
    }
  };

  return {
    tick: activeEntry.readonlyTick,
    release,
  };
}
