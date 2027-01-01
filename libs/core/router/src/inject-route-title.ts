import { DestroyRef, inject, signal, type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { ActivatedRoute } from '@angular/router';
import type { SubscribableStream } from './router-signal.internal';

export type InjectRouteTitleOptions = InjectorOptions;

export interface InjectRouteTitleTransformOptions<T> extends InjectorOptions {
  /** Synchronous transform applied to the resolved route title when present. */
  readonly transform: (value: string) => T;
}

export interface InjectRouteTitleDefaultOptions<T = string> extends InjectorOptions {
  /** Fallback value returned when the route title or `ActivatedRoute` is absent. */
  readonly defaultValue: T;
}

export interface InjectRouteTitleTransformDefaultOptions<T>
  extends InjectRouteTitleTransformOptions<T>, InjectRouteTitleDefaultOptions<T> {}

function resolveTitleValue<T>(
  title: string | null | undefined,
  options:
    | (InjectorOptions & {
        readonly transform?: (value: string) => T;
        readonly defaultValue?: T;
      })
    | undefined,
  hasDefaultValue: boolean,
): T | string | undefined {
  if (title === null || title === undefined) {
    return hasDefaultValue ? (options?.defaultValue as T) : undefined;
  }

  if (options?.transform) {
    return options.transform(title);
  }

  return title;
}

function isSameRawTitle(
  previousRaw: string | null | undefined,
  nextRaw: string | null | undefined,
): boolean {
  if (Object.is(previousRaw, nextRaw)) {
    return true;
  }
  return (
    (previousRaw === null || previousRaw === undefined) &&
    (nextRaw === null || nextRaw === undefined)
  );
}

/**
 * Reads the resolved route title from `ActivatedRoute.title`, applying `transform`
 * when present and falling back to `defaultValue` when absent.
 */
export function injectRouteTitle<T>(options: InjectRouteTitleTransformDefaultOptions<T>): Signal<T>;

/**
 * Reads the resolved route title from `ActivatedRoute.title` and applies `transform`
 * when present.
 */
export function injectRouteTitle<T>(
  options: InjectRouteTitleTransformOptions<T>,
): Signal<T | undefined>;

/**
 * Reads the resolved route title from `ActivatedRoute.title`, falling back to
 * `defaultValue` when absent.
 */
export function injectRouteTitle(options: InjectRouteTitleDefaultOptions<string>): Signal<string>;

/**
 * Reads the resolved route title from `ActivatedRoute.title` as a readonly
 * `Signal<string | undefined>`.
 */
export function injectRouteTitle(options?: InjectRouteTitleOptions): Signal<string | undefined>;

export function injectRouteTitle<T = string>(
  options?: InjectorOptions & {
    readonly transform?: (value: string) => T;
    readonly defaultValue?: T;
  },
): Signal<T | string | undefined> {
  return assertInjector(injectRouteTitle, options?.injector, () => {
    const hasDefaultValue = options !== undefined && 'defaultValue' in options;
    const route = inject(ActivatedRoute, { optional: true });

    const initialRaw = route?.snapshot?.title;
    const initialValue = resolveTitleValue(initialRaw, options, hasDefaultValue);

    const state = signal<T | string | undefined>(initialValue);

    const titleStream = route?.title as SubscribableStream<string | undefined> | undefined;
    if (!titleStream) {
      return state.asReadonly();
    }

    const destroyRef = inject(DestroyRef, { optional: true });
    let previousRaw: string | null | undefined = initialRaw;
    const subscription = titleStream.subscribe((nextTitle) => {
      if (isSameRawTitle(previousRaw, nextTitle)) {
        return;
      }
      previousRaw = nextTitle;
      state.set(resolveTitleValue(nextTitle, options, hasDefaultValue));
    });
    destroyRef?.onDestroy(() => {
      subscription.unsubscribe();
    });

    return state.asReadonly();
  });
}
