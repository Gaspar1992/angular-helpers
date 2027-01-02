import { DestroyRef, Injectable, inject } from '@angular/core';
import { generateId } from '@angular-helpers/core/utils';
import type {
  StorageSignalOptions,
  StorageTransport,
  WorkerStorageAction,
  WorkerStorageResponse,
} from '@angular-helpers/storage/worker';
import { SECURE_STORAGE_PASSPHRASE, STORAGE_WORKER_FACTORY } from './storage.tokens';
import { cloneStorageValue } from './clone-storage-value';
import { runWithKeyLock } from './run-with-key-lock';

const DEFAULT_DB_NAME = 'ah_db';
const DEFAULT_STORE_NAME = 'kv';
const DEFAULT_CACHE_NAME = 'ah_cache';

interface WorkerChangeSubscription {
  readonly callback: (value: any) => void;
  readonly options?: StorageSignalOptions;
}

@Injectable({
  providedIn: 'root',
})
export class WorkerStorageTransport implements StorageTransport {
  private worker?: Worker;
  private workerFactory?: () => Worker;
  private secretPassphrase?: string;
  private requestTimeoutMs = 10_000;
  private readonly pendingRequests = new Map<
    string,
    {
      resolve: (value: any) => void;
      reject: (err: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private readonly changeCallbacks = new Map<string, Set<WorkerChangeSubscription>>();

  constructor() {
    try {
      this.workerFactory =
        inject<(() => Worker) | null>(STORAGE_WORKER_FACTORY, { optional: true }) ?? undefined;
      this.secretPassphrase =
        inject<string | null>(SECURE_STORAGE_PASSPHRASE, { optional: true }) ?? undefined;
      const destroyRef = inject(DestroyRef, { optional: true });
      destroyRef?.onDestroy(() => this.terminate());
    } catch {
      // Graceful fallback when instantiated outside an injection context
    }

    if (this.workerFactory) {
      this.initWorker();
    }
  }

  public terminate(): void {
    this.pendingRequests.forEach((pending) => {
      clearTimeout(pending.timer);
      pending.reject(new Error('WorkerStorageTransport terminated'));
    });
    this.pendingRequests.clear();
    if (this.worker) {
      this.worker.terminate?.();
      this.worker = undefined;
    }
  }

  /**
   * Updates the worker factory and initializes the underlying Web Worker.
   */
  public setWorkerFactory(workerFactory: () => Worker): void {
    this.workerFactory = workerFactory;
    this.initWorker();
  }

  /**
   * Configures a custom encryption passphrase for worker operations.
   */
  public setPassphrase(passphrase: string): void {
    this.secretPassphrase = passphrase;
  }

  /**
   * Factory method for creating an instance with an explicit worker factory (e.g. in unit tests).
   */
  public static create(workerFactory: () => Worker, passphrase?: string): WorkerStorageTransport {
    const transport = new WorkerStorageTransport();
    if (passphrase !== undefined) {
      transport.setPassphrase(passphrase);
    }
    transport.setWorkerFactory(workerFactory);
    return transport;
  }

  private initWorker() {
    if (this.worker || !this.workerFactory) return;

    this.worker = this.workerFactory();
    if (!this.worker) return;

    this.worker.onmessage = (event: MessageEvent<WorkerStorageResponse>) => {
      const { type, requestId, payload, key, error } = event.data;

      if (type === 'response' && requestId) {
        const pending = this.pendingRequests.get(requestId);
        if (pending) {
          clearTimeout(pending.timer);
          this.pendingRequests.delete(requestId);
          if (error) {
            pending.reject(new Error(error));
          } else {
            pending.resolve(payload);
          }
        }
      } else if (type === 'change' && key) {
        this.notifyChangeListeners(key, payload, event.data);
      } else if (type === 'changeMany' && Array.isArray(event.data.changes)) {
        for (const change of event.data.changes) {
          if (change && typeof change.key === 'string') {
            this.notifyChangeListeners(change.key, change.payload, event.data);
          }
        }
      } else if (type === 'clear') {
        this.notifyClearListeners(event.data);
      } else if (type === 'error' && requestId) {
        const pending = this.pendingRequests.get(requestId);
        if (pending) {
          clearTimeout(pending.timer);
          this.pendingRequests.delete(requestId);
          pending.reject(new Error(error || 'Unknown Worker Error'));
        }
      }
    };

    this.worker.onerror = (event: ErrorEvent) => {
      const errorMsg = event.message || 'Worker syntax or runtime error';
      this.pendingRequests.forEach((pending) => {
        clearTimeout(pending.timer);
        pending.reject(new Error(errorMsg));
      });
      this.pendingRequests.clear();
    };
  }

  private sanitizeWorkerOptions(options?: StorageSignalOptions): Omit<
    StorageSignalOptions,
    'validator' | 'mergeDefaults' | 'removeOnNull' | 'ttl' | 'version' | 'migrate' | 'origin'
  > & {
    serializer?: string;
  } {
    if (!options) {
      return {};
    }
    const {
      validator: _validator,
      mergeDefaults: _mergeDefaults,
      removeOnNull: _removeOnNull,
      ttl: _ttl,
      version: _version,
      migrate: _migrate,
      origin: _origin,
      serializer,
      ...rest
    } = options;
    return {
      ...rest,
      ...(typeof serializer === 'string'
        ? { serializer }
        : serializer
          ? { serializer: 'json' }
          : {}),
    };
  }

  private buildWorkerOptions(options?: StorageSignalOptions) {
    const passphrase =
      options?.passphrase ?? (options?.encrypt ? this.secretPassphrase : undefined);
    return {
      ...this.sanitizeWorkerOptions(options),
      ...(passphrase !== undefined ? { passphrase } : {}),
    };
  }

  private buildChangeEventNamespace(
    options?: StorageSignalOptions,
  ): Partial<WorkerStorageResponse> {
    const storageType = options?.storageType ?? 'indexeddb';
    if (storageType === 'cacheapi') {
      return {
        storageType,
        cacheName: options?.cacheName ?? DEFAULT_CACHE_NAME,
      };
    }
    return {
      storageType,
      dbName: options?.dbName ?? DEFAULT_DB_NAME,
      storeName: options?.storeName ?? DEFAULT_STORE_NAME,
    };
  }

  read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined> {
    this.ensureWorker();
    return this.postRequest<T | undefined>(
      'read',
      key,
      undefined,
      this.buildWorkerOptions(options),
    );
  }

  readMany<T = unknown>(
    keys: readonly string[],
    options?: StorageSignalOptions,
  ): Promise<Array<T | undefined>> {
    this.ensureWorker();
    return this.postRequest<Array<T | undefined>>(
      'readMany',
      undefined,
      undefined,
      this.buildWorkerOptions(options),
      keys,
    );
  }

  private buildLockKey(key: string, options?: StorageSignalOptions): string {
    const storageType = options?.storageType ?? 'indexeddb';
    if (storageType === 'cacheapi') {
      return `ah-storage:cache:${options?.cacheName ?? DEFAULT_CACHE_NAME}:${key}`;
    }
    return `ah-storage:idb:${options?.dbName ?? DEFAULT_DB_NAME}:${options?.storeName ?? DEFAULT_STORE_NAME}:${key}`;
  }

  write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void> {
    this.ensureWorker();
    return this.postRequest<void>('write', key, data, this.buildWorkerOptions(options)).then(() => {
      this.notifyChangeListeners(
        key,
        data,
        this.buildChangeEventNamespace(options),
        options?.origin,
      );
    });
  }

  async update<T>(
    key: string,
    updater: (current: T | undefined) => T,
    options?: StorageSignalOptions,
  ): Promise<T> {
    this.ensureWorker();
    const lockKey = this.buildLockKey(key, options);
    return await runWithKeyLock(lockKey, async () => {
      const current = await this.read<T>(key, options);
      const next = updater(current);
      await this.write<T>(key, next, options);
      return next;
    });
  }

  writeMany<T = unknown>(
    entries: ReadonlyArray<readonly [string, T]>,
    options?: StorageSignalOptions,
  ): Promise<void> {
    this.ensureWorker();
    return this.postRequest<void>(
      'writeMany',
      undefined,
      entries,
      this.buildWorkerOptions(options),
    ).then(() => {
      const namespace = this.buildChangeEventNamespace(options);
      for (const [key, data] of entries) {
        this.notifyChangeListeners(key, data, namespace, options?.origin);
      }
    });
  }

  delete(key: string, options?: StorageSignalOptions): Promise<void> {
    this.ensureWorker();
    return this.postRequest<void>(
      'delete',
      key,
      undefined,
      options ? this.sanitizeWorkerOptions(options) : undefined,
    ).then(() => {
      this.notifyChangeListeners(
        key,
        undefined,
        this.buildChangeEventNamespace(options),
        options?.origin,
      );
    });
  }

  deleteMany(keys: readonly string[], options?: StorageSignalOptions): Promise<void> {
    this.ensureWorker();
    return this.postRequest<void>(
      'deleteMany',
      undefined,
      undefined,
      options ? this.sanitizeWorkerOptions(options) : undefined,
      keys,
    ).then(() => {
      const namespace = this.buildChangeEventNamespace(options);
      for (const key of keys) {
        this.notifyChangeListeners(key, undefined, namespace, options?.origin);
      }
    });
  }

  clear(options?: StorageSignalOptions): Promise<void> {
    this.ensureWorker();
    return this.postRequest<void>(
      'clear',
      undefined,
      undefined,
      options ? this.sanitizeWorkerOptions(options) : undefined,
    ).then(() => {
      this.notifyClearListeners(
        {
          ...this.buildChangeEventNamespace(options),
          ...(options?.prefix ? { prefix: options.prefix } : {}),
        },
        options?.origin,
      );
    });
  }

  keys(options?: StorageSignalOptions): Promise<string[]> {
    this.ensureWorker();
    return this.postRequest<string[]>(
      'keys',
      undefined,
      undefined,
      options ? this.sanitizeWorkerOptions(options) : undefined,
    );
  }

  values<T = unknown>(options?: StorageSignalOptions): Promise<T[]> {
    this.ensureWorker();
    return this.postRequest<T[]>('values', undefined, undefined, this.buildWorkerOptions(options));
  }

  entries<T = unknown>(options?: StorageSignalOptions): Promise<Array<[string, T]>> {
    this.ensureWorker();
    return this.postRequest<Array<[string, T]>>(
      'entries',
      undefined,
      undefined,
      this.buildWorkerOptions(options),
    );
  }

  private notifyClearListeners(event: Partial<WorkerStorageResponse>, writerOrigin?: string): void {
    const keyPrefix = event.prefix ? `${event.prefix}:` : undefined;
    for (const [listenerKey, callbacks] of Array.from(this.changeCallbacks.entries())) {
      if (keyPrefix && !listenerKey.startsWith(keyPrefix)) {
        continue;
      }
      for (const entry of Array.from(callbacks)) {
        if (
          callbacks.has(entry) &&
          (writerOrigin === undefined || entry.options?.origin !== writerOrigin) &&
          this.matchesChangeEvent(entry.options, event as WorkerStorageResponse)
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

  private notifyChangeListeners(
    key: string,
    payload: unknown,
    event: Partial<WorkerStorageResponse>,
    writerOrigin?: string,
  ): void {
    const callbacks = this.changeCallbacks.get(key);
    if (!callbacks || callbacks.size === 0) {
      return;
    }

    for (const entry of Array.from(callbacks)) {
      if (
        callbacks.has(entry) &&
        (writerOrigin === undefined || entry.options?.origin !== writerOrigin) &&
        this.matchesChangeEvent(entry.options, event as WorkerStorageResponse)
      ) {
        try {
          entry.callback(cloneStorageValue(payload));
        } catch {
          // Ignore listener errors so remaining subscribers still receive updates
        }
      }
    }
  }

  private matchesChangeEvent(
    options: StorageSignalOptions | undefined,
    event: WorkerStorageResponse,
  ): boolean {
    if (event.storageType !== undefined) {
      const entryStorageType = options?.storageType ?? 'indexeddb';
      if (entryStorageType !== event.storageType) {
        return false;
      }
    } else {
      if (
        (event.dbName !== undefined || event.storeName !== undefined) &&
        options?.storageType === 'cacheapi'
      ) {
        return false;
      }
      if (event.cacheName !== undefined && options?.storageType === 'indexeddb') {
        return false;
      }
    }
    if (event.dbName !== undefined && (options?.dbName ?? DEFAULT_DB_NAME) !== event.dbName) {
      return false;
    }
    if (
      event.storeName !== undefined &&
      (options?.storeName ?? DEFAULT_STORE_NAME) !== event.storeName
    ) {
      return false;
    }
    if (
      event.cacheName !== undefined &&
      (options?.cacheName ?? DEFAULT_CACHE_NAME) !== event.cacheName
    ) {
      return false;
    }
    return true;
  }

  onChange<T>(
    key: string,
    callback: (value: T | undefined) => void,
    options?: StorageSignalOptions,
  ): () => void {
    const entry: WorkerChangeSubscription = {
      callback,
      options,
    };
    if (!this.changeCallbacks.has(key)) {
      this.changeCallbacks.set(key, new Set());
    }
    this.changeCallbacks.get(key)!.add(entry);
    return () => {
      const set = this.changeCallbacks.get(key);
      if (set) {
        set.delete(entry);
        if (set.size === 0) {
          this.changeCallbacks.delete(key);
        }
      }
    };
  }

  private ensureWorker() {
    if (!this.worker) {
      if (!this.workerFactory) {
        throw new Error(
          '[WorkerStorageTransport] STORAGE_WORKER_FACTORY token must be provided to run in Web Worker mode',
        );
      }
      this.initWorker();
      if (!this.worker) {
        throw new Error('Worker environment is not available (e.g. SSR)');
      }
    }
  }

  private postRequest<T>(
    type: WorkerStorageAction,
    key?: string,
    payload?: any,
    options?: any,
    keys?: readonly string[],
  ): Promise<T> {
    const requestId = generateId('req');
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(
          new Error(`Worker storage request "${type}" timed out after ${this.requestTimeoutMs}ms`),
        );
      }, this.requestTimeoutMs);

      this.pendingRequests.set(requestId, { resolve, reject, timer });
      try {
        const message =
          keys !== undefined
            ? { type, requestId, key, keys, payload, options }
            : { type, requestId, key, payload, options };
        this.worker!.postMessage(message);
      } catch (err) {
        clearTimeout(timer);
        this.pendingRequests.delete(requestId);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }
}
