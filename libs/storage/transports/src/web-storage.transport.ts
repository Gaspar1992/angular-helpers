import { inject, type ProviderToken } from '@angular/core';
import { injectPlatform, LOCAL_STORAGE, SESSION_STORAGE, WINDOW } from '@angular-helpers/core';
import type { StorageSignalOptions, StorageTransport } from '@angular-helpers/storage/worker';
import { cloneJsonValue } from './clone-storage-value';
import { runKeyedBatch } from './run-keyed-batch';
import { runWithKeyLock } from './run-with-key-lock';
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

export class WebStorageTransport implements StorageTransport {
  private readonly platform = injectPlatform();
  private readonly windowRef = this.resolveToken(WINDOW, () => this.platform.window);
  private readonly localStorageRef = this.resolveToken(
    LOCAL_STORAGE,
    () => this.platform.window?.localStorage ?? null,
  );
  private readonly sessionStorageRef = this.resolveToken(
    SESSION_STORAGE,
    () => this.platform.window?.sessionStorage ?? null,
  );
  private readonly crypto?: StorageCryptoStrategy;
  private readonly serializers?: readonly StorageSerializerStrategy[];
  private readonly compression?: StorageCompressionStrategy;
  private readonly storageListeners = new Map<
    string,
    Set<{
      callback: (value: unknown) => void;
      expectedStorage: Storage | null;
      encryptData: boolean;
      serializerName: string | undefined;
      passphrase: string | undefined;
      origin: string | undefined;
    }>
  >();
  private storageListenerAttached = false;
  private readonly handleStorageEvent = (event: StorageEvent): void => {
    const matchesArea = (expectedStorage: Storage | null): boolean =>
      expectedStorage === null ||
      event.storageArea === null ||
      event.storageArea === expectedStorage;

    if (event.key === null) {
      for (const callbacks of this.storageListeners.values()) {
        for (const entry of Array.from(callbacks)) {
          if (callbacks.has(entry) && matchesArea(entry.expectedStorage)) {
            try {
              entry.callback(undefined);
            } catch {
              // Ignore listener errors so remaining subscribers still receive updates
            }
          }
        }
      }
      return;
    }

    const callbacks = this.storageListeners.get(event.key);
    if (!callbacks || callbacks.size === 0) {
      return;
    }

    const matching = Array.from(callbacks).filter((entry) => matchesArea(entry.expectedStorage));
    if (matching.length === 0) {
      return;
    }

    if (event.newValue === null) {
      for (const entry of matching) {
        if (callbacks.has(entry)) {
          try {
            entry.callback(undefined);
          } catch {
            // Ignore listener errors so remaining subscribers still receive updates
          }
        }
      }
      return;
    }

    const eventKey = event.key;
    const rawValue = event.newValue;
    const groups = new Map<string, typeof matching>();
    for (const entry of matching) {
      const groupKey = `${entry.encryptData ? '1' : '0'}:${entry.serializerName ?? ''}:${entry.passphrase ?? ''}`;
      let list = groups.get(groupKey);
      if (!list) {
        list = [];
        groups.set(groupKey, list);
      }
      list.push(entry);
    }

    for (const group of groups.values()) {
      const { encryptData, serializerName, passphrase } = group[0];
      const decode = async (): Promise<unknown> => {
        let plainText = rawValue;
        if (encryptData) {
          if (!this.crypto) {
            throw missingCryptoError('WebStorageTransport');
          }
          const resolvedPassphrase = passphrase ?? this.secretPassphrase;
          if (!resolvedPassphrase) {
            throw new Error('Encryption passphrase not provided');
          }
          plainText = await this.crypto.decrypt(rawValue, resolvedPassphrase);
        }
        if (this.compression) {
          plainText = await this.compression.decompress(plainText);
        }
        return deserializeWithStrategies<unknown>(
          plainText,
          serializerName,
          this.serializers,
          'WebStorageTransport',
        );
      };

      decode()
        .then(async (val) => {
          const activeCallbacks = this.storageListeners.get(eventKey);
          if (!activeCallbacks) {
            return;
          }
          await this.deliverGroupValue(activeCallbacks, group, val, rawValue, serializerName);
        })
        .catch(() => {
          // Ignore failed decryption or parsing
        });
    }
  };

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
      this.crypto = this.resolveOptionalToken(STORAGE_CRYPTO);
      this.serializers = this.resolveOptionalToken(STORAGE_SERIALIZERS);
      this.compression = this.resolveOptionalToken(STORAGE_COMPRESSION);
    }
  }

  private resolveToken<T>(token: ProviderToken<T>, fallback: () => T): T {
    try {
      return inject(token);
    } catch {
      return fallback();
    }
  }

  private resolveOptionalToken<T>(token: ProviderToken<T>): T | undefined {
    try {
      return inject(token, { optional: true }) ?? undefined;
    } catch {
      return undefined;
    }
  }

  private getStorage(storageType: string): Storage | null {
    return storageType === 'session' ? this.sessionStorageRef : this.localStorageRef;
  }

  private cloneListenerValue<T>(
    value: T,
    plainText: string | undefined,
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
      if (plainText !== undefined) {
        return deserializeWithStrategies<T>(
          plainText,
          serializerName,
          this.serializers,
          'WebStorageTransport',
        );
      }
      return value;
    }
  }

  private async deliverGroupValue(
    activeCallbacks: Set<{
      callback: (value: unknown) => void;
      expectedStorage: Storage | null;
      encryptData: boolean;
      serializerName: string | undefined;
      passphrase: string | undefined;
      origin: string | undefined;
    }>,
    group: Array<{
      callback: (value: unknown) => void;
      expectedStorage: Storage | null;
      encryptData: boolean;
      serializerName: string | undefined;
      passphrase: string | undefined;
      origin: string | undefined;
    }>,
    value: unknown,
    plainText: string | undefined,
    serializerName: string | undefined,
  ): Promise<void> {
    const activeEntries = group.filter((entry) => activeCallbacks.has(entry));
    if (activeEntries.length === 0) {
      return;
    }

    const lastIndex = activeEntries.length - 1;
    const listenerValues: unknown[] = [];
    for (let i = 0; i < lastIndex; i++) {
      const cloned = this.cloneListenerValue(value, plainText, serializerName);
      listenerValues.push(cloned instanceof Promise ? await cloned : cloned);
    }
    listenerValues.push(value);

    for (let i = 0; i < activeEntries.length; i++) {
      const entry = activeEntries[i];
      if (activeCallbacks.has(entry)) {
        try {
          entry.callback(listenerValues[i]);
        } catch {
          // Ignore listener errors so remaining subscribers still receive updates
        }
      }
    }
  }

  private async notifyLocalWrite(
    key: string,
    storage: Storage,
    plainText: string | undefined,
    storedPayload: string,
    writerEncrypt: boolean,
    writerSerializer: string | undefined,
    writerPassphrase: string | undefined,
    writerOrigin: string | undefined,
  ): Promise<void> {
    if (plainText === undefined) {
      return;
    }

    const callbacks = this.storageListeners.get(key);
    if (!callbacks || callbacks.size === 0) {
      return;
    }

    const matching = Array.from(callbacks).filter(
      (entry) =>
        (entry.expectedStorage === null || entry.expectedStorage === storage) &&
        (writerOrigin === undefined || entry.origin !== writerOrigin),
    );
    if (matching.length === 0) {
      return;
    }

    const groups = new Map<string, typeof matching>();
    for (const entry of matching) {
      const entryPassphrase = entry.passphrase ?? this.secretPassphrase;
      const groupKey = `${entry.encryptData ? '1' : '0'}:${entry.serializerName ?? ''}:${entryPassphrase ?? ''}`;
      let list = groups.get(groupKey);
      if (!list) {
        list = [];
        groups.set(groupKey, list);
      }
      list.push(entry);
    }

    for (const group of groups.values()) {
      const { encryptData, serializerName, passphrase } = group[0];
      const entryPassphrase = passphrase ?? this.secretPassphrase;
      try {
        let groupPlainText: string;
        if (
          encryptData === writerEncrypt &&
          serializerName === writerSerializer &&
          (!encryptData || entryPassphrase === writerPassphrase)
        ) {
          groupPlainText = plainText;
        } else if (encryptData) {
          if (!this.crypto || !entryPassphrase) {
            continue;
          }
          groupPlainText = await this.crypto.decrypt(storedPayload, entryPassphrase);
          if (this.compression) {
            groupPlainText = await this.compression.decompress(groupPlainText);
          }
        } else {
          groupPlainText = this.compression
            ? await this.compression.decompress(storedPayload)
            : storedPayload;
        }

        const decoded = await deserializeWithStrategies<unknown>(
          groupPlainText,
          serializerName,
          this.serializers,
          'WebStorageTransport',
        );
        const activeCallbacks = this.storageListeners.get(key);
        if (!activeCallbacks) {
          return;
        }
        await this.deliverGroupValue(
          activeCallbacks,
          group,
          decoded,
          groupPlainText,
          serializerName,
        );
      } catch {
        // Ignore failed decryption or parsing for mismatched listeners
      }
    }
  }

  private notifyLocalDelete(key: string, storage: Storage, writerOrigin: string | undefined): void {
    const callbacks = this.storageListeners.get(key);
    if (!callbacks || callbacks.size === 0) {
      return;
    }

    for (const entry of Array.from(callbacks)) {
      if (
        callbacks.has(entry) &&
        (entry.expectedStorage === null || entry.expectedStorage === storage) &&
        (writerOrigin === undefined || entry.origin !== writerOrigin)
      ) {
        try {
          entry.callback(undefined);
        } catch {
          // Ignore listener errors so remaining subscribers still receive updates
        }
      }
    }
  }

  async read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined> {
    const encryptData = options?.encrypt ?? false;
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : undefined;

    if (encryptData && !this.crypto) {
      throw missingCryptoError('WebStorageTransport');
    }
    if (
      serializerName &&
      serializerName !== 'json' &&
      !findSerializer(this.serializers, serializerName)
    ) {
      throw missingSerializerError(serializerName, 'WebStorageTransport');
    }

    if (!this.platform.isBrowser) {
      return undefined;
    }

    const storageType = options?.storageType ?? 'local';
    const storage = this.getStorage(storageType);
    if (!storage) {
      return undefined;
    }

    const raw = storage.getItem(key);
    if (raw === null) return undefined;

    try {
      let plainText = raw;
      if (encryptData) {
        const passphrase = options?.passphrase ?? this.secretPassphrase;
        if (!passphrase) throw new Error('Encryption passphrase not provided');
        plainText = await this.crypto!.decrypt(raw, passphrase);
      }
      if (this.compression) {
        plainText = await this.compression.decompress(plainText);
      }
      return await deserializeWithStrategies<T>(
        plainText,
        serializerName,
        this.serializers,
        'WebStorageTransport',
      );
    } catch (err) {
      this.logger.error(`[WebStorageTransport] Error reading key:`, key, err);
      return undefined;
    }
  }

  async write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void> {
    const encryptData = options?.encrypt ?? false;
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : undefined;

    if (encryptData && !this.crypto) {
      throw missingCryptoError('WebStorageTransport');
    }
    if (
      serializerName &&
      serializerName !== 'json' &&
      !findSerializer(this.serializers, serializerName)
    ) {
      throw missingSerializerError(serializerName, 'WebStorageTransport');
    }

    if (!this.platform.isBrowser) {
      return;
    }

    const storageType = options?.storageType ?? 'local';
    const storage = this.getStorage(storageType);
    if (!storage) {
      return;
    }

    const plainText = await serializeWithStrategies(
      data,
      serializerName,
      this.serializers,
      'WebStorageTransport',
    );
    let payload = this.compression ? await this.compression.compress(plainText) : plainText;
    let resolvedPassphrase: string | undefined;

    if (encryptData) {
      resolvedPassphrase = options?.passphrase ?? this.secretPassphrase;
      if (!resolvedPassphrase) throw new Error('Encryption passphrase not provided');
      payload = await this.crypto!.encrypt(payload, resolvedPassphrase);
    }

    storage.setItem(key, payload);
    await this.notifyLocalWrite(
      key,
      storage,
      plainText,
      payload,
      encryptData,
      serializerName,
      resolvedPassphrase,
      options?.origin,
    );
  }

  async update<T>(
    key: string,
    updater: (current: T | undefined) => T,
    options?: StorageSignalOptions,
  ): Promise<T> {
    this.assertCapabilities(options);

    if (!this.platform.isBrowser) {
      return updater(undefined);
    }

    const storageType = options?.storageType ?? 'local';
    const storage = this.getStorage(storageType);
    if (!storage) {
      return updater(undefined);
    }

    const encryptData = options?.encrypt ?? false;
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : undefined;
    const isPlainJson =
      !encryptData && !this.compression && (!serializerName || serializerName === 'json');

    if (isPlainJson) {
      const raw = storage.getItem(key);
      let current: T | undefined;
      if (raw !== null) {
        try {
          current = JSON.parse(raw) as T;
        } catch (err) {
          this.logger.error(`[WebStorageTransport] Error reading key:`, key, err);
          current = undefined;
        }
      }

      const next = updater(current);
      const plainText = JSON.stringify(next);
      storage.setItem(key, plainText);
      await this.notifyLocalWrite(
        key,
        storage,
        plainText,
        plainText,
        false,
        serializerName,
        undefined,
        options?.origin,
      );
      return next;
    }

    const lockKey = `ah-storage:web:${storageType}:${key}`;
    return await runWithKeyLock(lockKey, async () => {
      const current = await this.read<T>(key, options);
      const next = updater(current);

      const plainText = await serializeWithStrategies(
        next,
        serializerName,
        this.serializers,
        'WebStorageTransport',
      );
      let payload = this.compression ? await this.compression.compress(plainText) : plainText;
      let resolvedPassphrase: string | undefined;

      if (encryptData) {
        resolvedPassphrase = options?.passphrase ?? this.secretPassphrase;
        if (!resolvedPassphrase) throw new Error('Encryption passphrase not provided');
        payload = await this.crypto!.encrypt(payload, resolvedPassphrase);
      }

      storage.setItem(key, payload);
      await this.notifyLocalWrite(
        key,
        storage,
        plainText,
        payload,
        encryptData,
        serializerName,
        resolvedPassphrase,
        options?.origin,
      );
      return next;
    });
  }

  async delete(key: string, options?: StorageSignalOptions): Promise<void> {
    if (!this.platform.isBrowser) return;

    const storageType = options?.storageType ?? 'local';
    const storage = this.getStorage(storageType);
    if (!storage) return;

    storage.removeItem(key);
    await Promise.resolve();
    this.notifyLocalDelete(key, storage, options?.origin);
  }

  private notifyLocalClear(
    storage: Storage,
    writerOrigin: string | undefined,
    keyPrefix?: string,
  ): void {
    for (const [listenerKey, callbacks] of Array.from(this.storageListeners.entries())) {
      if (keyPrefix && !listenerKey.startsWith(keyPrefix)) {
        continue;
      }
      for (const entry of Array.from(callbacks)) {
        if (
          callbacks.has(entry) &&
          (entry.expectedStorage === null || entry.expectedStorage === storage) &&
          (writerOrigin === undefined || entry.origin !== writerOrigin)
        ) {
          try {
            entry.callback(undefined);
          } catch {
            // Ignore listener errors so remaining subscribers still receive updates
          }
        }
      }
    }
  }

  private assertCapabilities(options?: StorageSignalOptions): void {
    const encryptData = options?.encrypt ?? false;
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : undefined;

    if (encryptData && !this.crypto) {
      throw missingCryptoError('WebStorageTransport');
    }
    if (
      serializerName &&
      serializerName !== 'json' &&
      !findSerializer(this.serializers, serializerName)
    ) {
      throw missingSerializerError(serializerName, 'WebStorageTransport');
    }
  }

  async readMany<T = unknown>(
    keys: readonly string[],
    options?: StorageSignalOptions,
  ): Promise<Array<T | undefined>> {
    this.assertCapabilities(options);
    if (!this.platform.isBrowser) {
      return keys.map(() => undefined);
    }
    return Promise.all(keys.map((key) => this.read<T>(key, options)));
  }

  async writeMany<T = unknown>(
    entries: ReadonlyArray<readonly [string, T]>,
    options?: StorageSignalOptions,
  ): Promise<void> {
    this.assertCapabilities(options);
    if (!this.platform.isBrowser || entries.length === 0) {
      return;
    }

    const storageType = options?.storageType ?? 'local';
    const storage = this.getStorage(storageType);
    if (!storage) {
      return;
    }

    const encryptData = options?.encrypt ?? false;
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : undefined;
    let resolvedPassphrase: string | undefined;
    if (encryptData) {
      resolvedPassphrase = options?.passphrase ?? this.secretPassphrase;
      if (!resolvedPassphrase) throw new Error('Encryption passphrase not provided');
    }

    const prepared = await Promise.all(
      entries.map(async ([key, data]) => {
        const plainText = await serializeWithStrategies(
          data,
          serializerName,
          this.serializers,
          'WebStorageTransport',
        );
        let payload = this.compression ? await this.compression.compress(plainText) : plainText;
        if (encryptData) {
          payload = await this.crypto!.encrypt(payload, resolvedPassphrase!);
        }
        return { key, plainText, payload };
      }),
    );

    for (const item of prepared) {
      storage.setItem(item.key, item.payload);
    }

    await runKeyedBatch(
      prepared,
      (item) => item.key,
      (item) =>
        this.notifyLocalWrite(
          item.key,
          storage,
          item.plainText,
          item.payload,
          encryptData,
          serializerName,
          resolvedPassphrase,
          options?.origin,
        ),
    );
  }

  async deleteMany(keys: readonly string[], options?: StorageSignalOptions): Promise<void> {
    if (!this.platform.isBrowser || keys.length === 0) return;

    const storageType = options?.storageType ?? 'local';
    const storage = this.getStorage(storageType);
    if (!storage) return;

    for (const key of keys) {
      storage.removeItem(key);
    }
    await Promise.resolve();
    for (const key of keys) {
      this.notifyLocalDelete(key, storage, options?.origin);
    }
  }

  async clear(options?: StorageSignalOptions): Promise<void> {
    if (!this.platform.isBrowser) return;

    const storageType = options?.storageType ?? 'local';
    const storage = this.getStorage(storageType);
    if (!storage) return;

    const keyPrefix = options?.prefix ? `${options.prefix}:` : undefined;
    if (keyPrefix) {
      const keysToRemove: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key !== null && key.startsWith(keyPrefix)) {
          keysToRemove.push(key);
        }
      }
      for (const key of keysToRemove) {
        storage.removeItem(key);
      }
    } else {
      storage.clear();
    }
    await Promise.resolve();
    this.notifyLocalClear(storage, options?.origin, keyPrefix);
  }

  async keys(options?: StorageSignalOptions): Promise<string[]> {
    if (!this.platform.isBrowser) return [];

    const storageType = options?.storageType ?? 'local';
    const storage = this.getStorage(storageType);
    if (!storage) return [];

    const keyPrefix = options?.prefix ? `${options.prefix}:` : undefined;
    const result: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key === null) continue;
      if (keyPrefix) {
        if (key.startsWith(keyPrefix)) {
          result.push(key.slice(keyPrefix.length));
        }
      } else {
        result.push(key);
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
    if (!this.platform.isBrowser) return [];

    const keyPrefix = options?.prefix ? `${options.prefix}:` : undefined;
    const storageKeys = await this.keys(options);
    const decoded = await Promise.all(
      storageKeys.map(async (logicalKey) => {
        const physicalKey = keyPrefix ? `${keyPrefix}${logicalKey}` : logicalKey;
        return [logicalKey, await this.read<T>(physicalKey, options)] as const;
      }),
    );
    const result: Array<[string, T]> = [];
    for (const [key, value] of decoded) {
      if (value !== undefined) {
        result.push([key, value]);
      }
    }
    return result;
  }

  onChange<T>(
    key: string,
    callback: (value: T | undefined) => void,
    options?: StorageSignalOptions,
  ): () => void {
    if (!this.platform.isBrowser || !this.windowRef) return () => {};

    const storageType = options?.storageType ?? 'local';
    const expectedStorage = this.getStorage(storageType);
    const encryptData = options?.encrypt ?? false;
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : undefined;
    const globalWindow = this.windowRef;
    const entry = {
      callback: callback as (value: unknown) => void,
      expectedStorage,
      encryptData,
      serializerName,
      passphrase: options?.passphrase,
      origin: options?.origin,
    };
    let callbacks = this.storageListeners.get(key);
    if (!callbacks) {
      callbacks = new Set();
      this.storageListeners.set(key, callbacks);
    }
    callbacks.add(entry);

    if (!this.storageListenerAttached) {
      globalWindow.addEventListener('storage', this.handleStorageEvent);
      this.storageListenerAttached = true;
    }

    return () => {
      const set = this.storageListeners.get(key);
      if (set) {
        set.delete(entry);
        if (set.size === 0) {
          this.storageListeners.delete(key);
        }
      }
      if (this.storageListeners.size === 0 && this.storageListenerAttached) {
        globalWindow.removeEventListener('storage', this.handleStorageEvent);
        this.storageListenerAttached = false;
      }
    };
  }
}
