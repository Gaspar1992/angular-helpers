import {
  assertInInjectionContext,
  computed,
  DestroyRef,
  inject,
  Injector,
  runInInjectionContext,
  type Signal,
  signal,
  type ValueEqualityFn,
} from '@angular/core';
import { injectPlatform } from '../utils/platform';

export type MutationStatus = 'idle' | 'pending' | 'success' | 'error';

export interface MutationContext {
  /** AbortSignal aborted when the request is superseded, `reset()` runs, or `DestroyRef` tears down. */
  readonly signal: AbortSignal;
}

export interface MutationSignalOptions<
  TResult,
  TError = unknown,
  TInput = unknown,
  TContext = unknown,
> {
  /** Optional injector used when called outside an injection context. */
  injector?: Injector;
  /** When `true`, skips execution on non-browser platforms (SSR). Defaults to `false`. */
  browserOnly?: boolean;
  /** Optional initial value before any mutation succeeds and after `reset()`. */
  initialValue?: TResult;
  /** Optional equality comparator for the `value` signal. */
  equal?: ValueEqualityFn<TResult | undefined>;
  /**
   * Optional callback invoked before `mutationFn` runs.
   * Ideal for applying optimistic updates and returning a rollback snapshot (`TContext`).
   * May return a synchronous value or a `Promise<TContext>`.
   */
  onMutate?: (input: TInput) => TContext | Promise<TContext>;
  /** Optional callback invoked when the latest mutation resolves. */
  onSuccess?: (value: TResult, input: TInput, context: NoInfer<TContext> | undefined) => void;
  /** Optional callback invoked when the latest mutation rejects. */
  onError?: (error: TError, input: TInput, context: NoInfer<TContext> | undefined) => void;
  /** Optional callback invoked when the latest mutation settles. */
  onSettled?: (
    value: TResult | undefined,
    error: TError | undefined,
    input: TInput,
    context: NoInfer<TContext> | undefined,
  ) => void;
}

export interface MutationCallOptions<
  TResult,
  TError = unknown,
  TInput = unknown,
  TContext = unknown,
> {
  /** Optional callback invoked when this mutation call resolves. */
  onSuccess?: (value: TResult, input: TInput, context: TContext | undefined) => void;
  /** Optional callback invoked when this mutation call rejects. */
  onError?: (error: TError, input: TInput, context: TContext | undefined) => void;
  /** Optional callback invoked when this mutation call settles. */
  onSettled?: (
    value: TResult | undefined,
    error: TError | undefined,
    input: TInput,
    context: TContext | undefined,
  ) => void;
}

export interface MutationSignal<TInput, TResult, TError = unknown, TContext = unknown> {
  /** Current lifecycle status of the mutation. */
  readonly status: Signal<MutationStatus>;
  /** Whether the latest mutation is currently in flight. */
  readonly isPending: Signal<boolean>;
  /** Last resolved result (or `initialValue` / `undefined`). */
  readonly value: Signal<TResult | undefined>;
  /** Error thrown by the latest failed mutation, if any. */
  readonly error: Signal<TError | undefined>;
  /** Input passed to the latest mutation call, or `undefined` before any call or after `reset()`. */
  readonly variables: Signal<TInput | undefined>;
  /** Triggers the async mutation and returns the resolved result or `undefined` if failed/stale. */
  readonly mutate: (
    ...args: TInput extends void
      ? [input?: TInput, options?: MutationCallOptions<TResult, TError, TInput, TContext>]
      : [input: TInput, options?: MutationCallOptions<TResult, TError, TInput, TContext>]
  ) => Promise<TResult | undefined>;
  /** Cancels tracking of any in-flight mutation and resets state to idle. */
  readonly reset: () => void;
}

function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

function awaitWithAbort<T>(
  promise: PromiseLike<T>,
  signal: AbortSignal,
): Promise<{ aborted: true } | { aborted: false; value: T }> {
  if (signal.aborted) {
    return Promise.resolve({ aborted: true });
  }
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      resolve({ aborted: true });
    };
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) {
          resolve({ aborted: true });
          return;
        }
        resolve({ aborted: false, value });
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) {
          resolve({ aborted: true });
          return;
        }
        reject(err);
      },
    );
  });
}

/**
 * Wraps an imperative async `Promise` workflow with reactive Angular signals (`status`,
 * `isPending`, `value`, `error`, `variables`) and automatic race-condition protection.
 *
 * Each `mutate()` invocation receives an optional `{ signal }` (`AbortSignal`) as its second
 * argument. Superseded in-flight requests and requests settling after `DestroyRef` teardown
 * or `reset()` are aborted and ignored so stale results or abort errors never overwrite newer state.
 *
 * Runs on both browser and server (SSR) platforms by default. Pass `{ browserOnly: true }`
 * to skip execution on non-browser platforms.
 */
