/**
 * Runs an async worker across a batch of items concurrently for distinct keys,
 * while strictly serializing items that share the same key in their original batch order.
 */
export async function runKeyedBatch<T>(
  items: readonly T[],
  getKey: (item: T) => string,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) {
    return;
  }

  const grouped = new Map<string, T[]>();
  for (const item of items) {
    const key = getKey(item);
    let bucket = grouped.get(key);
    if (!bucket) {
      bucket = [];
      grouped.set(key, bucket);
    }
    bucket.push(item);
  }

  await Promise.all(
    Array.from(grouped.values(), async (bucket) => {
      for (const item of bucket) {
        await worker(item);
      }
    }),
  );
}
