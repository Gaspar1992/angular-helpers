import { inject, InjectionToken } from '@angular/core';
import type { StorageTransport } from '@angular-helpers/storage/worker';

/**
 * Logger interface for `@angular-helpers/storage`.
 * Defaults to {@link NOOP_STORAGE_LOGGER} (Null Object pattern).
 */
export interface StorageLogger {
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

export const NOOP_STORAGE_LOGGER: StorageLogger = {
  warn: () => {},
  error: () => {},
};

/**
 * Injection token to configure a custom logger for storage diagnostics.
 * Defaults to {@link NOOP_STORAGE_LOGGER}.
 */
export const STORAGE_LOGGER = new InjectionToken<StorageLogger>('STORAGE_LOGGER', {
  providedIn: 'root',
  factory: () => NOOP_STORAGE_LOGGER,
});

/**
 * Resolves {@link STORAGE_LOGGER} when inside an injection context,
 * falling back to {@link NOOP_STORAGE_LOGGER} otherwise.
 */
export function resolveStorageLogger(): StorageLogger {
  try {
    return inject(STORAGE_LOGGER, { optional: true }) ?? NOOP_STORAGE_LOGGER;
  } catch {
    return NOOP_STORAGE_LOGGER;
  }
}

export const DEFAULT_INSECURE_PASSPHRASE = 'angular-helpers-secure-storage-passphrase';
const LEGACY_FALLBACK_PASSPHRASE = 'fallback-passphrase-angular-helpers-default-key-sec';

/**
 * Injection token to configure the AES-GCM encryption passphrase for StorageTransports.
 * Must be provided explicitly by the application when encryption is enabled.
 */
export const SECURE_STORAGE_PASSPHRASE = new InjectionToken<string>('SECURE_STORAGE_PASSPHRASE', {
  providedIn: 'root',
  factory: () => DEFAULT_INSECURE_PASSPHRASE,
});

/**
 * Injection Token for the active Storage Transport.
 */
export const STORAGE_TRANSPORT = new InjectionToken<StorageTransport>('STORAGE_TRANSPORT');

/**
 * Injection token for providing a custom Web Worker factory for `@angular-helpers/storage`.
 */
export const STORAGE_WORKER_FACTORY = new InjectionToken<() => Worker>('STORAGE_WORKER_FACTORY');

/**
 * Strategy interface for AES-GCM encryption/decryption injected via `withCrypto()`.
 */
export interface StorageCryptoStrategy {
  encrypt(text: string, passphrase: string): Promise<string>;
  decrypt(encoded: string, passphrase: string): Promise<string>;
}

/**
 * Optional DI token providing encryption/decryption support (registered by `withCrypto()`).
 */
export const STORAGE_CRYPTO = new InjectionToken<StorageCryptoStrategy>('STORAGE_CRYPTO');

/**
 * Strategy interface for pluggable serializers (e.g. TOON injected via `withToon()`).
 */
export interface StorageSerializerStrategy {
  readonly name: string;
  serialize<T>(data: T): Promise<string> | string;
  deserialize<T>(text: string): Promise<T> | T;
}

/**
 * Optional multi-provider DI token for custom storage serializers (e.g. `withToon()`).
 */
export const STORAGE_SERIALIZERS = new InjectionToken<readonly StorageSerializerStrategy[]>(
  'STORAGE_SERIALIZERS',
);

export type StorageBackendType = 'local' | 'session' | 'indexeddb' | 'cacheapi' | 'memory';

export type WorkerStorageBackendType = 'indexeddb' | 'cacheapi';

/**
 * Registration entry binding one or more storage backend types to a `StorageTransport`.
 */
export interface StorageTransportEntry {
  readonly types: readonly StorageBackendType[];
  readonly transport: StorageTransport;
}

/**
 * Multi-provider DI token collecting storage transport registrations from `with*()` features.
 */
export const STORAGE_TRANSPORT_ENTRIES = new InjectionToken<readonly StorageTransportEntry[]>(
  'STORAGE_TRANSPORT_ENTRIES',
);

/**
 * Optional DI token for a registered Web Worker storage transport (registered by `withWorker()`).
 */
export const STORAGE_WORKER_TRANSPORT = new InjectionToken<StorageTransport>(
  'STORAGE_WORKER_TRANSPORT',
);

/**
 * Optional DI token specifying which worker-capable storage backend types are routed through
 * `STORAGE_WORKER_TRANSPORT`. Defaults to `['indexeddb']` when `STORAGE_WORKER_TRANSPORT` is present.
 */
export const STORAGE_WORKER_TYPES = new InjectionToken<readonly WorkerStorageBackendType[]>(
  'STORAGE_WORKER_TYPES',
);

export interface TransportStrategyOptions {
  crypto?: StorageCryptoStrategy;
  serializers?: readonly StorageSerializerStrategy[];
}

export function isPlaceholderPassphrase(passphrase: string | undefined): boolean {
  return (
    !passphrase ||
    passphrase === DEFAULT_INSECURE_PASSPHRASE ||
    passphrase === LEGACY_FALLBACK_PASSPHRASE
  );
}

export function missingCryptoError(context: string): Error {
  return new Error(
    `[${context}] Encryption requested (encrypt: true), but withCrypto() was not provided in provideStorage(...).`,
  );
}

export function missingToonError(context: string): Error {
  return new Error(
    `[${context}] TOON serializer requested (serializer: "toon"), but withToon() was not provided in provideStorage(...).`,
  );
}

export function missingSerializerError(serializerName: string, context: string): Error {
  if (serializerName === 'toon') {
    return missingToonError(context);
  }
  return new Error(
    `[${context}] Serializer "${serializerName}" is not registered in STORAGE_SERIALIZERS.`,
  );
}

export function missingStorageTypeError(storageType: string, context = 'Storage'): Error {
  const featureHintMap: Record<string, string> = {
    local: 'withWebStorage()',
    session: 'withWebStorage()',
    indexeddb: 'withIndexedDB()',
    cacheapi: 'withCacheApi()',
  };
  const hint = featureHintMap[storageType];
  if (hint) {
    return new Error(
      `[${context}] Storage type "${storageType}" is not registered. Provide ${hint} in provideStorage(...).`,
    );
  }
  return new Error(`[${context}] Storage type "${storageType}" is not registered.`);
}

export function findSerializer(
  serializers: readonly StorageSerializerStrategy[] | undefined,
  name: string,
): StorageSerializerStrategy | undefined {
  return serializers?.find((s) => s.name === name);
}

export async function serializeWithStrategies<T>(
  data: T,
  serializerName: string | undefined,
  serializers: readonly StorageSerializerStrategy[] | undefined,
  context: string,
): Promise<string> {
  if (!serializerName || serializerName === 'json') {
    return JSON.stringify(data);
  }
  const strategy = findSerializer(serializers, serializerName);
  if (!strategy) {
    throw missingSerializerError(serializerName, context);
  }
  return await strategy.serialize(data);
}

export async function deserializeWithStrategies<T>(
  text: string,
  serializerName: string | undefined,
  serializers: readonly StorageSerializerStrategy[] | undefined,
  context: string,
): Promise<T> {
  if (!serializerName || serializerName === 'json') {
    return JSON.parse(text) as T;
  }
  const strategy = findSerializer(serializers, serializerName);
  if (!strategy) {
    throw missingSerializerError(serializerName, context);
  }
  return await strategy.deserialize<T>(text);
}
