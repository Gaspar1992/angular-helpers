import {
  computed,
  DestroyRef,
  effect,
  inject,
  signal,
  TransferState,
  untracked,
  type ValueEqualityFn,
} from '@angular/core';
import {
  assertInjector,
  injectPlatform,
  ɵreadTransferState,
  ɵwriteTransferState,
  type DerivedAsyncOptions,
  type DerivedAsyncOptionsWithInitial,
  type DerivedAsyncSignal,
  type DerivedAsyncStatus,
  type DerivedAsyncTransferStateConfig,
} from '@angular-helpers/core';
import {
  catchError,
  concatMap,
  defer,
  EMPTY,
  exhaustMap,
  finalize,
  from,
  isObservable,
  mergeMap,
  type Observable,
  type OperatorFunction,
  Subject,
  switchMap,
  tap,
} from 'rxjs';

export type RxDerivedAsyncBehavior = 'switch' | 'concat' | 'merge' | 'exhaust';

export type RxDerivedAsyncSource<T> = Observable<T> | Promise<T> | T;

export interface RxDerivedAsyncContext<T> {
  /** Previously resolved value (or `initialValue` / `undefined` before the first resolution). */
  readonly previousValue: T | undefined;
}

export type RxDerivedAsyncComputation<T> = (
  context: RxDerivedAsyncContext<T>,
) => RxDerivedAsyncSource<T>;

export interface RxDerivedAsyncOptions<T, TError = unknown> extends DerivedAsyncOptions<T, TError> {
  /**
   * Flattening strategy when tracked signals emit before the previous async source completes:
   * - `'switch'` (default): Unsubscribe from the previous source and subscribe to the latest.
   * - `'concat'`: Queue new sources and subscribe to them sequentially after the current completes.
   * - `'merge'`: Subscribe to all sources concurrently and emit values as they arrive.
   * - `'exhaust'`: Ignore new triggers while an inner source is still active.
   */
  behavior?: RxDerivedAsyncBehavior;
}

export interface RxDerivedAsyncOptionsWithInitial<
  T,
  TError = unknown,
> extends DerivedAsyncOptionsWithInitial<T, TError> {
  /**
   * Flattening strategy when tracked signals emit before the previous async source completes.
   * Default: `'switch'`.
   */
  behavior?: RxDerivedAsyncBehavior;
}

interface NormalizedRxTransferStateConfig<T> {
  readonly keyFn: () => string;
  readonly removeOnRead: boolean;
  readonly serialize?: (value: T) => unknown;
  readonly deserialize?: (raw: unknown) => T;
}

