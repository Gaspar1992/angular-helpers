import { DestroyRef, inject, type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { SessionIdleService, type SessionIdleConfig } from '../services/session-idle.service';

export interface SessionIdleOptions extends InjectorOptions {
  /**
   * When `true`, forces `SessionIdleService.stop()` when this consumer is destroyed,
   * even if it is an observer or other active owners remain mounted.
   * Default: `false`.
   */
  stopOnDestroy?: boolean;
}

export interface SessionIdleRef {
  readonly isIdle: Signal<boolean>;
  readonly isWarning: Signal<boolean>;
  readonly timeRemaining: Signal<number | null>;
  start: (config: SessionIdleConfig) => void;
  stop: () => void;
  reset: () => void;
}

/**
 * Signal-first injection primitive for {@link SessionIdleService}.
 *
 * Uses reference-counted owner leases so observer consumers (calling `injectSessionIdle()`
 * without `initialConfig`) do not stop the shared singleton when they unmount.
 * Owners (passing `initialConfig` or calling `start()`) stop the singleton only when the
 * last active owner unmounts, unless `options.stopOnDestroy` is explicitly enabled.
 */
export function injectSessionIdle(
  initialConfig?: SessionIdleConfig,
  options?: SessionIdleOptions,
): SessionIdleRef {
  return assertInjector(injectSessionIdle, options?.injector, () => {
    const service = inject(SessionIdleService);
    const destroyRef = inject(DestroyRef);
    const ownerToken = Symbol('session-idle-owner');
    let isOwner = false;

    const startAsOwner = (config: SessionIdleConfig): void => {
      if (!isOwner) {
        isOwner = true;
        service.acquireLease(ownerToken);
      }
      service.start(config);
    };

    if (initialConfig) {
      startAsOwner(initialConfig);
    }

    destroyRef.onDestroy(() => {
      if (options?.stopOnDestroy) {
        isOwner = false;
        service.releaseLease(ownerToken);
        service.stop();
        return;
      }

      if (isOwner) {
        isOwner = false;
        service.releaseLease(ownerToken);
      }
    });

    return {
      isIdle: service.isIdle,
      isWarning: service.isWarning,
      timeRemaining: service.timeRemaining,
      start: (config) => startAsOwner(config),
      stop: () => {
        isOwner = false;
        service.stop();
      },
      reset: () => service.reset(),
    };
  });
}
