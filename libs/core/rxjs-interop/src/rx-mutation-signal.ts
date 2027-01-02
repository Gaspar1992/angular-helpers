import { assertInInjectionContext } from '@angular/core';
import {
  mutationSignal,
  type MutationContext,
  type MutationSignal,
  type MutationSignalOptions,
} from '@angular-helpers/core';
import { isObservable, type Observable, type Subscription } from 'rxjs';

export type RxMutationResult<TResult> = Observable<TResult> | Promise<TResult>;

function observableToPromise<TResult>(
  source: Observable<TResult>,
  signal: AbortSignal,
): Promise<TResult> {
  return new Promise<TResult>((resolve, reject) => {
    let settled = false;
    let subscription: Subscription | null = null;

    const finish = (cb: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      signal.removeEventListener('abort', onAbort);
      const activeSub = subscription;
      subscription = null;
      activeSub?.unsubscribe();
      cb();
    };

    const onAbort = (): void => {
      finish(() => resolve(undefined as TResult));
    };

    signal.addEventListener('abort', onAbort, { once: true });

    const sub = source.subscribe({
      next: (value) => finish(() => resolve(value)),
      error: (err: unknown) => finish(() => reject(err)),
      complete: () => finish(() => resolve(undefined as TResult)),
    });

    if (settled) {
      sub.unsubscribe();
    } else {
      subscription = sub;
    }
  });
}

/**
 * Wraps an imperative async workflow returning an RxJS `Observable<TResult>` or `Promise<TResult>`
 * with reactive Angular signals (`status`, `isPending`, `value`, `error`, `variables`) and automatic cancellation.
 *
 * Calling `mutate()` while a previous request is in flight, calling `reset()`, or destroying
 * the owning `DestroyRef` unsubscribes from the active `Observable` (aborting underlying
 * `HttpClient` requests) and aborts the active `AbortSignal`.
 *
 * Runs on both browser and server (SSR) platforms by default. Pass `{ browserOnly: true }`
 * to skip mutation execution when not running in a browser platform.
 */
export function rxMutationSignal<TInput, TResult, TError = unknown, TContext = unknown>(
  mutationFn: (input: TInput, context: MutationContext) => RxMutationResult<TResult>,
  options?: MutationSignalOptions<TResult, TError, TInput, TContext>,
): MutationSignal<TInput, TResult, TError, TContext> {
  if (!options?.injector) {
    assertInInjectionContext(rxMutationSignal);
  }

  return mutationSignal<TInput, TResult, TError, TContext>((input, context) => {
    const source = mutationFn(input, context);
    return isObservable(source) ? observableToPromise(source, context.signal) : source;
  }, options);
}
