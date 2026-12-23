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
export function rxMutationSignal<TInput, TResult, TError = unknown>(
  mutationFn: (input: TInput, context: MutationContext) => RxMutationResult<TResult>,
  options?: MutationSignalOptions<TResult, TError>,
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

  const handleSuccess = (result: TResult): void => {
    valueSig.set(result);
    statusSig.set('success');
    options?.onSuccess?.(result);
    options?.onSettled?.(result, undefined);
  };

  const handleError = (err: unknown): void => {
    const typedError = err as TError;
    errorSig.set(typedError);
    statusSig.set('error');
    options?.onError?.(typedError);
    options?.onSettled?.(undefined, typedError);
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

    let source: RxMutationResult<TResult>;
    try {
      source = mutationFn(input as TInput, { signal: controller.signal });
    } catch (err) {
      if (activeController === controller) {
        activeController = null;
      }
      if (!isDestroyed && requestId === currentRequestId && !controller.signal.aborted) {
        handleError(err);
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

        const isStale = (): boolean =>
          isDestroyed || requestId !== currentRequestId || controller.signal.aborted;

        const sub = source.subscribe({
          next: (val) => {
            if (isStale()) {
              return;
            }
            hasValue = true;
            handleSuccess(val);
            resolveOnce(val);
          },
          error: (err: unknown) => {
            cleanupCurrent();
            if (isStale()) {
              resolveOnce(undefined);
              return;
            }
            handleError(err);
            resolveOnce(undefined);
          },
          complete: () => {
            cleanupCurrent();
            if (!hasValue && !isStale()) {
              handleSuccess(undefined as TResult);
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
        if (isDestroyed || requestId !== currentRequestId || controller.signal.aborted) {
          return undefined;
        }
        handleSuccess(result);
        return result;
      },
      (err: unknown) => {
        if (activeController === controller) {
          activeController = null;
        }
        if (isDestroyed || requestId !== currentRequestId || controller.signal.aborted) {
          return undefined;
        }
        handleError(err);
        return undefined;
      },
    );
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
