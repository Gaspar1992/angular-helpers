import {
  computed,
  DestroyRef,
  effect,
  inject,
  InjectionToken,
  Injector,
  inputBinding,
  isSignal,
  outputBinding,
  signal,
  twoWayBinding,
  untracked,
  ViewContainerRef,
  type Binding,
  type ComponentRef,
  type EnvironmentInjector,
  type InputSignal,
  type InputSignalWithTransform,
  type ModelSignal,
  type OutputRef,
  type Signal,
  type Type,
  type WritableSignal,
} from '@angular/core';
import { injectPlatform } from '../utils/platform';
import { assertInjector, type InjectorOptions } from './assert-injector';
import {
  ERROR_BOUNDARY,
  injectErrorBoundaryReporter,
  type ErrorBoundaryHandler,
} from './inject-error-boundary-reporter';

export type ComponentResourceStatus = 'idle' | 'loading' | 'resolved' | 'error';

/**
 * Extracts signal inputs and models from component type `T` as reactive getter functions `() => V`.
 *
 * Note: `input()` and `input.required()` share `InputSignal<V>` in Angular's type system,
 * and input aliases cannot be inferred by TypeScript.
 */
export type ComponentInputsOf<T> = {
  [
    K in keyof T as T[K] extends InputSignalWithTransform<unknown, unknown>
      ? K
      : T[K] extends ModelSignal<unknown>
        ? K
        : T[K] extends InputSignal<unknown>
          ? K
          : never
  ]?: T[K] extends InputSignalWithTransform<unknown, infer TTransform>
    ? () => TTransform
    : T[K] extends ModelSignal<infer V>
      ? () => V
      : T[K] extends InputSignal<infer V>
        ? () => V
        : never;
};

/**
 * Extracts `output()`, `outputFromObservable()`, and `EventEmitter` outputs from `T` as typed listeners.
 */
export type ComponentOutputsOf<T> = {
  [K in keyof T as T[K] extends OutputRef<unknown> ? K : never]?: T[K] extends OutputRef<infer V>
    ? (value: V) => void
    : never;
};

/**
 * Extracts `model()` signals from `T` for `twoWayBinding()`.
 */
export type ComponentModelsOf<T> = {
  [K in keyof T as T[K] extends ModelSignal<unknown> ? K : never]?: T[K] extends ModelSignal<
    infer V
  >
    ? WritableSignal<V>
    : never;
};

export interface ComponentBindingsOf<T> {
  inputs?: ComponentInputsOf<T>;
  outputs?: ComponentOutputsOf<T>;
  models?: ComponentModelsOf<T>;
}

export type ComponentLoader<T = unknown> = (signal: AbortSignal) => Promise<Type<T>>;
export type ComponentRegistry = Record<string, ComponentLoader<unknown>>;
export type ComponentTypeOf<L> = L extends ComponentLoader<infer T> ? T : never;

/**
 * Context injected via `COMPONENT_RESOURCE_ERROR` into an `errorComponent`.
 */
export interface ComponentResourceErrorContext {
  readonly error: unknown;
  readonly key: string | null | undefined;
  readonly retry: () => void;
}

/**
 * Injection token providing error details and a `retry()` callback to `errorComponent`.
 */
export const COMPONENT_RESOURCE_ERROR = new InjectionToken<ComponentResourceErrorContext>(
  'COMPONENT_RESOURCE_ERROR',
);

/**
 * Context injected via `COMPONENT_RESOURCE_LOADING` into a `loadingComponent`.
 */
export interface ComponentResourceLoadingContext {
  readonly key: string;
}

/**
 * Injection token providing loading context (the active `key`) to `loadingComponent`.
 */
export const COMPONENT_RESOURCE_LOADING = new InjectionToken<ComponentResourceLoadingContext>(
  'COMPONENT_RESOURCE_LOADING',
);

