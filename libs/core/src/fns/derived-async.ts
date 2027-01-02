import {
  DestroyRef,
  effect,
  inject,
  type Signal,
  untracked,
  type ValueEqualityFn,
} from '@angular/core';
import { assertInjector, type InjectorOptions } from './assert-injector';
import { ɵisPromiseLike, ɵsetupDerivedAsyncHydration } from './derived-async-hydration';

export type DerivedAsyncStatus = 'idle' | 'loading' | 'resolved' | 'error';

export interface DerivedAsyncContext<T> {
  /** AbortSignal aborted when tracked signals change or `DestroyRef` tears down. */
  readonly signal: AbortSignal;
  /** Previously resolved value (or `initialValue` / `undefined` before the first resolution). */
  readonly previousValue: T | undefined;
}

export type DerivedAsyncComputation<T> = (context: DerivedAsyncContext<T>) => T | Promise<T>;

/**
 * Configuration options for transferring `derivedAsync` / `rxDerivedAsync` values across SSR hydration.
 */
export interface DerivedAsyncTransferStateOptions<T> {
  /**
   * Unique `TransferState` key, or a reactive function computing the key from tracked signals.
   * Using a reactive key function lets the hydrated browser signal skip the initial computation
   * while still re-executing when tracked dependencies change.
   */
  readonly key: string | (() => string);
  /**
   * Whether to remove the key from `TransferState` after hydrating in the browser.
   * Default: `true`.
   */
  readonly removeOnRead?: boolean;
  /** Custom serializer invoked on the server before storing into `TransferState`. */
  readonly serialize?: (value: T) => unknown;
  /** Custom deserializer invoked in the browser after reading from `TransferState`. */
  readonly deserialize?: (raw: unknown) => T;
}

/**
 * Shorthand string key, reactive key function, or full options object for `TransferState` hydration.
 */
export type DerivedAsyncTransferStateConfig<T> =
  | string
  | (() => string)
  | DerivedAsyncTransferStateOptions<T>;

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
  /**
   * Optional Angular `TransferState` configuration for carrying server-resolved values across
   * SSR hydration without repeating the initial request in the browser.
   * When omitted, SSR remains idle and returns `initialValue` (or `undefined`).
   */
  transferState?: DerivedAsyncTransferStateConfig<T>;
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
  /** Imperatively re-executes the async computation. */
  reload(): void;
}

/**
 * Derives reactive signal state from a synchronous or `Promise`-returning computation.
 *
 * Signals read synchronously inside `computation` are tracked automatically. When any tracked
 * signal changes or `DestroyRef` tears down, any in-flight `AbortSignal` is aborted and late
 * settlements from superseded runs are ignored.
 *
 * Safe for SSR: skips async execution on the server and returns `initialValue` cleanly unless
 * `transferState` is configured, in which case resolved values are serialized on the server
 * and hydrated synchronously in the browser without repeating the initial request.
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
 * Safe for SSR: skips async execution on the server and returns `undefined` cleanly unless
 * `transferState` is configured, in which case resolved values are serialized on the server
 * and hydrated synchronously in the browser without repeating the initial request.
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
    const hydration = ɵsetupDerivedAsyncHydration<T, TError>(options);
    if (!hydration.shouldRun) {
      return hydration.state;
    }

    const { valueSig, statusSig, errorSig, initialValue } = hydration;
    const destroyRef = inject(DestroyRef);
    const keepPreviousValue = options?.keepPreviousValue ?? true;

    let currentRunId = 0;
    let isDestroyed = false;
    let activeController: AbortController | null = null;
    let lastResolvedValue = hydration.initialResolvedValue;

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

      const { skip, transferKey: currentTransferKey } = hydration.resolveEffectRun();
      if (skip) {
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

        if (ɵisPromiseLike<T>(result)) {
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
              hydration.writeServerTransferState(currentTransferKey, resolved);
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
          hydration.writeServerTransferState(currentTransferKey, result);
        }
      });
    });

    return hydration.state;
  });
}
