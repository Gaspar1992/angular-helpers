import { DestroyRef, inject } from '@angular/core';
import { injectPlatform } from '@angular-helpers/core';
import type { StorageSignalOptions, StorageTransport } from '@angular-helpers/storage/worker';
import { InMemoryStorageTransport } from './in-memory.transport';
import {
  findSerializer,
  isPlaceholderPassphrase,
  missingCryptoError,
  missingSerializerError,
  missingStorageTypeError,
  NOOP_STORAGE_LOGGER,
  SECURE_STORAGE_PASSPHRASE,
  STORAGE_CRYPTO,
  STORAGE_LOGGER,
  STORAGE_SERIALIZERS,
  STORAGE_TRANSPORT_ENTRIES,
  STORAGE_WORKER_TRANSPORT,
  type StorageBackendType,
  type StorageCryptoStrategy,
  type StorageSerializerStrategy,
  type StorageTransportEntry,
} from './storage.tokens';

/**
 * DI-composed storage router created by `provideStorage(with*())`.
 *
 * Delegates only to the transports, crypto strategy, and serializers explicitly registered
 * via `withWebStorage()`, `withIndexedDB()`, `withCacheApi()`, `withWorker()`, `withCrypto()`,
 * and `withToon()`. Throws clear runtime errors if an unregistered capability is requested.
 */
export class StorageTransportRouter implements StorageTransport {
  private readonly transportMap = new Map<StorageBackendType, StorageTransport>();
  private readonly workerTransport?: StorageTransport;
  private readonly crypto?: StorageCryptoStrategy;
  private readonly serializers?: readonly StorageSerializerStrategy[];
  private readonly secretPassphrase?: string;
  private readonly inMemory: InMemoryStorageTransport;
  private readonly broadcastChannel?: BroadcastChannel;
  private readonly isBrowser: boolean;

  constructor() {
    const entries: readonly StorageTransportEntry[] =
      inject(STORAGE_TRANSPORT_ENTRIES, { optional: true }) ?? [];
    for (const entry of entries) {
      for (const type of entry.types) {
        this.transportMap.set(type, entry.transport);
      }
    }

    this.workerTransport = inject(STORAGE_WORKER_TRANSPORT, { optional: true }) ?? undefined;
    this.crypto = inject(STORAGE_CRYPTO, { optional: true }) ?? undefined;
    this.serializers = inject(STORAGE_SERIALIZERS, { optional: true }) ?? undefined;
    this.secretPassphrase = inject(SECURE_STORAGE_PASSPHRASE, { optional: true }) ?? undefined;
    const logger = inject(STORAGE_LOGGER, { optional: true }) ?? NOOP_STORAGE_LOGGER;

    const { isBrowser, window: globalWindow } = injectPlatform();
    this.isBrowser = isBrowser;

    this.inMemory = new InMemoryStorageTransport(this.secretPassphrase, logger, {
      crypto: this.crypto,
      serializers: this.serializers,
    });

    if (isBrowser && globalWindow && 'BroadcastChannel' in globalWindow) {
      this.broadcastChannel = new BroadcastChannel('ah_storage_sync');
      const destroyRef = inject(DestroyRef, { optional: true });
      destroyRef?.onDestroy(() => this.broadcastChannel?.close());
    }
  }

  private assertCapabilities(options?: StorageSignalOptions): void {
    if (options?.encrypt) {
      if (!this.crypto) {
        throw missingCryptoError('Storage');
      }
      const passphrase = options.passphrase ?? this.secretPassphrase;
      if (isPlaceholderPassphrase(passphrase)) {
        throw new Error(
          '[Storage] Encryption is enabled, but no custom passphrase was provided. ' +
            'Configure withCrypto(passphrase), SECURE_STORAGE_PASSPHRASE, or options.passphrase.',
        );
      }
    }

    if (
      typeof options?.serializer === 'string' &&
      options.serializer !== 'json' &&
      !findSerializer(this.serializers, options.serializer)
    ) {
      throw missingSerializerError(options.serializer, 'Storage');
    }
  }

  private resolveTransport(storageType?: string): StorageTransport {
    const targetType = (storageType ?? 'local') as StorageBackendType;
    if (targetType === 'memory') {
      return this.inMemory;
    }

    const registered = this.transportMap.get(targetType);
    if (!registered) {
      throw missingStorageTypeError(targetType, 'Storage');
    }

    return this.isBrowser ? registered : this.inMemory;
  }

  async read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined> {
    this.assertCapabilities(options);

    if (this.workerTransport && this.isBrowser) {
      return this.workerTransport.read<T>(key, options);
    }

    const transport = this.resolveTransport(options?.storageType);
    return transport.read<T>(key, options);
  }

  async write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void> {
    this.assertCapabilities(options);
    const storageType = options?.storageType ?? 'local';

    if (this.workerTransport && this.isBrowser) {
      await this.workerTransport.write<T>(key, data, options);
      this.broadcastChannel?.postMessage({ type: 'write', key, storageType });
      return;
    }

    const transport = this.resolveTransport(options?.storageType);
    await transport.write<T>(key, data, options);
    this.broadcastChannel?.postMessage({ type: 'write', key, storageType });
  }

  async delete(key: string, options?: StorageSignalOptions): Promise<void> {
    const storageType = options?.storageType ?? 'local';

    if (this.workerTransport && this.isBrowser) {
      await this.workerTransport.delete(key, options);
      this.broadcastChannel?.postMessage({ type: 'delete', key, storageType });
      return;
    }

    const transport = this.resolveTransport(options?.storageType);
    await transport.delete(key, options);
    this.broadcastChannel?.postMessage({ type: 'delete', key, storageType });
  }

  onChange<T>(
    key: string,
    callback: (value: T | undefined) => void,
    options?: StorageSignalOptions,
  ): () => void {
    const unsubs: (() => void)[] = [];
    const expectedStorageType = options?.storageType ?? 'local';

    if (this.workerTransport && this.isBrowser && this.workerTransport.onChange) {
      unsubs.push(this.workerTransport.onChange(key, callback, options));
    } else {
      const transport = this.resolveTransport(options?.storageType);
      if (transport.onChange) {
        unsubs.push(transport.onChange(key, callback, options));
      }
    }

    if (this.broadcastChannel) {
      const listener = (event: MessageEvent) => {
        if (event.data?.storageType && event.data.storageType !== expectedStorageType) {
          return;
        }
        if (event.data?.key === key) {
          if (event.data.type === 'write') {
            this.read<T>(key, options)
              .then((val) => {
                if (val !== undefined) callback(val);
              })
              .catch(() => {});
          } else if (event.data.type === 'delete') {
            callback(undefined);
          }
        }
      };
      this.broadcastChannel.addEventListener('message', listener);
      unsubs.push(() => this.broadcastChannel?.removeEventListener('message', listener));
    }

    return () => unsubs.forEach((u) => u());
  }
}