export interface ComponentResourceBaseOptions extends InjectorOptions {
  /**
   * Target container where dynamic components are mounted.
   * Accepts a `ViewContainerRef` or a signal (e.g. `viewChild('slot', { read: ViewContainerRef })`).
   * Defaults to `inject(ViewContainerRef)` when omitted.
   */
  container?: ViewContainerRef | Signal<ViewContainerRef | undefined>;
  /**
   * Maximum number of component types (`Type<T>`) retained in the LRU cache.
   * Caching provides synchronous hits without flickering through `'loading'`; it does not evict ESM module chunks.
   * Default: `16`. Set to `0` to disable caching.
   */
  cacheSize?: number;
  /**
   * Keeps the previously mounted component visible while the next key loads and swaps atomically on resolve.
   * On error, the previous component is always destroyed.
   * Default: `false`.
   */
  keepPreviousComponent?: boolean;
  /**
   * Optional loading component mounted into the same `ViewContainerRef` while loading
   * when `keepPreviousComponent` is `false` or no component is currently mounted.
   * Loading context is provided via `COMPONENT_RESOURCE_LOADING`.
   */
  loadingComponent?: Type<unknown>;
  /**
   * Optional fallback component mounted into the same `ViewContainerRef` when loading fails,
   * instantiation throws, or a child reports an error via `ERROR_BOUNDARY` / `injectErrorBoundaryReporter()`.
   * Error context is provided via `COMPONENT_RESOURCE_ERROR`.
   */
  errorComponent?: Type<unknown>;
  /**
   * Optional `EnvironmentInjector` passed to `ViewContainerRef.createComponent(...)`.
   */
  environmentInjector?: EnvironmentInjector;
}

export interface ComponentResourceLoaderOptions<T, K extends string = string>
  extends ComponentResourceBaseOptions, ComponentBindingsOf<T> {
  key: Signal<K | null | undefined>;
  loader: (key: K, signal: AbortSignal) => Promise<Type<T>>;
}

export interface ComponentResourceRegistryOptions<
  R extends ComponentRegistry,
> extends ComponentResourceBaseOptions {
  key: Signal<Extract<keyof R, string> | null | undefined>;
  registry: R;
  bindings?: {
    [K in Extract<keyof R, string>]?: ComponentBindingsOf<ComponentTypeOf<R[K]>>;
  };
}

export interface ComponentResourceRef<T = unknown, K extends string = string> {
  readonly status: Signal<ComponentResourceStatus>;
  readonly isLoading: Signal<boolean>;
  readonly error: Signal<unknown>;
  readonly componentRef: Signal<ComponentRef<T> | undefined>;
  /** Invalidates the cached type for the current key and triggers a fresh load. */
  reload(): void;
  /** Pre-warms the LRU type cache for `key` without affecting the active view or status. */
  prefetch(key: K): Promise<void>;
  /** Clears the LRU type cache and aborts in-flight prefetches without destroying the currently mounted component. */
  clearCache(): void;
  /** Idempotent: aborts in-flight loads and prefetches, destroys mounted/loading/error refs, stops the effect, and clears cache. */
  destroy(): void;
}

type AnyComponentResourceOptions =
  | ComponentResourceLoaderOptions<unknown, string>
  | ComponentResourceRegistryOptions<ComponentRegistry>;

function isRegistryOptions(
  options: AnyComponentResourceOptions,
): options is ComponentResourceRegistryOptions<ComponentRegistry> {
  return 'registry' in options;
}

function buildBindings(bindings?: ComponentBindingsOf<unknown>): Binding[] {
  if (!bindings) {
    return [];
  }

  const result: Binding[] = [];

  if (bindings.inputs) {
    for (const [name, getter] of Object.entries(bindings.inputs)) {
      if (typeof getter === 'function') {
        result.push(inputBinding(name, getter as () => unknown));
      }
    }
  }

  if (bindings.outputs) {
    for (const [name, listener] of Object.entries(bindings.outputs)) {
      if (typeof listener === 'function') {
        result.push(outputBinding(name, listener as (event: unknown) => unknown));
      }
    }
  }

  if (bindings.models) {
    for (const [name, modelSignal] of Object.entries(bindings.models)) {
      if (modelSignal) {
        result.push(twoWayBinding(name, modelSignal as WritableSignal<unknown>));
      }
    }
  }

  return result;
}

/**
 * Reactively lazy-loads and mounts components into a `ViewContainerRef` based on a reactive `key`.
 *
 * Supports:
 * - Abortable async loading with race-condition protection (`AbortSignal`).
 * - Bounded LRU caching of component `Type<T>` (never live `ComponentRef` instances) for synchronous cache hits.
 * - Idiomatic Angular bindings (`inputBinding`, `outputBinding`, `twoWayBinding`) in both homogeneous loader mode
 *   and heterogeneous typed registry mode.
 * - Error fallback via `errorComponent` (`COMPONENT_RESOURCE_ERROR`) and child `ERROR_BOUNDARY` integration.
 * - Zoneless and SSR-safe execution.
 */
