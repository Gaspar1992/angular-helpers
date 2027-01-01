import type { Signal } from '@angular/core';
import type { Data } from '@angular/router';
import { createRouteRecordSignal } from './router-signal.internal';
import type { RouteScopeOptions, RouteTransformOptions } from './router-signal.internal';

export type InjectRouteDataOptions = RouteScopeOptions;

export interface InjectRouteDataTransformOptions<T, Input = unknown> extends RouteScopeOptions {
  /** Synchronous transform applied to the route data value when present. */
  readonly transform: (value: Input) => T;
}

export interface InjectRouteDataDefaultOptions<T> extends InjectRouteDataOptions {
  /** Fallback value returned when the route data key or `ActivatedRoute` is absent. */
  readonly defaultValue: T;
}

export interface InjectRouteDataTransformDefaultOptions<T, Input = unknown>
  extends InjectRouteDataTransformOptions<T, Input>, InjectRouteDataDefaultOptions<T> {}

/**
 * Reads all route data from `ActivatedRoute.data` and applies a `transform` function.
 */
export function injectRouteData<T>(options: InjectRouteDataTransformOptions<T, Data>): Signal<T>;

/**
 * Reads all route data from `ActivatedRoute.data` as a readonly `Signal<T>`.
 */
export function injectRouteData<T extends Data = Data>(options?: InjectRouteDataOptions): Signal<T>;

/**
 * Reads a single route data entry by `key`, transforming it with `transform` and falling back to
 * `defaultValue` when the key or `ActivatedRoute` is absent.
 */
export function injectRouteData<T, Raw = unknown>(
  key: string,
  options: InjectRouteDataTransformDefaultOptions<T, Raw>,
): Signal<T>;

/**
 * Reads a single route data entry by `key` and transforms it with `transform` when present.
 */
export function injectRouteData<T, Raw = unknown>(
  key: string,
  options: InjectRouteDataTransformOptions<T, Raw>,
): Signal<T | undefined>;

/**
 * Reads a single route data entry by `key`, falling back to `defaultValue` when absent.
 */
export function injectRouteData<T>(
  key: string,
  options: InjectRouteDataDefaultOptions<T>,
): Signal<T>;

/**
 * Reads a single route data entry by `key` as a readonly `Signal<T | undefined>`.
 */
export function injectRouteData<T = unknown>(
  key: string,
  options?: InjectRouteDataOptions,
): Signal<T | undefined>;

export function injectRouteData(
  keyOrOptions?: string | RouteTransformOptions<never, unknown>,
  maybeOptions?: RouteTransformOptions<never, unknown>,
): Signal<unknown> {
  const key = typeof keyOrOptions === 'string' ? keyOrOptions : undefined;
  const options = typeof keyOrOptions === 'string' ? maybeOptions : keyOrOptions;

  return createRouteRecordSignal<Data, unknown>(
    injectRouteData,
    (route) => route.snapshot?.data,
    (route) => route.data,
    key,
    options,
  );
}
