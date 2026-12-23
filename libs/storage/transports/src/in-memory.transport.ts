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
      const plainText = await serializeWithStrategies(
        data,
        serializerName,
        this.serializers,
        'InMemoryStorageTransport',
      );
      let payload = plainText;
      if (encryptData) {
        const passphrase = options?.passphrase ?? this.secretPassphrase;
        if (!passphrase) {
          throw new Error('Encryption passphrase not provided');
        }
        payload = await this.crypto!.encrypt(plainText, passphrase);
      }

      this.store.set(key, payload);

      // Notify listeners by deserializing plaintext once and cloning per listener
      const keyListeners = this.listeners.get(key);
      if (keyListeners && keyListeners.size > 0 && plainText !== undefined) {
        const deserialized = await deserializeWithStrategies<T>(
          plainText,
          serializerName,
          this.serializers,
          'InMemoryStorageTransport',
        );
        if (deserialized !== undefined) {
          const listeners = [...keyListeners];
          const lastIndex = listeners.length - 1;
          const listenerValues: T[] = [];
          for (let i = 0; i < lastIndex; i++) {
            const cloned = this.cloneListenerValue(deserialized, plainText, serializerName);
            listenerValues.push(cloned instanceof Promise ? await cloned : cloned);
          }
          if (lastIndex >= 0) {
            listenerValues.push(deserialized);
          }
          for (let i = 0; i < listeners.length; i++) {
            const callback = listeners[i];
            const value = listenerValues[i];
            Promise.resolve()
              .then(() => callback(value))
              .catch(() => {
                // Ignore callback failures
              });
          }
        }
      }
    } catch (err) {
      this.logger.error(`[InMemoryStorageTransport] Error writing key:`, key, err);
    }
  }

  private cloneListenerValue<T>(
    value: T,
    plainText: string,
    serializerName: string | undefined,
  ): Promise<T> | T {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
      return value;
    }

    if (!serializerName || serializerName === 'json') {
      return this.cloneJsonValue(value);
    }

    try {
      return structuredClone(value);
    } catch {
      return deserializeWithStrategies<T>(
        plainText,
        serializerName,
        this.serializers,
        'InMemoryStorageTransport',
      );
    }
  }

  private cloneJsonValue<T>(value: T): T {
    if (value === null || typeof value !== 'object') {
      return value;
    }

    if (Array.isArray(value)) {
      const length = value.length;
      const clonedArray: unknown[] = [];
      for (let i = 0; i < length; i++) {
        clonedArray.push(this.cloneJsonValue(value[i]));
      }
      return clonedArray as T;
    }

    const source = value as Record<string, unknown>;
    const clonedObject: Record<string, unknown> = {};
    const keys = Object.keys(source);
    for (let i = 0; i < keys.length; i++) {
      const prop = keys[i];
      const clonedProp = this.cloneJsonValue(source[prop]);
      if (prop === '__proto__') {
        Object.defineProperty(clonedObject, prop, {
          value: clonedProp,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      } else {
        clonedObject[prop] = clonedProp;
      }
    }
    return clonedObject as T;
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
