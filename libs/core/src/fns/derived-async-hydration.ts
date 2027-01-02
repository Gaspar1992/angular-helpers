import {
  computed,
  DestroyRef,
  inject,
  signal,
  TransferState,
  untracked,
  type ValueEqualityFn,
  type WritableSignal,
} from '@angular/core';
import { injectPlatform } from '../utils/platform';
import type {
  DerivedAsyncSignal,
  DerivedAsyncStatus,
  DerivedAsyncTransferStateConfig,
} from './derived-async';
import { ɵreadTransferState, ɵwriteTransferState } from './transfer-state-signal';

/** @internal */
export interface ɵNormalizedTransferStateConfig<T> {
  readonly keyFn: () => string;
  readonly removeOnRead: boolean;
  readonly serialize?: (value: T) => unknown;
  readonly deserialize?: (raw: unknown) => T;
}

/** @internal */
export function ɵnormalizeTransferStateConfig<T>(
  config: DerivedAsyncTransferStateConfig<T> | undefined,
): ɵNormalizedTransferStateConfig<T> | null {
  if (config === undefined) {
    return null;
  }
  if (typeof config === 'string') {
    return { keyFn: () => config, removeOnRead: true };
  }
  if (typeof config === 'function') {
    return { keyFn: config, removeOnRead: true };
  }
  const { key, removeOnRead = true, serialize, deserialize } = config;
  return {
    keyFn: typeof key === 'function' ? key : () => key,
    removeOnRead,
    serialize,
    deserialize,
  };
}

/** @internal */
export function ɵisPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}

/** @internal */
export interface ɵDerivedAsyncHydrationOptions<T> {
  readonly initialValue?: T;
  readonly equal?: ValueEqualityFn<T | undefined> | ValueEqualityFn<T>;
  readonly transferState?: DerivedAsyncTransferStateConfig<T>;
}

/** @internal */
export type ɵDerivedAsyncHydrationSetup<T, TError = unknown> =
  | { readonly shouldRun: false; readonly state: DerivedAsyncSignal<T | undefined, TError> }
  | {
      readonly shouldRun: true;
      readonly state: DerivedAsyncSignal<T | undefined, TError>;
      readonly valueSig: WritableSignal<T | undefined>;
      readonly statusSig: WritableSignal<DerivedAsyncStatus>;
      readonly errorSig: WritableSignal<TError | undefined>;
      readonly initialValue: T | undefined;
      readonly initialResolvedValue: T | undefined;
      readonly resolveEffectRun: () => {
        readonly skip: boolean;
        readonly transferKey: string | undefined;
      };
      readonly writeServerTransferState: (transferKey: string | undefined, value: T) => void;
    };

/**
 * Shared internal lifecycle helper for `derivedAsync` and `rxDerivedAsync`.
 * @internal
 */
export function ɵsetupDerivedAsyncHydration<T, TError = unknown>(
  options?: ɵDerivedAsyncHydrationOptions<T>,
): ɵDerivedAsyncHydrationSetup<T, TError> {
  const platform = injectPlatform();
  const initialValue = options?.initialValue;
  const transferConfig = ɵnormalizeTransferStateConfig(options?.transferState);
  const signalOptions = options?.equal
    ? { equal: options.equal as ValueEqualityFn<T | undefined> }
    : undefined;

  const valueSig = signal<T | undefined>(initialValue, signalOptions);
  const statusSig = signal<DerivedAsyncStatus>('idle');
  const errorSig = signal<TError | undefined>(undefined);
  const isLoading = computed(() => statusSig() === 'loading');

  if (!platform.isBrowser && !transferConfig) {
    return {
      shouldRun: false,
      state: {
        value: valueSig.asReadonly(),
        status: statusSig.asReadonly(),
        isLoading,
        error: errorSig.asReadonly(),
        reload: () => {},
      },
    };
  }

  const destroyRef = inject(DestroyRef);
  const reloadTrigger = signal(0);
  let isDestroyed = false;

  destroyRef.onDestroy(() => {
    isDestroyed = true;
  });

  const transferState = transferConfig ? inject(TransferState, { optional: true }) : null;
  let initialResolvedValue: T | undefined = initialValue;
  let skipHydratedRun = false;
  let hydratedKey: string | undefined;

  const state: DerivedAsyncSignal<T | undefined, TError> = {
    value: valueSig.asReadonly(),
    status: statusSig.asReadonly(),
    isLoading,
    error: errorSig.asReadonly(),
    reload: () => {
      if (isDestroyed) {
        return;
      }
      skipHydratedRun = false;
      reloadTrigger.update((v) => v + 1);
    },
  };

  if (platform.isBrowser && transferConfig && transferState) {
    const initialTransferKey = untracked(() => transferConfig.keyFn());
    const hydrated = ɵreadTransferState<T, unknown>(transferState, initialTransferKey, {
      removeOnRead: transferConfig.removeOnRead,
      deserialize: transferConfig.deserialize,
    });
    if (hydrated.hit) {
      initialResolvedValue = hydrated.value;
      valueSig.set(hydrated.value);
      statusSig.set('resolved');
      skipHydratedRun = true;
      hydratedKey = initialTransferKey;
    }
  }

  const writeServerTransferState = (transferKey: string | undefined, value: T): void => {
    if (!platform.isServer || !transferConfig || transferKey === undefined) {
      return;
    }
    ɵwriteTransferState<T, unknown>(transferState, transferKey, value, {
      serialize: transferConfig.serialize,
    });
  };

  const resolveEffectRun = () => {
    reloadTrigger();
    const transferKey = transferConfig ? transferConfig.keyFn() : undefined;
    if (skipHydratedRun) {
      skipHydratedRun = false;
      if (transferKey === hydratedKey) {
        return { skip: true, transferKey };
      }
    }
    return { skip: false, transferKey };
  };

  return {
    shouldRun: true,
    state,
    valueSig,
    statusSig,
    errorSig,
    initialValue,
    initialResolvedValue,
    resolveEffectRun,
    writeServerTransferState,
  };
}
