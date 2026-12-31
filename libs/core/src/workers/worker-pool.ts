/* eslint-disable no-restricted-imports */
import { DestroyRef, inject } from '@angular/core';
import { detectTransferables, generateId } from '@angular-helpers/core/utils';
import { injectPlatform } from '../utils/platform';

export function injectWorkerPool(
  workerUrl: URL | string,
  options?: Omit<WorkerPoolOptions, 'workerFactory'> & {
    fallbackWorkerCode?: string;
  },
): WorkerPool {
  const { isBrowser } = injectPlatform();
  const { fallbackWorkerCode, ...poolOptions } = options ?? {};

  const assertWorkerEnvironmentAndUrl = (): void => {
    if (!isBrowser || typeof Worker === 'undefined') {
      throw new Error('Web Workers are not available in this environment');
    }

    const urlString = workerUrl instanceof URL ? workerUrl.toString() : workerUrl;

    // Reject insecure HTTP URLs (except loopback hosts) to prevent MITM on worker code
    if (urlString.startsWith('http://')) {
      let hostname = '';
      try {
        hostname = new URL(urlString).hostname;
      } catch {
        hostname = '';
      }
      const isLoopback =
        hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
      if (!isLoopback) {
        throw new Error(
          `WorkerPool: worker URL must use HTTPS (received: ${urlString}). ` +
            `Loading workers over HTTP exposes sensitive code to network interception.`,
        );
      }
    }
  };

  const fallbackWorkerFactory =
    poolOptions.fallbackWorkerFactory ??
    (fallbackWorkerCode
      ? () => {
          assertWorkerEnvironmentAndUrl();
          let blobUrl: string | null = null;
          try {
            const blob = new Blob([fallbackWorkerCode], {
              type: 'application/javascript',
            });
            blobUrl = URL.createObjectURL(blob);
            const w = new Worker(blobUrl, { type: 'module' });
            const urlToRevoke = blobUrl;
            queueMicrotask(() => {
              if (typeof URL.revokeObjectURL === 'function') {
                URL.revokeObjectURL(urlToRevoke);
              }
            });
            return w;
          } catch (blobError: unknown) {
            if (blobUrl && typeof URL.revokeObjectURL === 'function') {
              URL.revokeObjectURL(blobUrl);
            }
            const msg = blobError instanceof Error ? blobError.message : String(blobError);
            throw new Error(
              `Failed to create fallback Blob worker (possibly blocked by Content Security Policy). ` +
                `Original error: ${msg}. ` +
                `Configure a custom workerUrl or fallbackExecutor to bypass this policy.`,
            );
          }
        }
      : undefined);

  const pool = new WorkerPool({
    ...poolOptions,
    workerFactory: () => {
      assertWorkerEnvironmentAndUrl();
      return new Worker(workerUrl, { type: 'module' });
    },
    ...(fallbackWorkerFactory ? { fallbackWorkerFactory } : {}),
  });

  try {
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => {
      pool.terminate();
    });
  } catch {
    // Fail silently if not in an injection context (e.g. simple unit testing)
  }

  return pool;
}

export interface WorkerTaskConfig<T> {
  id: string;
  type: string;
  data: unknown;
  timeout?: number;
  transfer?: Transferable[];
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

export interface WorkerPoolOptions {
  /** Function that creates and returns a Web Worker instance */
  workerFactory: () => Worker | Promise<Worker>;
  /** Optional fallback worker factory used if the primary worker fails to load before its first message */
  fallbackWorkerFactory?: () => Worker | Promise<Worker>;
  /** Default timeout in milliseconds for tasks. Default: 5000 */
  defaultTimeout?: number;
  /** Callback when a worker crashes */
  onCrash?: (error: unknown) => void;
  /** Callback for a fallback execution if worker is not available (e.g. SSR) */
  fallbackExecutor?: (type: string, data: unknown) => Promise<unknown>;
  /** Defer worker creation until warmUp() or the first execute() call. Default: false */
  lazy?: boolean;
}

/**
 * A generic reusable Web Worker runner for heavy off-main-thread computations.
 * Handles task queuing, timeouts, worker crashes, and SSR fallbacks.
 */
export class WorkerPool {
  private worker: Worker | null = null;
  private workerPromise: Promise<Worker | null> | null = null;
  private initError: unknown = null;
  private pendingTasks = new Map<string, WorkerTaskConfig<unknown>>();
  private activeTimeoutIds = new Map<string, ReturnType<typeof setTimeout>>();
  private consecutiveCrashes = 0;
  private usingFallbackWorker = false;
  private primaryWorkerReady = false;

