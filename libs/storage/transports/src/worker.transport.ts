import { DestroyRef, Injectable, inject } from '@angular/core';
import { generateId } from '@angular-helpers/core/utils';
import {
  detectTransferables,
  type StorageSignalOptions,
  type StorageTransport,
  type WorkerStorageAction,
  type WorkerStorageResponse,
} from '@angular-helpers/storage/worker';
import { SECURE_STORAGE_PASSPHRASE, STORAGE_WORKER_FACTORY } from './storage.tokens';
import { cloneStorageValue } from './clone-storage-value';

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
  private readonly changeCallbacks = new Map<string, Set<(value: any) => void>>();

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
        this.notifyChangeListeners(key, payload);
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
    'validator' | 'mergeDefaults' | 'prefix' | 'removeOnNull' | 'ttl' | 'version' | 'migrate'
  > & {
    serializer?: string;
  } {
    if (!options) {
      return {};
    }
    const {
      validator: _validator,
      mergeDefaults: _mergeDefaults,
      prefix: _prefix,
      removeOnNull: _removeOnNull,
      ttl: _ttl,
      version: _version,
      migrate: _migrate,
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

  read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined> {
    this.ensureWorker();
    const useToon = options?.serializer === 'toon';
    const passphrase =
      options?.passphrase ?? (options?.encrypt ? this.secretPassphrase : undefined);
    return this.postRequest<T | undefined>('read', key, undefined, {
      ...this.sanitizeWorkerOptions(options),
      useToon,
      ...(passphrase !== undefined ? { passphrase } : {}),
    });
  }

  write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void> {
    this.ensureWorker();
    const useToon = options?.serializer === 'toon';
    const passphrase =
      options?.passphrase ?? (options?.encrypt ? this.secretPassphrase : undefined);
    return this.postRequest<void>('write', key, data, {
      ...this.sanitizeWorkerOptions(options),
      useToon,
      ...(passphrase !== undefined ? { passphrase } : {}),
    }).then(() => {
      this.notifyChangeListeners(key, data);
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
      this.notifyChangeListeners(key, undefined);
    });
  }

  private notifyChangeListeners(key: string, payload: unknown): void {
    const callbacks = this.changeCallbacks.get(key);
    if (!callbacks || callbacks.size === 0) {
      return;
    }

    for (const cb of Array.from(callbacks)) {
      if (callbacks.has(cb)) {
        try {
          cb(cloneStorageValue(payload));
        } catch {
          // Ignore listener errors so remaining subscribers still receive updates
        }
      }
    }
  }

  onChange<T>(
    key: string,
    callback: (value: T | undefined) => void,
    _options?: StorageSignalOptions,
  ): () => void {
    if (!this.changeCallbacks.has(key)) {
      this.changeCallbacks.set(key, new Set());
    }
    this.changeCallbacks.get(key)!.add(callback);
    return () => {
      const set = this.changeCallbacks.get(key);
      if (set) {
        set.delete(callback);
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
        const transferables = detectTransferables(payload);
        this.worker!.postMessage({ type, requestId, key, payload, options }, transferables);
      } catch (err) {
        clearTimeout(timer);
        this.pendingRequests.delete(requestId);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }
}
