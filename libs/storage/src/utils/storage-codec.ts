import type {
  StorageSerializer,
  StorageSerializerOption,
  StorageSignalOptions as WorkerStorageSignalOptions,
} from '@angular-helpers/storage/worker';

export const STORAGE_ENVELOPE_MARKER = '__ah_storage_envelope__' as const;

export interface StorageEnvelope<T = unknown> {
  readonly [STORAGE_ENVELOPE_MARKER]: 1;
  readonly v: number;
  readonly data: T;
  readonly expiresAt?: number;
}

export type StorageMigrationErrorCode =
  | 'MIGRATION_MISSING'
  | 'MIGRATION_FAILED'
  | 'VERSION_MISMATCH'
  | 'VALIDATION_FAILED'
  | 'DECODE_FAILED';

export class StorageMigrationError extends Error {
  readonly code: StorageMigrationErrorCode;
  readonly key?: string;
  readonly fromVersion?: number;
  readonly toVersion?: number;

  constructor(
    code: StorageMigrationErrorCode,
    message: string,
    details?: {
      key?: string;
      fromVersion?: number;
      toVersion?: number;
      cause?: unknown;
    },
  ) {
    super(message, details?.cause !== undefined ? { cause: details.cause } : undefined);
    this.name = 'StorageMigrationError';
    this.code = code;
    this.key = details?.key;
    this.fromVersion = details?.fromVersion;
    this.toVersion = details?.toVersion;
  }
}

export interface ResolvedStoragePayload<T> {
  value: T;
  valid: boolean;
  deleted: boolean;
  expired: boolean;
  migrated: boolean;
  schemaDrift: boolean;
  error: Error | null;
}

function isPromiseLike<T>(value: T | PromiseLike<T>): value is PromiseLike<T> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as PromiseLike<T>).then === 'function'
  );
}

/**
 * Checks whether storage options require wrapping persisted values in a metadata envelope.
 */
export function usesStorageEnvelope<T>(
  options?: Pick<WorkerStorageSignalOptions<T>, 'ttl' | 'version'>,
): boolean {
  return options?.ttl !== undefined || options?.version !== undefined;
}

/**
 * Type guard checking whether a transport payload is a codec metadata envelope.
 */
export function isStorageEnvelope(value: unknown): value is StorageEnvelope {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (value as Record<string, unknown>)[STORAGE_ENVELOPE_MARKER] === 1 &&
    typeof (value as Record<string, unknown>)['v'] === 'number' &&
    'data' in value
  );
}

/**
 * Returns true when an envelope has a numeric `expiresAt` timestamp in the past or present.
 */
export function isEnvelopeExpired(envelope: StorageEnvelope, now = Date.now()): boolean {
  return typeof envelope.expiresAt === 'number' && now >= envelope.expiresAt;
}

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
 * Strips main-thread-only options (`prefix`, `mergeDefaults`, `removeOnNull`, `ttl`, `version`,
 * `migrate`) and replaces inline `StorageSerializer<T>` objects with `'json'` before invoking
 * storage transports (including `WorkerStorageTransport`).
 */
