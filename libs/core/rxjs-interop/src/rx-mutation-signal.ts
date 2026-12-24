import {
  assertInInjectionContext,
  computed,
  DestroyRef,
  inject,
  runInInjectionContext,
  signal,
} from '@angular/core';
import {
  injectPlatform,
  type MutationContext,
  type MutationSignal,
  type MutationSignalOptions,
  type MutationStatus,
} from '@angular-helpers/core';
import { isObservable, type Observable, type Subscription } from 'rxjs';

export type RxMutationResult<TResult> = Observable<TResult> | Promise<TResult>;

function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

/**
 * Wraps an imperative async workflow returning an RxJS `Observable<TResult>` or `Promise<TResult>`
 * with reactive Angular signals (`status`, `isPending`, `value`, `error`) and automatic cancellation.
 *
 * Calling `mutate()` while a previous request is in flight, calling `reset()`, or destroying
 * the owning `DestroyRef` unsubscribes from the active `Observable` (aborting underlying
 * `HttpClient` requests) and aborts the active `AbortSignal`.
 *
 * Safe for SSR: skips mutation execution when not running in a browser platform.
 */
export function rxMutationSignal<TInput, TResult, TError = unknown, TContext = unknown>(
  mutationFn: (input: TInput, context: MutationContext) => RxMutationResult<TResult>,
  options?: MutationSignalOptions<TResult, TError, TInput, TContext>,
): MutationSignal<TInput, TResult, TError> {
  const injector = options?.injector;
  if (!injector) {
    assertInInjectionContext(rxMutationSignal);
  }

  const executeInContext = <R>(fn: () => R): R => {
    if (injector) {
      return runInInjectionContext(injector, fn);
    }
    return fn();
  };

  const platform = executeInContext(() => injectPlatform());
  const destroyRef = executeInContext(() => inject(DestroyRef));

  const statusSig = signal<MutationStatus>('idle');
  const valueSig = signal<TResult | undefined>(
    options?.initialValue,
    options?.equal ? { equal: options.equal } : undefined,
  );
  const errorSig = signal<TError | undefined>(undefined);
  const isPending = computed(() => statusSig() === 'pending');

  let currentRequestId = 0;
  let isDestroyed = false;
  let activeController: AbortController | null = null;
  let activeSubscription: Subscription | null = null;
  let cancelPendingPromise: (() => void) | null = null;

  const cancelActive = (): void => {
    if (activeSubscription) {
      const sub = activeSubscription;
      activeSubscription = null;
      sub.unsubscribe();
    }
    if (activeController) {
      const controller = activeController;
      activeController = null;
      controller.abort();
    }
    if (cancelPendingPromise) {
      const cancel = cancelPendingPromise;
      cancelPendingPromise = null;
      cancel();
    }
  };

  destroyRef.onDestroy(() => {
    isDestroyed = true;
    currentRequestId += 1;
    cancelActive();
  });

  const handleSuccess = (result: TResult, input: TInput, context: TContext | undefined): void => {
    valueSig.set(result);
    statusSig.set('success');
    const onSuccess = options?.onSuccess;
    if (onSuccess) {
      if (options?.onMutate || onSuccess.length > 1) {
        onSuccess(result, input, context);
      } else {
        (onSuccess as (value: TResult) => void)(result);
      }
    }
    const onSettled = options?.onSettled;
    if (onSettled) {
      if (options?.onMutate || onSettled.length > 2) {
        onSettled(result, undefined, input, context);
      } else {
        (onSettled as (value: TResult | undefined, error: TError | undefined) => void)(
          result,
          undefined,
        );
      }
    }
  };

  const handleError = (err: unknown, input: TInput, context: TContext | undefined): void => {
    const typedError = err as TError;
    errorSig.set(typedError);
    statusSig.set('error');
    const onError = options?.onError;
    if (onError) {
      if (options?.onMutate || onError.length > 1) {
        onError(typedError, input, context);
      } else {
        (onError as (error: TError) => void)(typedError);
      }
    }
    const onSettled = options?.onSettled;
    if (onSettled) {
      if (options?.onMutate || onSettled.length > 2) {
        onSettled(undefined, typedError, input, context);
      } else {
        (onSettled as (value: TResult | undefined, error: TError | undefined) => void)(
          undefined,
          typedError,
        );
      }
    }
  };

  const executeMutationFn = (
    typedInput: TInput,
    rollbackContext: TContext | undefined,
    requestId: number,
    controller: AbortController,
  ): Promise<TResult | undefined> => {
    const isStale = (): boolean =>
      isDestroyed || requestId !== currentRequestId || controller.signal.aborted;

    let source: RxMutationResult<TResult>;
    try {
      source = mutationFn(typedInput, { signal: controller.signal });
    } catch (err) {
      if (activeController === controller) {
        activeController = null;
      }
      if (!isStale()) {
        handleError(err, typedInput, rollbackContext);
      }
      return Promise.resolve(undefined);
    }

    if (isObservable(source)) {
      return new Promise<TResult | undefined>((resolve) => {
        let settled = false;
        let hasValue = false;
        let finished = false;
        const subRef: { current: Subscription | null } = { current: null };

        const resolveOnce = (value: TResult | undefined): void => {
          if (!settled) {
            settled = true;
            resolve(value);
          }
        };

        const cancelThis = (): void => {
          resolveOnce(undefined);
        };

        const cleanupCurrent = (): void => {
          finished = true;
          if (activeController === controller) {
            activeController = null;
          }
          if (subRef.current && activeSubscription === subRef.current) {
            activeSubscription = null;
          }
          if (cancelPendingPromise === cancelThis) {
            cancelPendingPromise = null;
          }
        };

        cancelPendingPromise = cancelThis;

        const sub = source.subscribe({
          next: (val) => {
            if (isStale()) {
              return;
            }
            hasValue = true;
            handleSuccess(val, typedInput, rollbackContext);
            resolveOnce(val);
          },
          error: (err: unknown) => {
            cleanupCurrent();
            if (isStale()) {
              resolveOnce(undefined);
              return;
            }
            handleError(err, typedInput, rollbackContext);
            resolveOnce(undefined);
          },
          complete: () => {
            cleanupCurrent();
            if (!hasValue && !isStale()) {
              handleSuccess(undefined as TResult, typedInput, rollbackContext);
            }
            resolveOnce(undefined);
          },
        });

        subRef.current = sub;
        if (!finished) {
          activeSubscription = sub;
        }
      });
    }

    return Promise.resolve(source).then(
      (result) => {
        if (activeController === controller) {
          activeController = null;
        }
        if (isStale()) {
          return undefined;
        }
        handleSuccess(result, typedInput, rollbackContext);
        return result;
      },
      (err: unknown) => {
        if (activeController === controller) {
          activeController = null;
        }
        if (isStale()) {
          return undefined;
        }
        handleError(err, typedInput, rollbackContext);
        return undefined;
      },
    );
  };

  const mutate = (input?: TInput): Promise<TResult | undefined> => {
    if (isDestroyed || !platform.isBrowser) {
      return Promise.resolve(undefined);
    }

    cancelActive();
    const requestId = ++currentRequestId;
    const controller = new AbortController();
    activeController = controller;
    statusSig.set('pending');
    errorSig.set(undefined);

    const typedInput = input as TInput;
    const isStale = (): boolean =>
      isDestroyed || requestId !== currentRequestId || controller.signal.aborted;

    if (!options?.onMutate) {
      return executeMutationFn(typedInput, undefined, requestId, controller);
    }

    let maybeContext: TContext | Promise<TContext>;
    try {
      maybeContext = options.onMutate(typedInput);
    } catch (err) {
      if (activeController === controller) {
        activeController = null;
      }
      if (!isStale()) {
        handleError(err, typedInput, undefined);
      }
      return Promise.resolve(undefined);
    }

    if (!isPromiseLike<TContext>(maybeContext)) {
      if (isStale()) {
        return Promise.resolve(undefined);
      }
      return executeMutationFn(typedInput, maybeContext, requestId, controller);
    }

    return new Promise<TResult | undefined>((resolve) => {
      let settled = false;
      const resolveOnce = (value: TResult | undefined): void => {
        if (!settled) {
          settled = true;
          resolve(value);
        }
      };

      const cancelThis = (): void => {
        resolveOnce(undefined);
      };
      cancelPendingPromise = cancelThis;

      Promise.resolve(maybeContext).then(
        (rollbackContext) => {
          if (cancelPendingPromise === cancelThis) {
            cancelPendingPromise = null;
          }
          if (isStale()) {
            resolveOnce(undefined);
            return;
          }
          executeMutationFn(typedInput, rollbackContext, requestId, controller).then(
            (res) => resolveOnce(res),
            () => resolveOnce(undefined),
          );
        },
        (err: unknown) => {
          if (cancelPendingPromise === cancelThis) {
            cancelPendingPromise = null;
          }
          if (activeController === controller) {
            activeController = null;
          }
          if (!isStale()) {
            handleError(err, typedInput, undefined);
          }
          resolveOnce(undefined);
        },
      );
    });
  };

  const reset = (): void => {
    currentRequestId += 1;
    cancelActive();
    statusSig.set('idle');
    valueSig.set(options?.initialValue);
    errorSig.set(undefined);
  };

  return {
    status: statusSig.asReadonly(),
    isPending,
    value: valueSig.asReadonly(),
    error: errorSig.asReadonly(),
    mutate: mutate as MutationSignal<TInput, TResult, TError>['mutate'],
    reset,
  };
}