  constructor(private options: WorkerPoolOptions) {
    if (!options.lazy) {
      this.initWorker();
    }
  }

  /**
   * Initializes the worker once if it has not been initialized yet.
   * Safe to call multiple times — subsequent calls are no-ops once initialization
   * has started, succeeded, or failed.
   */
  warmUp(): void {
    if (!this.worker && !this.workerPromise && !this.initError && this.consecutiveCrashes < 3) {
      this.initWorker();
    }
  }

  private initWorker(): { worker: Worker | null; workerPromise: Promise<Worker | null> | null } {
    if (typeof Worker === 'undefined') {
      return { worker: null, workerPromise: null };
    }

    const factory = this.usingFallbackWorker
      ? this.options.fallbackWorkerFactory
      : this.options.workerFactory;

    if (!factory) {
      return { worker: null, workerPromise: null };
    }

    try {
      const res = factory();
      if (res instanceof Promise) {
        const capturedPromise = res
          .then((w) => {
            if (this.workerPromise === capturedPromise) {
              this.setupWorker(w);
            } else {
              w.terminate();
            }
            return w;
          })
          .catch((err) => {
            if (this.workerPromise !== capturedPromise) {
              return null;
            }
            if (!this.usingFallbackWorker && this.options.fallbackWorkerFactory) {
              this.usingFallbackWorker = true;
              this.workerPromise = null;
              return this.initWorker().workerPromise;
            }
            this.handleInitError(err);
            return null;
          });
        this.workerPromise = capturedPromise;
        return { worker: null, workerPromise: capturedPromise };
      } else {
        this.setupWorker(res);
        this.workerPromise = Promise.resolve(res);
        return { worker: res, workerPromise: this.workerPromise };
      }
    } catch (err) {
      if (!this.usingFallbackWorker && this.options.fallbackWorkerFactory) {
        this.usingFallbackWorker = true;
        this.workerPromise = null;
        return this.initWorker();
      }
      this.handleInitError(err);
      this.workerPromise = Promise.resolve(null);
      return { worker: null, workerPromise: this.workerPromise };
    }
  }

  private setupWorker(worker: Worker): void {
    this.worker = worker;
    this.worker.onmessage = (event: MessageEvent) => {
      this.consecutiveCrashes = 0; // Reset crash counter on successful message
      if (!this.usingFallbackWorker) {
        this.primaryWorkerReady = true;
      }
      const { id, data, error } = event.data;
      if (id && this.pendingTasks.has(id)) {
        if (error) {
          this.handleTaskError(id, error);
        } else {
          this.handleTaskSuccess(id, data);
        }
      }
    };

    this.worker.onerror = (error: ErrorEvent) => {
      if (
        !this.usingFallbackWorker &&
        !this.primaryWorkerReady &&
        this.options.fallbackWorkerFactory
      ) {
        this.activateFallbackWorker();
        return;
      }
      this.options.onCrash?.(error);
      this.failAllTasks(`Worker crashed: ${error.message || 'Unknown error'}`);
      this.restartWorker();
    };
  }

  private activateFallbackWorker(): void {
    const failedWorker = this.worker;
    this.worker = null;
    this.workerPromise = null;
    this.initError = null;
    this.usingFallbackWorker = true;

    if (failedWorker) {
      failedWorker.onmessage = null;
      failedWorker.onerror = null;
      failedWorker.terminate();
    }

    const tasksToReplay = Array.from(this.pendingTasks.values());
    const { worker: fallbackWorker, workerPromise: fallbackPromise } = this.initWorker();

    if (tasksToReplay.length === 0) {
      return;
    }

    if (fallbackWorker) {
      this.replayTasks(tasksToReplay);
    } else if (fallbackPromise) {
      void fallbackPromise.then((w) => {
        if (w && this.worker === w) {
          this.replayTasks(tasksToReplay);
        }
      });
    }
  }

  private replayTasks(tasks: WorkerTaskConfig<unknown>[]): void {
    for (const task of tasks) {
      if (!this.pendingTasks.has(task.id) || !this.worker) {
        continue;
      }
      this.postTaskToWorker(task);
    }
  }

  private postTaskToWorker(task: WorkerTaskConfig<unknown>): void {
    try {
      // Determine transferable objects to optimize IPC communication (zero-copy transfer)
      const transferList = task.transfer || detectTransferables(task.data);

      this.worker!.postMessage(
        {
          id: task.id,
          type: task.type,
          data: task.data,
        },
        transferList,
      );
    } catch (postError) {
      this.clearTaskTimeout(task.id);
      this.pendingTasks.delete(task.id);
      task.reject(postError);
    }
  }

