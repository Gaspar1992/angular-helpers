import { DestroyRef, Injectable, inject } from '@angular/core';
import { injectPlatform } from '@angular-helpers/core';
import {
  decrypt,
  deserializeData,
  encrypt,
  IndexedDBTransport,
  serializeData,
  type StorageSignalOptions,
  type StorageTransport,
} from '@angular-helpers/storage/worker';
import {
  isPlaceholderPassphrase,
  NOOP_STORAGE_LOGGER,
  SECURE_STORAGE_PASSPHRASE,
  STORAGE_LOGGER,
  STORAGE_WORKER_FACTORY,
  type StorageSerializerStrategy,
  type TransportStrategyOptions,
} from './storage.tokens';
import { WebStorageTransport } from './web-storage.transport';
import { CacheApiTransport } from './cache-api.transport';
import { WorkerStorageTransport } from './worker.transport';
import { InMemoryStorageTransport } from './in-memory.transport';
import { cloneStorageValue } from './clone-storage-value';
import { runKeyedBatch } from './run-keyed-batch';
import { runWithKeyLock } from './run-with-key-lock';

const WORKER_TOON_SERIALIZER: StorageSerializerStrategy = {
  name: 'toon',
  serialize: <T>(data: T) => serializeData(data, true),
  deserialize: <T>(text: string) => deserializeData<T>(text, true),
};

const ALL_STRATEGIES: TransportStrategyOptions = {
  crypto: { encrypt, decrypt },
  serializers: [WORKER_TOON_SERIALIZER],
};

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
 * Legacy composite transport that eagerly bundles all storage strategies (web storage,
 * IndexedDB, Cache API, in-memory, Web Worker, WebCrypto, and TOON).
 *
 * Prefer `provideStorage(withWebStorage(), withIndexedDB(), ...)` for tree-shakable setups.
 */
@Injectable({ providedIn: 'root' })
export class LocalStorageTransport implements StorageTransport {
  private readonly secretPassphrase?: string;
  private readonly workerFactory?: () => Worker;

  private readonly webStorage: WebStorageTransport;
  private readonly indexedDB: IndexedDBTransport;
  private readonly cacheApi: CacheApiTransport;
  private readonly inMemory: InMemoryStorageTransport;
  private readonly workerTransport?: WorkerStorageTransport;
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

  public storageType: 'local' | 'session' | 'indexeddb' | 'cacheapi' | 'memory' = 'local';
  public encrypt = false;
  public dbName = 'ah_db';
  public storeName = 'kv';
  public cacheName = 'ah_cache';