export function mutationSignal<TInput, TResult, TError = unknown, TContext = unknown>(
  mutationFn: (input: TInput, context: MutationContext) => Promise<TResult>,
  options?: MutationSignalOptions<TResult, TError, TInput, TContext>,
): MutationSignal<TInput, TResult, TError, TContext> {
  const injector = options?.injector;
  const browserOnly = options?.browserOnly ?? false;
  if (!injector) {
    assertInInjectionContext(mutationSignal);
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
  const variablesSig = signal<TInput | undefined>(undefined);
  const isPending = computed(() => statusSig() === 'pending');

  let currentRequestId = 0;
  let isDestroyed = false;
  let activeController: AbortController | null = null;

  const abortActive = (): void => {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
  };

  destroyRef.onDestroy(() => {
    isDestroyed = true;
    currentRequestId += 1;
    abortActive();
  });

  const invokeSuccess = (result: TResult, input: TInput, context: TContext | undefined): void => {
    const onSuccess = options?.onSuccess;
    if (!onSuccess) {
      return;
    }
    if (options?.onMutate || onSuccess.length > 1) {
      onSuccess(result, input, context);
    } else {
      (onSuccess as (value: TResult) => void)(result);
    }
  };

  const invokeError = (typedError: TError, input: TInput, context: TContext | undefined): void => {
    const onError = options?.onError;
    if (!onError) {
      return;
    }
    if (options?.onMutate || onError.length > 1) {
      onError(typedError, input, context);
    } else {
      (onError as (error: TError) => void)(typedError);
    }
  };

  const invokeSettled = (
    result: TResult | undefined,
    typedError: TError | undefined,
    input: TInput,
    context: TContext | undefined,
  ): void => {
    const onSettled = options?.onSettled;
    if (!onSettled) {
      return;
    }
    if (options?.onMutate || onSettled.length > 2) {
      onSettled(result, typedError, input, context);
    } else {
      (onSettled as (value: TResult | undefined, error: TError | undefined) => void)(
        result,
        typedError,
      );
    }
  };

  const mutate = async (
    input?: TInput,
    callOptions?: MutationCallOptions<TResult, TError, TInput, TContext>,
  ): Promise<TResult | undefined> => {
    if (isDestroyed || (browserOnly && !platform.isBrowser)) {
      return undefined;
    }

    const onCallSuccess = callOptions?.onSuccess;
    const onCallError = callOptions?.onError;
    const onCallSettled = callOptions?.onSettled;

    abortActive();
    const requestId = ++currentRequestId;
    const controller = new AbortController();
    activeController = controller;
    const isCallActive = (): boolean =>
      !isDestroyed && requestId === currentRequestId && !controller.signal.aborted;

    const typedInput = input as TInput;
    variablesSig.set(typedInput);
    statusSig.set('pending');
    errorSig.set(undefined);

    let rollbackContext: TContext | undefined;

    if (options?.onMutate) {
      try {
        const maybeContext = options.onMutate(typedInput);
        if (isPromiseLike<TContext>(maybeContext)) {
          const outcome = await awaitWithAbort(maybeContext, controller.signal);
          if (outcome.aborted) {
            return undefined;
          }
          rollbackContext = outcome.value;
        } else {
          rollbackContext = maybeContext;
        }
      } catch (err) {
        if (activeController === controller) {
          activeController = null;
        }
        if (!isCallActive()) {
          return undefined;
        }

        const typedError = err as TError;
        errorSig.set(typedError);
        statusSig.set('error');
        invokeError(typedError, typedInput, undefined);
        if (isCallActive()) {
          onCallError?.(typedError, typedInput, undefined);
        }
        if (isCallActive()) {
          invokeSettled(undefined, typedError, typedInput, undefined);
        }
        if (isCallActive()) {
          onCallSettled?.(undefined, typedError, typedInput, undefined);
        }
        return undefined;
      }

      if (!isCallActive()) {
        return undefined;
      }
    }

    try {
      const result = await mutationFn(typedInput, { signal: controller.signal });
      if (activeController === controller) {
        activeController = null;
      }
      if (!isCallActive()) {
        return undefined;
      }

      valueSig.set(result);
      statusSig.set('success');
      invokeSuccess(result, typedInput, rollbackContext);
      if (isCallActive()) {
        onCallSuccess?.(result, typedInput, rollbackContext);
      }
      if (isCallActive()) {
        invokeSettled(result, undefined, typedInput, rollbackContext);
      }
      if (isCallActive()) {
        onCallSettled?.(result, undefined, typedInput, rollbackContext);
      }
      return result;
    } catch (err) {
      if (activeController === controller) {
        activeController = null;
      }
      if (!isCallActive()) {
        return undefined;
      }

      const typedError = err as TError;
      errorSig.set(typedError);
      statusSig.set('error');
      invokeError(typedError, typedInput, rollbackContext);
      if (isCallActive()) {
        onCallError?.(typedError, typedInput, rollbackContext);
      }
      if (isCallActive()) {
        invokeSettled(undefined, typedError, typedInput, rollbackContext);
      }
      if (isCallActive()) {
        onCallSettled?.(undefined, typedError, typedInput, rollbackContext);
      }
      return undefined;
    }
  };

  const reset = (): void => {
    currentRequestId += 1;
    abortActive();
    statusSig.set('idle');
    valueSig.set(options?.initialValue);
    errorSig.set(undefined);
    variablesSig.set(undefined);
  };

  return {
    status: statusSig.asReadonly(),
    isPending,
    value: valueSig.asReadonly(),
    error: errorSig.asReadonly(),
    variables: variablesSig.asReadonly(),
    mutate: mutate as MutationSignal<TInput, TResult, TError, TContext>['mutate'],
    reset,
  };
}
