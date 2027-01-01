import {
  inject,
  isDevMode,
  makeStateKey,
  signal,
  TransferState,
  untracked,
  type ValueEqualityFn,
  type WritableSignal,
} from '@angular/core';
import { injectPlatform } from '../utils/platform';
import { assertInjector, type InjectorOptions } from './assert-injector';

/**
 * Custom serialization and deserialization hooks for `TransferState` payloads.
 */
export interface TransferStateCodecOptions<T, TSerialized = T> {
  /** Custom serializer invoked on the server before storing into `TransferState`. */
  readonly serialize?: (value: T) => TSerialized;
  /** Custom deserializer invoked in the browser after reading from `TransferState`. */
  readonly deserialize?: (raw: TSerialized) => T;
}

/**
 * Configuration options for `transferStateSignal`.
 */
export interface TransferStateSignalOptions<T, TSerialized = T>
  extends TransferStateCodecOptions<T, TSerialized>, InjectorOptions {
  /**
   * Whether to remove the key from `TransferState` after hydrating in the browser
   * to free memory. Default: `true`.
   */
  readonly removeOnRead?: boolean;
  /** Custom equality comparator passed to Angular's `signal()`. */
  readonly equal?: ValueEqualityFn<T>;
}

/**
 * Internal options for `ɵreadTransferState`.
 * @internal
 */
export interface ɵTransferStateReadOptions<T, TSerialized = T> extends Pick<
  TransferStateCodecOptions<T, TSerialized>,
  'deserialize'
> {
  /** Whether to remove the key from `TransferState` after reading it. Default: `true`. */
  readonly removeOnRead?: boolean;
  /** Optional error callback invoked if deserialization fails. */
  readonly onError?: (error: unknown) => void;
}

/**
 * Internal options for `ɵwriteTransferState`.
 * @internal
 */
export interface ɵTransferStateWriteOptions<T, TSerialized = T> extends Pick<
  TransferStateCodecOptions<T, TSerialized>,
  'serialize'
> {
  /** Optional error callback invoked if serialization or `TransferState.set` fails. */
  readonly onError?: (error: unknown) => void;
  /**
   * Whether to eagerly validate the payload via `JSON.stringify` before calling
   * `TransferState.set`. Defaults to Angular's `isDevMode()` so development and test
   * runs reject nested circular objects and `BigInt` values safely while production
   * avoids a duplicate serialization pass before `TransferState.toJson()`.
   */
  readonly validate?: boolean;
}

/**
 * Result returned by `ɵreadTransferState`.
 * @internal
 */
export type ɵTransferStateReadResult<T> =
  | { readonly hit: true; readonly value: T }
  | { readonly hit: false };

/**
 * Internal helper shared across `@angular-helpers/core`, `@angular-helpers/core/state`,
 * `@angular-helpers/core/rxjs-interop`, and `@angular-helpers/storage` to safely serialize
 * and store JSON-compatible values into Angular `TransferState`.
 *
 * Returns `true` when the value was written to `TransferState`, or `false` if `TransferState`
 * is absent, the value is `undefined`, or serialization fails.
 *
 * @internal
 */
export function ɵwriteTransferState<T, TSerialized = T>(
  transferState: TransferState | null | undefined,
  key: string,
  value: T | undefined,
  options?: ɵTransferStateWriteOptions<T, TSerialized>,
): boolean {
  if (!transferState || value === undefined) {
    return false;
  }

  try {
    const payload = options?.serialize
      ? options.serialize(value)
      : (value as unknown as TSerialized);

    const payloadType = typeof payload;
    if (payloadType === 'undefined' || payloadType === 'function' || payloadType === 'symbol') {
      return false;
    }

    if (payloadType === 'bigint') {
      throw new TypeError('Do not know how to serialize a BigInt');
    }

    const shouldValidate = options?.validate ?? isDevMode();
    if (shouldValidate && JSON.stringify(payload) === undefined) {
      return false;
    }

    transferState.set(makeStateKey<TSerialized>(key), payload);
    return true;
  } catch (err) {
    options?.onError?.(err);
    return false;
  }
}