  constructor() {
    let secret: string | undefined;
    let factory: (() => Worker) | undefined = undefined;
    let injectedWorkerTransport: WorkerStorageTransport | undefined;
    let logger = NOOP_STORAGE_LOGGER;

    try {
      secret = inject(SECURE_STORAGE_PASSPHRASE, { optional: true }) ?? undefined;
      factory = inject(STORAGE_WORKER_FACTORY, { optional: true }) ?? undefined;
      injectedWorkerTransport = inject(WorkerStorageTransport, { optional: true }) ?? undefined;
      logger = inject(STORAGE_LOGGER, { optional: true }) ?? NOOP_STORAGE_LOGGER;
      const destroyRef = inject(DestroyRef, { optional: true });
      destroyRef?.onDestroy(() => this.disposeBroadcastChannel());
    } catch {
      // Graceful fallback when executed outside Angular injection context
    }

    this.secretPassphrase = secret;
    this.workerFactory = factory;

    const { isBrowser, window: globalWindow } = injectPlatform();
    this.isBrowser = isBrowser;

    this.webStorage = new WebStorageTransport(this.secretPassphrase, logger, ALL_STRATEGIES);
    this.indexedDB = new IndexedDBTransport(this.secretPassphrase, ALL_STRATEGIES);
    this.cacheApi = new CacheApiTransport(this.secretPassphrase, logger, ALL_STRATEGIES);
    this.inMemory = new InMemoryStorageTransport(this.secretPassphrase, logger, ALL_STRATEGIES);

    if (isBrowser && this.workerFactory) {
      this.workerTransport = injectedWorkerTransport ?? new WorkerStorageTransport();
    }

    // Default to in-memory in SSR/Server environments to avoid failures when browser APIs are missing
    if (!isBrowser) {
      this.storageType = 'memory';
    }

    if (isBrowser && globalWindow && 'BroadcastChannel' in globalWindow) {
      this.broadcastChannel = new BroadcastChannel('ah_storage_sync');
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

  private shouldUseAsyncChangeSync(storageType?: string): boolean {
    if (!this.isBrowser || this.workerTransport) {
      return false;
    }
    const targetType = storageType ?? this.storageType;
    return targetType === 'indexeddb' || targetType === 'cacheapi';
  }

  private notifyLocalBroadcastListeners(
    key: string,
    options: StorageSignalOptions,
    value: unknown,
    isWrite: boolean,
  ): void {
    const entries = this.broadcastListeners.get(key);
    if (!entries || entries.size === 0) {
      return;
    }

    const writerOrigin = options.origin;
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

  private notifyLocalBroadcastClear(mergedOptions: StorageSignalOptions): void {
    const writerOrigin = mergedOptions.origin;
    const message = this.buildClearBroadcastMessage(mergedOptions);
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

  private assertPassphraseIfEncrypted(options: StorageSignalOptions): void {
    if (!options.encrypt) return;
    const passphrase = options.passphrase ?? this.secretPassphrase;
    if (isPlaceholderPassphrase(passphrase)) {
      throw new Error(
        '[LocalStorageTransport] Encryption is enabled, but no custom passphrase was provided. ' +
          'Configure SECURE_STORAGE_PASSPHRASE or pass options.passphrase.',
      );
    }
  }

  private mergeOptions(options?: StorageSignalOptions): StorageSignalOptions {
    return {
      storageType: this.storageType,
      dbName: this.dbName,
      storeName: this.storeName,
      cacheName: this.cacheName,
      encrypt: this.encrypt,
      ...options,
    } as StorageSignalOptions;
  }

  async read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined> {
    const mergedOptions = this.mergeOptions(options);
    this.assertPassphraseIfEncrypted(mergedOptions);

    if (this.workerTransport) {
      return this.workerTransport.read<T>(key, mergedOptions);
    }
    const transport = this.resolveTransport(mergedOptions.storageType);
    return transport.read<T>(key, mergedOptions);
  }

  private buildBroadcastMessage(
    type: 'write' | 'delete',
    key: string,
    mergedOptions: StorageSignalOptions,
  ): BroadcastMessage {
    const storageType = mergedOptions.storageType ?? this.storageType;
    if (storageType === 'indexeddb') {
      return {
        type,
        key,
        storageType,
        dbName: mergedOptions.dbName ?? this.dbName,
        storeName: mergedOptions.storeName ?? this.storeName,
      };
    }
    if (storageType === 'cacheapi') {
      return {
        type,
        key,
        storageType,
        cacheName: mergedOptions.cacheName ?? this.cacheName,
      };
    }
    return { type, key, storageType };
  }

  private buildBatchBroadcastMessage(
    type: 'writeMany' | 'deleteMany',
    keys: string[],
    mergedOptions: StorageSignalOptions,
  ): BroadcastMessage {
    const storageType = mergedOptions.storageType ?? this.storageType;
    if (storageType === 'indexeddb') {
      return {
        type,
        keys,
        storageType,
        dbName: mergedOptions.dbName ?? this.dbName,
        storeName: mergedOptions.storeName ?? this.storeName,
      };
    }
    if (storageType === 'cacheapi') {
      return {
        type,
        keys,
        storageType,
        cacheName: mergedOptions.cacheName ?? this.cacheName,
      };
    }
    return { type, keys, storageType };
  }

  private buildClearBroadcastMessage(mergedOptions: StorageSignalOptions): BroadcastMessage {
    const storageType = mergedOptions.storageType ?? this.storageType;
    const prefixMeta = mergedOptions.prefix ? { prefix: mergedOptions.prefix } : {};
    if (storageType === 'indexeddb') {
      return {
        type: 'clear',
        storageType,
        dbName: mergedOptions.dbName ?? this.dbName,
        storeName: mergedOptions.storeName ?? this.storeName,
        ...prefixMeta,
      };
    }
    if (storageType === 'cacheapi') {
      return {
        type: 'clear',
        storageType,
        cacheName: mergedOptions.cacheName ?? this.cacheName,
        ...prefixMeta,
      };
    }
    return { type: 'clear', storageType, ...prefixMeta };
  }

  private matchesBroadcastMessage(
    options: StorageSignalOptions | undefined,
    data: BroadcastMessage,
  ): boolean {
    const entryStorageType = options?.storageType ?? this.storageType;
    if (data.storageType !== undefined && entryStorageType !== data.storageType) {
      return false;
    }
    if (data.dbName !== undefined && (options?.dbName ?? this.dbName) !== data.dbName) {
      return false;
    }
    if (data.storeName !== undefined && (options?.storeName ?? this.storeName) !== data.storeName) {
      return false;
    }
    if (data.cacheName !== undefined && (options?.cacheName ?? this.cacheName) !== data.cacheName) {
      return false;
    }
    return true;
  }

  private getBroadcastGroupKey(options?: StorageSignalOptions): string {
    const storageType = options?.storageType ?? this.storageType;
    const namespace =
      storageType === 'indexeddb'
        ? [options?.dbName ?? this.dbName, options?.storeName ?? this.storeName]
        : storageType === 'cacheapi'
          ? [options?.cacheName ?? this.cacheName]
          : [];
    const encrypt = (options?.encrypt ?? this.encrypt) ? '1' : '0';
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : '';
    const passphrase = options?.passphrase ?? null;
    return JSON.stringify([storageType, namespace, encrypt, serializerName, passphrase]);
  }

  async write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void> {
    const mergedOptions = this.mergeOptions(options);
    this.assertPassphraseIfEncrypted(mergedOptions);

    if (this.workerTransport) {
      await this.workerTransport.write<T>(key, data, mergedOptions);
      return;
    }
    const transport = this.resolveTransport(mergedOptions.storageType);
    await transport.write<T>(key, data, mergedOptions);
    if (this.shouldUseAsyncChangeSync(mergedOptions.storageType)) {
      this.notifyLocalBroadcastListeners(key, mergedOptions, data, true);
      this.broadcastChannel?.postMessage(this.buildBroadcastMessage('write', key, mergedOptions));
    }
  }

  private buildFallbackLockKey(key: string, options: StorageSignalOptions): string {
    const storageType = options.storageType ?? this.storageType;
    if (storageType === 'indexeddb') {
      return `ah-storage:idb:${options.dbName ?? this.dbName}:${options.storeName ?? this.storeName}:${key}`;
    }
    if (storageType === 'cacheapi') {
      return `ah-storage:cache:${options.cacheName ?? this.cacheName}:${key}`;
    }
    return `ah-storage:local:${storageType}:${key}`;
  }

  async update<T>(
    key: string,
    updater: (current: T | undefined) => T,
    options?: StorageSignalOptions,
  ): Promise<T> {
    const mergedOptions = this.mergeOptions(options);
    this.assertPassphraseIfEncrypted(mergedOptions);

    if (this.workerTransport) {
      return await this.workerTransport.update<T>(key, updater, mergedOptions);
    }

    const transport = this.resolveTransport(mergedOptions.storageType);
    const next = transport.update
      ? await transport.update<T>(key, updater, mergedOptions)
      : await runWithKeyLock(this.buildFallbackLockKey(key, mergedOptions), async () => {
          const current = await transport.read<T>(key, mergedOptions);
          const updated = updater(current);
          await transport.write<T>(key, updated, mergedOptions);
          return updated;
        });

    if (this.shouldUseAsyncChangeSync(mergedOptions.storageType)) {
      this.notifyLocalBroadcastListeners(key, mergedOptions, next, true);
      this.broadcastChannel?.postMessage(this.buildBroadcastMessage('write', key, mergedOptions));
    }

    return next;
  }

  async delete(key: string, options?: StorageSignalOptions): Promise<void> {
    const mergedOptions = this.mergeOptions(options);

    if (this.workerTransport) {
      await this.workerTransport.delete(key, mergedOptions);
      return;
    }
    const transport = this.resolveTransport(mergedOptions.storageType);
    await transport.delete(key, mergedOptions);
    if (this.shouldUseAsyncChangeSync(mergedOptions.storageType)) {
      this.notifyLocalBroadcastListeners(key, mergedOptions, undefined, false);
      this.broadcastChannel?.postMessage(this.buildBroadcastMessage('delete', key, mergedOptions));
    }
  }

  async readMany<T = unknown>(
    keys: readonly string[],
    options?: StorageSignalOptions,
  ): Promise<Array<T | undefined>> {
    const mergedOptions = this.mergeOptions(options);
    this.assertPassphraseIfEncrypted(mergedOptions);

    const transport = this.workerTransport ?? this.resolveTransport(mergedOptions.storageType);
    if (transport.readMany) {
      return transport.readMany<T>(keys, mergedOptions);
    }
    return Promise.all(keys.map((key) => transport.read<T>(key, mergedOptions)));
  }

  async writeMany<T = unknown>(
    entries: ReadonlyArray<readonly [string, T]>,
    options?: StorageSignalOptions,
  ): Promise<void> {
    const mergedOptions = this.mergeOptions(options);
    this.assertPassphraseIfEncrypted(mergedOptions);

    if (this.workerTransport) {
      await this.workerTransport.writeMany<T>(entries, mergedOptions);
      return;
    }
    const transport = this.resolveTransport(mergedOptions.storageType);
    if (transport.writeMany) {
      await transport.writeMany<T>(entries, mergedOptions);
    } else {
      await runKeyedBatch(
        entries,
        ([key]) => key,
        ([key, data]) => transport.write<T>(key, data, mergedOptions),
      );
    }
    if (this.shouldUseAsyncChangeSync(mergedOptions.storageType) && entries.length > 0) {
      const uniqueKeys = new Set<string>();
      for (const [key, data] of entries) {
        this.notifyLocalBroadcastListeners(key, mergedOptions, data, true);
        uniqueKeys.add(key);
      }
      this.broadcastChannel?.postMessage(
        this.buildBatchBroadcastMessage('writeMany', Array.from(uniqueKeys), mergedOptions),
      );
    }
  }

  async deleteMany(keys: readonly string[], options?: StorageSignalOptions): Promise<void> {
    const mergedOptions = this.mergeOptions(options);

    if (this.workerTransport) {
      await this.workerTransport.deleteMany(keys, mergedOptions);
      return;
    }
    const transport = this.resolveTransport(mergedOptions.storageType);
    if (transport.deleteMany) {
      await transport.deleteMany(keys, mergedOptions);
    } else {
      await Promise.all(keys.map((key) => transport.delete(key, mergedOptions)));
    }
    if (this.shouldUseAsyncChangeSync(mergedOptions.storageType) && keys.length > 0) {
      const uniqueKeys = new Set<string>();
      for (const key of keys) {
        this.notifyLocalBroadcastListeners(key, mergedOptions, undefined, false);
        uniqueKeys.add(key);
      }
      this.broadcastChannel?.postMessage(
        this.buildBatchBroadcastMessage('deleteMany', Array.from(uniqueKeys), mergedOptions),
      );
    }
  }

  async clear(options?: StorageSignalOptions): Promise<void> {
    const mergedOptions = this.mergeOptions(options);

    if (this.workerTransport) {
      await this.workerTransport.clear(mergedOptions);
      return;
    }
    const transport = this.resolveTransport(mergedOptions.storageType);
    await transport.clear!(mergedOptions);
    if (this.shouldUseAsyncChangeSync(mergedOptions.storageType)) {
      this.notifyLocalBroadcastClear(mergedOptions);
      this.broadcastChannel?.postMessage(this.buildClearBroadcastMessage(mergedOptions));
    }
  }

  async keys(options?: StorageSignalOptions): Promise<string[]> {
    const mergedOptions = this.mergeOptions(options);
    const transport = this.workerTransport ?? this.resolveTransport(mergedOptions.storageType);
    return transport.keys!(mergedOptions);
  }

  async values<T = unknown>(options?: StorageSignalOptions): Promise<T[]> {
    const mergedOptions = this.mergeOptions(options);
    this.assertPassphraseIfEncrypted(mergedOptions);
    const transport = this.workerTransport ?? this.resolveTransport(mergedOptions.storageType);
    return transport.values!<T>(mergedOptions);
  }

  async entries<T = unknown>(options?: StorageSignalOptions): Promise<Array<[string, T]>> {
    const mergedOptions = this.mergeOptions(options);
    this.assertPassphraseIfEncrypted(mergedOptions);
    const transport = this.workerTransport ?? this.resolveTransport(mergedOptions.storageType);
    return transport.entries!<T>(mergedOptions);
  }

  onChange<T>(
    key: string,
    callback: (value: T | undefined) => void,
    options?: StorageSignalOptions,
  ): () => void {
    const mergedOptions = this.mergeOptions(options);
    const unsubs: (() => void)[] = [];

    if (this.workerTransport) {
      unsubs.push(this.workerTransport.onChange(key, callback, mergedOptions));
    } else {
      const storageType = mergedOptions.storageType;
      const transport = this.resolveTransport(storageType);
      if (transport.onChange) {
        unsubs.push(transport.onChange(key, callback, mergedOptions));
      }
      if (this.shouldUseAsyncChangeSync(storageType)) {
        unsubs.push(this.subscribeBroadcast(key, callback, mergedOptions));
      }
    }

    return () => unsubs.forEach((u) => u());
  }

  private resolveTransport(type?: string): StorageTransport {
    const targetType = type ?? this.storageType;
    switch (targetType) {
      case 'indexeddb':
        return this.isBrowser ? this.indexedDB : this.inMemory;
      case 'cacheapi':
        return this.isBrowser ? this.cacheApi : this.inMemory;
      case 'memory':
        return this.inMemory;
      case 'local':
      case 'session':
      default:
        return this.isBrowser ? this.webStorage : this.inMemory;
    }
  }
}
