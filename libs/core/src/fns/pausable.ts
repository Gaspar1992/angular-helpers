import { DestroyRef, inject, signal, type Signal } from '@angular/core';

/**
 * Accepts either a plain static value or a reactive Angular `Signal<T>`.
 */
export type MaybeSignal<T> = T | Signal<T>;

/**
 * Shared lifecycle control contract for pausable observers, listeners, and timers.
 */
export interface Pausable {
  /** Whether the underlying subscription, observer, listener, or timer is currently active. */
  readonly isActive: Signal<boolean>;
  /** Temporarily pauses the subscription and releases active listeners, observers, or timers. */
  pause(): void;
  /** Resumes the subscription unless `stop()` or `DestroyRef` teardown has already occurred. */
  resume(): void;
  /** Permanently disposes the subscription so subsequent `resume()` calls are safe no-ops. */
  stop(): void;
}

/**
 * Options controlling initial activation of a `Pausable` primitive.
 */
export interface PausableOptions {
  /** Whether to start active immediately upon creation (default: `true`). */
  immediate?: boolean;
}

/**
 * Configuration for `createPausable`.
 */
export interface PausableControllerConfig extends PausableOptions {
  /**
   * Whether the runtime environment supports activation (e.g. browser + API support).
   * When `false`, `isActive()` stays `false` and `pause()`/`resume()` are safe no-ops.
   */
  enabled?: boolean;
  /**
   * Invoked on transition from inactive to active. May return a teardown function
   * that is called on `pause()`, `stop()`, or `DestroyRef` destruction.
   */
  onStart: () => (() => void) | void;
  /** Optional callback invoked whenever the controller transitions from active to inactive. */
  onStop?: () => void;
  /** Optional callback invoked once when `stop()` or `DestroyRef` permanently disposes the controller. */
  onDispose?: () => void;
  /** Optional `DestroyRef` override (defaults to `inject(DestroyRef)`). */
  destroyRef?: DestroyRef;
}

/**
 * Creates a reusable `Pausable` lifecycle controller with idempotent `pause()`/`resume()`/`stop()`
 * transitions, SSR/unsupported guardrails, and automatic `DestroyRef` cleanup.
 */
export function createPausable(config: PausableControllerConfig): Pausable {
  const destroyRef = config.destroyRef ?? inject(DestroyRef);
  const enabled = config.enabled ?? true;
  const immediate = config.immediate ?? true;

  const isActiveSig = signal<boolean>(false);
  let active = false;
  let stopped = false;
  let teardown: (() => void) | undefined;

  const pause = (): void => {
    if (!active) {
      return;
    }
    active = false;
    isActiveSig.set(false);
    const currentTeardown = teardown;
    teardown = undefined;
    currentTeardown?.();
    config.onStop?.();
  };

  const resume = (): void => {
    if (!enabled || stopped || active) {
      return;
    }
    active = true;
    isActiveSig.set(true);
    const cleanup = config.onStart();
    if (!active || stopped) {
      cleanup?.();
      return;
    }
    teardown = cleanup ?? undefined;
  };

  const stop = (): void => {
    if (stopped) {
      return;
    }
    pause();
    stopped = true;
    config.onDispose?.();
  };

  destroyRef.onDestroy(() => {
    stop();
  });

  if (enabled && immediate) {
    resume();
  }

  return {
    isActive: isActiveSig.asReadonly(),
    pause,
    resume,
    stop,
  };
}
