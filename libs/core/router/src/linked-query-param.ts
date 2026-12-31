import {
  DestroyRef,
  effect,
  Injectable,
  InjectionToken,
  Injector,
  inject,
  linkedSignal,
  signal,
  untracked,
  type Provider,
  type ValueEqualityFn,
  type WritableSignal,
} from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { ActivatedRoute, Router, type NavigationExtras, type Params } from '@angular/router';
import type { SubscribableStream } from './router-signal.internal';

/**
 * Router navigation options supported by `linkedQueryParam` and `provideLinkedQueryParamConfig`.
 * Excludes `queryParams` (managed by `linkedQueryParam`) and deprecated `preserveQueryParams`.
 */
export type LinkedQueryParamConfig = Omit<NavigationExtras, 'queryParams' | 'preserveQueryParams'>;

/**
 * Values that a `stringify` serializer may return before writing to the URL.
 * Returning `null` or `undefined` removes the query parameter from the URL.
 */
export type LinkedQueryParamSerializedValue = string | number | boolean | null | undefined;

/**
 * Options for built-in query parameter parsers (`paramToNumber`, `paramToBoolean`).
 */
export interface ParamParserOptions<T> {
  /** Fallback value returned when the query parameter is absent or cannot be parsed. */
  readonly defaultValue: T;
}

/**
 * Shared options accepted by all `linkedQueryParam` overloads.
 */
export interface LinkedQueryParamBaseOptions<T> extends InjectorOptions, LinkedQueryParamConfig {
  /** Custom equality function passed to the underlying `linkedSignal`. */
  readonly equal?: ValueEqualityFn<T>;
  /**
   * Optional serializer converting a non-nullish signal value to a query parameter value.
   * Returning `null` or `undefined` removes the query parameter from the URL.
   */
  readonly stringify?: (value: NonNullable<T>) => LinkedQueryParamSerializedValue;
}

/**
 * Options for `linkedQueryParam` without `parse`, `defaultValue`, or `source`.
 */
export type LinkedQueryParamOptions = LinkedQueryParamBaseOptions<string | null>;

/**
 * Options for `linkedQueryParam` with a `defaultValue` fallback and no `parse` function.
 */
export interface LinkedQueryParamDefaultOptions<
  T extends string = string,
> extends LinkedQueryParamBaseOptions<T> {
  /** Fallback value (or factory) used when the query parameter or `ActivatedRoute` is absent. */
  readonly defaultValue: T | (() => T);
}

/**
 * Options for `linkedQueryParam` with a `parse` function.
 */
export interface LinkedQueryParamParseOptions<T> extends LinkedQueryParamBaseOptions<T> {
  /** Synchronous parser converting the raw query parameter (`string | null`) into `T`. */
  readonly parse: (value: string | null) => T;
}

/**
 * Options for `linkedQueryParam` with both a `parse` function and a `defaultValue` fallback.
 */
export interface LinkedQueryParamParseDefaultOptions<T> extends LinkedQueryParamBaseOptions<T> {
  /** Synchronous parser converting a present query parameter into `T`. */
  readonly parse: (value: string | null) => T | null | undefined;
  /** Fallback value (or factory) used when the query parameter is absent or parses to nullish. */
  readonly defaultValue: T | (() => T);
}

/**
 * Options for `linkedQueryParam` driven by a reactive `source` signal or getter.
 */
export interface LinkedQueryParamSourceOptions<T> extends LinkedQueryParamBaseOptions<T> {
  /**
   * Reactive source signal or computation whose updates reset the linked signal value
   * and provide the fallback when the query parameter is absent.
   */
  readonly source: () => T;
  /** Optional parser converting a present query parameter into `T`. */
  readonly parse?: (value: string | null) => T | null | undefined;
}

const DEFAULT_LINKED_QUERY_PARAM_CONFIG: LinkedQueryParamConfig = {
  queryParamsHandling: 'merge',
};

/**
 * Injection token providing default `Router.navigate` options for `linkedQueryParam`.
 */
export const LINKED_QUERY_PARAM_CONFIG = new InjectionToken<LinkedQueryParamConfig>(
  'LINKED_QUERY_PARAM_CONFIG',
  {
    factory: () => ({ ...DEFAULT_LINKED_QUERY_PARAM_CONFIG }),
  },
);

