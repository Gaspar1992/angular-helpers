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

const WORKER_TOON_SERIALIZER: StorageSerializerStrategy = {
  name: 'toon',
  serialize: <T>(data: T) => serializeData(data, true),
  deserialize: <T>(text: string) => deserializeData<T>(text, true),
};

const ALL_STRATEGIES: TransportStrategyOptions = {
  crypto: { encrypt, decrypt },
  serializers: [WORKER_TOON_SERIALIZER],
};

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
    const data = event.data as
      | { type?: string; key?: string; storageType?: string }
      | null
      | undefined;
    const key = data?.key;
    if (typeof key !== 'string') {
      return;
    }

    const entries = this.broadcastListeners.get(key);
    if (!entries || entries.size === 0) {
      return;
    }

    const matching = Array.from(entries).filter(
      (entry) =>
        !data?.storageType || (entry.options?.storageType ?? this.storageType) === data.storageType,
    );
    if (matching.length === 0) {
      return;
    }

    if (data?.type === 'write') {
      const firstEntry = matching[0];
      this.read<unknown>(key, firstEntry.options)
        .then((val) => {
          if (val === undefined) {
            return;
          }
          const activeEntries = this.broadcastListeners.get(key);
          if (!activeEntries) {
            return;
          }
          const activeMatching = matching.filter((entry) => activeEntries.has(entry));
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
    this.indexedDB = new IndexedDBTransport(this.secretPassphrase);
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
    storageType: string | undefined,
    value: unknown,
    isWrite: boolean,
  ): void {
    const entries = this.broadcastListeners.get(key);
    if (!entries || entries.size === 0) {
      return;
    }

    const targetType = storageType ?? this.storageType;
    const matching = Array.from(entries).filter(
      (entry) => (entry.options?.storageType ?? this.storageType) === targetType,
    );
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
      this.notifyLocalBroadcastListeners(key, mergedOptions.storageType, data, true);
      this.broadcastChannel?.postMessage({
        type: 'write',
        key,
        storageType: mergedOptions.storageType,
      });
    }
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
      this.notifyLocalBroadcastListeners(key, mergedOptions.storageType, undefined, false);
      this.broadcastChannel?.postMessage({
        type: 'delete',
        key,
        storageType: mergedOptions.storageType,
      });
    }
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
