import {
  makeEnvironmentProviders,
  type EnvironmentProviders,
  type Provider,
  type Type,
} from '@angular/core';
import {
  SECURE_STORAGE_PASSPHRASE,
  STORAGE_LOGGER,
  STORAGE_TRANSPORT,
  STORAGE_WORKER_FACTORY,
  StorageTransportRouter,
  type StorageLogger,
} from '@angular-helpers/storage/transports';
import type { StorageTransport } from './services/storage-transport';
import type { StorageFeature } from './features';

export interface StorageConfig {
  /**
   * Custom AES-GCM passphrase used when `encrypt: true` is set on storage signals or resources.
   */
  passphrase?: string;

  /**
   * Optional Web Worker factory to offload storage serialization and encryption off the main thread.
   */
  workerFactory?: () => Worker;

  /**
   * Optional custom `StorageTransport` instance or service class override.
   */
  transport?: StorageTransport | Type<StorageTransport>;

  /**
   * Optional logger for storage warnings and errors (defaults to a silent no-op logger).
   */
  logger?: StorageLogger;
}

function isStorageFeature(value: unknown): value is StorageFeature {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    'providers' in value &&
    Array.isArray((value as StorageFeature).providers)
  );
}

/**
 * Configures `@angular-helpers/storage` using tree-shakable `with*()` feature functions.
 *
 * @example
 * ```ts
 * bootstrapApplication(AppComponent, {
 *   providers: [
 *     provideStorage(
 *       withWebStorage(),
 *       withIndexedDB(),
 *       withCrypto(environment.storagePassphrase),
 *       withToon(),
 *     ),
 *   ],
 * });
 * ```
 */
export function provideStorage(...features: StorageFeature[]): EnvironmentProviders;
/**
 * Configures `@angular-helpers/storage` with a `StorageConfig` object and optional `with*()` features.
 */
export function provideStorage(
  config: StorageConfig,
  ...features: StorageFeature[]
): EnvironmentProviders;
export function provideStorage(
  ...args: (StorageConfig | StorageFeature | undefined)[]
): EnvironmentProviders {
  const providers: Provider[] = [];
  let config: StorageConfig | undefined;
  let features: StorageFeature[] = [];

  if (args.length > 0 && args[0] !== undefined && !isStorageFeature(args[0])) {
    config = args[0] as StorageConfig;
    features = args.slice(1).filter((arg): arg is StorageFeature => isStorageFeature(arg));
  } else {
    features = args.filter((arg): arg is StorageFeature => isStorageFeature(arg));
  }

  if (config?.passphrase !== undefined) {
    providers.push({
      provide: SECURE_STORAGE_PASSPHRASE,
      useValue: config.passphrase,
    });
  }

  if (config?.workerFactory !== undefined) {
    providers.push({
      provide: STORAGE_WORKER_FACTORY,
      useValue: config.workerFactory,
    });
  }

  if (config?.transport !== undefined) {
    if (typeof config.transport === 'function') {
      providers.push({
        provide: STORAGE_TRANSPORT,
        useClass: config.transport,
      });
    } else {
      providers.push({
        provide: STORAGE_TRANSPORT,
        useValue: config.transport,
      });
    }
  }

  if (config?.logger !== undefined) {
    providers.push({
      provide: STORAGE_LOGGER,
      useValue: config.logger,
    });
  }

  if (features.length > 0) {
    for (const feature of features) {
      providers.push(...feature.providers);
    }

    if (config?.transport === undefined) {
      providers.push({
        provide: STORAGE_TRANSPORT,
        useFactory: () => new StorageTransportRouter(),
      });
    }
  }

  return makeEnvironmentProviders(providers);
}