/**
 * Configures default router navigation options for all `linkedQueryParam` calls
 * within the current injector hierarchy (root, route, or component level).
 */
export function provideLinkedQueryParamConfig(config: LinkedQueryParamConfig): Provider {
  return {
    provide: LINKED_QUERY_PARAM_CONFIG,
    useValue: config,
  };
}

/**
 * Creates a parser for numeric query parameters.
 * Returns `null` (or `options.defaultValue`) when the parameter is absent, empty, or `NaN`.
 */
export function paramToNumber(): (value: string | null) => number | null;
export function paramToNumber(
  options: ParamParserOptions<number>,
): (value: string | null) => number;
export function paramToNumber(
  options?: ParamParserOptions<number>,
): (value: string | null) => number | null {
  const fallback = options?.defaultValue ?? null;
  return (value: string | null) => {
    if (value === null || value.trim() === '') {
      return fallback;
    }
    const parsed = Number(value);
    return Number.isNaN(parsed) ? fallback : parsed;
  };
}

/**
 * Creates a parser for boolean query parameters (`'true'` -> `true`, `'false'` -> `false`).
 * Returns `null` (or `options.defaultValue`) when the parameter is absent or unrecognized.
 */
export function paramToBoolean(): (value: string | null) => boolean | null;
export function paramToBoolean(
  options: ParamParserOptions<boolean>,
): (value: string | null) => boolean;
export function paramToBoolean(
  options?: ParamParserOptions<boolean>,
): (value: string | null) => boolean | null {
  const fallback = options?.defaultValue ?? null;
  return (value: string | null) => {
    if (value === 'true') {
      return true;
    }
    if (value === 'false') {
      return false;
    }
    return fallback;
  };
}

interface PendingRouterBatchEntry {
  readonly key: string;
  readonly value: string | null;
  readonly config: LinkedQueryParamConfig;
}

interface PendingRouterBatch {
  entries: Map<symbol, PendingRouterBatchEntry>;
  scheduled: boolean;
}

function enqueueRouterBatch(
  batches: Map<Router, PendingRouterBatch>,
  router: Router,
  owner: symbol,
  key: string,
  value: string | null,
  config: LinkedQueryParamConfig,
): void {
  let batch = batches.get(router);
  if (!batch) {
    batch = { entries: new Map<symbol, PendingRouterBatchEntry>(), scheduled: false };
    batches.set(router, batch);
  }

  batch.entries.delete(owner);
  batch.entries.set(owner, { key, value, config });

  if (!batch.scheduled) {
    batch.scheduled = true;
    queueMicrotask(() => {
      const current = batches.get(router);
      if (!current) {
        return;
      }
      batches.delete(router);
      if (current.entries.size === 0) {
        return;
      }
      const params: Params = {};
      const configs: LinkedQueryParamConfig[] = [];
      for (const entry of current.entries.values()) {
        params[entry.key] = entry.value;
        configs.push(entry.config);
      }
      void router.navigate([], {
        ...mergeDefinedConfig(...configs),
        queryParams: params,
      });
    });
  }
}

function cancelRouterBatchEntry(
  batches: Map<Router, PendingRouterBatch>,
  router: Router,
  owner: symbol,
): void {
  const batch = batches.get(router);
  if (!batch) {
    return;
  }
  batch.entries.delete(owner);
}

/**
 * Root-scoped batching coordinator that coalesces synchronous `linkedQueryParam` writes
 * in the same tick into a single microtask `Router.navigate` call.
 */
@Injectable({ providedIn: 'root' })
class LinkedQueryParamCoordinator {
  private readonly batches = new Map<Router, PendingRouterBatch>();

  enqueue(
    router: Router,
    owner: symbol,
    key: string,
    value: string | null,
    config: LinkedQueryParamConfig,
  ): void {
    enqueueRouterBatch(this.batches, router, owner, key, value, config);
  }

  cancel(router: Router, owner: symbol): void {
    cancelRouterBatchEntry(this.batches, router, owner);
  }
}

const fallbackBatches = new WeakMap<Router, Map<Router, PendingRouterBatch>>();

