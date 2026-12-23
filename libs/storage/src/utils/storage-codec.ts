import type {
  StorageSerializer,
  StorageSerializerOption,
  StorageSignalOptions as WorkerStorageSignalOptions,
} from '@angular-helpers/storage/worker';

/**
 * Type guard checking whether a serializer option is an inline `{ read, write }` hook.
 */
export function isInlineSerializer<T>(
  serializer: StorageSerializerOption<T> | undefined,
): serializer is StorageSerializer<T> {
  return (
    typeof serializer === 'object' &&
    serializer !== null &&
    typeof serializer.read === 'function' &&
    typeof serializer.write === 'function'
  );
}

/**
 * Applies an optional namespace prefix to a storage key, aligned with `StorageOptions.prefix`
 * in `@angular-helpers/browser-web-apis` (`prefix ? `${prefix}:${key}` : key`).
 */
export function applyStorageKeyPrefix(key: string, prefix?: string): string {
  return prefix ? `${prefix}:${key}` : key;
}

/**
 * Strips main-thread-only options (`prefix`, `mergeDefaults`, `removeOnNull`) and replaces
 * inline `StorageSerializer<T>` objects with `'json'` before invoking storage transports
 * (including `WorkerStorageTransport`).
 */
export function toTransportOptions<T>(
  options: WorkerStorageSignalOptions<T>,
): WorkerStorageSignalOptions<T> {
  const {
    prefix: _prefix,
    mergeDefaults: _mergeDefaults,
    removeOnNull: _removeOnNull,
    serializer,
    ...rest
  } = options;

  if (isInlineSerializer(serializer)) {
    return {
      ...rest,
      serializer: 'json',
    };
  }

  return {
    ...rest,
    ...(serializer !== undefined ? { serializer } : {}),
  };
}

/**
 * Encodes a value on the main thread when an inline `StorageSerializer<T>` is configured.
 */
export function encodeForTransport<T>(
  value: T,
  serializer: StorageSerializerOption<T> | undefined,
): unknown {
  if (isInlineSerializer(serializer)) {
    return serializer.write(value);
  }
  return value;
}

/**
 * Decodes a transport-returned value on the main thread when an inline `StorageSerializer<T>` is configured.
 */
export function decodeFromTransport<T>(
  raw: unknown,
  serializer: StorageSerializerOption<T> | undefined,
): T {
  if (isInlineSerializer(serializer)) {
    const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
    return serializer.read(text);
  }
  return raw as T;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Merges a persisted value with `defaults` when `mergeDefaults` is enabled.
 * - `true`: shallow merge for plain objects only; arrays, primitives, and class instances replace defaults.
 * - function: invokes `mergeDefaults(storageValue, defaults)`.
 */
export function applyMergeDefaults<T>(
  storageValue: T,
  defaults: T,
  mergeDefaults: WorkerStorageSignalOptions<T>['mergeDefaults'],
): T {
  if (!mergeDefaults) {
    return storageValue;
  }
  if (typeof mergeDefaults === 'function') {
    return mergeDefaults(storageValue, defaults);
  }
  if (isPlainObject(storageValue) && isPlainObject(defaults)) {
    return { ...defaults, ...storageValue } as T;
  }
  return storageValue;
}

/**
 * Determines whether cross-tab synchronization should be active.
 * Enabled by default only for `storageType: 'local'` in browser environments.
 */
export function shouldEnableCrossTabSync(
  storageType: WorkerStorageSignalOptions['storageType'],
  crossTabSync: boolean | undefined,
  isBrowser: boolean,
): boolean {
  if (!isBrowser) {
    return false;
  }
  if (crossTabSync !== undefined) {
    return crossTabSync;
  }
  return (storageType ?? 'local') === 'local';
}

/**
 * Processes an incoming `transport.onChange` payload through inline deserialization,
 * `validator`, and `mergeDefaults`, reverting to `defaultValue` on deletion (`undefined`)
 * or validation/deserialization failure.
 */
export function resolveIncomingStorageValue<T>(
  raw: unknown,
  defaultValue: T,
  options: WorkerStorageSignalOptions<T>,
  onValidationFail?: () => void,
): { value: T; valid: boolean; deleted: boolean } {
  if (raw === undefined) {
    return { value: defaultValue, valid: true, deleted: true };
  }

  let decoded: T;
  try {
    decoded = decodeFromTransport<T>(raw, options.serializer);
  } catch {
    onValidationFail?.();
    return { value: defaultValue, valid: false, deleted: false };
  }

  if (options.validator && !options.validator(decoded)) {
    onValidationFail?.();
    return { value: defaultValue, valid: false, deleted: false };
  }

  return {
    value: applyMergeDefaults(decoded, defaultValue, options.mergeDefaults),
    valid: true,
    deleted: false,
  };
}
