import type { Signal } from '@angular/core';
import type { InjectorOptions } from '@angular-helpers/core';
import type { Params } from '@angular/router';
import { createRouteRecordSignal, type RouteTransformOptions } from './router-signal.internal';

export type InjectQueryParamsOptions = InjectorOptions;

export interface InjectQueryParamsTransformOptions<T, Input = string> extends InjectorOptions {
  /** Synchronous transform applied to the query parameter value when present. */
  readonly transform: (value: Input) => T;
}

export interface InjectQueryParamsDefaultOptions<T = string> extends InjectorOptions {
  /** Fallback value returned when the query parameter or `ActivatedRoute` is absent. */
  readonly defaultValue: T;
}

export interface InjectQueryParamsTransformDefaultOptions<T, Input = string>
  extends InjectQueryParamsTransformOptions<T, Input>, InjectQueryParamsDefaultOptions<T> {}

/**
 * Reads all query parameters from `ActivatedRoute.queryParams` and applies a `transform` function.
 */
export function injectQueryParams<T>(
  options: InjectQueryParamsTransformOptions<T, Params>,
): Signal<T>;

/**
 * Reads all query parameters from `ActivatedRoute.queryParams` as a readonly `Signal<Params>`.
 */
export function injectQueryParams(options?: InjectQueryParamsOptions): Signal<Params>;

/**
 * Reads a single query parameter by `key`, transforming it with `transform` and falling back to
 * `defaultValue` when the query parameter or `ActivatedRoute` is absent.
 */
export function injectQueryParams<T>(
  key: string,
  options: InjectQueryParamsTransformDefaultOptions<T>,
): Signal<T>;

/**
 * Reads a single query parameter by `key` and transforms it with `transform` when present.
 */
export function injectQueryParams<T>(
  key: string,
  options: InjectQueryParamsTransformOptions<T>,
): Signal<T | undefined>;

/**
 * Reads a single query parameter by `key`, falling back to `defaultValue` when absent.
 */
export function injectQueryParams(
  key: string,
  options: InjectQueryParamsDefaultOptions<string>,
): Signal<string>;

/**
 * Reads a single query parameter by `key` as a readonly `Signal<string | undefined>`.
 */
export function injectQueryParams(
  key: string,
  options?: InjectQueryParamsOptions,
): Signal<string | undefined>;

export function injectQueryParams(
  keyOrOptions?: string | RouteTransformOptions<never, unknown>,
  maybeOptions?: RouteTransformOptions<never, unknown>,
): Signal<unknown> {
  const key = typeof keyOrOptions === 'string' ? keyOrOptions : undefined;
  const options = typeof keyOrOptions === 'string' ? maybeOptions : keyOrOptions;

  return createRouteRecordSignal<Params, unknown>(
    injectQueryParams,
    (route) => route.snapshot?.queryParams,
    (route) => route.queryParams,
    key,
    options,
  );
}
