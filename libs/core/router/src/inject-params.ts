import type { Signal } from '@angular/core';
import type { InjectorOptions } from '@angular-helpers/core';
import type { Params } from '@angular/router';
import { createRouteRecordSignal, type RouteTransformOptions } from './router-signal.internal';

export type InjectParamsOptions = InjectorOptions;

export interface InjectParamsTransformOptions<T, Input = string> extends InjectorOptions {
  /** Synchronous transform applied to the parameter value when present. */
  readonly transform: (value: Input) => T;
}

export interface InjectParamsDefaultOptions<T = string> extends InjectorOptions {
  /** Fallback value returned when the parameter or `ActivatedRoute` is absent. */
  readonly defaultValue: T;
}

export interface InjectParamsTransformDefaultOptions<T, Input = string>
  extends InjectParamsTransformOptions<T, Input>, InjectParamsDefaultOptions<T> {}

/**
 * Reads all route parameters from `ActivatedRoute.params` and applies a `transform` function.
 */
export function injectParams<T>(options: InjectParamsTransformOptions<T, Params>): Signal<T>;

/**
 * Reads all route parameters from `ActivatedRoute.params` as a readonly `Signal<Params>`.
 */
export function injectParams(options?: InjectParamsOptions): Signal<Params>;

/**
 * Reads a single route parameter by `key`, transforming it with `transform` and falling back to
 * `defaultValue` when the parameter or `ActivatedRoute` is absent.
 */
export function injectParams<T>(
  key: string,
  options: InjectParamsTransformDefaultOptions<T>,
): Signal<T>;

/**
 * Reads a single route parameter by `key` and transforms it with `transform` when present.
 */
export function injectParams<T>(
  key: string,
  options: InjectParamsTransformOptions<T>,
): Signal<T | undefined>;

/**
 * Reads a single route parameter by `key`, falling back to `defaultValue` when absent.
 */
export function injectParams(
  key: string,
  options: InjectParamsDefaultOptions<string>,
): Signal<string>;

/**
 * Reads a single route parameter by `key` as a readonly `Signal<string | undefined>`.
 */
export function injectParams(
  key: string,
  options?: InjectParamsOptions,
): Signal<string | undefined>;

export function injectParams(
  keyOrOptions?: string | RouteTransformOptions<never, unknown>,
  maybeOptions?: RouteTransformOptions<never, unknown>,
): Signal<unknown> {
  const key = typeof keyOrOptions === 'string' ? keyOrOptions : undefined;
  const options = typeof keyOrOptions === 'string' ? maybeOptions : keyOrOptions;

  return createRouteRecordSignal<Params, unknown>(
    injectParams,
    (route) => route.snapshot?.params,
    (route) => route.params,
    key,
    options,
  );
}
