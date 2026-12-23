import { DestroyRef, inject, signal, type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { ActivatedRoute } from '@angular/router';

export type InjectFragmentOptions = InjectorOptions;

export interface InjectFragmentTransformOptions<T> extends InjectorOptions {
  /** Synchronous transform applied to the URL fragment string when present. */
  readonly transform: (value: string) => T;
}

export interface InjectFragmentDefaultOptions<T = string> extends InjectorOptions {
  /** Fallback value returned when the URL fragment or `ActivatedRoute` is absent. */
  readonly defaultValue: T;
}

export interface InjectFragmentTransformDefaultOptions<T>
  extends InjectFragmentTransformOptions<T>, InjectFragmentDefaultOptions<T> {}

function resolveFragmentValue<T>(
  fragment: string | null | undefined,
  options:
    | (InjectorOptions & {
        readonly transform?: (value: string) => T;
        readonly defaultValue?: T;
      })
    | undefined,
  hasDefaultValue: boolean,
): T | string | null {
  if (fragment === null || fragment === undefined) {
    return hasDefaultValue ? (options?.defaultValue as T) : null;
  }

  if (options?.transform) {
    return options.transform(fragment);
  }

  return fragment;
}

/**
 * Reads the current URL hash fragment from `ActivatedRoute.fragment`, applying `transform`
 * when present and falling back to `defaultValue` when absent.
 */
export function injectFragment<T>(options: InjectFragmentTransformDefaultOptions<T>): Signal<T>;

/**
 * Reads the current URL hash fragment from `ActivatedRoute.fragment` and applies `transform`
 * when present.
 */
export function injectFragment<T>(options: InjectFragmentTransformOptions<T>): Signal<T | null>;

/**
 * Reads the current URL hash fragment from `ActivatedRoute.fragment`, falling back to
 * `defaultValue` when absent.
 */
export function injectFragment(options: InjectFragmentDefaultOptions<string>): Signal<string>;

/**
 * Reads the current URL hash fragment from `ActivatedRoute.fragment` as a readonly
 * `Signal<string | null>`.
 */
export function injectFragment(options?: InjectFragmentOptions): Signal<string | null>;

export function injectFragment<T = string>(
  options?: InjectorOptions & {
    readonly transform?: (value: string) => T;
    readonly defaultValue?: T;
  },
): Signal<T | string | null> {
  return assertInjector(injectFragment, options?.injector, () => {
    const hasDefaultValue = options !== undefined && 'defaultValue' in options;
    const route = inject(ActivatedRoute, { optional: true });

    const initialValue = resolveFragmentValue(route?.snapshot?.fragment, options, hasDefaultValue);

    const state = signal<T | string | null>(initialValue);

    if (!route?.fragment) {
      return state.asReadonly();
    }

    const destroyRef = inject(DestroyRef, { optional: true });
    const subscription = route.fragment.subscribe((nextFragment) => {
      state.set(resolveFragmentValue(nextFragment, options, hasDefaultValue));
    });
    destroyRef?.onDestroy(() => {
      subscription.unsubscribe();
    });

    return state.asReadonly();
  });
}
