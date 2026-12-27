export interface DocsTocItem {
  readonly id: string;
  readonly label: string;
  readonly level: 2 | 3;
}

/**
 * Generates a deterministic URL-safe slug for documentation headings.
 * Splits camelCase/PascalCase boundaries (e.g. "BatteryInfo" -> "battery-info").
 */
export function slugifyHeading(text: string): string {
  const slug = text
    .trim()
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return slug || 'section';
}

/**
 * Ensures every TOC item has a unique `id` by appending `-2`, `-3`, etc. on collisions.
 */
export function deduplicateTocItems(items: readonly DocsTocItem[]): DocsTocItem[] {
  const counts = new Map<string, number>();

  return items.map((item) => {
    const baseId = item.id || slugifyHeading(item.label);
    const seen = counts.get(baseId) ?? 0;
    counts.set(baseId, seen + 1);
    const id = seen === 0 ? baseId : `${baseId}-${seen + 1}`;
    return { ...item, id };
  });
}
