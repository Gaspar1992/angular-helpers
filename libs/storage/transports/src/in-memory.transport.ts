import { inject } from '@angular/core';
import type { StorageSignalOptions, StorageTransport } from '@angular-helpers/storage/worker';
import {
  deserializeWithStrategies,
  findSerializer,
  missingCryptoError,
  missingSerializerError,
  NOOP_STORAGE_LOGGER,
  serializeWithStrategies,
  STORAGE_CRYPTO,
  STORAGE_SERIALIZERS,
  type StorageCryptoStrategy,
  type StorageLogger,
  type StorageSerializerStrategy,
  type TransportStrategyOptions,
} from './storage.tokens';

export class InMemoryStorageTransport implements StorageTransport {
  private readonly store = new Map<string, string>();
  private readonly listeners = new Map<string, Set<(value: any) => void>>();
  private readonly crypto?: StorageCryptoStrategy;
  private readonly serializers?: readonly StorageSerializerStrategy[];

  constructor(
    private readonly secretPassphrase?: string,
    private readonly logger: StorageLogger = NOOP_STORAGE_LOGGER,
    strategies?: TransportStrategyOptions,
  ) {
    if (strategies) {
      this.crypto = strategies.crypto;
      this.serializers = strategies.serializers;
    } else {
      try {
        this.crypto = inject(STORAGE_CRYPTO, { optional: true }) ?? undefined;
        this.serializers = inject(STORAGE_SERIALIZERS, { optional: true }) ?? undefined;
      } catch {
        // Instantiated outside an Angular injection context
      }
    }
  }

  async read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined> {
    const encryptData = options?.encrypt ?? false;
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : undefined;

    if (encryptData && !this.crypto) {
      throw missingCryptoError('InMemoryStorageTransport');
    }
    if (
      serializerName &&
      serializerName !== 'json' &&
      !findSerializer(this.serializers, serializerName)
    ) {
      throw missingSerializerError(serializerName, 'InMemoryStorageTransport');
    }

    const raw = this.store.get(key);
    if (raw === undefined) {
      return undefined;
    }

    try {
      let plainText: string;
      if (encryptData) {
        const passphrase = options?.passphrase ?? this.secretPassphrase;
        if (!passphrase) {
          throw new Error('Encryption passphrase not provided');
        }
        plainText = await this.crypto!.decrypt(raw, passphrase);
      } else {
        plainText = raw;
      }

      return await deserializeWithStrategies<T>(
        plainText,
        serializerName,
        this.serializers,
        'InMemoryStorageTransport',
      );
    } catch (err) {
      this.logger.error(`[InMemoryStorageTransport] Error reading key:`, key, err);
      return undefined;
    }
  }

  async write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void> {
    const encryptData = options?.encrypt ?? false;
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : undefined;

    if (encryptData && !this.crypto) {
      throw missingCryptoError('InMemoryStorageTransport');
    }
    if (
      serializerName &&
      serializerName !== 'json' &&
      !findSerializer(this.serializers, serializerName)
    ) {
      throw missingSerializerError(serializerName, 'InMemoryStorageTransport');
    }

    try {
      let payload = await serializeWithStrategies(
        data,
        serializerName,
        this.serializers,
        'InMemoryStorageTransport',
      );
      if (encryptData) {
        const passphrase = options?.passphrase ?? this.secretPassphrase;
        if (!passphrase) {
          throw new Error('Encryption passphrase not provided');
        }
        payload = await this.crypto!.encrypt(payload, passphrase);
      }

      this.store.set(key, payload);

      // Notify listeners
      const keyListeners = this.listeners.get(key);
      if (keyListeners) {
        for (const callback of keyListeners) {
          try {
            // Retrieve deep isolated clone to avoid listener side effects modifying internal state
            this.read<T>(key, options)
              .then((value) => {
                if (value !== undefined) {
                  callback(value);
                }
              })
              .catch(() => {
                // Ignore callback failures
              });
          } catch {
            // Ignore callback failures
          }
        }
      }
    } catch (err) {
      this.logger.error(`[InMemoryStorageTransport] Error writing key:`, key, err);
    }
  }

  async delete(key: string, _options?: StorageSignalOptions): Promise<void> {
    this.store.delete(key);
    const keyListeners = this.listeners.get(key);
    if (keyListeners) {
      for (const callback of keyListeners) {
        try {
          Promise.resolve()
            .then(() => callback(undefined))
            .catch(() => {
              // Ignore callback failures
            });
        } catch {
          // Ignore callback failures
        }
      }
    }
  }

  onChange<T>(
    key: string,
    callback: (value: T | undefined) => void,
    _options?: StorageSignalOptions,
  ): () => void {
    if (!this.listeners.has(key)) {
      this.listeners.set(key, new Set());
    }
    const set = this.listeners.get(key)!;
    set.add(callback);

    return () => {
      set.delete(callback);
      if (set.size === 0) {
        this.listeners.delete(key);
      }
    };
  }

  // Exposed helper for testing / debugging in-memory store directly
  getInternalMap(): Map<string, string> {
    return this.store;
  }
}
