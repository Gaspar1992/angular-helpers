import { inject } from '@angular/core';
import type { StorageSignalOptions, StorageTransport } from '@angular-helpers/storage/worker';
import { cloneJsonValue } from './clone-storage-value';
import { runKeyedBatch } from './run-keyed-batch';
import { createInProcessKeyLock } from './run-with-key-lock';
import {
  deserializeWithStrategies,
  findSerializer,
  missingCryptoError,
  missingSerializerError,
  NOOP_STORAGE_LOGGER,
  serializeWithStrategies,
  STORAGE_COMPRESSION,
  STORAGE_CRYPTO,
  STORAGE_SERIALIZERS,
  type StorageCompressionStrategy,
  type StorageCryptoStrategy,
  type StorageLogger,
  type StorageSerializerStrategy,
  type TransportStrategyOptions,
} from './storage.tokens';

export class InMemoryStorageTransport implements StorageTransport {
  private readonly store = new Map<string, string>();
  private readonly listeners = new Map<
    string,
    Set<{ callback: (value: any) => void; origin: string | undefined }>
  >();
  private readonly crypto?: StorageCryptoStrategy;
  private readonly serializers?: readonly StorageSerializerStrategy[];
  private readonly runKeyLock = createInProcessKeyLock();
  private readonly compression?: StorageCompressionStrategy;

