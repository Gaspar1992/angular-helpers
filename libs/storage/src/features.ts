import { inject, type Provider } from '@angular/core';
import {
  CacheApiTransport,
  NOOP_STORAGE_LOGGER,
  SECURE_STORAGE_PASSPHRASE,
  STORAGE_COMPRESSION,
  STORAGE_CRYPTO,
  STORAGE_LOGGER,
  STORAGE_QUOTA_POLICY,
  STORAGE_SERIALIZERS,
  STORAGE_TRANSPORT_ENTRIES,
  STORAGE_WORKER_FACTORY,
  STORAGE_WORKER_TRANSPORT,
  STORAGE_WORKER_TYPES,
  WebStorageTransport,
  WorkerStorageTransport,
  type StorageCompressionOptions,
  type StorageQuotaPolicy,
  type StorageSerializerStrategy,
  type WorkerStorageBackendType,
} from '@angular-helpers/storage/transports';
import {
  createCompressionStrategy,
  decrypt,
  deserializeData,
  encrypt,
  IndexedDBTransport,
  serializeData,
} from '@angular-helpers/storage/worker';

export type StorageFeatureKind =
  | 'web-storage'
  | 'indexeddb'
  | 'cache-api'
  | 'worker'
  | 'crypto'
  | 'toon'
  | 'quota-eviction'
  | 'compression';

export interface StorageFeature<Kind extends StorageFeatureKind = StorageFeatureKind> {
  readonly kind: Kind;
  readonly providers: Provider[];
}

/**
 * Registers `WebStorageTransport` for `'local'` and `'session'` storage types.
 */
export function withWebStorage(): StorageFeature<'web-storage'> {
  return {
    kind: 'web-storage',
    providers: [
      {
        provide: STORAGE_TRANSPORT_ENTRIES,
        multi: true,
        useFactory: () => {
          const passphrase = inject(SECURE_STORAGE_PASSPHRASE, { optional: true }) ?? undefined;
          const logger = inject(STORAGE_LOGGER, { optional: true }) ?? NOOP_STORAGE_LOGGER;
          const crypto = inject(STORAGE_CRYPTO, { optional: true }) ?? undefined;
          const serializers = inject(STORAGE_SERIALIZERS, { optional: true }) ?? undefined;
          const compression = inject(STORAGE_COMPRESSION, { optional: true }) ?? undefined;
          return {
            types: ['local', 'session'] as const,
            transport: new WebStorageTransport(passphrase, logger, {
              crypto,
              serializers,
              compression,
            }),
          };
        },
      },
    ],
  };
}

/**
 * Registers `IndexedDBTransport` for `'indexeddb'` storage type.
 */
export function withIndexedDB(): StorageFeature<'indexeddb'> {
  return {
    kind: 'indexeddb',
    providers: [
      {
        provide: STORAGE_TRANSPORT_ENTRIES,
        multi: true,
        useFactory: () => {
          const passphrase = inject(SECURE_STORAGE_PASSPHRASE, { optional: true }) ?? undefined;
          const crypto = inject(STORAGE_CRYPTO, { optional: true }) ?? undefined;
          const serializers = inject(STORAGE_SERIALIZERS, { optional: true }) ?? undefined;
          const compression = inject(STORAGE_COMPRESSION, { optional: true }) ?? undefined;
          return {
            types: ['indexeddb'] as const,
            transport: new IndexedDBTransport(passphrase, { crypto, serializers, compression }),
          };
        },
      },
    ],
  };
}

/**
 * Registers `CacheApiTransport` for `'cacheapi'` storage type.
 */
