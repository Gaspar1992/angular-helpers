import { DestroyRef, inject } from '@angular/core';
import { injectPlatform } from '@angular-helpers/core';
import type { StorageSignalOptions, StorageTransport } from '@angular-helpers/storage/worker';
import { cloneStorageValue } from './clone-storage-value';
import { InMemoryStorageTransport } from './in-memory.transport';
import { runKeyedBatch } from './run-keyed-batch';
import { runWithKeyLock } from './run-with-key-lock';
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
  STORAGE_WORKER_TYPES,
  type StorageBackendType,
  type StorageCryptoStrategy,
  type StorageSerializerStrategy,
  type StorageTransportEntry,
} from './storage.tokens';

const DEFAULT_DB_NAME = 'ah_db';
const DEFAULT_STORE_NAME = 'kv';
const DEFAULT_CACHE_NAME = 'ah_cache';

interface BroadcastMessage {
  type?: string;
  key?: string;
  keys?: string[];
  storageType?: string;
  dbName?: string;
  storeName?: string;
  cacheName?: string;
  prefix?: string;
}

interface BatchReadGroup {
  readonly options?: StorageSignalOptions;
  readonly keys: string[];
  readonly keySubscribers: Map<string, BroadcastSubscription[]>;
}

interface BroadcastSubscription {
  readonly callback: (value: unknown) => void;
  readonly options?: StorageSignalOptions;
}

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
  private readonly workerTypes: ReadonlySet<StorageBackendType>;
  private readonly crypto?: StorageCryptoStrategy;
  private readonly serializers?: readonly StorageSerializerStrategy[];
  private readonly secretPassphrase?: string;
  private readonly inMemory: InMemoryStorageTransport;
  private readonly broadcastChannel?: BroadcastChannel;
  private readonly broadcastListeners = new Map<string, Set<BroadcastSubscription>>();
  private broadcastListenerAttached = false;
  private readonly isBrowser: boolean;

  private readonly handleBroadcastMessage = (event: MessageEvent): void => {
    const data = event.data as BroadcastMessage | null | undefined;
    if (data?.type === 'clear') {
      const keyPrefix = data.prefix ? `${data.prefix}:` : undefined;
      for (const [listenerKey, entries] of Array.from(this.broadcastListeners.entries())) {
        if (keyPrefix && !listenerKey.startsWith(keyPrefix)) {
          continue;
        }
        for (const entry of Array.from(entries)) {
          if (entries.has(entry) && this.matchesBroadcastMessage(entry.options, data)) {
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

    if (data?.type === 'writeMany') {
      if (!Array.isArray(data.keys) || data.keys.length === 0) {
        return;
      }

      const groups = new Map<string, BatchReadGroup>();
      const seenKeys = new Set<string>();

      for (const key of data.keys) {
        if (typeof key !== 'string' || seenKeys.has(key)) {
          continue;
        }
        seenKeys.add(key);

        const entries = this.broadcastListeners.get(key);
        if (!entries || entries.size === 0) {
          continue;
        }

        const matching = Array.from(entries).filter((entry) =>
          this.matchesBroadcastMessage(entry.options, data),
        );
        if (matching.length === 0) {
          continue;
        }

        for (const entry of matching) {
          const groupKey = this.getBroadcastGroupKey(entry.options);
          let group = groups.get(groupKey);
          if (!group) {
            group = {
              options: entry.options,
              keys: [],
              keySubscribers: new Map(),
            };
            groups.set(groupKey, group);
          }

          let subscribers = group.keySubscribers.get(key);
          if (!subscribers) {
            subscribers = [];
            group.keySubscribers.set(key, subscribers);
            group.keys.push(key);
          }
          subscribers.push(entry);
        }
      }

      for (const group of groups.values()) {
        this.readMany<unknown>(group.keys, group.options)
          .then((values) => {
            for (let k = 0; k < group.keys.length; k++) {
              const val = values[k];
              if (val === undefined) {
                continue;
              }
              const key = group.keys[k];
              const activeEntries = this.broadcastListeners.get(key);
              if (!activeEntries) {
                continue;
              }
              const subscribers = group.keySubscribers.get(key);
              if (!subscribers) {
                continue;
              }
              const activeMatching = subscribers.filter((entry) => activeEntries.has(entry));
              const lastIndex = activeMatching.length - 1;
              for (let i = 0; i < activeMatching.length; i++) {
                const entry = activeMatching[i];
                if (activeEntries.has(entry)) {
                  try {
                    entry.callback(i < lastIndex ? cloneStorageValue(val) : val);
                  } catch {
                    // Ignore listener errors so remaining subscribers still receive updates
                  }
                }
              }
            }
          })
          .catch(() => {});
      }
      return;
    }

    if (data?.type === 'deleteMany') {
      if (!Array.isArray(data.keys) || data.keys.length === 0) {
        return;
      }

      const seenKeys = new Set<string>();
      for (const key of data.keys) {
        if (typeof key !== 'string' || seenKeys.has(key)) {
          continue;
        }
        seenKeys.add(key);

        const entries = this.broadcastListeners.get(key);
        if (!entries || entries.size === 0) {
          continue;
        }

        const matching = Array.from(entries).filter((entry) =>
          this.matchesBroadcastMessage(entry.options, data),
        );
        for (const entry of matching) {
          if (entries.has(entry)) {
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

    const key = data?.key;
    if (typeof key !== 'string') {
      return;
    }

    const entries = this.broadcastListeners.get(key);
    if (!entries || entries.size === 0) {
      return;
    }

    const matching = Array.from(entries).filter((entry) =>
      this.matchesBroadcastMessage(entry.options, data!),
    );
    if (matching.length === 0) {
      return;
    }

    if (data?.type === 'write') {
      const groups = new Map<string, BroadcastSubscription[]>();
      for (const entry of matching) {
        const groupKey = this.getBroadcastGroupKey(entry.options);
        let list = groups.get(groupKey);
        if (!list) {
          list = [];
          groups.set(groupKey, list);
        }
        list.push(entry);
      }

      for (const group of groups.values()) {
        const firstEntry = group[0];
        this.read<unknown>(key, firstEntry.options)
          .then((val) => {
            if (val === undefined) {
              return;
            }
            const activeEntries = this.broadcastListeners.get(key);
            if (!activeEntries) {
              return;
            }
            const activeMatching = group.filter((entry) => activeEntries.has(entry));
            const lastIndex = activeMatching.length - 1;
            for (let i = 0; i < activeMatching.length; i++) {
              const entry = activeMatching[i];
              if (activeEntries.has(entry)) {
                try {
                  entry.callback(i < lastIndex ? cloneStorageValue(val) : val);
                } catch {
                  // Ignore listener errors so remaining subscribers still receive updates
                }
              }
            }
          })
          .catch(() => {});
      }
    } else if (data?.type === 'delete') {
      for (const entry of matching) {
        if (entries.has(entry)) {
          try {
            entry.callback(undefined);
          } catch {
            // Ignore listener errors so remaining subscribers still receive updates
          }
        }
      }
    }
  };

  constructor() {
    const entries: readonly StorageTransportEntry[] =
      inject(STORAGE_TRANSPORT_ENTRIES, { optional: true }) ?? [];
    for (const entry of entries) {
      for (const type of entry.types) {
        this.transportMap.set(type, entry.transport);
      }
    }

    const { isBrowser, window: globalWindow } = injectPlatform();
    this.isBrowser = isBrowser;

    this.workerTransport = isBrowser
      ? (inject(STORAGE_WORKER_TRANSPORT, { optional: true }) ?? undefined)
      : undefined;
    const configuredWorkerTypes = inject(STORAGE_WORKER_TYPES, { optional: true });
    this.workerTypes = new Set<StorageBackendType>(
      configuredWorkerTypes ?? (this.workerTransport ? ['indexeddb'] : []),
    );
    this.crypto = inject(STORAGE_CRYPTO, { optional: true }) ?? undefined;
    this.serializers = inject(STORAGE_SERIALIZERS, { optional: true }) ?? undefined;
    this.secretPassphrase = inject(SECURE_STORAGE_PASSPHRASE, { optional: true }) ?? undefined;
    const logger = inject(STORAGE_LOGGER, { optional: true }) ?? NOOP_STORAGE_LOGGER;

    this.inMemory = new InMemoryStorageTransport(this.secretPassphrase, logger, {
      crypto: this.crypto,
      serializers: this.serializers,
    });

    if (isBrowser && globalWindow && 'BroadcastChannel' in globalWindow) {
      this.broadcastChannel = new BroadcastChannel('ah_storage_sync');
      const destroyRef = inject(DestroyRef, { optional: true });
      destroyRef?.onDestroy(() => this.disposeBroadcastChannel());
    }
  }

  private disposeBroadcastChannel(): void {
    if (this.broadcastChannel && this.broadcastListenerAttached) {
      this.broadcastChannel.removeEventListener('message', this.handleBroadcastMessage);
      this.broadcastListenerAttached = false;
    }
    this.broadcastListeners.clear();
    this.broadcastChannel?.close();
  }

  private shouldUseWorker(storageType?: string): boolean {
    if (!this.workerTransport || !this.isBrowser) {
      return false;
    }
    const targetType = (storageType ?? 'local') as StorageBackendType;
    return this.workerTypes.has(targetType);
  }

  private shouldUseAsyncChangeSync(storageType?: string): boolean {
    if (!this.isBrowser) {
      return false;
    }
    const targetType = (storageType ?? 'local') as StorageBackendType;
    if (this.shouldUseWorker(targetType)) {
      return false;
    }
    return targetType === 'indexeddb' || targetType === 'cacheapi';
  }

  private notifyLocalBroadcastListeners(
    key: string,
    options: StorageSignalOptions | undefined,
    value: unknown,
    isWrite: boolean,
  ): void {
    const entries = this.broadcastListeners.get(key);
    if (!entries || entries.size === 0) {
      return;
    }

    const writerOrigin = options?.origin;
    const message = this.buildBroadcastMessage(isWrite ? 'write' : 'delete', key, options);
    const matching = Array.from(entries).filter(
      (entry) =>
        this.matchesBroadcastMessage(entry.options, message) &&
        (writerOrigin === undefined || entry.options?.origin !== writerOrigin),
    );
    if (matching.length === 0) {
      return;
    }
    for (const entry of matching) {
      if (entries.has(entry)) {
        try {
          entry.callback(isWrite ? cloneStorageValue(value) : undefined);
        } catch {
          // Ignore listener errors so remaining subscribers still receive updates
        }
      }
    }
  }

  private notifyLocalBroadcastClear(options: StorageSignalOptions | undefined): void {
    const writerOrigin = options?.origin;
    const message = this.buildClearBroadcastMessage(options);
    const keyPrefix = message.prefix ? `${message.prefix}:` : undefined;
    for (const [listenerKey, entries] of Array.from(this.broadcastListeners.entries())) {
      if (keyPrefix && !listenerKey.startsWith(keyPrefix)) {
        continue;
      }
      for (const entry of Array.from(entries)) {
        if (
          entries.has(entry) &&
          this.matchesBroadcastMessage(entry.options, message) &&
          (writerOrigin === undefined || entry.options?.origin !== writerOrigin)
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

  private subscribeBroadcast<T>(
    key: string,
    callback: (value: T) => void,
    options?: StorageSignalOptions,
  ): () => void {
    const channel = this.broadcastChannel;

    const entry: BroadcastSubscription = {
      callback: callback as (value: unknown) => void,
      options,
    };
    let entries = this.broadcastListeners.get(key);
    if (!entries) {
      entries = new Set();
      this.broadcastListeners.set(key, entries);
    }
    entries.add(entry);

    if (channel && !this.broadcastListenerAttached) {
      channel.addEventListener('message', this.handleBroadcastMessage);
      this.broadcastListenerAttached = true;
    }

    return () => {
      const set = this.broadcastListeners.get(key);
      if (set) {
        set.delete(entry);
        if (set.size === 0) {
          this.broadcastListeners.delete(key);
        }
      }
      if (channel && this.broadcastListeners.size === 0 && this.broadcastListenerAttached) {
        channel.removeEventListener('message', this.handleBroadcastMessage);
        this.broadcastListenerAttached = false;
      }
    };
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

    if (!this.isBrowser && this.workerTypes.has(targetType)) {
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

    if (this.shouldUseWorker(options?.storageType)) {
      return this.workerTransport!.read<T>(key, options);
    }

    const transport = this.resolveTransport(options?.storageType);
    return transport.read<T>(key, options);
  }

  private buildBroadcastMessage(
    type: 'write' | 'delete',
    key: string,
    options?: StorageSignalOptions,
  ): BroadcastMessage {
    const storageType = options?.storageType ?? 'local';
    if (storageType === 'indexeddb') {
      return {
        type,
        key,
        storageType,
        dbName: options?.dbName ?? DEFAULT_DB_NAME,
        storeName: options?.storeName ?? DEFAULT_STORE_NAME,
      };
    }
    if (storageType === 'cacheapi') {
      return {
        type,
        key,
        storageType,
        cacheName: options?.cacheName ?? DEFAULT_CACHE_NAME,
      };
    }
    return { type, key, storageType };
  }

  private buildBatchBroadcastMessage(
    type: 'writeMany' | 'deleteMany',
    keys: string[],
    options?: StorageSignalOptions,
  ): BroadcastMessage {
    const storageType = options?.storageType ?? 'local';
    if (storageType === 'indexeddb') {
      return {
        type,
        keys,
        storageType,
        dbName: options?.dbName ?? DEFAULT_DB_NAME,
        storeName: options?.storeName ?? DEFAULT_STORE_NAME,
      };
    }
    if (storageType === 'cacheapi') {
      return {
        type,
        keys,
        storageType,
        cacheName: options?.cacheName ?? DEFAULT_CACHE_NAME,
      };
    }
    return { type, keys, storageType };
  }

  private buildClearBroadcastMessage(options?: StorageSignalOptions): BroadcastMessage {
    const storageType = options?.storageType ?? 'local';
    const prefixMeta = options?.prefix ? { prefix: options.prefix } : {};
    if (storageType === 'indexeddb') {
      return {
        type: 'clear',
        storageType,
        dbName: options?.dbName ?? DEFAULT_DB_NAME,
        storeName: options?.storeName ?? DEFAULT_STORE_NAME,
        ...prefixMeta,
      };
    }
    if (storageType === 'cacheapi') {
      return {
        type: 'clear',
        storageType,
        cacheName: options?.cacheName ?? DEFAULT_CACHE_NAME,
        ...prefixMeta,
      };
    }
    return { type: 'clear', storageType, ...prefixMeta };
  }

  private matchesBroadcastMessage(
    options: StorageSignalOptions | undefined,
    data: BroadcastMessage,
  ): boolean {
    const entryStorageType = options?.storageType ?? 'local';
    if (data.storageType !== undefined && entryStorageType !== data.storageType) {
      return false;
    }
    if (data.dbName !== undefined && (options?.dbName ?? DEFAULT_DB_NAME) !== data.dbName) {
      return false;
    }
    if (
      data.storeName !== undefined &&
      (options?.storeName ?? DEFAULT_STORE_NAME) !== data.storeName
    ) {
      return false;
    }
    if (
      data.cacheName !== undefined &&
      (options?.cacheName ?? DEFAULT_CACHE_NAME) !== data.cacheName
    ) {
      return false;
    }
    return true;
  }

  private getBroadcastGroupKey(options?: StorageSignalOptions): string {
    const storageType = options?.storageType ?? 'local';
    const namespace =
      storageType === 'indexeddb'
        ? [options?.dbName ?? DEFAULT_DB_NAME, options?.storeName ?? DEFAULT_STORE_NAME]
        : storageType === 'cacheapi'
          ? [options?.cacheName ?? DEFAULT_CACHE_NAME]
          : [];
    const encrypt = options?.encrypt ? '1' : '0';
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : '';
    const passphrase = options?.passphrase ?? null;
    return JSON.stringify([storageType, namespace, encrypt, serializerName, passphrase]);
  }

  async write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void> {
    this.assertCapabilities(options);

    if (this.shouldUseWorker(options?.storageType)) {
      await this.workerTransport!.write<T>(key, data, options);
      return;
    }

    const transport = this.resolveTransport(options?.storageType);
    await transport.write<T>(key, data, options);
    if (this.shouldUseAsyncChangeSync(options?.storageType)) {
      this.notifyLocalBroadcastListeners(key, options, data, true);
      this.broadcastChannel?.postMessage(this.buildBroadcastMessage('write', key, options));
    }
  }

  private buildFallbackLockKey(key: string, options?: StorageSignalOptions): string {
    const storageType = options?.storageType ?? 'local';
    if (storageType === 'indexeddb') {
      return `ah-storage:idb:${options?.dbName ?? DEFAULT_DB_NAME}:${options?.storeName ?? DEFAULT_STORE_NAME}:${key}`;
    }
    if (storageType === 'cacheapi') {
      return `ah-storage:cache:${options?.cacheName ?? DEFAULT_CACHE_NAME}:${key}`;
    }
    return `ah-storage:router:${storageType}:${key}`;
  }

  async update<T>(
    key: string,
    updater: (current: T | undefined) => T,
    options?: StorageSignalOptions,
  ): Promise<T> {
    this.assertCapabilities(options);

    if (this.shouldUseWorker(options?.storageType)) {
      const worker = this.workerTransport!;
      if (worker.update) {
        return await worker.update<T>(key, updater, options);
      }
      return await runWithKeyLock(this.buildFallbackLockKey(key, options), async () => {
        const current = await worker.read<T>(key, options);
        const next = updater(current);
        await worker.write<T>(key, next, options);
        return next;
      });
    }

    const transport = this.resolveTransport(options?.storageType);
    const next = transport.update
      ? await transport.update<T>(key, updater, options)
      : await runWithKeyLock(this.buildFallbackLockKey(key, options), async () => {
          const current = await transport.read<T>(key, options);
          const updated = updater(current);
          await transport.write<T>(key, updated, options);
          return updated;
        });

    if (this.shouldUseAsyncChangeSync(options?.storageType)) {
      this.notifyLocalBroadcastListeners(key, options, next, true);
      this.broadcastChannel?.postMessage(this.buildBroadcastMessage('write', key, options));
    }

    return next;
  }

  async delete(key: string, options?: StorageSignalOptions): Promise<void> {
    if (this.shouldUseWorker(options?.storageType)) {
      await this.workerTransport!.delete(key, options);
      return;
    }

    const transport = this.resolveTransport(options?.storageType);
    await transport.delete(key, options);
    if (this.shouldUseAsyncChangeSync(options?.storageType)) {
      this.notifyLocalBroadcastListeners(key, options, undefined, false);
      this.broadcastChannel?.postMessage(this.buildBroadcastMessage('delete', key, options));
    }
  }

  async readMany<T = unknown>(
    keys: readonly string[],
    options?: StorageSignalOptions,
  ): Promise<Array<T | undefined>> {
    this.assertCapabilities(options);

    const transport = this.shouldUseWorker(options?.storageType)
      ? this.workerTransport!
      : this.resolveTransport(options?.storageType);

    if (transport.readMany) {
      return transport.readMany<T>(keys, options);
    }

    return Promise.all(keys.map((key) => transport.read<T>(key, options)));
  }

  async writeMany<T = unknown>(
    entries: ReadonlyArray<readonly [string, T]>,
    options?: StorageSignalOptions,
  ): Promise<void> {
    this.assertCapabilities(options);

    if (this.shouldUseWorker(options?.storageType)) {
      if (this.workerTransport!.writeMany) {
        await this.workerTransport!.writeMany<T>(entries, options);
      } else {
        await runKeyedBatch(
          entries,
          ([key]) => key,
          ([key, data]) => this.workerTransport!.write<T>(key, data, options),
        );
      }
      return;
    }

    const transport = this.resolveTransport(options?.storageType);
    if (transport.writeMany) {
      await transport.writeMany<T>(entries, options);
    } else {
      await runKeyedBatch(
        entries,
        ([key]) => key,
        ([key, data]) => transport.write<T>(key, data, options),
      );
    }

    if (this.shouldUseAsyncChangeSync(options?.storageType) && entries.length > 0) {
      const uniqueKeys = new Set<string>();
      for (const [key, data] of entries) {
        this.notifyLocalBroadcastListeners(key, options, data, true);
        uniqueKeys.add(key);
      }
      this.broadcastChannel?.postMessage(
        this.buildBatchBroadcastMessage('writeMany', Array.from(uniqueKeys), options),
      );
    }
  }

  async deleteMany(keys: readonly string[], options?: StorageSignalOptions): Promise<void> {
    if (this.shouldUseWorker(options?.storageType)) {
      if (this.workerTransport!.deleteMany) {
        await this.workerTransport!.deleteMany(keys, options);
      } else {
        await Promise.all(keys.map((key) => this.workerTransport!.delete(key, options)));
      }
      return;
    }

    const transport = this.resolveTransport(options?.storageType);
    if (transport.deleteMany) {
      await transport.deleteMany(keys, options);
    } else {
      await Promise.all(keys.map((key) => transport.delete(key, options)));
    }

    if (this.shouldUseAsyncChangeSync(options?.storageType) && keys.length > 0) {
      const uniqueKeys = new Set<string>();
      for (const key of keys) {
        this.notifyLocalBroadcastListeners(key, options, undefined, false);
        uniqueKeys.add(key);
      }
      this.broadcastChannel?.postMessage(
        this.buildBatchBroadcastMessage('deleteMany', Array.from(uniqueKeys), options),
      );
    }
  }

  async clear(options?: StorageSignalOptions): Promise<void> {
    const targetType = options?.storageType ?? 'local';
    if (this.shouldUseWorker(options?.storageType)) {
      if (!this.workerTransport!.clear) {
        throw new Error(
          `[Storage] Configured worker transport for "${targetType}" does not support clear().`,
        );
      }
      await this.workerTransport!.clear(options);
      return;
    }

    const transport = this.resolveTransport(options?.storageType);
    if (!transport.clear) {
      throw new Error(
        `[Storage] Configured transport for "${targetType}" does not support clear().`,
      );
    }

    await transport.clear(options);
    if (this.shouldUseAsyncChangeSync(options?.storageType)) {
      this.notifyLocalBroadcastClear(options);
      this.broadcastChannel?.postMessage(this.buildClearBroadcastMessage(options));
    }
  }

  async keys(options?: StorageSignalOptions): Promise<string[]> {
    const targetType = options?.storageType ?? 'local';
    const transport = this.shouldUseWorker(options?.storageType)
      ? this.workerTransport!
      : this.resolveTransport(options?.storageType);

    if (!transport.keys) {
      throw new Error(
        `[Storage] Configured transport for "${targetType}" does not support keys().`,
      );
    }
    return transport.keys(options);
  }

  async values<T = unknown>(options?: StorageSignalOptions): Promise<T[]> {
    this.assertCapabilities(options);

    const targetType = options?.storageType ?? 'local';
    const transport = this.shouldUseWorker(options?.storageType)
      ? this.workerTransport!
      : this.resolveTransport(options?.storageType);

    if (!transport.values) {
      throw new Error(
        `[Storage] Configured transport for "${targetType}" does not support values().`,
      );
    }
    return transport.values<T>(options);
  }

  async entries<T = unknown>(options?: StorageSignalOptions): Promise<Array<[string, T]>> {
    this.assertCapabilities(options);

    const targetType = options?.storageType ?? 'local';
    const transport = this.shouldUseWorker(options?.storageType)
      ? this.workerTransport!
      : this.resolveTransport(options?.storageType);

    if (!transport.entries) {
      throw new Error(
        `[Storage] Configured transport for "${targetType}" does not support entries().`,
      );
    }
    return transport.entries<T>(options);
  }

  onChange<T>(
    key: string,
    callback: (value: T | undefined) => void,
    options?: StorageSignalOptions,
  ): () => void {
    const unsubs: (() => void)[] = [];

    if (this.shouldUseWorker(options?.storageType)) {
      if (this.workerTransport!.onChange) {
        unsubs.push(this.workerTransport!.onChange(key, callback, options));
      }
    } else {
      const transport = this.resolveTransport(options?.storageType);
      if (transport.onChange) {
        unsubs.push(transport.onChange(key, callback, options));
      }
      if (this.shouldUseAsyncChangeSync(options?.storageType)) {
        unsubs.push(this.subscribeBroadcast(key, callback, options));
      }
    }

    return () => unsubs.forEach((u) => u());
  }
}