export function componentResource<T, K extends string = string>(
  options: ComponentResourceLoaderOptions<T, K>,
): ComponentResourceRef<T, K>;
export function componentResource<R extends ComponentRegistry>(
  options: ComponentResourceRegistryOptions<R>,
): ComponentResourceRef<ComponentTypeOf<R[keyof R]>, Extract<keyof R, string>>;
export function componentResource(
  options: AnyComponentResourceOptions,
): ComponentResourceRef<unknown, string> {
  return assertInjector(componentResource, options.injector, () => {
    const platform = injectPlatform();
    const statusSig = signal<ComponentResourceStatus>('idle');
    const errorSig = signal<unknown>(undefined);
    const componentRefSig = signal<ComponentRef<unknown> | undefined>(undefined);
    const isLoading = computed(() => statusSig() === 'loading');

    if (!platform.isBrowser) {
      return {
        status: statusSig.asReadonly(),
        isLoading,
        error: errorSig.asReadonly(),
        componentRef: componentRefSig.asReadonly(),
        reload: () => {},
        prefetch: () => Promise.resolve(),
        clearCache: () => {},
        destroy: () => {},
      };
    }

    const hostInjector = inject(Injector);
    const destroyRef = inject(DestroyRef);
    const parentErrorReporter = injectErrorBoundaryReporter({ injector: hostInjector });
    const containerSource = options.container ?? inject(ViewContainerRef);

    const maxCacheSize = Math.max(0, Math.floor(options.cacheSize ?? 16));
    const cache = new Map<string, Type<unknown>>();
    const reloadVersion = signal(0);

    interface InFlightPrefetch {
      controller: AbortController;
      promise: Promise<Type<unknown>>;
      settled: Promise<void>;
    }

    const inFlightPrefetches = new Map<string, InFlightPrefetch>();

    let activeRef: ComponentRef<unknown> | undefined;
    let loadingRef: ComponentRef<unknown> | undefined;
    let errorRef: ComponentRef<unknown> | undefined;
    let activeAbortController: AbortController | undefined;
    let activeLoadKey: string | undefined;
    let activeLoadPromise: Promise<Type<unknown>> | undefined;
    let currentRunId = 0;
    let destroyed = false;

    const getCached = (key: string): Type<unknown> | undefined => {
      if (maxCacheSize <= 0 || !cache.has(key)) {
        return undefined;
      }
      const value = cache.get(key);
      if (value === undefined) {
        return undefined;
      }
      // Refresh LRU recency order.
      cache.delete(key);
      cache.set(key, value);
      return value;
    };

    const setCached = (key: string, type: Type<unknown>): void => {
      if (maxCacheSize <= 0) {
        return;
      }
      if (cache.has(key)) {
        cache.delete(key);
      }
      cache.set(key, type);
      while (cache.size > maxCacheSize) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey === undefined) {
          break;
        }
        cache.delete(oldestKey);
      }
    };

    const destroyActiveRef = (): void => {
      if (activeRef) {
        activeRef.destroy();
        activeRef = undefined;
      }
    };

    const destroyLoadingRef = (): void => {
      if (loadingRef) {
        loadingRef.destroy();
        loadingRef = undefined;
      }
    };

    const destroyErrorRef = (): void => {
      if (errorRef) {
        errorRef.destroy();
        errorRef = undefined;
      }
    };

    const abortInFlight = (): void => {
      if (activeAbortController) {
        activeAbortController.abort();
        activeAbortController = undefined;
      }
      activeLoadKey = undefined;
      activeLoadPromise = undefined;
    };

    const abortAllPrefetches = (): void => {
      for (const entry of inFlightPrefetches.values()) {
        entry.controller.abort();
      }
      inFlightPrefetches.clear();
    };

    const getLoaderForKey = (
      key: string,
    ): ((signal: AbortSignal) => Promise<Type<unknown>>) | undefined => {
      if (isRegistryOptions(options)) {
        return Object.prototype.hasOwnProperty.call(options.registry, key)
          ? options.registry[key]
          : undefined;
      }
      return (signal) => options.loader(key, signal);
    };

    const reload = (): void => {
      if (destroyed) {
        return;
      }
      const key = untracked(options.key);
      if (key !== null && key !== undefined) {
        cache.delete(key);
        const pending = inFlightPrefetches.get(key);
        if (pending) {
          pending.controller.abort();
          inFlightPrefetches.delete(key);
        }
      }
      reloadVersion.update((v) => v + 1);
    };

    const prefetch = (key: string): Promise<void> => {
      if (destroyed || maxCacheSize <= 0 || getCached(key) !== undefined) {
        return Promise.resolve();
      }

      const existing = inFlightPrefetches.get(key);
      if (existing) {
        return existing.settled;
      }

      if (activeAbortController && activeLoadKey === key && activeLoadPromise) {
        return activeLoadPromise.then(
          () => undefined,
          () => undefined,
        );
      }

      const loadFn = getLoaderForKey(key);
      if (!loadFn) {
        return Promise.resolve();
      }

      const controller = new AbortController();
      let rawPromise: Promise<Type<unknown>>;
      try {
        rawPromise = Promise.resolve(loadFn(controller.signal));
      } catch {
        return Promise.resolve();
      }

      const entry: InFlightPrefetch = {
        controller,
        promise: rawPromise,
        settled: Promise.resolve(),
      };

      entry.settled = rawPromise.then(
        (type) => {
          if (inFlightPrefetches.get(key) === entry) {
            inFlightPrefetches.delete(key);
          }
          if (!destroyed && !controller.signal.aborted) {
            setCached(key, type);
          }
        },
        () => {
          if (inFlightPrefetches.get(key) === entry) {
            inFlightPrefetches.delete(key);
          }
        },
      );

      inFlightPrefetches.set(key, entry);
      return entry.settled;
    };

    const clearCache = (): void => {
      abortAllPrefetches();
      cache.clear();
    };

    const mountLoadingComponent = (vcr: ViewContainerRef, key: string): void => {
      destroyLoadingRef();
      if (!options.loadingComponent) {
        return;
      }

      const loadingContext: ComponentResourceLoadingContext = { key };
      const loadingInjector = Injector.create({
        parent: hostInjector,
        providers: [{ provide: COMPONENT_RESOURCE_LOADING, useValue: loadingContext }],
      });

      loadingRef = vcr.createComponent(options.loadingComponent, {
        injector: loadingInjector,
        environmentInjector: options.environmentInjector,
      });
    };

    const mountErrorComponent = (
      vcr: ViewContainerRef,
      err: unknown,
      key: string | null | undefined,
    ): void => {
      destroyActiveRef();
      destroyLoadingRef();
      destroyErrorRef();
      componentRefSig.set(undefined);
      errorSig.set(err);
      statusSig.set('error');

      if (!options.errorComponent) {
        return;
      }

      const errorContext: ComponentResourceErrorContext = {
        error: err,
        key,
        retry: reload,
      };
      const errorInjector = Injector.create({
        parent: hostInjector,
        providers: [{ provide: COMPONENT_RESOURCE_ERROR, useValue: errorContext }],
      });

      try {
        errorRef = vcr.createComponent(options.errorComponent, {
          injector: errorInjector,
          environmentInjector: options.environmentInjector,
        });
      } catch (fallbackErr) {
        destroyErrorRef();
        parentErrorReporter(fallbackErr);
      }
    };

    const resolveBindingsForKey = (key: string): ComponentBindingsOf<unknown> | undefined => {
      if (isRegistryOptions(options)) {
        return options.bindings?.[key];
      }
      return {
        inputs: options.inputs,
        outputs: options.outputs,
        models: options.models,
      };
    };

    const mountResolvedComponent = (
      vcr: ViewContainerRef,
      type: Type<unknown>,
      key: string,
      runId: number,
    ): void => {
      let isCreating = false;
      let hasSyncChildError = false;
      let syncChildError: unknown;

      const handleChildError = (err: unknown): void => {
        if (destroyed || runId !== currentRunId) {
          return;
        }
        if (isCreating) {
          if (!hasSyncChildError) {
            hasSyncChildError = true;
            syncChildError = err;
          }
          return;
        }
        mountErrorComponent(vcr, err, key);
        if (!options.errorComponent) {
          parentErrorReporter(err);
        }
      };

      const boundaryHandler: ErrorBoundaryHandler = {
        handleError: handleChildError,
        reportError: handleChildError,
      };

      const childInjector = Injector.create({
        parent: hostInjector,
        providers: [{ provide: ERROR_BOUNDARY, useValue: boundaryHandler }],
      });

      const bindings = buildBindings(resolveBindingsForKey(key));

      destroyActiveRef();
      destroyLoadingRef();
      destroyErrorRef();

      let ref: ComponentRef<unknown>;
      isCreating = true;
      try {
        ref = vcr.createComponent(type, {
          bindings,
          injector: childInjector,
          environmentInjector: options.environmentInjector,
        });
      } catch (err) {
        isCreating = false;
        if (destroyed || runId !== currentRunId) {
          return;
        }
        mountErrorComponent(vcr, err, key);
        return;
      }
      isCreating = false;

      if (destroyed || runId !== currentRunId) {
        ref.destroy();
        return;
      }

      if (hasSyncChildError) {
        ref.destroy();
        mountErrorComponent(vcr, syncChildError, key);
        if (!options.errorComponent) {
          parentErrorReporter(syncChildError);
        }
        return;
      }

      activeRef = ref;
      componentRefSig.set(ref);
      errorSig.set(undefined);
      statusSig.set('resolved');
    };

    const effectRef = effect(
      (onCleanup) => {
        const vcr = isSignal(containerSource) ? containerSource() : containerSource;
        const key = options.key();
        reloadVersion();

        untracked(() => {
          const runId = ++currentRunId;
          abortInFlight();

          if (destroyed || !vcr || key === null || key === undefined) {
            destroyActiveRef();
            destroyLoadingRef();
            destroyErrorRef();
            componentRefSig.set(undefined);
            errorSig.set(undefined);
            statusSig.set('idle');
            return;
          }

          const cachedType = getCached(key);
          if (cachedType) {
            mountResolvedComponent(vcr, cachedType, key, runId);
            return;
          }

          destroyErrorRef();
          if (!options.keepPreviousComponent) {
            destroyActiveRef();
            componentRefSig.set(undefined);
          }

          errorSig.set(undefined);
          statusSig.set('loading');

          const inFlightPrefetch = inFlightPrefetches.get(key);
          let controller: AbortController;
          let loadPromise: Promise<Type<unknown>>;

          if (inFlightPrefetch) {
            inFlightPrefetches.delete(key);
            if (!activeRef) {
              mountLoadingComponent(vcr, key);
            }
            controller = inFlightPrefetch.controller;
            loadPromise = inFlightPrefetch.promise;
            activeAbortController = controller;
            activeLoadKey = key;
            activeLoadPromise = loadPromise;
          } else {
            const loadFn = getLoaderForKey(key);
            if (!loadFn) {
              mountErrorComponent(
                vcr,
                new Error(`No component loader registered for key "${key}"`),
                key,
              );
              return;
            }

            if (!activeRef) {
              mountLoadingComponent(vcr, key);
            }

            controller = new AbortController();
            activeAbortController = controller;
            activeLoadKey = key;

            try {
              loadPromise = Promise.resolve(loadFn(controller.signal));
            } catch (err) {
              if (destroyed || runId !== currentRunId || controller.signal.aborted) {
                return;
              }
              activeAbortController = undefined;
              activeLoadKey = undefined;
              activeLoadPromise = undefined;
              mountErrorComponent(vcr, err, key);
              return;
            }

            activeLoadPromise = loadPromise;
          }

          loadPromise.then(
            (type) => {
              if (destroyed || runId !== currentRunId || controller.signal.aborted) {
                return;
              }
              activeAbortController = undefined;
              activeLoadKey = undefined;
              activeLoadPromise = undefined;
              setCached(key, type);
              mountResolvedComponent(vcr, type, key, runId);
            },
            (err: unknown) => {
              if (destroyed || runId !== currentRunId || controller.signal.aborted) {
                return;
              }
              activeAbortController = undefined;
              activeLoadKey = undefined;
              activeLoadPromise = undefined;
              mountErrorComponent(vcr, err, key);
            },
          );
        });

        onCleanup(() => {
          abortInFlight();
        });
      },
      { injector: hostInjector },
    );

    const destroy = (): void => {
      if (destroyed) {
        return;
      }
      destroyed = true;
      currentRunId++;
      abortInFlight();
      abortAllPrefetches();
      destroyActiveRef();
      destroyLoadingRef();
      destroyErrorRef();
      effectRef.destroy();
      cache.clear();
      componentRefSig.set(undefined);
      statusSig.set('idle');
    };

    destroyRef.onDestroy(() => {
      destroy();
    });

    return {
      status: statusSig.asReadonly(),
      isLoading,
      error: errorSig.asReadonly(),
      componentRef: componentRefSig.asReadonly(),
      reload,
      prefetch,
      clearCache,
      destroy,
    };
  });
}