/**
 * Internal helper shared across `@angular-helpers/core`, `@angular-helpers/core/state`,
 * `@angular-helpers/core/rxjs-interop`, and `@angular-helpers/storage` to safely read
 * and optionally remove values from Angular `TransferState`.
 *
 * @internal
 */
export function ɵreadTransferState<T, TSerialized = T>(
  transferState: TransferState | null | undefined,
  key: string,
  options?: ɵTransferStateReadOptions<T, TSerialized>,
): ɵTransferStateReadResult<T> {
  if (!transferState) {
    return { hit: false };
  }

  const stateKey = makeStateKey<TSerialized>(key);
  if (!transferState.hasKey(stateKey)) {
    return { hit: false };
  }

  const raw = transferState.get<TSerialized | undefined>(stateKey, undefined);
  if (options?.removeOnRead !== false) {
    transferState.remove(stateKey);
  }

  if (raw === undefined) {
    return { hit: false };
  }

  try {
    const value = options?.deserialize ? options.deserialize(raw) : (raw as unknown as T);
    return { hit: true, value };
  } catch (err) {
    options?.onError?.(err);
    return { hit: false };
  }
}

function resolveInitialValue<T>(initialValue: T | (() => T)): T {
  return typeof initialValue === 'function' ? (initialValue as () => T)() : initialValue;
}

/**
 * Creates a `WritableSignal<T>` that serializes its value into Angular `TransferState`
 * during SSR and hydrates it synchronously in the browser without re-running the factory.
 *
 * - On the server: evaluates `initialValue` (invoking it if a factory is provided), stores
 *   the JSON-safe (or custom-serialized) value under `makeStateKey(key)`, and keeps
 *   `TransferState` synchronized on subsequent `.set()` / `.update()` calls.
 * - In the browser: reads the transferred payload from `TransferState` immediately,
 *   removes the consumed key by default (`removeOnRead: true`), and falls back safely to
 *   `initialValue` when `TransferState` is absent, the key is missing, or deserialization fails.
 *
 * @example
 * ```ts
 * readonly config = transferStateSignal('app:config', () => computeServerConfig());
 * ```
 */
export function transferStateSignal<T, TSerialized = T>(
  key: string,
  initialValue: T | (() => T),
  options?: TransferStateSignalOptions<T, TSerialized>,
): WritableSignal<T> {
  return assertInjector(transferStateSignal, options?.injector, () => {
    const platform = injectPlatform();
    const transferState = inject(TransferState, { optional: true });
    const signalOptions = options?.equal ? { equal: options.equal } : undefined;

    if (platform.isBrowser) {
      const hydrated = ɵreadTransferState<T, TSerialized>(transferState, key, {
        removeOnRead: options?.removeOnRead,
        deserialize: options?.deserialize,
      });

      const resolved = hydrated.hit ? hydrated.value : resolveInitialValue(initialValue);
      return signal<T>(resolved, signalOptions);
    }

    const resolved = resolveInitialValue(initialValue);
    const sig = signal<T>(resolved, signalOptions);

    if (platform.isServer && transferState) {
      const writeOptions: ɵTransferStateWriteOptions<T, TSerialized> | undefined =
        options?.serialize ? { serialize: options.serialize } : undefined;

      ɵwriteTransferState(transferState, key, resolved, writeOptions);

      const originalSet = sig.set.bind(sig);
      const originalUpdate = sig.update.bind(sig);

      sig.set = (value: T): void => {
        const previous = untracked(sig);
        originalSet(value);
        const next = untracked(sig);
        if (!Object.is(previous, next)) {
          ɵwriteTransferState(transferState, key, next, writeOptions);
        }
      };

      sig.update = (updateFn: (value: T) => T): void => {
        const previous = untracked(sig);
        originalUpdate(updateFn);
        const next = untracked(sig);
        if (!Object.is(previous, next)) {
          ɵwriteTransferState(transferState, key, next, writeOptions);
        }
      };
    }

    return sig;
  });
}
