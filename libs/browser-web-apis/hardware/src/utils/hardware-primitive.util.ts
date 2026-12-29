import type { WritableSignal } from '@angular/core';
import { defer, EMPTY, Observable, Subject, takeUntil, tap } from 'rxjs';

export interface HardwareLifecycleController {
  readonly isDisposed: () => boolean;
  scopeStream<T>(source$: Observable<T>): Observable<T>;
  stopStreams(): void;
  dispose(onDispose?: () => void | Promise<unknown>): void;
}

interface HardwareActionRunnerOptions {
  isSupported: () => boolean;
  isDisposed: () => boolean;
  errorSignal: WritableSignal<Error | null>;
  unsupportedMessage: string;
}

interface HardwareActionOptions<TResult> {
  onSuccess?: (result: TResult) => void;
  onDisposed?: (result: TResult) => void | Promise<unknown>;
}

interface HardwareResourceActionOptions<TResource, TResult> {
  onSuccess?: (result: TResult, resource: TResource) => void;
  onDisposed?: (result: TResult, resource: TResource) => void | Promise<unknown>;
}

interface HardwareActionRunner {
  run<TResult, TFallback>(
    action: () => Promise<TResult>,
    fallback: TFallback,
    actionOptions?: HardwareActionOptions<TResult>,
  ): Promise<TResult | TFallback>;
  runWithResource<TResource, TResult, TFallback>(
    resource: TResource | null | undefined,
    missingResourceMessage: string,
    action: (resource: TResource) => Promise<TResult>,
    fallback: TFallback,
    actionOptions?: HardwareResourceActionOptions<TResource, TResult>,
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

async function runSafeTeardownAsync(teardown: () => void | Promise<unknown>): Promise<void> {
  try {
    await teardown();
  } catch {
    // Ignore teardown errors to avoid unhandled rejections during cleanup
  }
}

/**
 * Executes a synchronous or asynchronous teardown callback while suppressing both
 * synchronous throws and rejected promises.
 */
export function runSafeTeardown(teardown: () => void | Promise<unknown>): void {
  try {
    const result = teardown();
    if (
      result !== null &&
      result !== undefined &&
      typeof (result as PromiseLike<unknown>).then === 'function'
    ) {
      void Promise.resolve(result).catch(() => undefined);
    }
  } catch {
    // Ignore teardown errors to avoid unhandled rejections during cleanup
  }
}

/**
 * Creates a shared lifecycle controller that coordinates stream cancellation,
 * disposal state, and safe async teardown for hardware signal primitives.
 */
export function createHardwareLifecycle(): HardwareLifecycleController {
  const streamStop$ = new Subject<void>();
  let disposed = false;

  const isDisposed = (): boolean => disposed;

  const scopeStream = <T>(source$: Observable<T>): Observable<T> =>
    defer(() => (disposed ? EMPTY : source$.pipe(takeUntil(streamStop$))));

  const stopStreams = (): void => {
    if (!disposed) {
      streamStop$.next();
    }
  };

  const dispose = (onDispose?: () => void | Promise<unknown>): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    streamStop$.next();
    streamStop$.complete();
    if (onDispose) {
      runSafeTeardown(onDispose);
    }
  };

  return {
    isDisposed,
    scopeStream,
    stopStreams,
    dispose,
  };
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
    actionOptions?: HardwareActionOptions<TResult>,
  ): Promise<TResult | TFallback> => {
    if (isDisposed()) {
      return fallback;
    }

    if (!isSupported()) {
      errorSignal.set(new Error(unsupportedMessage));
      return fallback;
    }

    errorSignal.set(null);
    try {
      const result = await action();
      if (isDisposed()) {
        if (actionOptions?.onDisposed) {
          await runSafeTeardownAsync(() => actionOptions.onDisposed?.(result));
        }
        return fallback;
      }
      actionOptions?.onSuccess?.(result);
      return result;
    } catch (err) {
      if (!isDisposed()) {
        errorSignal.set(normalizeHardwareError(err));
      }
      return fallback;
    }
  };

  const runWithResource = async <TResource, TResult, TFallback>(
    resource: TResource | null | undefined,
    missingResourceMessage: string,
    action: (resource: TResource) => Promise<TResult>,
    fallback: TFallback,
    actionOptions?: HardwareResourceActionOptions<TResource, TResult>,
  ): Promise<TResult | TFallback> => {
    if (isDisposed()) {
      return fallback;
    }

    if (resource === null || resource === undefined) {
      errorSignal.set(new Error(missingResourceMessage));
      return fallback;
    }

    return run(
      () => action(resource),
      fallback,
      actionOptions
        ? {
            onSuccess: actionOptions.onSuccess
              ? (result) => actionOptions.onSuccess?.(result, resource)
              : undefined,
            onDisposed: actionOptions.onDisposed
              ? (result) => actionOptions.onDisposed?.(result, resource)
              : undefined,
          }
        : undefined,
    );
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
