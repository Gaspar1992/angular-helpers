import { DestroyRef, inject, signal, type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { ActivatedRoute } from '@angular/router';

/**
 * Minimal subscribable contract matching Angular Router's RxJS Observables
 * without importing `rxjs` as a dependency of `@angular-helpers/core`.
 */
export interface SubscribableStream<T> {
  subscribe(observer: (value: T) => void): { unsubscribe(): void };
}

export interface RouteTransformOptions<Input, Output> extends InjectorOptions {
  /** Optional synchronous transform applied to the extracted value when present. */
  readonly transform?: (value: Input) => Output;
  /** Optional fallback value returned when the key/value or router provider is absent. */
  readonly defaultValue?: Output;
}

/**
 * Resolves a single key or whole record from an `ActivatedRoute` record map (`params`, `queryParams`, or `data`).
 */
export function resolveRecordValue<TRecord extends Record<string, unknown>, TResult>(
  record: TRecord | null | undefined,
  key: string | undefined,
  options: RouteTransformOptions<never, TResult> | undefined,
  hasDefaultValue: boolean,
): TResult {
  const safeRecord = (record ?? {}) as TRecord;

  if (key === undefined) {
    if (options?.transform) {
      return (options.transform as (value: unknown) => TResult)(safeRecord);
    }
    return safeRecord as unknown as TResult;
  }

  const raw = safeRecord[key];
  if (raw === undefined || raw === null) {
    return (hasDefaultValue ? options?.defaultValue : undefined) as TResult;
  }

  if (options?.transform) {
    return (options.transform as (value: unknown) => TResult)(raw);
  }

  return raw as TResult;
}

/**
 * Creates a readonly signal backed by a reactive record property on `ActivatedRoute`
 * (`params`, `queryParams`, or `data`), initialized from `ActivatedRoute.snapshot`
 * and automatically unsubscribed via `DestroyRef`.
 */
export function createRouteRecordSignal<TRecord extends Record<string, unknown>, TResult>(
  fn: Function,
  getSnapshotRecord: (route: ActivatedRoute) => TRecord | undefined,
  getStream: (route: ActivatedRoute) => SubscribableStream<TRecord> | undefined,
  key: string | undefined,
  options: RouteTransformOptions<never, TResult> | undefined,
): Signal<TResult> {
  return assertInjector(fn, options?.injector, () => {
    const hasDefaultValue = options !== undefined && 'defaultValue' in options;
    const route = inject(ActivatedRoute, { optional: true });

    const initialValue = resolveRecordValue<TRecord, TResult>(
      route ? getSnapshotRecord(route) : undefined,
      key,
      options,
      hasDefaultValue,
    );

    const state = signal<TResult>(initialValue);

    if (!route) {
      return state.asReadonly();
    }

    const stream = getStream(route);
    if (stream) {
      const destroyRef = inject(DestroyRef, { optional: true });
      const subscription = stream.subscribe((nextRecord) => {
        state.set(resolveRecordValue<TRecord, TResult>(nextRecord, key, options, hasDefaultValue));
      });
      destroyRef?.onDestroy(() => {
        subscription.unsubscribe();
      });
    }

    return state.asReadonly();
  });
}
