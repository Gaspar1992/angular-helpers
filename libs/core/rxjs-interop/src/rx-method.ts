import {
  assertInInjectionContext,
  DestroyRef,
  effect,
  inject,
  Injector,
  runInInjectionContext,
  type Signal,
  untracked,
} from '@angular/core';
import { injectPlatform } from '@angular-helpers/core';
import { isObservable, type Observable, Subject, type Subscription } from 'rxjs';

export interface RxMethodOptions {
  /** Optional injector used when called outside an injection context. */
  injector?: Injector;
  /** When `true`, skips execution on non-browser platforms (SSR). Defaults to `false`. */
  browserOnly?: boolean;
}

export interface RxMethodCallOptions {
  /** Optional injector scoped to a single reactive invocation. */
  injector?: Injector;
}

export interface RxMethodRef {
  /** Stops tracking the input passed to this invocation without tearing down the shared pipeline. */
  destroy(): void;
}

export type RxMethodInput<Input> = Input | Signal<Input> | (() => Input) | Observable<Input>;

export type RxMethod<Input> = ((
  ...args: Input extends void
    ? [input?: RxMethodInput<Input>, options?: RxMethodCallOptions]
    : [input: RxMethodInput<Input>, options?: RxMethodCallOptions]
) => RxMethodRef) & {
  /** Unsubscribes all active subscriptions and destroys all active reactive effects. */
  destroy(): void;
};

interface SharedPipeline<Input> {
  subject: Subject<Input>;
  subscription: Subscription;
}

/**
 * Creates a reactive side-effect runner backed by an RxJS operator pipeline.
 *
 * Accepts plain values, Angular `Signal<Input>`, computation getter functions `() => Input`,
 * or RxJS `Observable<Input>` triggers and routes them through one shared `Subject<Input>`
 * composed with `generator` (typically created with RxJS `pipe(...)`).
 * Automatically unsubscribes and destroys reactive effects when the owning `DestroyRef`
 * tears down or when `destroy()` is called.
 *
 * Runs on both browser and server (SSR) platforms by default. Pass `{ browserOnly: true }`
 * to skip subscriptions and effect scheduling when not running in a browser platform.
 */
export function rxMethod<Input>(
  generator: (source$: Observable<Input>) => Observable<unknown>,
  options?: RxMethodOptions,
): RxMethod<Input> {
  const providedInjector = options?.injector;
  const browserOnly = options?.browserOnly ?? false;
  if (!providedInjector) {
    assertInInjectionContext(rxMethod);
  }

  const executeInContext = <R>(fn: () => R): R => {
    if (providedInjector) {
      return runInInjectionContext(providedInjector, fn);
    }
    return fn();
  };

  const platform = executeInContext(() => injectPlatform());
  const defaultInjector = providedInjector ?? inject(Injector);
  const destroyRef = executeInContext(() => inject(DestroyRef));

  const activeCleanups = new Set<() => void>();
  let sharedPipeline: SharedPipeline<Input> | null = null;
  let isDestroyed = false;

  const cleanupSharedPipeline = (): void => {
    if (!sharedPipeline) {
      return;
    }
    const { subject, subscription } = sharedPipeline;
    sharedPipeline = null;
    subscription.unsubscribe();
    subject.complete();
  };

  const ensureSharedPipeline = (): SharedPipeline<Input> => {
    if (!sharedPipeline || sharedPipeline.subscription.closed) {
      cleanupSharedPipeline();
      const subject = new Subject<Input>();
      const subscription = untracked(() => generator(subject.asObservable()).subscribe());
      sharedPipeline = { subject, subscription };
    }
    return sharedPipeline;
  };

  const destroyAll = (): void => {
    isDestroyed = true;
    for (const cleanup of Array.from(activeCleanups)) {
      cleanup();
    }
    activeCleanups.clear();
    cleanupSharedPipeline();
  };

  destroyRef.onDestroy(destroyAll);

  const registerCallInjectorCleanup = (
    callInjector: Injector | undefined,
    cleanup: () => void,
  ): (() => void) | undefined => {
    if (!callInjector || callInjector === defaultInjector) {
      return undefined;
    }
    return callInjector.get(DestroyRef).onDestroy(cleanup);
  };

  const runner = (input?: RxMethodInput<Input>, callOptions?: RxMethodCallOptions): RxMethodRef => {
    if (isDestroyed || (browserOnly && !platform.isBrowser)) {
      return { destroy: () => {} };
    }

    const pipeline = ensureSharedPipeline();
    if (pipeline.subscription.closed) {
      return { destroy: () => {} };
    }

    if (typeof input === 'function') {
      const callInjector = callOptions?.injector ?? defaultInjector;
      const getter = input as () => Input;
      let cleanedUp = false;
      let unregisterCallDestroy: (() => void) | undefined;

      const cleanup = (): void => {
        if (cleanedUp) {
          return;
        }
        cleanedUp = true;
        activeCleanups.delete(cleanup);
        pipeline.subscription.remove(cleanup);
        const unregister = unregisterCallDestroy;
        unregisterCallDestroy = undefined;
        unregister?.();
        effectRef.destroy();
      };

      const effectRef = effect(
        () => {
          const value = getter();
          untracked(() => {
            if (!cleanedUp && !pipeline.subscription.closed) {
              pipeline.subject.next(value);
            }
          });
        },
        { injector: callInjector },
      );

      activeCleanups.add(cleanup);
      pipeline.subscription.add(cleanup);
      unregisterCallDestroy = registerCallInjectorCleanup(callOptions?.injector, cleanup);

      return { destroy: cleanup };
    }

    if (isObservable(input)) {
      let cleanedUp = false;
      let unregisterCallDestroy: (() => void) | undefined;
      let sourceSub: Subscription | null = null;

      const cleanup = (): void => {
        if (cleanedUp) {
          return;
        }
        cleanedUp = true;
        activeCleanups.delete(cleanup);
        pipeline.subscription.remove(cleanup);
        const unregister = unregisterCallDestroy;
        unregisterCallDestroy = undefined;
        unregister?.();
        const sub = sourceSub;
        sourceSub = null;
        sub?.unsubscribe();
      };

      const sub = untracked(() =>
        input.subscribe({
          next: (value) => {
            if (!cleanedUp && !pipeline.subscription.closed) {
              pipeline.subject.next(value);
            }
          },
          complete: cleanup,
        }),
      );

      if (cleanedUp || sub.closed || pipeline.subscription.closed) {
        sub.unsubscribe();
        cleanup();
        return { destroy: () => {} };
      }

      sourceSub = sub;
      activeCleanups.add(cleanup);
      pipeline.subscription.add(cleanup);
      unregisterCallDestroy = registerCallInjectorCleanup(callOptions?.injector, cleanup);

      return { destroy: cleanup };
    }

    untracked(() => pipeline.subject.next(input as Input));

    return { destroy: () => {} };
  };

  return Object.assign(runner, { destroy: destroyAll }) as RxMethod<Input>;
}
