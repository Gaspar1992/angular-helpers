import { type NgZone } from '@angular/core';
import { Observable, finalize, shareReplay } from 'rxjs';

export interface GamepadState {
  id: string;
  index: number;
  connected: boolean;
  buttons: ReadonlyArray<{ pressed: boolean; value: number }>;
  axes: readonly number[];
  timestamp: number;
}

export function isGamepadSupported(): boolean {
  return typeof navigator !== 'undefined' && 'getGamepads' in navigator;
}

export function gamepadSnapshot(index: number): GamepadState | null {
  const gp = navigator.getGamepads()[index];
  if (!gp) return null;
  return {
    id: gp.id,
    index: gp.index,
    connected: gp.connected,
    buttons: gp.buttons.map((b) => ({ pressed: b.pressed, value: b.value })),
    axes: Array.from(gp.axes),
    timestamp: gp.timestamp,
  };
}

export function gamepadConnectionStream(): Observable<{
  gamepad: GamepadState;
  type: 'connected' | 'disconnected';
}> {
  return new Observable((subscriber) => {
    const onConnect = (e: GamepadEvent) => {
      const gp = e.gamepad;
      subscriber.next({
        type: 'connected',
        gamepad: {
          id: gp.id,
          index: gp.index,
          connected: true,
          buttons: gp.buttons.map((b) => ({ pressed: b.pressed, value: b.value })),
          axes: Array.from(gp.axes),
          timestamp: gp.timestamp,
        },
      });
    };

    const onDisconnect = (e: GamepadEvent) => {
      subscriber.next({
        type: 'disconnected',
        gamepad: {
          id: e.gamepad.id,
          index: e.gamepad.index,
          connected: false,
          buttons: [],
          axes: [],
          timestamp: e.gamepad.timestamp,
        },
      });
    };

    window.addEventListener('gamepadconnected', onConnect);
    window.addEventListener('gamepaddisconnected', onDisconnect);

    return () => {
      window.removeEventListener('gamepadconnected', onConnect);
      window.removeEventListener('gamepaddisconnected', onDisconnect);
    };
  });
}

interface SharedPollEntry {
  stream$: Observable<GamepadState>;
  setZone: (zone?: NgZone | null) => void;
}

const sharedPollStreams = new Map<string, SharedPollEntry>();

export function gamepadPollStream(
  index: number,
  intervalMs = 16,
  zone?: NgZone | null,
): Observable<GamepadState> {
  const cacheKey = `${index}:${intervalMs}`;
  const cached = sharedPollStreams.get(cacheKey);
  if (cached) {
    if (zone) {
      cached.setZone(zone);
    }
    return cached.stream$;
  }

  let activeZone: NgZone | null | undefined = zone;

  const runOutside = (fn: () => void) => {
    if (activeZone) {
      activeZone.runOutsideAngular(fn);
    } else {
      fn();
    }
  };

  const source$ = new Observable<GamepadState>((subscriber) => {
    let rafId: number | null = null;
    let intervalId: ReturnType<typeof setInterval> | null = null;
    let isPolling = false;
    let lastTimestamp: number | null = null;
    let lastConnected = false;
    let lastId = '';

    const stopPolling = () => {
      isPolling = false;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };

    const emitIfChanged = () => {
      if (!isGamepadSupported()) {
        stopPolling();
        return;
      }

      const gp = navigator.getGamepads()[index];
      if (!gp || !gp.connected) {
        stopPolling();
        if (lastConnected) {
          const disconnectedState: GamepadState = {
            id: gp?.id ?? lastId,
            index,
            connected: false,
            buttons: [],
            axes: [],
            timestamp: gp?.timestamp ?? 0,
          };
          lastConnected = false;
          lastTimestamp = null;
          subscriber.next(disconnectedState);
        }
        return;
      }

      if (gp.timestamp === lastTimestamp && gp.connected === lastConnected) {
        return;
      }

      lastTimestamp = gp.timestamp;
      lastConnected = gp.connected;
      lastId = gp.id;

      const state = gamepadSnapshot(index);
      if (state) {
        subscriber.next(state);
      }
    };

    const startPolling = () => {
      if (isPolling) return;
      isPolling = true;

      runOutside(() => {
        if (!isPolling) return;
        if (intervalMs <= 16) {
          const poll = () => {
            if (!isPolling) return;
            rafId = null;
            emitIfChanged();
            if (isPolling) {
              rafId = requestAnimationFrame(poll);
            }
          };
          rafId = requestAnimationFrame(poll);
        } else {
          intervalId = setInterval(() => {
            emitIfChanged();
          }, intervalMs);
        }
      });
    };

    const onConnect = (e: GamepadEvent) => {
      if (e.gamepad.index !== index) return;
      startPolling();
    };

    const onDisconnect = (e: GamepadEvent) => {
      if (e.gamepad.index !== index) return;
      stopPolling();
      if (lastConnected) {
        lastConnected = false;
        lastTimestamp = null;
        subscriber.next({
          id: e.gamepad.id,
          index: e.gamepad.index,
          connected: false,
          buttons: [],
          axes: [],
          timestamp: e.gamepad.timestamp,
        });
      }
    };

    if (typeof window !== 'undefined') {
      runOutside(() => {
        window.addEventListener('gamepadconnected', onConnect);
        window.addEventListener('gamepaddisconnected', onDisconnect);
      });
    }

    if (isGamepadSupported()) {
      const initialGamepad = navigator.getGamepads()[index];
      if (initialGamepad && initialGamepad.connected) {
        startPolling();
      }
    }

    return () => {
      stopPolling();
      if (typeof window !== 'undefined') {
        window.removeEventListener('gamepadconnected', onConnect);
        window.removeEventListener('gamepaddisconnected', onDisconnect);
      }
    };
  });

  const shared$ = source$.pipe(
    finalize(() => {
      if (sharedPollStreams.get(cacheKey)?.stream$ === shared$) {
        sharedPollStreams.delete(cacheKey);
      }
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  sharedPollStreams.set(cacheKey, {
    stream$: shared$,
    setZone: (nextZone?: NgZone | null) => {
      if (!activeZone && nextZone) {
        activeZone = nextZone;
      }
    },
  });

  return shared$;
}
