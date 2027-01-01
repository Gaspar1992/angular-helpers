/**
 * Runs async tasks concurrently across distinct keys while preserving strict
 * sequential execution order for items sharing the same key.
 */
export async function runKeyedBatch<Item>(
  items: readonly Item[],
  getKey: (item: Item) => string,
  task: (item: Item) => Promise<void>,
): Promise<void> {
  if (items.length === 0) {
    return;
  }

  const grouped = new Map<string, Item[]>();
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
        await task(item);
      }
    }),
  );
}
