import {
  computed,
  DestroyRef,
  effect,
  inject,
  type Signal,
  signal,
  TransferState,
  untracked,
  type ValueEqualityFn,
} from '@angular/core';
import { injectPlatform } from '../utils/platform';
import { assertInjector, type InjectorOptions } from './assert-injector';
import { ɵreadTransferState, ɵwriteTransferState } from './transfer-state-signal';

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
}

interface NormalizedTransferStateConfig<T> {
  readonly keyFn: () => string;
  readonly removeOnRead: boolean;
  readonly serialize?: (value: T) => unknown;
  readonly deserialize?: (raw: unknown) => T;
}

function normalizeTransferStateConfig<T>(
  config: DerivedAsyncTransferStateConfig<T> | undefined,
): NormalizedTransferStateConfig<T> | null {
  if (config === undefined) {
    return null;
  }
  if (typeof config === 'string') {
    return { keyFn: () => config, removeOnRead: true };
  }
  if (typeof config === 'function') {
    return { keyFn: config, removeOnRead: true };
  }
  const { key, removeOnRead = true, serialize, deserialize } = config;
  return {
    keyFn: typeof key === 'function' ? key : () => key,
    removeOnRead,
    serialize,
    deserialize,
  };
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
    const platform = injectPlatform();
    const initialValue = options?.initialValue;
    const transferConfig = normalizeTransferStateConfig(options?.transferState);
    const signalOptions = options?.equal
      ? { equal: options.equal as ValueEqualityFn<T | undefined> }
      : undefined;

    const valueSig = signal<T | undefined>(initialValue, signalOptions);
    const statusSig = signal<DerivedAsyncStatus>('idle');
    const errorSig = signal<TError | undefined>(undefined);
    const isLoading = computed(() => statusSig() === 'loading');

    if (!platform.isBrowser && !transferConfig) {
      return {
        value: valueSig.asReadonly(),
        status: statusSig.asReadonly(),
        isLoading,
        error: errorSig.asReadonly(),
      };
    }

    const transferState = transferConfig ? inject(TransferState, { optional: true }) : null;
    const destroyRef = inject(DestroyRef);
    const keepPreviousValue = options?.keepPreviousValue ?? true;

    let currentRunId = 0;
    let isDestroyed = false;
    let activeController: AbortController | null = null;
    let lastResolvedValue: T | undefined = initialValue;
    let skipHydratedRun = false;
    let hydratedKey: string | undefined;

    if (platform.isBrowser && transferConfig && transferState) {
      const initialTransferKey = untracked(() => transferConfig.keyFn());
      const hydrated = ɵreadTransferState<T, unknown>(transferState, initialTransferKey, {
        removeOnRead: transferConfig.removeOnRead,
        deserialize: transferConfig.deserialize,
      });
      if (hydrated.hit) {
        lastResolvedValue = hydrated.value;
        valueSig.set(hydrated.value);
        statusSig.set('resolved');
        skipHydratedRun = true;
        hydratedKey = initialTransferKey;
      }
    }

    const writeServerTransferState = (transferKey: string | undefined, value: T): void => {
      if (!platform.isServer || !transferConfig || transferKey === undefined) {
        return;
      }
      ɵwriteTransferState<T, unknown>(transferState, transferKey, value, {
        serialize: transferConfig.serialize,
      });
    };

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

      const currentTransferKey = transferConfig ? transferConfig.keyFn() : undefined;
      if (skipHydratedRun) {
        skipHydratedRun = false;
        if (currentTransferKey === hydratedKey) {
          return;
        }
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
              writeServerTransferState(currentTransferKey, resolved);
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
          writeServerTransferState(currentTransferKey, result);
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
