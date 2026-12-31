import type { WorkerInterceptorFn } from './worker-interceptor.types';
import { IndexedDBQueueStore } from './offline-queue-store';
import { OFFLINE_SYNC_DEFAULTS } from './offline-sync-queue.constants';
import type { OfflineSyncConfig } from './offline-sync-queue.types';
import { NOOP_WORKER_HTTP_LOGGER } from './worker-http-logger';

type WorkerNextFn = Parameters<WorkerInterceptorFn>[1];
type QueueState = 'unknown' | 'dirty' | 'empty';

let onlineEpoch = 0;
const registeredOnlineTargets = new WeakSet<EventTarget>();

const handleOnlineEvent = (): void => {
  onlineEpoch++;
};

function ensureOnlineEventListener(): void {
  if (typeof self === 'undefined' || typeof self.addEventListener !== 'function') {
    return;
  }

  if (!registeredOnlineTargets.has(self)) {
    registeredOnlineTargets.add(self);
    self.addEventListener('online', handleOnlineEvent);
  }
}

/**
 * Creates an offline synchronization queue interceptor that persists mutating requests
 * (POST, PUT, PATCH, DELETE) to IndexedDB while offline, and replays them in FIFO order
 * when online.
 *
 * Tracks an in-memory tri-state (`'unknown' | 'dirty' | 'empty'`) so steady-state online
 * requests bypass queue reads once the store is confirmed empty.
 *
 * Scope boundary: if another browser tab writes directly to the same IndexedDB database
 * while this worker remains continuously online, those externally added records are
 * reconciled on `OFFLINE_SYNC_DEFAULTS.URL_STATUS`, `OFFLINE_SYNC_DEFAULTS.URL_DRAIN`,
 * network reconnection, or worker restart.
 *
 * @param config Optional configuration for the offline sync queue.
 */