  constructor(
    private readonly secretPassphrase?: string,
    private readonly logger: StorageLogger = NOOP_STORAGE_LOGGER,
    strategies?: TransportStrategyOptions,
  ) {
    if (strategies) {
      this.crypto = strategies.crypto;
      this.serializers = strategies.serializers;
      this.compression = strategies.compression;
    } else {
      try {
        this.crypto = inject(STORAGE_CRYPTO, { optional: true }) ?? undefined;
        this.serializers = inject(STORAGE_SERIALIZERS, { optional: true }) ?? undefined;
        this.compression = inject(STORAGE_COMPRESSION, { optional: true }) ?? undefined;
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

      if (this.compression) {
        plainText = await this.compression.decompress(plainText);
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
      let payload = this.compression ? await this.compression.compress(plainText) : plainText;
      if (encryptData) {
        const passphrase = options?.passphrase ?? this.secretPassphrase;
        if (!passphrase) {
          throw new Error('Encryption passphrase not provided');
        }
        payload = await this.crypto!.encrypt(payload, passphrase);
      }

      this.store.set(key, payload);
      await this.notifyWriteListeners<T>(key, plainText, serializerName, options?.origin);
    } catch (err) {
      this.logger.error(`[InMemoryStorageTransport] Error writing key:`, key, err);
    }
  }

  private async notifyWriteListeners<T>(
    key: string,
    plainText: string | undefined,
    serializerName: string | undefined,
    writerOrigin: string | undefined,
  ): Promise<void> {
    const keyListeners = this.listeners.get(key);
    if (!keyListeners || keyListeners.size === 0 || plainText === undefined) {
      return;
    }

    const listeners = Array.from(keyListeners).filter(
      (entry) => writerOrigin === undefined || entry.origin !== writerOrigin,
    );
    if (listeners.length === 0) {
      return;
    }

    const deserialized = await deserializeWithStrategies<T>(
      plainText,
      serializerName,
      this.serializers,
      'InMemoryStorageTransport',
    );
    if (deserialized === undefined) {
      return;
    }

    const lastIndex = listeners.length - 1;
    const listenerValues: T[] = [];
    for (let i = 0; i < lastIndex; i++) {
      const cloned = this.cloneListenerValue(deserialized, plainText, serializerName);
      listenerValues.push(cloned instanceof Promise ? await cloned : cloned);
    }
    listenerValues.push(deserialized);
    for (let i = 0; i < listeners.length; i++) {
      const { callback } = listeners[i];
      const value = listenerValues[i];
      Promise.resolve()
        .then(() => callback(value))
        .catch(() => {
          // Ignore callback failures
        });
    }
  }

  async update<T>(
    key: string,
    updater: (current: T | undefined) => T,
    options?: StorageSignalOptions,
  ): Promise<T> {
    this.assertCapabilities(options);

    const encryptData = options?.encrypt ?? false;
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : undefined;
    const isPlainJson =
      !encryptData && !this.compression && (!serializerName || serializerName === 'json');

    if (isPlainJson) {
      const raw = this.store.get(key);
      let current: T | undefined;
      if (raw !== undefined) {
        try {
          current = JSON.parse(raw) as T;
        } catch (err) {
          this.logger.error(`[InMemoryStorageTransport] Error reading key:`, key, err);
          current = undefined;
        }
      }

      const next = updater(current);
      const plainText = JSON.stringify(next);
      this.store.set(key, plainText);
      await this.notifyWriteListeners<T>(key, plainText, serializerName, options?.origin);
      return next;
    }

    return await this.runKeyLock(key, async () => {
      const current = await this.read<T>(key, options);
      const next = updater(current);

      const plainText = await serializeWithStrategies(
        next,
        serializerName,
        this.serializers,
        'InMemoryStorageTransport',
      );
      let payload = this.compression ? await this.compression.compress(plainText) : plainText;
      if (encryptData) {
        const passphrase = options?.passphrase ?? this.secretPassphrase;
        if (!passphrase) {
          throw new Error('Encryption passphrase not provided');
        }
        payload = await this.crypto!.encrypt(payload, passphrase);
      }

      this.store.set(key, payload);
      await this.notifyWriteListeners<T>(key, plainText, serializerName, options?.origin);
      return next;
    });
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
      return cloneJsonValue(value);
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

  async delete(key: string, options?: StorageSignalOptions): Promise<void> {
    this.store.delete(key);
    const keyListeners = this.listeners.get(key);
    if (keyListeners) {
      const writerOrigin = options?.origin;
      for (const entry of Array.from(keyListeners)) {
        if (writerOrigin !== undefined && entry.origin === writerOrigin) {
          continue;
        }
        try {
          Promise.resolve()
            .then(() => entry.callback(undefined))
            .catch(() => {
              // Ignore callback failures
            });
        } catch {
          // Ignore callback failures
        }
      }
    }
  }

  async readMany<T = unknown>(
    keys: readonly string[],
    options?: StorageSignalOptions,
  ): Promise<Array<T | undefined>> {
    this.assertCapabilities(options);
    return Promise.all(keys.map((key) => this.read<T>(key, options)));
  }

  async writeMany<T = unknown>(
    entries: ReadonlyArray<readonly [string, T]>,
    options?: StorageSignalOptions,
  ): Promise<void> {
    this.assertCapabilities(options);
    await runKeyedBatch(
      entries,
      ([key]) => key,
      ([key, data]) => this.write(key, data, options),
    );
  }

  async deleteMany(keys: readonly string[], options?: StorageSignalOptions): Promise<void> {
    await Promise.all(keys.map((key) => this.delete(key, options)));
  }

  async clear(options?: StorageSignalOptions): Promise<void> {
    const keyPrefix = options?.prefix ? `${options.prefix}:` : undefined;
    if (keyPrefix) {
      for (const key of Array.from(this.store.keys())) {
        if (key.startsWith(keyPrefix)) {
          this.store.delete(key);
        }
      }
    } else {
      this.store.clear();
    }

    const writerOrigin = options?.origin;
    for (const [listenerKey, keyListeners] of Array.from(this.listeners.entries())) {
      if (keyPrefix && !listenerKey.startsWith(keyPrefix)) {
        continue;
      }
      for (const entry of Array.from(keyListeners)) {
        if (writerOrigin !== undefined && entry.origin === writerOrigin) {
          continue;
        }
        try {
          Promise.resolve()
            .then(() => entry.callback(undefined))
            .catch(() => {
              // Ignore callback failures
            });
        } catch {
          // Ignore callback failures
        }
      }
    }
  }

  async keys(options?: StorageSignalOptions): Promise<string[]> {
    const keyPrefix = options?.prefix ? `${options.prefix}:` : undefined;
    if (!keyPrefix) {
      return Array.from(this.store.keys());
    }
    const result: string[] = [];
    for (const key of this.store.keys()) {
      if (key.startsWith(keyPrefix)) {
        result.push(key.slice(keyPrefix.length));
      }
    }
    return result;
  }

  async values<T = unknown>(options?: StorageSignalOptions): Promise<T[]> {
    const allEntries = await this.entries<T>(options);
    return allEntries.map(([, value]) => value);
  }

  async entries<T = unknown>(options?: StorageSignalOptions): Promise<Array<[string, T]>> {
    this.assertCapabilities(options);
    const keyPrefix = options?.prefix ? `${options.prefix}:` : undefined;
    const matchingKeys = keyPrefix
      ? Array.from(this.store.keys()).filter((key) => key.startsWith(keyPrefix))
      : Array.from(this.store.keys());

    const decoded = await Promise.all(
      matchingKeys.map(
        async (key) =>
          [
            keyPrefix ? key.slice(keyPrefix.length) : key,
            await this.read<T>(key, options),
          ] as const,
      ),
    );

    const result: Array<[string, T]> = [];
    for (const [key, value] of decoded) {
      if (value !== undefined) {
        result.push([key, value]);
      }
    }
    return result;
  }

  private assertCapabilities(options?: StorageSignalOptions): void {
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
  }

  onChange<T>(
    key: string,
    callback: (value: T | undefined) => void,
    options?: StorageSignalOptions,
  ): () => void {
    if (!this.listeners.has(key)) {
      this.listeners.set(key, new Set());
    }
    const set = this.listeners.get(key)!;
    const entry = {
      callback,
      origin: options?.origin,
    };
    set.add(entry);

    return () => {
      set.delete(entry);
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