export function toTransportOptions<T>(
  options: WorkerStorageSignalOptions<T>,
): WorkerStorageSignalOptions<T> {
  const {
    prefix: _prefix,
    mergeDefaults: _mergeDefaults,
    removeOnNull: _removeOnNull,
    ttl: _ttl,
    version: _version,
    migrate: _migrate,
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
 * Encodes a value on the main thread when an inline `StorageSerializer<T>` is configured,
 * and wraps it in a codec envelope when `ttl` or `version` is configured.
 */
export function encodeForTransport<T>(
  value: T,
  serializer: StorageSerializerOption<T> | undefined,
  envelopeOptions?: Pick<WorkerStorageSignalOptions<T>, 'ttl' | 'version'>,
): unknown {
  const serialized = isInlineSerializer(serializer) ? serializer.write(value) : value;
  if (!usesStorageEnvelope(envelopeOptions)) {
    return serialized;
  }
  const version = envelopeOptions?.version ?? 0;
  const ttl = envelopeOptions?.ttl;
  const envelope: StorageEnvelope<unknown> = {
    [STORAGE_ENVELOPE_MARKER]: 1,
    v: version,
    data: serialized,
    ...(ttl !== undefined ? { expiresAt: Date.now() + ttl } : {}),
  };
  return envelope;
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
 * Determines whether storage change synchronization (same-tab and cross-tab) should be active.
 * Enabled by default for all storage types in browser environments unless explicitly disabled
 * with `crossTabSync: false`.
 */
export function shouldEnableCrossTabSync(
  _storageType: WorkerStorageSignalOptions['storageType'],
  crossTabSync: boolean | undefined,
  isBrowser: boolean,
): boolean {
  if (!isBrowser) {
    return false;
  }
  if (crossTabSync !== undefined) {
    return crossTabSync;
  }
  return true;
}

/**
 * Resolves a raw transport payload through envelope unwrapping, TTL expiration check,
 * version migration (sync or async), inline deserialization, `validator`, and `mergeDefaults`.
 * Returns synchronously unless `options.migrate` returns a Promise.
 */
export function resolveStoragePayloadSyncOrAsync<T>(
  raw: unknown,
  defaultValue: T,
  options: WorkerStorageSignalOptions<T>,
  context?: { key?: string; tag?: string },
): ResolvedStoragePayload<T> | Promise<ResolvedStoragePayload<T>> {
  if (raw === undefined) {
    return {
      value: defaultValue,
      valid: true,
      deleted: true,
      expired: false,
      migrated: false,
      schemaDrift: false,
      error: null,
    };
  }

  let storedVersion = 0;
  let innerRaw: unknown = raw;

  if (isStorageEnvelope(raw)) {
    if (isEnvelopeExpired(raw)) {
      return {
        value: defaultValue,
        valid: true,
        deleted: false,
        expired: true,
        migrated: false,
        schemaDrift: false,
        error: null,
      };
    }
    storedVersion = raw.v;
    innerRaw = raw.data;
  }

  const targetVersion = options.version;
  const tag = context?.tag ?? 'storage';
  const key = context?.key;
  const keySuffix = key ? ` for key: ${key}` : '';

  if (targetVersion !== undefined && storedVersion > targetVersion) {
    return {
      value: defaultValue,
      valid: false,
      deleted: false,
      expired: false,
      migrated: false,
      schemaDrift: false,
      error: new StorageMigrationError(
        'VERSION_MISMATCH',
        `[${tag}] Stored version (${storedVersion}) is newer than configured version (${targetVersion})${keySuffix}.`,
        { key, fromVersion: storedVersion, toVersion: targetVersion },
      ),
    };
  }

  if (targetVersion !== undefined && storedVersion < targetVersion) {
    if (!options.migrate) {
      return {
        value: defaultValue,
        valid: false,
        deleted: false,
        expired: false,
        migrated: false,
        schemaDrift: false,
        error: new StorageMigrationError(
          'MIGRATION_MISSING',
          `[${tag}] Missing migrate hook${keySuffix} (v${storedVersion} -> v${targetVersion}).`,
          { key, fromVersion: storedVersion, toVersion: targetVersion },
        ),
      };
    }

    let migrateInput: unknown = innerRaw;
    if (isInlineSerializer(options.serializer)) {
      try {
        migrateInput = decodeFromTransport<unknown>(innerRaw, options.serializer);
      } catch {
        migrateInput = innerRaw;
      }
    }

    const finalizeMigrated = (migratedValue: T): ResolvedStoragePayload<T> => {
      if (options.validator && !options.validator(migratedValue)) {
        return {
          value: defaultValue,
          valid: false,
          deleted: false,
          expired: false,
          migrated: false,
          schemaDrift: false,
          error: new StorageMigrationError(
            'VALIDATION_FAILED',
            `[${tag}] Migrated data failed validation${keySuffix} (v${storedVersion} -> v${targetVersion}).`,
            { key, fromVersion: storedVersion, toVersion: targetVersion },
          ),
        };
      }
      return {
        value: applyMergeDefaults(migratedValue, defaultValue, options.mergeDefaults),
        valid: true,
        deleted: false,
        expired: false,
        migrated: true,
        schemaDrift: false,
        error: null,
      };
    };

    const migrationFailed = (cause: unknown): ResolvedStoragePayload<T> => ({
      value: defaultValue,
      valid: false,
      deleted: false,
      expired: false,
      migrated: false,
      schemaDrift: false,
      error: new StorageMigrationError(
        'MIGRATION_FAILED',
        `[${tag}] Migration failed${keySuffix} (v${storedVersion} -> v${targetVersion}).`,
        { key, fromVersion: storedVersion, toVersion: targetVersion, cause },
      ),
    });

    let migratedResult: T | Promise<T>;
    try {
      migratedResult = options.migrate(migrateInput, storedVersion);
    } catch (cause) {
      return migrationFailed(cause);
    }

    if (isPromiseLike(migratedResult)) {
      return Promise.resolve(migratedResult).then(finalizeMigrated, migrationFailed);
    }

    return finalizeMigrated(migratedResult);
  }

  let decoded: T;
  try {
    decoded = decodeFromTransport<T>(innerRaw, options.serializer);
  } catch (cause) {
    return {
      value: defaultValue,
      valid: false,
      deleted: false,
      expired: false,
      migrated: false,
      schemaDrift: false,
      error: new StorageMigrationError(
        'DECODE_FAILED',
        `[${tag}] Failed to decode stored value${keySuffix}.`,
        { key, cause },
      ),
    };
  }

  if (options.validator && !options.validator(decoded)) {
    return {
      value: defaultValue,
      valid: false,
      deleted: false,
      expired: false,
      migrated: false,
      schemaDrift: true,
      error: new StorageMigrationError(
        'VALIDATION_FAILED',
        `[${tag}] Schema drift detected${keySuffix}. Data failed validation.`,
        { key },
      ),
    };
  }

  return {
    value: applyMergeDefaults(decoded, defaultValue, options.mergeDefaults),
    valid: true,
    deleted: false,
    expired: false,
    migrated: false,
    schemaDrift: false,
    error: null,
  };
}

/**
 * Async wrapper around `resolveStoragePayloadSyncOrAsync` for read pipelines.
 */
export async function resolveStoragePayload<T>(
  raw: unknown,
  defaultValue: T,
  options: WorkerStorageSignalOptions<T>,
  context?: { key?: string; tag?: string },
): Promise<ResolvedStoragePayload<T>> {
  return await resolveStoragePayloadSyncOrAsync(raw, defaultValue, options, context);
}

/**
 * Processes an incoming `transport.onChange` payload through envelope unwrapping,
 * inline deserialization, `validator`, and `mergeDefaults`, reverting to `defaultValue`
 * on deletion (`undefined`), expiration, or validation/deserialization failure.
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

  let innerRaw: unknown = raw;
  if (isStorageEnvelope(raw)) {
    if (isEnvelopeExpired(raw)) {
      return { value: defaultValue, valid: true, deleted: true };
    }
    innerRaw = raw.data;
  }

  let decoded: T;
  try {
    decoded = decodeFromTransport<T>(innerRaw, options.serializer);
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