function enqueueFallback(
  router: Router,
  owner: symbol,
  key: string,
  value: string | null,
  config: LinkedQueryParamConfig,
): void {
  let map = fallbackBatches.get(router);
  if (!map) {
    map = new Map<Router, PendingRouterBatch>();
    fallbackBatches.set(router, map);
  }
  enqueueRouterBatch(map, router, owner, key, value, config);
}

function cancelFallback(router: Router, owner: symbol): void {
  const map = fallbackBatches.get(router);
  if (!map) {
    return;
  }
  cancelRouterBatchEntry(map, router, owner);
}

interface InternalLinkedQueryParamOptions<T> extends LinkedQueryParamBaseOptions<T> {
  readonly parse?: (value: string | null) => T | null | undefined;
  readonly defaultValue?: T | (() => T);
  readonly source?: () => T;
}

function mergeDefinedConfig(
  ...configs: readonly (LinkedQueryParamConfig | null | undefined)[]
): LinkedQueryParamConfig {
  const merged: Record<string, unknown> = {};
  for (const config of configs) {
    if (!config) {
      continue;
    }
    for (const [entryKey, entryValue] of Object.entries(config)) {
      if (entryValue !== undefined) {
        merged[entryKey] = entryValue;
      }
    }
  }
  return merged as LinkedQueryParamConfig;
}

function extractNavigationConfig<T>(
  options: InternalLinkedQueryParamOptions<T> | undefined,
): LinkedQueryParamConfig {
  if (!options) {
    return {};
  }
  const {
    parse: _parse,
    stringify: _stringify,
    defaultValue: _defaultValue,
    source: _source,
    equal: _equal,
    injector: _injector,
    ...navExtras
  } = options;
  return navExtras;
}

function readRawQueryParam(params: Params | null | undefined, key: string): string | null {
  if (!params) {
    return null;
  }
  const raw: unknown = params[key];
  if (raw === undefined || raw === null) {
    return null;
  }
  if (Array.isArray(raw)) {
    return raw.length > 0 ? String(raw[0]) : null;
  }
  return String(raw);
}

function resolveDefaultValue<T>(defaultValue: T | (() => T)): T {
  return typeof defaultValue === 'function' ? (defaultValue as () => T)() : defaultValue;
}

function parseQueryParamValue<T>(
  raw: string | null,
  options: InternalLinkedQueryParamOptions<T> | undefined,
  hasDefaultValue: boolean,
  sourceFallback?: { readonly hasSource: boolean; readonly value: T },
): T {
  if (raw === null) {
    if (sourceFallback?.hasSource) {
      return sourceFallback.value;
    }
    if (hasDefaultValue) {
      return resolveDefaultValue(options!.defaultValue as T | (() => T));
    }
    if (options?.parse) {
      return options.parse(null) as T;
    }
    return null as T;
  }

  if (options?.parse) {
    const parsed = options.parse(raw);
    if (parsed === null || parsed === undefined) {
      if (sourceFallback?.hasSource) {
        return sourceFallback.value;
      }
      if (hasDefaultValue) {
        return resolveDefaultValue(options.defaultValue as T | (() => T));
      }
    }
    return parsed as T;
  }

  return raw as T;
}

function serializeQueryParamValue<T>(
  value: T,
  stringify?: (value: NonNullable<T>) => LinkedQueryParamSerializedValue,
): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const serialized = stringify ? stringify(value as NonNullable<T>) : value;
  if (serialized === null || serialized === undefined) {
    return null;
  }
  return String(serialized);
}

/**
 * Creates a writable signal linked to a URL query parameter with `parse` and `defaultValue`.
 */
export function linkedQueryParam<T>(
  key: string,
  options: LinkedQueryParamParseDefaultOptions<T>,
): WritableSignal<T>;

/**
 * Creates a writable signal linked to a URL query parameter and a reactive `source` signal.
 */
export function linkedQueryParam<T>(
  key: string,
  options: LinkedQueryParamSourceOptions<T>,
): WritableSignal<T>;

/**
 * Creates a writable signal linked to a URL query parameter transformed by `parse`.
 */
export function linkedQueryParam<T>(
  key: string,
  options: LinkedQueryParamParseOptions<T>,
): WritableSignal<T>;

/**
 * Creates a writable signal linked to a URL query parameter with a `defaultValue` fallback.
 */
