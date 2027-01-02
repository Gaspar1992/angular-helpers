const sharedKeyQueues = new Map<string, Promise<unknown>>();

function enqueueOnMap<T>(
  queues: Map<string, Promise<unknown>>,
  lockKey: string,
  task: () => Promise<T> | T,
): Promise<T> {
  const previous = queues.get(lockKey) ?? Promise.resolve();
  const resultPromise = previous.then(() => task());
  const settled = resultPromise.then(
    () => undefined,
    () => undefined,
  );
  queues.set(lockKey, settled);

  return resultPromise.finally(() => {
    if (queues.get(lockKey) === settled) {
      queues.delete(lockKey);
    }
  });
}

/**
 * Serializes async read-modify-write cycles for a given lock key.
 * Uses the Web Locks API (`navigator.locks`) when available so concurrent tabs
 * and workers coordinate on the same key, falling back to an in-process per-key
 * promise queue otherwise.
 */
export function runWithKeyLock<T>(lockKey: string, task: () => Promise<T> | T): Promise<T> {
  if (typeof navigator !== 'undefined' && typeof navigator.locks?.request === 'function') {
    return navigator.locks.request(lockKey, async () => await task()) as Promise<T>;
  }

  return enqueueOnMap(sharedKeyQueues, lockKey, task);
}

/**
 * Creates an instance-local per-key promise queue for in-memory transports
 * where state is scoped to a single process/instance.
 */
export function createInProcessKeyLock(): <T>(
  lockKey: string,
  task: () => Promise<T> | T,
) => Promise<T> {
  const queues = new Map<string, Promise<unknown>>();
  return <T>(lockKey: string, task: () => Promise<T> | T): Promise<T> =>
    enqueueOnMap(queues, lockKey, task);
}
