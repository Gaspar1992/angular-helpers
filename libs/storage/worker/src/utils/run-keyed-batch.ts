/**
 * Internal helper shared across `@angular-helpers/storage` entry points that
 * runs async tasks concurrently across distinct keys while preserving strict
 * sequential execution order for items sharing the same key.
 *
 * @internal
 */
export async function ɵrunKeyedBatch<Item>(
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
