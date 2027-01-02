const keyQueues = new Map<string, Promise<unknown>>();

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

  const previous = keyQueues.get(lockKey) ?? Promise.resolve();
  const resultPromise = previous.then(() => task());
  const settled = resultPromise.then(
    () => undefined,
    () => undefined,
  );
  keyQueues.set(lockKey, settled);

  return resultPromise.finally(() => {
    if (keyQueues.get(lockKey) === settled) {
      keyQueues.delete(lockKey);
    }
  });
}
