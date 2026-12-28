import type { WritableSignal } from '@angular/core';
import { Observable, tap } from 'rxjs';

interface HardwareActionRunnerOptions {
  isSupported: () => boolean;
  isDisposed: () => boolean;
  errorSignal: WritableSignal<Error | null>;
  unsupportedMessage: string;
}

interface HardwareActionRunner {
  run<TResult, TFallback>(
    action: () => Promise<TResult>,
    fallback: TFallback,
  ): Promise<TResult | TFallback>;
  runWithResource<TResource, TResult, TFallback>(
    resource: TResource | null | undefined,
    missingResourceMessage: string,
    action: (resource: TResource) => Promise<TResult>,
    fallback: TFallback,
  ): Promise<TResult | TFallback>;
}

interface TapHardwareStreamOptions<T> {
  isDisposed: () => boolean;
  valueSignal: Pick<WritableSignal<NoInfer<T>>, 'set'>;
  errorSignal: WritableSignal<Error | null>;
}

/**
 * Normalizes an unknown thrown value into an Error while preserving Error identity.
 */
export function normalizeHardwareError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

/**
 * Shared internal helper for guarded async actions across WebHID, Web Bluetooth, and Web Serial primitives.
 */
export function createHardwareActionRunner(
  options: HardwareActionRunnerOptions,
): HardwareActionRunner {
  const { isSupported, isDisposed, errorSignal, unsupportedMessage } = options;

  const run = async <TResult, TFallback>(
    action: () => Promise<TResult>,
    fallback: TFallback,
  ): Promise<TResult | TFallback> => {
    if (!isSupported() || isDisposed()) {
      errorSignal.set(new Error(unsupportedMessage));
      return fallback;
    }

    errorSignal.set(null);
    try {
      return await action();
    } catch (err) {
      errorSignal.set(normalizeHardwareError(err));
      return fallback;
    }
  };

  const runWithResource = async <TResource, TResult, TFallback>(
    resource: TResource | null | undefined,
    missingResourceMessage: string,
    action: (resource: TResource) => Promise<TResult>,
    fallback: TFallback,
  ): Promise<TResult | TFallback> => {
    if (resource === null || resource === undefined) {
      errorSignal.set(new Error(missingResourceMessage));
      return fallback;
    }

    return run(() => action(resource), fallback);
  };

  return { run, runWithResource };
}

/**
 * Pipes a hardware data stream through a disposal-guarded tap that updates value and error signals.
 */
export function tapHardwareStream<T>(
  source$: Observable<T>,
  options: TapHardwareStreamOptions<T>,
): Observable<T> {
  const { isDisposed, valueSignal, errorSignal } = options;

  return source$.pipe(
    tap({
      next: (value) => {
        if (!isDisposed()) {
          valueSignal.set(value);
        }
      },
      error: (err) => {
        if (!isDisposed()) {
          errorSignal.set(normalizeHardwareError(err));
        }
      },
    }),
  );
}