export function offlineSyncQueueInterceptor(config?: OfflineSyncConfig): WorkerInterceptorFn {
  const dbName = config?.dbName ?? OFFLINE_SYNC_DEFAULTS.DB_NAME;
  const bypassHeader = (config?.bypassHeader ?? OFFLINE_SYNC_DEFAULTS.BYPASS_HEADER).toLowerCase();
  const storeName = OFFLINE_SYNC_DEFAULTS.STORE_NAME;
  const store = config?.store ?? new IndexedDBQueueStore(dbName, storeName);
  const logger = config?.logger ?? NOOP_WORKER_HTTP_LOGGER;
  const queuedMessage = config?.messages?.queued ?? OFFLINE_SYNC_DEFAULTS.MESSAGE_QUEUED;
  const enqueueFailedMessage =
    config?.messages?.enqueueFailed ?? OFFLINE_SYNC_DEFAULTS.MESSAGE_ENQUEUE_FAILED;

  ensureOnlineEventListener();

  // Check if we are online. Web Workers support self.navigator.onLine
  const isOnline = (): boolean => {
    if (typeof navigator !== 'undefined') {
      return navigator.onLine;
    }
    return true; // Fallback
  };

  let queueState: QueueState = 'unknown';
  let enqueueGeneration = 0;
  let lastOnline = isOnline();
  let lastOnlineEpoch = onlineEpoch;

  const checkOnline = (): boolean => {
    const online = isOnline();
    if (lastOnlineEpoch !== onlineEpoch) {
      lastOnlineEpoch = onlineEpoch;
      if (queueState === 'empty') {
        queueState = 'unknown';
      }
    }
    if (online && !lastOnline && queueState === 'empty') {
      queueState = 'unknown';
    }
    lastOnline = online;
    return online;
  };

  const reconcileQueueState = (remainingLength: number, readGeneration: number): void => {
    lastOnlineEpoch = onlineEpoch;
    queueState = remainingLength === 0 && enqueueGeneration === readGeneration ? 'empty' : 'dirty';
  };

  const getPendingCount = async (): Promise<number> => {
    if (typeof store.count === 'function') {
      return store.count();
    }
    return (await store.getAll()).length;
  };

  const hasBypassHeader = (headers: Record<string, string[]>): boolean => {
    for (const header in headers) {
      if (Object.hasOwn(headers, header) && header.toLowerCase() === bypassHeader) {
        return true;
      }
    }
    return false;
  };

  let drainInFlight: Promise<void> | null = null;

  const drainQueueInternal = async (next: WorkerNextFn, throwOnError = false): Promise<void> => {
    const startGeneration = enqueueGeneration;
    let hadError = false;
    try {
      const pending = await store.getAll();
      if (pending.length > 0) {
        logger.log?.(
          `[offlineSyncQueueInterceptor] Online. Draining ${pending.length} queued requests...`,
        );
        for (const queued of pending) {
          try {
            // Add bypass header to prevent infinite recursion
            const requestToRetry = {
              ...queued.request,
              headers: {
                ...queued.request.headers,
                [bypassHeader]: ['true'],
              },
            };
            await next(requestToRetry);
            await store.dequeue(queued.id);
          } catch (err: unknown) {
            hadError = true;
            queueState = 'dirty';
            logger.error?.(
              `[offlineSyncQueueInterceptor] Sync failed for queued request ${queued.id}:`,
              err,
            );
            // Stop draining on failure to maintain FIFO ordering
            if (throwOnError) {
              throw err;
            }
            break;
          }
        }
      }
      if (!hadError) {
        lastOnlineEpoch = onlineEpoch;
        queueState = enqueueGeneration === startGeneration ? 'empty' : 'dirty';
      }
    } catch (err: unknown) {
      queueState = 'dirty';
      logger.error?.('[offlineSyncQueueInterceptor] Error draining queue:', err);
      if (throwOnError) {
        throw err;
      }
    }
  };

  const drainQueue = (next: WorkerNextFn, throwOnError = false): Promise<void> => {
    if (drainInFlight) {
      return drainInFlight;
    }
    drainInFlight = drainQueueInternal(next, throwOnError).finally(() => {
      drainInFlight = null;
    });
    return drainInFlight;
  };

  const handleRequest: WorkerInterceptorFn = async (req, next) => {
    // Handle the synthetic status request
    if (req.url === OFFLINE_SYNC_DEFAULTS.URL_STATUS) {
      const readGeneration = enqueueGeneration;
      const pendingCount = await getPendingCount();
      reconcileQueueState(pendingCount, readGeneration);
      return {
        status: OFFLINE_SYNC_DEFAULTS.STATUS_OK,
        statusText: 'OK',
        headers: {
          [OFFLINE_SYNC_DEFAULTS.HEADER_CONTENT_TYPE]: [OFFLINE_SYNC_DEFAULTS.CONTENT_TYPE_JSON],
        },
        body: {
          online: checkOnline(),
          pendingCount,
        },
        url: req.url,
      };
    }

    // Handle the synthetic drain request
    if (req.url === OFFLINE_SYNC_DEFAULTS.URL_DRAIN) {
      if (checkOnline()) {
        try {
          await drainQueue(next, true);
          const readGeneration = enqueueGeneration;
          const pendingCount = await getPendingCount();
          reconcileQueueState(pendingCount, readGeneration);
          return {
            status: OFFLINE_SYNC_DEFAULTS.STATUS_OK,
            statusText: 'OK',
            headers: {
              [OFFLINE_SYNC_DEFAULTS.HEADER_CONTENT_TYPE]: [
                OFFLINE_SYNC_DEFAULTS.CONTENT_TYPE_JSON,
              ],
            },
            body: {
              success: true,
              message: 'Queue drained successfully',
              pendingCount,
            },
            url: req.url,
          };
        } catch (err: unknown) {
          const readGeneration = enqueueGeneration;
          const pendingCount = await getPendingCount();
          reconcileQueueState(pendingCount, readGeneration);
          return {
            status: OFFLINE_SYNC_DEFAULTS.STATUS_ERROR,
            statusText: 'Sync Error',
            headers: {
              [OFFLINE_SYNC_DEFAULTS.HEADER_CONTENT_TYPE]: [
                OFFLINE_SYNC_DEFAULTS.CONTENT_TYPE_JSON,
              ],
            },
            body: {
              success: false,
              message: err instanceof Error ? err.message : String(err),
              pendingCount,
            },
            url: req.url,
          };
        }
      } else {
        const readGeneration = enqueueGeneration;
        const pendingCount = await getPendingCount();
        reconcileQueueState(pendingCount, readGeneration);
        return {
          status: OFFLINE_SYNC_DEFAULTS.STATUS_UNAVAILABLE,
          statusText: 'Service Unavailable',
          headers: {
            [OFFLINE_SYNC_DEFAULTS.HEADER_CONTENT_TYPE]: [OFFLINE_SYNC_DEFAULTS.CONTENT_TYPE_JSON],
          },
          body: {
            success: false,
            message: 'Cannot drain queue while offline',
            pendingCount,
          },
          url: req.url,
        };
      }
    }

    // 1. If we are online, drain any pending queued requests first (FIFO)
    if (checkOnline()) {
      if (queueState !== 'empty' || drainInFlight !== null) {
        await drainQueue(next, false);
      }
    }

    // 2. If we are offline and this is a mutation, enqueue it
    if (
      !checkOnline() &&
      OFFLINE_SYNC_DEFAULTS.MUTATION_METHODS.includes(req.method.toUpperCase())
    ) {
      try {
        const queueId = await store.enqueue(req);
        enqueueGeneration++;
        queueState = 'dirty';
        logger.warn?.(`[offlineSyncQueueInterceptor] Offline. Mutation queued with ID: ${queueId}`);

        return {
          status: OFFLINE_SYNC_DEFAULTS.STATUS_ACCEPTED,
          statusText: 'Accepted (Enqueued Offline)',
          headers: {
            [OFFLINE_SYNC_DEFAULTS.HEADER_QUEUED_ID]: [queueId],
            [OFFLINE_SYNC_DEFAULTS.HEADER_CONTENT_TYPE]: [OFFLINE_SYNC_DEFAULTS.CONTENT_TYPE_JSON],
          },
          body: {
            queued: true,
            queueId,
            message: queuedMessage,
          },
          url: req.url,
        };
      } catch (err: unknown) {
        logger.error?.('[offlineSyncQueueInterceptor] Failed to queue request:', err);
        throw new Error(enqueueFailedMessage);
      }
    }

    return next(req);
  };

  return (req, next) => {
    if (hasBypassHeader(req.headers)) {
      return next(req);
    }

    if (
      req.url !== OFFLINE_SYNC_DEFAULTS.URL_STATUS &&
      req.url !== OFFLINE_SYNC_DEFAULTS.URL_DRAIN &&
      checkOnline() &&
      queueState === 'empty' &&
      drainInFlight === null
    ) {
      return next(req);
    }

    return handleRequest(req, next);
  };
}
