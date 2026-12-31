import type { ServiceDoc } from '../models/doc-meta.model';

/**
 * Preserves the canonical public order of a sharded `ServiceDoc[]` dataset while
 * automatically including any newly added shard entries without requiring edits
 * to the package barrel.
 */
export function orderServiceDocs(
  services: readonly ServiceDoc[],
  canonicalOrder: readonly string[],
): ServiceDoc[] {
  const orderIndex = new Map(canonicalOrder.map((id, index) => [id, index]));
  return [...services].sort((a, b) => {
    const aIdx = orderIndex.get(a.id);
    const bIdx = orderIndex.get(b.id);
    if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
    if (aIdx !== undefined) return -1;
    if (bIdx !== undefined) return 1;
    return 0;
  });
}
