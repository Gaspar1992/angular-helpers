import {
  assertInInjectionContext,
  DestroyRef,
  effect,
  inject,
  Injector,
  isSignal,
  runInInjectionContext,
  type Signal,
  untracked,
} from '@angular/core';
import { injectPlatform } from '@angular-helpers/core';
import { isObservable, type Observable, Subject, type Subscription } from 'rxjs';

export interface RxMethodOptions {
  /** Optional injector used when called outside an injection context. */
  injector?: Injector;
}

export interface RxMethodCallOptions {
  /** Optional injector scoped to a single reactive invocation. */
  injector?: Injector;
}

export interface RxMethodRef {
  /** Stops tracking the input passed to this invocation and unsubscribes its subscription. */
  destroy(): void;
}

export type RxMethodInput<Input> = Input | Signal<Input> | Observable<Input>;

export type RxMethod<Input> = ((
  ...args: Input extends void
    ? [input?: RxMethodInput<Input>, options?: RxMethodCallOptions]
    : [input: RxMethodInput<Input>, options?: RxMethodCallOptions]
) => RxMethodRef) & {
  /** Unsubscribes all active subscriptions and destroys all active reactive effects. */
  destroy(): void;
};

/**
 * Creates a reactive side-effect runner backed by an RxJS operator pipeline.
 *
 * Accepts plain values, Angular `Signal<Input>`, or RxJS `Observable<Input>` triggers and
 * composes them through `generator` (typically created with RxJS `pipe(...)`).
 * Automatically unsubscribes and destroys reactive effects when the owning `DestroyRef`
 * tears down or when `destroy()` is called.
 *
 * Safe for SSR: skips subscriptions and effect scheduling when not running in a browser platform.
 */
export function rxMethod<Input>(
  generator: (source$: Observable<Input>) => Observable<unknown>,
  options?: RxMethodOptions,
): RxMethod<Input> {
  const providedInjector = options?.injector;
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
  let plainSubject: Subject<Input> | null = null;
  let plainSubscription: Subscription | null = null;
  let isDestroyed = false;

  const cleanupPlain = (): void => {
    if (plainSubscription) {
      const sub = plainSubscription;
      plainSubscription = null;
      sub.unsubscribe();
    }
    if (plainSubject) {
      const subject = plainSubject;
      plainSubject = null;
      subject.complete();
    }
  };

  const destroyAll = (): void => {
    isDestroyed = true;
    cleanupPlain();
    for (const cleanup of Array.from(activeCleanups)) {
      cleanup();
    }
    activeCleanups.clear();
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
    if (isDestroyed || !platform.isBrowser) {
      return { destroy: () => {} };
    }

    if (isSignal(input)) {
      const callInjector = callOptions?.injector ?? defaultInjector;
      const subject = new Subject<Input>();
      let cleanedUp = false;
      let unregisterCallDestroy: (() => void) | undefined;

      const cleanup = (): void => {
        if (cleanedUp) {
          return;
        }
        cleanedUp = true;
        activeCleanups.delete(cleanup);
        const unregister = unregisterCallDestroy;
        unregisterCallDestroy = undefined;
        unregister?.();
        effectRef.destroy();
        subject.complete();
        subscription.unsubscribe();
      };

      const subscription = untracked(() => generator(subject.asObservable()).subscribe());
      const effectRef = effect(
        () => {
          const value = input();
          untracked(() => subject.next(value));
        },
        { injector: callInjector },
      );

      if (subscription.closed) {
        effectRef.destroy();
        subject.complete();
        return { destroy: () => {} };
      }

      activeCleanups.add(cleanup);
      unregisterCallDestroy = registerCallInjectorCleanup(callOptions?.injector, cleanup);
      subscription.add(cleanup);

      return { destroy: cleanup };
    }

    if (isObservable(input)) {
      let cleanedUp = false;
      let unregisterCallDestroy: (() => void) | undefined;

      const cleanup = (): void => {
        if (cleanedUp) {
          return;
        }
        cleanedUp = true;
        activeCleanups.delete(cleanup);
        const unregister = unregisterCallDestroy;
        unregisterCallDestroy = undefined;
        unregister?.();
        subscription.unsubscribe();
      };

      const subscription = untracked(() => generator(input).subscribe());
      if (subscription.closed) {
        return { destroy: () => {} };
      }

      activeCleanups.add(cleanup);
      unregisterCallDestroy = registerCallInjectorCleanup(callOptions?.injector, cleanup);
      subscription.add(cleanup);

      return { destroy: cleanup };
    }

    if (!plainSubject || !plainSubscription || plainSubscription.closed) {
      cleanupPlain();
      const subject = new Subject<Input>();
      plainSubject = subject;
      plainSubscription = untracked(() => generator(subject.asObservable()).subscribe());
    }

    const activeSubject = plainSubject;
    untracked(() => activeSubject.next(input as Input));

    return {
      destroy: () => {
        if (plainSubject === activeSubject) {
          cleanupPlain();
        }
      },
    };
  };

  return Object.assign(runner, { destroy: destroyAll }) as RxMethod<Input>;
}