export function withCacheApi(): StorageFeature<'cache-api'> {
  return {
    kind: 'cache-api',
    providers: [
      {
        provide: STORAGE_TRANSPORT_ENTRIES,
        multi: true,
        useFactory: () => {
          const passphrase = inject(SECURE_STORAGE_PASSPHRASE, { optional: true }) ?? undefined;
          const logger = inject(STORAGE_LOGGER, { optional: true }) ?? NOOP_STORAGE_LOGGER;
          const crypto = inject(STORAGE_CRYPTO, { optional: true }) ?? undefined;
          const serializers = inject(STORAGE_SERIALIZERS, { optional: true }) ?? undefined;
          const compression = inject(STORAGE_COMPRESSION, { optional: true }) ?? undefined;
          return {
            types: ['cacheapi'] as const,
            transport: new CacheApiTransport(passphrase, logger, {
              crypto,
              serializers,
              compression,
            }),
          };
        },
      },
    ],
  };
}

export interface WorkerFeatureOptions {
  /**
   * Worker-capable storage backend types to route through `WorkerStorageTransport`.
   * Defaults to `['indexeddb']`.
   */
  readonly storageTypes?: readonly WorkerStorageBackendType[];
}

/**
 * Registers `WorkerStorageTransport` to offload storage serialization and encryption to a Web Worker.
 * Routes `'indexeddb'` operations by default; pass `{ storageTypes: ['indexeddb', 'cacheapi'] }`
 * when using a worker transport that also handles `'cacheapi'`.
 */
export function withWorker(
  workerFactory?: () => Worker,
  options?: WorkerFeatureOptions,
): StorageFeature<'worker'> {
  const storageTypes: readonly WorkerStorageBackendType[] = options?.storageTypes ?? ['indexeddb'];
  return {
    kind: 'worker',
    providers: [
      ...(workerFactory ? [{ provide: STORAGE_WORKER_FACTORY, useValue: workerFactory }] : []),
      {
        provide: STORAGE_WORKER_TYPES,
        useValue: storageTypes,
      },
      {
        provide: STORAGE_WORKER_TRANSPORT,
        useFactory: () => new WorkerStorageTransport(),
      },
    ],
  };
}

/**
 * Registers AES-GCM WebCrypto encryption/decryption support for storage transports.
 */
export function withCrypto(passphrase?: string): StorageFeature<'crypto'> {
  return {
    kind: 'crypto',
    providers: [
      {
        provide: STORAGE_CRYPTO,
        useValue: { encrypt, decrypt },
      },
      ...(passphrase !== undefined
        ? [{ provide: SECURE_STORAGE_PASSPHRASE, useValue: passphrase }]
        : []),
    ],
  };
}

/**
 * Registers TOON serialization support (`serializer: 'toon'`) for storage transports.
 */
export function withToon(): StorageFeature<'toon'> {
  const toonStrategy: StorageSerializerStrategy = {
    name: 'toon',
    serialize: <T>(data: T) => serializeData(data, true),
    deserialize: <T>(text: string) => deserializeData<T>(text, true),
  };

  return {
    kind: 'toon',
    providers: [
      {
        provide: STORAGE_SERIALIZERS,
        multi: true,
        useValue: toonStrategy,
      },
    ],
  };
}

/**
 * Registers automatic `QuotaExceededError` recovery for `StorageTransportRouter`,
 * sweeping expired `StorageEnvelope` entries before optional `'fifo'` or `'lru'` eviction.
 */
export function withQuotaEviction(options?: StorageQuotaPolicy): StorageFeature<'quota-eviction'> {
  return {
    kind: 'quota-eviction',
    providers: [
      {
        provide: STORAGE_QUOTA_POLICY,
        useValue: options ?? { strategy: 'expired-only' },
      },
    ],
  };
}

/**
 * Registers browser-native `CompressionStream` / `DecompressionStream` payload compression
 * for storage transports (`WebStorageTransport`, `IndexedDBTransport`, `CacheApiTransport`).
 */
export function withCompression(
  options?: StorageCompressionOptions,
): StorageFeature<'compression'> {
  return {
    kind: 'compression',
    providers: [
      {
        provide: STORAGE_COMPRESSION,
        useValue: createCompressionStrategy(options),
      },
    ],
  };
}
