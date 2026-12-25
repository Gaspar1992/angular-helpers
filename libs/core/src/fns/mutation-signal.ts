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

export interface MutationSignalOptions<TResult, TError = unknown> {
  /** Optional injector used when called outside an injection context. */
  injector?: Injector;
  /** When `true`, skips execution on non-browser platforms (SSR). Defaults to `false`. */
  browserOnly?: boolean;
  /** Optional initial value before any mutation succeeds and after `reset()`. */
  initialValue?: TResult;
  /** Optional equality comparator for the `value` signal. */
  equal?: ValueEqualityFn<TResult | undefined>;
  /** Optional callback invoked when the latest mutation resolves. */
  onSuccess?: (value: TResult) => void;
  /** Optional callback invoked when the latest mutation rejects. */
  onError?: (error: TError) => void;
  /** Optional callback invoked when the latest mutation settles. */
  onSettled?: (value: TResult | undefined, error: TError | undefined) => void;
}

export interface MutationSignal<TInput, TResult, TError = unknown> {
  /** Current lifecycle status of the mutation. */
  readonly status: Signal<MutationStatus>;
  /** Whether the latest mutation is currently in flight. */
  readonly isPending: Signal<boolean>;
  /** Last resolved result (or `initialValue` / `undefined`). */
  readonly value: Signal<TResult | undefined>;
  /** Error thrown by the latest failed mutation, if any. */
  readonly error: Signal<TError | undefined>;
  /** Triggers the async mutation and returns the resolved result or `undefined` if failed/stale. */
  readonly mutate: (
    ...args: TInput extends void ? [input?: TInput] : [input: TInput]
  ) => Promise<TResult | undefined>;
  /** Cancels tracking of any in-flight mutation and resets state to idle. */
  readonly reset: () => void;
}

/**
 * Wraps an imperative async `Promise` workflow with reactive Angular signals (`status`,
 * `isPending`, `value`, `error`) and automatic race-condition protection.
 *
 * Each `mutate()` invocation receives an optional `{ signal }` (`AbortSignal`) as its second
 * argument. Superseded in-flight requests and requests settling after `DestroyRef` teardown
 * or `reset()` are aborted and ignored so stale results or abort errors never overwrite newer state.
 *
 * Runs on both browser and server (SSR) platforms by default. Pass `{ browserOnly: true }`
 * to skip execution on non-browser platforms.
 */
export function mutationSignal<TInput, TResult, TError = unknown>(
  mutationFn: (input: TInput, context: MutationContext) => Promise<TResult>,
  options?: MutationSignalOptions<TResult, TError>,
): MutationSignal<TInput, TResult, TError> {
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

  const mutate = async (input?: TInput): Promise<TResult | undefined> => {
    if (isDestroyed || (browserOnly && !platform.isBrowser)) {
      return undefined;
    }

    abortActive();
    const requestId = ++currentRequestId;
    const controller = new AbortController();
    activeController = controller;
    statusSig.set('pending');
    errorSig.set(undefined);

    try {
      const result = await mutationFn(input as TInput, { signal: controller.signal });
      if (activeController === controller) {
        activeController = null;
      }
      if (isDestroyed || requestId !== currentRequestId || controller.signal.aborted) {
        return undefined;
      }

      valueSig.set(result);
      statusSig.set('success');
      options?.onSuccess?.(result);
      options?.onSettled?.(result, undefined);
      return result;
    } catch (err) {
      if (activeController === controller) {
        activeController = null;
      }
      if (isDestroyed || requestId !== currentRequestId || controller.signal.aborted) {
        return undefined;
      }

      const typedError = err as TError;
      errorSig.set(typedError);
      statusSig.set('error');
      options?.onError?.(typedError);
      options?.onSettled?.(undefined, typedError);
      return undefined;
    }
  };

  const reset = (): void => {
    currentRequestId += 1;
    abortActive();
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