export function linkedQueryParam<T extends string = string>(
  key: string,
  options: LinkedQueryParamDefaultOptions<T>,
): WritableSignal<T>;

/**
 * Creates a writable signal linked to a URL query parameter as `WritableSignal<string | null>`.
 */
export function linkedQueryParam(
  key: string,
  options?: LinkedQueryParamOptions,
): WritableSignal<string | null>;

export function linkedQueryParam<T = string | null>(
  key: string,
  options?: InternalLinkedQueryParamOptions<T>,
): WritableSignal<T> {
  return assertInjector(linkedQueryParam, options?.injector, () => {
    const hasDefaultValue = options !== undefined && 'defaultValue' in options;
    const hasSource = typeof options?.source === 'function';

    const route = inject(ActivatedRoute, { optional: true });
    const router = inject(Router, { optional: true });
    const injectedConfig = inject(LINKED_QUERY_PARAM_CONFIG, { optional: true });
    const coordinator = inject(LinkedQueryParamCoordinator, { optional: true });
    const destroyRef = inject(DestroyRef, { optional: true });
    const activeInjector = inject(Injector);
    const owner = Symbol('linkedQueryParam');
    const isEqual = options?.equal ?? Object.is;
    let destroyed = false;

    const navConfig = mergeDefinedConfig(
      DEFAULT_LINKED_QUERY_PARAM_CONFIG,
      injectedConfig,
      extractNavigationConfig(options),
    );

    const rawState = signal<string | null>(readRawQueryParam(route?.snapshot?.queryParams, key));

    if (route) {
      const stream = route.queryParams as SubscribableStream<Params> | undefined;
      if (stream) {
        const subscription = stream.subscribe((nextParams) => {
          rawState.set(readRawQueryParam(nextParams, key));
        });
        destroyRef?.onDestroy(() => {
          subscription.unsubscribe();
        });
      }
    }

    destroyRef?.onDestroy(() => {
      destroyed = true;
      if (!router) {
        return;
      }
      if (coordinator) {
        coordinator.cancel(router, owner);
      } else {
        cancelFallback(router, owner);
      }
    });

    const state = linkedSignal<{ readonly raw: string | null; readonly sourceValue: T }, T>({
      source: () => ({
        raw: rawState(),
        sourceValue: (hasSource ? options!.source!() : undefined) as T,
      }),
      computation: (current, previous) => {
        if (
          hasSource &&
          previous !== undefined &&
          Object.is(current.raw, previous.source.raw) &&
          !Object.is(current.sourceValue, previous.source.sourceValue)
        ) {
          return current.sourceValue;
        }
        return parseQueryParamValue(current.raw, options, hasDefaultValue, {
          hasSource,
          value: current.sourceValue,
        });
      },
      equal: options?.equal,
    });

    const syncToRouter = (nextValue: T): void => {
      if (!router || destroyed) {
        return;
      }
      const serialized = serializeQueryParamValue(nextValue, options?.stringify);
      if (coordinator) {
        coordinator.enqueue(router, owner, key, serialized, navConfig);
      } else {
        enqueueFallback(router, owner, key, serialized, navConfig);
      }
    };

    const originalSet = state.set.bind(state);

    if (hasSource && router) {
      const sourceFn = options!.source!;
      let lastSourceValue = untracked(sourceFn);
      try {
        effect(
          () => {
            const nextSourceValue = sourceFn();
            if (isEqual(nextSourceValue, lastSourceValue)) {
              return;
            }
            lastSourceValue = nextSourceValue;
            originalSet(nextSourceValue);
            syncToRouter(nextSourceValue);
          },
          { injector: activeInjector },
        );
      } catch {
        // Bare Injector.create contexts lack an EffectScheduler; fall back gracefully.
      }
    }

    state.set = (value: T) => {
      const previous = untracked(state);
      if (isEqual(previous, value)) {
        return;
      }
      originalSet(value);
      syncToRouter(value);
    };

    state.update = (updater: (value: T) => T) => {
      const previous = untracked(state);
      const next = updater(previous);
      if (isEqual(previous, next)) {
        return;
      }
      originalSet(next);
      syncToRouter(next);
    };

    return state;
  });
}
