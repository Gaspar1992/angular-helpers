/**
 * Builds a deterministic canonical URL string from `req.url` and `req.params`.
 *
 * - Merges any inline query parameters present in `url` with `params`.
 * - Preserves hash fragments (`#...`) without polluting query parameter values.
 * - Sorts query parameter entries deterministically by key, then by value.
 * - Never mutates the input `url` or `params`.
 */
export function buildCanonicalRequestUrl(
  url: string,
  params?: Readonly<Record<string, readonly string[]>>,
): string {
  const hashIndex = url.indexOf('#');
  const withoutHash = hashIndex === -1 ? url : url.slice(0, hashIndex);
  const hash = hashIndex === -1 ? '' : url.slice(hashIndex);

  const queryIndex = withoutHash.indexOf('?');
  const baseUrl = queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex);
  const existingQuery = queryIndex === -1 ? '' : withoutHash.slice(queryIndex + 1);

  const entries: Array<[string, string]> = [];

  if (existingQuery.length > 0) {
    const existingParams = new URLSearchParams(existingQuery);
    existingParams.forEach((value, key) => {
      entries.push([key, value]);
    });
  }

  if (params) {
    for (const [key, values] of Object.entries(params)) {
      for (const value of values) {
        entries.push([key, value]);
      }
    }
  }

  if (entries.length === 0) {
    return `${baseUrl}${hash}`;
  }

  entries.sort((a, b) => {
    if (a[0] < b[0]) return -1;
    if (a[0] > b[0]) return 1;
    if (a[1] < b[1]) return -1;
    if (a[1] > b[1]) return 1;
    return 0;
  });

  const normalizedParams = new URLSearchParams();
  for (const [key, value] of entries) {
    normalizedParams.append(key, value);
  }

  return `${baseUrl}?${normalizedParams.toString()}${hash}`;
}