function normalizeTransferStateConfig<T>(
  config: DerivedAsyncTransferStateConfig<T> | undefined,
): NormalizedRxTransferStateConfig<T> | null {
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

function getFlatteningOperator<T>(
  behavior: RxDerivedAsyncBehavior,
): OperatorFunction<Observable<T>, T> {
  switch (behavior) {
    case 'concat':
      return concatMap((inner$) => inner$);
    case 'merge':
      return mergeMap((inner$) => inner$);
    case 'exhaust':
      return exhaustMap((inner$) => inner$);
    case 'switch':
    default:
      return switchMap((inner$) => inner$);
  }
}

/**
 * Derives reactive signal state from an RxJS `Observable`, `Promise`, or synchronous value
 * with configurable flattening behavior (`'switch'`, `'concat'`, `'merge'`, `'exhaust'`).
 *
 * Automatically manages subscriptions and unsubscribes on re-trigger (when using `'switch'`)
 * or when `DestroyRef` tears down.
 *
 * Safe for SSR: skips subscriptions and effect scheduling on the server and returns
 * `initialValue` cleanly unless `transferState` is configured, in which case resolved values
 * are serialized on the server and hydrated synchronously in the browser.
 */
export function rxDerivedAsync<T, TError = unknown>(
  computation: RxDerivedAsyncComputation<T>,
  options: RxDerivedAsyncOptionsWithInitial<T, TError>,
): DerivedAsyncSignal<T, TError>;

/**
 * Derives reactive signal state from an RxJS `Observable`, `Promise`, or synchronous value
 * with configurable flattening behavior (`'switch'`, `'concat'`, `'merge'`, `'exhaust'`).
 *
 * Automatically manages subscriptions and unsubscribes on re-trigger (when using `'switch'`)
 * or when `DestroyRef` tears down.
 *
 * Safe for SSR: skips subscriptions and effect scheduling on the server and returns
 * `undefined` cleanly unless `transferState` is configured, in which case resolved values
 * are serialized on the server and hydrated synchronously in the browser.
 */
export function rxDerivedAsync<T, TError = unknown>(
  computation: RxDerivedAsyncComputation<T>,
  options?: RxDerivedAsyncOptions<T, TError>,
): DerivedAsyncSignal<T | undefined, TError>;

export function rxDerivedAsync<T, TError = unknown>(
  computation: RxDerivedAsyncComputation<T>,
  options?: (RxDerivedAsyncOptions<T, TError> | RxDerivedAsyncOptionsWithInitial<T, TError>) & {
    initialValue?: T;
  },
): DerivedAsyncSignal<T | undefined, TError> {
  return assertInjector(rxDerivedAsync, options?.injector, () => {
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
    const behavior: RxDerivedAsyncBehavior = options?.behavior ?? 'switch';
    const keepPreviousValue = options?.keepPreviousValue ?? true;

    let isDestroyed = false;
    let activeCount = 0;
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

    const triggers$ = new Subject<Observable<T>>();
    const subscription = untracked(() =>
      triggers$.pipe(getFlatteningOperator<T>(behavior)).subscribe(),
    );

    destroyRef.onDestroy(() => {
      isDestroyed = true;
      subscription.unsubscribe();
      triggers$.complete();
    });

    const wrapAsyncSource = (
      source$: Observable<T>,
      transferKey: string | undefined,
    ): Observable<T> =>
      defer(() => {
        if (isDestroyed) {
          return EMPTY;
        }

        let hasEmitted = false;
        let terminated = false;
        activeCount += 1;

        if (!keepPreviousValue) {
          valueSig.set(initialValue);
        }
        errorSig.set(undefined);
        statusSig.set('loading');

        const markInactive = (): void => {
          if (!terminated) {
            terminated = true;
            activeCount = Math.max(0, activeCount - 1);
          }
        };

        return source$.pipe(
          tap({
            next: (val) => {
              if (isDestroyed) {
                return;
              }
              hasEmitted = true;
              lastResolvedValue = val;
              valueSig.set(val);
              errorSig.set(undefined);
              statusSig.set('resolved');
              writeServerTransferState(transferKey, val);
            },
            complete: () => {
              markInactive();
              if (!isDestroyed && activeCount === 0 && !hasEmitted && statusSig() === 'loading') {
                statusSig.set('resolved');
              }
            },
          }),
          catchError((err: unknown) => {
            markInactive();
            if (!isDestroyed) {
              errorSig.set(err as TError);
              statusSig.set('error');
            }
            return EMPTY;
          }),
          finalize(() => {
            markInactive();
          }),
        );
      });

    effect(() => {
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

      let source: RxDerivedAsyncSource<T>;
      try {
        source = computation({ previousValue: lastResolvedValue });
      } catch (err) {
        untracked(() => {
          if (isDestroyed) {
            return;
          }
          triggers$.next(
            defer(() => {
              if (!isDestroyed) {
                errorSig.set(err as TError);
                statusSig.set('error');
              }
              return EMPTY;
            }),
          );
        });
        return;
      }

      untracked(() => {
        if (isDestroyed) {
          return;
        }

        if (isObservable(source)) {
          triggers$.next(wrapAsyncSource(source, currentTransferKey));
        } else if (isPromiseLike<T>(source)) {
          triggers$.next(wrapAsyncSource(from(source), currentTransferKey));
        } else {
          triggers$.next(
            defer(() => {
              if (!isDestroyed) {
                lastResolvedValue = source;
                valueSig.set(source);
                errorSig.set(undefined);
                statusSig.set('resolved');
                writeServerTransferState(currentTransferKey, source);
              }
              return EMPTY;
            }),
          );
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