  private handleInitError(err: unknown): void {
    this.worker = null;
    this.initError = err;
    if (this.pendingTasks.size === 0) {
      return;
    }

    if (this.options.fallbackExecutor) {
      const tasks = Array.from(this.pendingTasks.entries());
      this.pendingTasks.clear();
      for (const [taskId, task] of tasks) {
        this.clearTaskTimeout(taskId);
        Promise.resolve()
          .then(() => this.options.fallbackExecutor!(task.type, task.data))
          .then(task.resolve, task.reject);
      }
      return;
    }

    const error = err instanceof Error ? err : new Error(String(err));
    for (const [taskId, task] of this.pendingTasks.entries()) {
      this.clearTaskTimeout(taskId);
      task.reject(error);
    }
    this.pendingTasks.clear();
  }

  private restartWorker(): void {
    this.terminate();
    if (this.consecutiveCrashes >= 3) {
      // oxlint-disable-next-line no-console
      console.error(
        'WorkerPool: Web Worker crashed repeatedly. Halting restarts to prevent infinite loops.',
      );
      return;
    }
    this.consecutiveCrashes++;
    this.initWorker();
  }

  private handleTaskSuccess(taskId: string, result: unknown): void {
    const task = this.pendingTasks.get(taskId);
    if (task) {
      this.clearTaskTimeout(taskId);
      this.pendingTasks.delete(taskId);
      task.resolve(result);
    }
  }

  private handleTaskError(taskId: string, error: unknown): void {
    const task = this.pendingTasks.get(taskId);
    if (task) {
      this.clearTaskTimeout(taskId);
      this.pendingTasks.delete(taskId);
      task.reject(error);
    }
  }

  private clearTaskTimeout(taskId: string): void {
    const timeoutId = this.activeTimeoutIds.get(taskId);
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
      this.activeTimeoutIds.delete(taskId);
    }
  }

  private failAllTasks(reason: string): void {
    for (const [taskId, task] of this.pendingTasks.entries()) {
      this.clearTaskTimeout(taskId);
      task.reject(new Error(reason));
    }
    this.pendingTasks.clear();
  }

  /**
   * Executes a task in the worker
   */
  async execute<T = unknown>(
    type: string,
    data: unknown,
    timeoutMsOrOptions?: number | { timeoutMs?: number; transfer?: Transferable[] },
  ): Promise<T> {
    if (this.options.lazy) {
      this.warmUp();
    }

    if (this.workerPromise) {
      await this.workerPromise;
    }

    if (!this.worker) {
      // Prefer fallbackExecutor over throwing — allows graceful degradation (e.g. main-thread regex)
      // even when worker initialization failed (CSP block, SSR, network error).
      if (this.options.fallbackExecutor) {
        return this.options.fallbackExecutor(type, data) as Promise<T>;
      }
      if (this.initError) {
        throw this.initError;
      }
      throw new Error('Worker is not available and no fallback executor was provided.');
    }

    const options =
      typeof timeoutMsOrOptions === 'number'
        ? { timeoutMs: timeoutMsOrOptions }
        : timeoutMsOrOptions || {};

    const timeoutMs = options.timeoutMs;
    const explicitTransfer = options.transfer;

    return new Promise<T>((resolve, reject) => {
      const taskId = `${type}_${Date.now()}_${generateId('task')}`;
      const activeTimeout = timeoutMs ?? this.options.defaultTimeout ?? 5000;

      const task: WorkerTaskConfig<unknown> = {
        id: taskId,
        type,
        data,
        timeout: activeTimeout,
        transfer: explicitTransfer,
        resolve: resolve as (value: unknown) => void,
        reject,
      };

      this.pendingTasks.set(taskId, task);

      if (activeTimeout > 0) {
        const timeoutId = setTimeout(() => {
          this.clearTaskTimeout(taskId);
          this.pendingTasks.delete(taskId);

          reject(new Error('Execution timeout'));

          this.restartWorker();
        }, activeTimeout);

        this.activeTimeoutIds.set(taskId, timeoutId);
      }

      this.postTaskToWorker(task);
    });
  }

  /** Terminates all active workers in the pool and rejects any pending tasks. */
  terminate(): void {
    if (this.worker) {
      this.failAllTasks('Worker terminated manually');
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.terminate();
      this.worker = null;
    }
    this.workerPromise = null;
    this.initError = null;
  }
}
