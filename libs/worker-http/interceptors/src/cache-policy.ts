import type { SerializableRequest, SerializableResponse } from './worker-interceptor.types';

const CREDENTIAL_HEADER_NAMES = ['authorization', 'cookie', 'proxy-authorization'] as const;
const CREDENTIAL_HEADER_SET: ReadonlySet<string> = new Set(CREDENTIAL_HEADER_NAMES);

const textEncoder = new TextEncoder();

export interface CachePolicyConfig {
  /** Allow caching responses for credentialed requests (`Authorization`, `Cookie`, `Proxy-Authorization`, or `withCredentials: true`) and responses marked `Cache-Control: private` (default: `false`). */
  allowAuthenticatedCache?: boolean;
  /** Optional list of request header names to incorporate into the cache key (case-insensitive). */
  varyHeaders?: readonly string[];
}

export interface NormalizedCachePolicy {
  readonly allowAuthenticatedCache: boolean;
  /** Normalized, sorted, deduplicated non-credential header names serialized into the cache key. */
  readonly plaintextVaryHeaders: readonly string[];
  /** All header names covered by the cache key (includes credential headers when `allowAuthenticatedCache` is true). */
  readonly coveredVaryHeaders: ReadonlySet<string>;
}

export type CacheKeyIsolationResult =
  | { readonly sync: true; readonly suffix: string }
  | { readonly sync: false; readonly promise: Promise<string | null> };

/**
 * Normalizes cache policy configuration once at interceptor creation time.
 */
export function normalizeCachePolicy(config?: CachePolicyConfig): NormalizedCachePolicy {
  const allowAuthenticatedCache = config?.allowAuthenticatedCache === true;
  const varySet = new Set<string>();

  if (Array.isArray(config?.varyHeaders)) {
    for (const rawName of config.varyHeaders) {
      if (typeof rawName !== 'string') continue;
      const normalized = rawName.trim().toLowerCase();
      if (normalized.length === 0 || normalized === '*') continue;
      if (!CREDENTIAL_HEADER_SET.has(normalized)) {
        varySet.add(normalized);
      }
    }
  }

  const plaintextVaryHeaders = Array.from(varySet).sort();
  const coveredVaryHeaders = new Set<string>(plaintextVaryHeaders);
  if (allowAuthenticatedCache) {
    for (const credHeader of CREDENTIAL_HEADER_NAMES) {
      coveredVaryHeaders.add(credHeader);
    }
  }

  return {
    allowAuthenticatedCache,
    plaintextVaryHeaders,
    coveredVaryHeaders,
  };
}

function getHeaderValues(
  headers: Record<string, string[]> | undefined | null,
  lowerName: string,
): string[] {
  if (!headers) return [];
  const collected: string[] = [];
  for (const [key, rawValue] of Object.entries(headers)) {
    if (key.toLowerCase() !== lowerName) continue;
    if (Array.isArray(rawValue)) {
      for (const item of rawValue) {
        if (typeof item === 'string') {
          collected.push(item);
        }
      }
    } else if (typeof rawValue === 'string') {
      collected.push(rawValue);
    }
  }
  return collected;
}

function getNormalizedHeaderValuesOrNull(
  headers: Record<string, string[]> | undefined | null,
  lowerName: string,
): string[] | null {
  const values = getHeaderValues(headers, lowerName);
  if (values.length === 0) return null;
  return values.map((value) => value.trim());
}

/**
 * Parses HTTP `Cache-Control` directive names (case-insensitive) per RFC 9111,
 * safely ignoring commas inside quoted-string directive arguments.
 */
function parseCacheControlDirectives(values: readonly string[]): Set<string> {
  const directives = new Set<string>();
  for (const headerValue of values) {
    let i = 0;
    const len = headerValue.length;
    while (i < len) {
      while (
        i < len &&
        (headerValue[i] === ',' || headerValue[i] === ' ' || headerValue[i] === '\t')
      ) {
        i++;
      }
      if (i >= len) break;

      const tokenStart = i;
      while (
        i < len &&
        headerValue[i] !== '=' &&
        headerValue[i] !== ',' &&
        headerValue[i] !== ' ' &&
        headerValue[i] !== '\t'
      ) {
        i++;
      }
      const token = headerValue.slice(tokenStart, i).trim().toLowerCase();
      if (token.length > 0) {
        directives.add(token);
      }

      // Skip optional '=value' including quoted-string values that may contain commas.
      while (i < len && headerValue[i] !== ',') {
        if (headerValue[i] === '"') {
          i++;
          while (i < len && headerValue[i] !== '"') {
            if (headerValue[i] === '\\' && i + 1 < len) {
              i += 2;
            } else {
              i++;
            }
          }
          if (i < len) i++;
        } else {
          i++;
        }
      }
    }
  }
  return directives;
}

