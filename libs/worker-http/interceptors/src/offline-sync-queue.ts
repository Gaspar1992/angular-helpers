import type { WorkerInterceptorFn } from './worker-interceptor.types';
import { IndexedDBQueueStore } from './offline-queue-store';
import { OFFLINE_SYNC_DEFAULTS } from './offline-sync-queue.constants';
import type { OfflineSyncConfig } from './offline-sync-queue.types';
import { NOOP_WORKER_HTTP_LOGGER } from './worker-http-logger';

type WorkerNextFn = Parameters<WorkerInterceptorFn>[1];

/**
 * Creates an offline synchronization queue interceptor that persists mutating requests
 * (POST, PUT, PATCH, DELETE) to IndexedDB while offline, and replays them in FIFO order
 * when online.
 *
 * @param config Optional configuration for the offline sync queue.
 */
export function offlineSyncQueueInterceptor(config?: OfflineSyncConfig): WorkerInterceptorFn {
  const dbName = config?.dbName ?? OFFLINE_SYNC_DEFAULTS.DB_NAME;
  const bypassHeader = (config?.bypassHeader ?? OFFLINE_SYNC_DEFAULTS.BYPASS_HEADER).toLowerCase();
  const storeName = OFFLINE_SYNC_DEFAULTS.STORE_NAME;
  const store = config?.store ?? new IndexedDBQueueStore(dbName, storeName);
  const logger = config?.logger ?? NOOP_WORKER_HTTP_LOGGER;

  // Check if we are online. Web Workers support self.navigator.onLine
  const isOnline = (): boolean => {
    if (typeof navigator !== 'undefined') {
      return navigator.onLine;
    }
    return true; // Fallback
  };

  let drainInFlight: Promise<void> | null = null;

  const drainQueueInternal = async (next: WorkerNextFn, throwOnError = false): Promise<void> => {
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
    } catch (err: unknown) {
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

  return async (req, next) => {
    const isMutation = OFFLINE_SYNC_DEFAULTS.MUTATION_METHODS.includes(req.method.toUpperCase());
    const bypass = Object.keys(req.headers).some((h) => h.toLowerCase() === bypassHeader);

    if (bypass) {
      return next(req);
    }

    // Handle the synthetic status request
    if (req.url === OFFLINE_SYNC_DEFAULTS.URL_STATUS) {
      const remaining = await store.getAll();
      return {
        status: OFFLINE_SYNC_DEFAULTS.STATUS_OK,
        statusText: 'OK',
        headers: {
          [OFFLINE_SYNC_DEFAULTS.HEADER_CONTENT_TYPE]: [OFFLINE_SYNC_DEFAULTS.CONTENT_TYPE_JSON],
        },
        body: {
          online: isOnline(),
          pendingCount: remaining.length,
        },
        url: req.url,
      };
    }

    // Handle the synthetic drain request
    if (req.url === OFFLINE_SYNC_DEFAULTS.URL_DRAIN) {
      if (isOnline()) {
        try {
          await drainQueue(next, true);
          const remaining = await store.getAll();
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
              pendingCount: remaining.length,
            },
            url: req.url,
          };
        } catch (err: unknown) {
          const remaining = await store.getAll();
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
              pendingCount: remaining.length,
            },
            url: req.url,
          };
        }
      } else {
        const remaining = await store.getAll();
        return {
          status: OFFLINE_SYNC_DEFAULTS.STATUS_UNAVAILABLE,
          statusText: 'Service Unavailable',
          headers: {
            [OFFLINE_SYNC_DEFAULTS.HEADER_CONTENT_TYPE]: [OFFLINE_SYNC_DEFAULTS.CONTENT_TYPE_JSON],
          },
          body: {
            success: false,
            message: 'Cannot drain queue while offline',
            pendingCount: remaining.length,
          },
          url: req.url,
        };
      }
    }

    // 1. If we are online, drain any pending queued requests first (FIFO)
    if (isOnline()) {
      await drainQueue(next, false);
    }

    // 2. If we are offline and this is a mutation, enqueue it
    if (!isOnline() && isMutation) {
      try {
        const queueId = await store.enqueue(req);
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
            message:
              'La solicitud se ha encolado localmente y se procesará cuando vuelva la conexión.',
          },
          url: req.url,
        };
      } catch (err: unknown) {
        logger.error?.('[offlineSyncQueueInterceptor] Failed to queue request:', err);
        throw new Error('No hay conexión a internet y no se pudo encolar la solicitud.');
      }
    }

    return next(req);
  };
}
