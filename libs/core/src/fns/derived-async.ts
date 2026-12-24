import {
  computed,
  DestroyRef,
  effect,
  inject,
  type Signal,
  signal,
  untracked,
  type ValueEqualityFn,
} from '@angular/core';
import { injectPlatform } from '../utils/platform';
import { assertInjector, type InjectorOptions } from './assert-injector';

export type DerivedAsyncStatus = 'idle' | 'loading' | 'resolved' | 'error';

export interface DerivedAsyncContext<T> {
  /** AbortSignal aborted when tracked signals change or `DestroyRef` tears down. */
  readonly signal: AbortSignal;
  /** Previously resolved value (or `initialValue` / `undefined` before the first resolution). */
  readonly previousValue: T | undefined;
}

export type DerivedAsyncComputation<T> = (context: DerivedAsyncContext<T>) => T | Promise<T>;

export interface DerivedAsyncOptions<T, TError = unknown> extends InjectorOptions {
  /** Optional initial value returned before the first resolution and in SSR contexts. */
  initialValue?: T;
  /** Custom equality comparator for the `value` signal. */
  equal?: ValueEqualityFn<T | undefined>;
  /**
   * Whether to retain the previous resolved value while a new async computation is loading.
   * When `false`, `value` resets to `initialValue` (or `undefined`) while loading.
   * Default: `true`.
   */
  keepPreviousValue?: boolean;
  /** Phantom type anchor for error typing consistency. */
  readonly _errorType?: TError;
}

export interface DerivedAsyncOptionsWithInitial<T, TError = unknown> extends Omit<
  DerivedAsyncOptions<T, TError>,
  'initialValue' | 'equal'
> {
  /** Initial value returned before the first resolution and in SSR contexts. */
  initialValue: T;
  /** Custom equality comparator for the `value` signal. */
  equal?: ValueEqualityFn<T>;
}

export interface DerivedAsyncSignal<T, TError = unknown> {
  /** Current resolved value (or `initialValue` / `undefined`). */
  readonly value: Signal<T>;
  /** Current lifecycle status (`'idle' | 'loading' | 'resolved' | 'error'`). */
  readonly status: Signal<DerivedAsyncStatus>;
  /** Whether an async computation is currently in flight. */
  readonly isLoading: Signal<boolean>;
  /** Error thrown or rejected by the latest computation, if any. */
  readonly error: Signal<TError | undefined>;
}

function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

/**
 * Derives reactive signal state from a synchronous or `Promise`-returning computation.
 *
 * Signals read synchronously inside `computation` are tracked automatically. When any tracked
 * signal changes or `DestroyRef` tears down, any in-flight `AbortSignal` is aborted and late
 * settlements from superseded runs are ignored.
 *
 * Safe for SSR: skips async execution on the server and returns `initialValue` cleanly.
 */
export function derivedAsync<T, TError = unknown>(
  computation: DerivedAsyncComputation<T>,
  options: DerivedAsyncOptionsWithInitial<T, TError>,
): DerivedAsyncSignal<T, TError>;

/**
 * Derives reactive signal state from a synchronous or `Promise`-returning computation.
 *
 * Signals read synchronously inside `computation` are tracked automatically. When any tracked
 * signal changes or `DestroyRef` tears down, any in-flight `AbortSignal` is aborted and late
 * settlements from superseded runs are ignored.
 *
 * Safe for SSR: skips async execution on the server and returns `undefined` cleanly.
 */
export function derivedAsync<T, TError = unknown>(
  computation: DerivedAsyncComputation<T>,
  options?: DerivedAsyncOptions<T, TError>,
): DerivedAsyncSignal<T | undefined, TError>;

export function derivedAsync<T, TError = unknown>(
  computation: DerivedAsyncComputation<T>,
  options?: (DerivedAsyncOptions<T, TError> | DerivedAsyncOptionsWithInitial<T, TError>) & {
    initialValue?: T;
  },
): DerivedAsyncSignal<T | undefined, TError> {
  return assertInjector(derivedAsync, options?.injector, () => {
    const platform = injectPlatform();
    const initialValue = options?.initialValue;
    const signalOptions = options?.equal
      ? { equal: options.equal as ValueEqualityFn<T | undefined> }
      : undefined;

    const valueSig = signal<T | undefined>(initialValue, signalOptions);
    const statusSig = signal<DerivedAsyncStatus>('idle');
    const errorSig = signal<TError | undefined>(undefined);
    const isLoading = computed(() => statusSig() === 'loading');

    if (!platform.isBrowser) {
      return {
        value: valueSig.asReadonly(),
        status: statusSig.asReadonly(),
        isLoading,
        error: errorSig.asReadonly(),
      };
    }

    const destroyRef = inject(DestroyRef);
    const keepPreviousValue = options?.keepPreviousValue ?? true;

    let currentRunId = 0;
    let isDestroyed = false;
    let activeController: AbortController | null = null;
    let lastResolvedValue: T | undefined = initialValue;

    const abortActive = (): void => {
      if (activeController) {
        const controller = activeController;
        activeController = null;
        controller.abort();
      }
    };

    destroyRef.onDestroy(() => {
      isDestroyed = true;
      currentRunId += 1;
      abortActive();
    });

    effect((onCleanup) => {
      if (isDestroyed) {
        return;
      }

      const runId = ++currentRunId;
      const controller = new AbortController();
      activeController = controller;

      onCleanup(() => {
        if (activeController === controller) {
          activeController = null;
        }
        controller.abort();
      });

      let result: T | Promise<T>;
      try {
        result = computation({
          signal: controller.signal,
          previousValue: lastResolvedValue,
        });
      } catch (err) {
        untracked(() => {
          if (activeController === controller) {
            activeController = null;
          }
          if (isDestroyed || runId !== currentRunId || controller.signal.aborted) {
            return;
          }
          errorSig.set(err as TError);
          statusSig.set('error');
        });
        return;
      }

      untracked(() => {
        if (isDestroyed || runId !== currentRunId || controller.signal.aborted) {
          return;
        }

        if (isPromiseLike<T>(result)) {
          if (!keepPreviousValue) {
            valueSig.set(initialValue);
          }
          errorSig.set(undefined);
          statusSig.set('loading');

          Promise.resolve(result).then(
            (resolved) => {
              if (activeController === controller) {
                activeController = null;
              }
              if (isDestroyed || runId !== currentRunId || controller.signal.aborted) {
                return;
              }
              lastResolvedValue = resolved;
              valueSig.set(resolved);
              errorSig.set(undefined);
              statusSig.set('resolved');
            },
            (err: unknown) => {
              if (activeController === controller) {
                activeController = null;
              }
              if (isDestroyed || runId !== currentRunId || controller.signal.aborted) {
                return;
              }
              errorSig.set(err as TError);
              statusSig.set('error');
            },
          );
        } else {
          if (activeController === controller) {
            activeController = null;
          }
          lastResolvedValue = result;
          valueSig.set(result);
          errorSig.set(undefined);
          statusSig.set('resolved');
        }
      });
    });

    return {
      value: valueSig.asReadonly(),
      status: statusSig.asReadonly(),
      isLoading,
      error: errorSig.asReadonly(),
    };
  });
}