function parseVaryHeaders(values: readonly string[]): { wildcard: boolean; headers: string[] } {
  let wildcard = false;
  const seen = new Set<string>();
  for (const headerValue of values) {
    for (const part of headerValue.split(',')) {
      const normalized = part.trim().toLowerCase();
      if (normalized.length === 0) continue;
      if (normalized === '*') {
        wildcard = true;
      } else {
        seen.add(normalized);
      }
    }
  }
  return { wildcard, headers: Array.from(seen) };
}

function hasRequestCredentials(req: SerializableRequest): boolean {
  if (req.withCredentials === true) {
    return true;
  }
  for (const credHeader of CREDENTIAL_HEADER_NAMES) {
    if (getHeaderValues(req.headers, credHeader).length > 0) {
      return true;
    }
  }
  return false;
}

/**
 * Determines whether a request must bypass cache lookup, cache storage, and
 * in-flight deduplication under the active cache policy.
 */
export function shouldBypassRequestCache(
  req: SerializableRequest,
  policy: NormalizedCachePolicy,
): boolean {
  const reqCacheControl = parseCacheControlDirectives(
    getHeaderValues(req.headers, 'cache-control'),
  );
  if (reqCacheControl.has('no-store') || reqCacheControl.has('no-cache')) {
    return true;
  }
  if (!policy.allowAuthenticatedCache && hasRequestCredentials(req)) {
    return true;
  }
  return false;
}

/**
 * Determines whether a response may be stored in cache under RFC 9111 shared-cache
 * defaults and the active cache policy.
 */
export function isResponseCacheable(
  response: SerializableResponse,
  policy: NormalizedCachePolicy,
): boolean {
  const resCacheControl = parseCacheControlDirectives(
    getHeaderValues(response.headers, 'cache-control'),
  );
  if (resCacheControl.has('no-store') || resCacheControl.has('no-cache')) {
    return false;
  }
  if (resCacheControl.has('private') && !policy.allowAuthenticatedCache) {
    return false;
  }

  const vary = parseVaryHeaders(getHeaderValues(response.headers, 'vary'));
  if (vary.wildcard) {
    return false;
  }
  for (const headerName of vary.headers) {
    if (!policy.coveredVaryHeaders.has(headerName)) {
      return false;
    }
  }

  return true;
}

async function sha256Hex(input: string): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== 'function') {
    return null;
  }
  const digest = await subtle.digest('SHA-256', textEncoder.encode(input));
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function combineKeyParts(parts: readonly string[]): string {
  return parts.filter((part) => part.length > 0).join('|');
}

/**
 * Computes the cache-key isolation suffix for `varyHeaders` and (when
 * `allowAuthenticatedCache` is enabled) credential isolation.
 *
 * Returns synchronously whenever no credential headers require SHA-256 hashing so
 * unauthenticated requests preserve synchronous in-flight deduplication timing.
 * When credential headers must be hashed and `crypto.subtle` is unavailable,
 * resolves to `null` so the caller fails closed and bypasses caching.
 */
export function resolveCacheKeyIsolation(
  req: SerializableRequest,
  policy: NormalizedCachePolicy,
): CacheKeyIsolationResult {
  let varyPart = '';
  if (policy.plaintextVaryHeaders.length > 0) {
    const entries = policy.plaintextVaryHeaders.map((name) => [
      name,
      getNormalizedHeaderValuesOrNull(req.headers, name),
    ]);
    varyPart = `vary:${JSON.stringify(entries)}`;
  }

  if (!policy.allowAuthenticatedCache) {
    return { sync: true, suffix: varyPart };
  }

  const credEntries: Array<[string, string[]]> = [];
  for (const credHeader of CREDENTIAL_HEADER_NAMES) {
    const values = getHeaderValues(req.headers, credHeader);
    if (values.length > 0) {
      credEntries.push([credHeader, values]);
    }
  }

  const wcFlag = req.withCredentials === true ? '1' : '0';
  if (credEntries.length === 0) {
    const credPart = req.withCredentials === true ? 'cred:wc=1' : '';
    return { sync: true, suffix: combineKeyParts([credPart, varyPart]) };
  }

  const material = JSON.stringify(credEntries);
  const promise = sha256Hex(material).then((digest) => {
    if (digest === null) {
      return null;
    }
    return combineKeyParts([`cred:wc=${wcFlag}:sha256=${digest}`, varyPart]);
  });

  return { sync: false, promise };
}
