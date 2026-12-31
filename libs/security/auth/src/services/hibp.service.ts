import { Injectable, InjectionToken, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { WebCryptoService } from '@angular-helpers/security/crypto';

export interface HibpConfig {
  /**
   * Base URL for the HIBP Pwned Passwords range API.
   * Default: `https://api.pwnedpasswords.com/range/`.
   * Override when routing through an enterprise proxy or test fixture.
   */
  endpoint?: string;
  /**
   * Maximum number of 5-character SHA-1 prefix responses cached in memory.
   * Evicts the least recently used entry when capacity is reached.
   * Set to `0` to disable caching. Default: `64`.
   */
  cacheMaxEntries?: number;
  /**
   * Time-to-live in milliseconds for cached prefix range responses.
   * Set to `0` to disable caching. Default: `300_000` (5 minutes).
   */
  cacheTtlMs?: number;
}

export interface HibpCheckOptions {
  /** Optional `AbortSignal` to cancel an in-flight HIBP range lookup. */
  signal?: AbortSignal;
}

export const HIBP_CONFIG = new InjectionToken<HibpConfig>('HIBP_CONFIG');

/**
 * Result of a leaked-password lookup.
 *
 * - `leaked: true` — the password hash was found in the HIBP breach corpus
 * - `leaked: false` — password is not known to be leaked (either truly safe, or the lookup failed)
 * - `error: 'network'` — HIBP endpoint unreachable; defaults to `leaked: false` (fail-open)
 * - `error: 'unsupported'` — running outside a secure browser context
 */
export interface HibpResult {
  leaked: boolean;
  count: number;
  error?: 'network' | 'unsupported';
}

const DEFAULT_ENDPOINT = 'https://api.pwnedpasswords.com/range/';
const DEFAULT_CACHE_MAX_ENTRIES = 64;
const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;

interface CachedPrefixEntry {
  body: string;
  expiresAt: number;
}

type FetchPrefixResult = { kind: 'ok'; body: string } | { kind: 'not-found' } | { kind: 'error' };

interface InFlightPrefixEntry {
  promise: Promise<FetchPrefixResult>;
  controller: AbortController | null;
  activeCallers: number;
}

/**
 * Checks whether a password appears in the Have I Been Pwned breach corpus using the
 * k-anonymity API. Only the first 5 hex characters of the SHA-1 hash leave the browser;
 * the full password is never transmitted.
 *
 * The service is fail-open: network errors return `{ leaked: false, error: 'network' }`
 * to avoid blocking form submissions when HIBP is unreachable. Use this signal to
 * *complement* entropy-based checks, never as the sole gate.
 *
 * @example
 * const { leaked, count } = await hibp.isPasswordLeaked(password);
 * if (leaked) alert(`This password has appeared in ${count} breaches`);
 */
@Injectable()
export class HibpService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly webCrypto =
    inject(WebCryptoService, { optional: true }) ?? new WebCryptoService();

  private readonly endpoint: string;
  private readonly cacheMaxEntries: number;
  private readonly cacheTtlMs: number;
  private readonly prefixCache = new Map<string, CachedPrefixEntry>();
  private readonly inFlight = new Map<string, InFlightPrefixEntry>();

  constructor() {
    const config = inject(HIBP_CONFIG, { optional: true }) ?? {};
    this.endpoint = config.endpoint ?? DEFAULT_ENDPOINT;

    const rawMaxEntries = config.cacheMaxEntries ?? DEFAULT_CACHE_MAX_ENTRIES;
    this.cacheMaxEntries =
      Number.isFinite(rawMaxEntries) && rawMaxEntries > 0 ? Math.floor(rawMaxEntries) : 0;

    const rawTtlMs = config.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.cacheTtlMs = Number.isFinite(rawTtlMs) && rawTtlMs > 0 ? rawTtlMs : 0;
  }

  /** Returns true when Fetch and Web Crypto APIs required for k-anonymity password checks are available. */
  isSupported(): boolean {
    return (
      isPlatformBrowser(this.platformId) &&
      typeof fetch === 'function' &&
      this.webCrypto.isSupported()
    );
  }

  /**
   * Returns whether the given password is present in the HIBP breach corpus.
   * Never throws: network failures return `{ leaked: false, error: 'network' }`,
   * unsupported environments return `{ leaked: false, error: 'unsupported' }`.
   */
  async isPasswordLeaked(password: string, options?: HibpCheckOptions): Promise<HibpResult> {
    if (!this.isSupported()) {
      return { leaked: false, count: 0, error: 'unsupported' };
    }

    if (!password) {
      return { leaked: false, count: 0 };
    }

    const callerSignal = options?.signal;
    if (callerSignal?.aborted) {
      return { leaked: false, count: 0, error: 'network' };
    }

    let hashHex: string;
    try {
      hashHex = (await this.webCrypto.hash(password, 'SHA-1')).toUpperCase();
    } catch {
      return { leaked: false, count: 0, error: 'unsupported' };
    }

    if (callerSignal?.aborted) {
      return { leaked: false, count: 0, error: 'network' };
    }

    const prefix = hashHex.slice(0, 5);
    const suffix = hashHex.slice(5);

    const cachedBody = this.getCachedBody(prefix);
    if (cachedBody !== null) {
      const match = findSuffixMatch(cachedBody, suffix);
      return match > 0 ? { leaked: true, count: match } : { leaked: false, count: 0 };
    }

    const fetchResult = await this.getOrFetchPrefix(prefix, callerSignal);
    if (fetchResult.kind === 'not-found') {
      return { leaked: false, count: 0 };
    }
    if (fetchResult.kind === 'error') {
      return { leaked: false, count: 0, error: 'network' };
    }

    const match = findSuffixMatch(fetchResult.body, suffix);
    return match > 0 ? { leaked: true, count: match } : { leaked: false, count: 0 };
  }

  private getCachedBody(prefix: string): string | null {
    if (this.cacheMaxEntries <= 0 || this.cacheTtlMs <= 0) {
      return null;
    }

    const entry = this.prefixCache.get(prefix);
    if (!entry) {
      return null;
    }

    if (Date.now() >= entry.expiresAt) {
      this.prefixCache.delete(prefix);
      return null;
    }

    // Refresh recency for LRU eviction
    this.prefixCache.delete(prefix);
    this.prefixCache.set(prefix, entry);
    return entry.body;
  }

  private setCachedBody(prefix: string, body: string): void {
    if (this.cacheMaxEntries <= 0 || this.cacheTtlMs <= 0) {
      return;
    }

    if (this.prefixCache.has(prefix)) {
      this.prefixCache.delete(prefix);
    } else if (this.prefixCache.size >= this.cacheMaxEntries) {
      const oldestKey = this.prefixCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.prefixCache.delete(oldestKey);
      }
    }

    this.prefixCache.set(prefix, {
      body,
      expiresAt: Date.now() + this.cacheTtlMs,
    });
  }

  private getOrFetchPrefix(prefix: string, callerSignal?: AbortSignal): Promise<FetchPrefixResult> {
    let entry = this.inFlight.get(prefix);
    if (!entry) {
      const controller = callerSignal ? new AbortController() : null;
      const newEntry: InFlightPrefixEntry = {
        promise: Promise.resolve({ kind: 'error' }),
        controller,
        activeCallers: 0,
      };
      newEntry.promise = this.fetchPrefix(prefix, controller).finally(() => {
        if (this.inFlight.get(prefix) === newEntry) {
          this.inFlight.delete(prefix);
        }
      });
      this.inFlight.set(prefix, newEntry);
      entry = newEntry;
    }

    entry.activeCallers++;
    const currentEntry = entry;

    if (!callerSignal) {
      return currentEntry.promise.finally(() => {
        currentEntry.activeCallers = Math.max(0, currentEntry.activeCallers - 1);
      });
    }

    return new Promise<FetchPrefixResult>((resolve) => {
      let settled = false;

      const onAbort = (): void => {
        if (settled) {
          return;
        }
        settled = true;
        currentEntry.activeCallers = Math.max(0, currentEntry.activeCallers - 1);
        if (currentEntry.activeCallers === 0) {
          if (this.inFlight.get(prefix) === currentEntry) {
            this.inFlight.delete(prefix);
          }
          currentEntry.controller?.abort();
        }
        resolve({ kind: 'error' });
      };

      if (callerSignal.aborted) {
        onAbort();
        return;
      }

      callerSignal.addEventListener('abort', onAbort, { once: true });

      void currentEntry.promise.then((result) => {
        callerSignal.removeEventListener('abort', onAbort);
        if (settled) {
          return;
        }
        settled = true;
        currentEntry.activeCallers = Math.max(0, currentEntry.activeCallers - 1);
        resolve(result);
      });
    });
  }

  private async fetchPrefix(
    prefix: string,
    controller: AbortController | null,
  ): Promise<FetchPrefixResult> {
    try {
      const init: RequestInit = controller
        ? {
            method: 'GET',
            headers: { 'Add-Padding': 'true' },
            signal: controller.signal,
          }
        : {
            method: 'GET',
            headers: { 'Add-Padding': 'true' },
          };

      const response = await fetch(`${this.endpoint}${prefix}`, init);

      if (controller?.signal.aborted) {
        return { kind: 'error' };
      }

      if (response.status === 404) {
        return { kind: 'not-found' };
      }

      if (!response.ok) {
        return { kind: 'error' };
      }

      const body = await response.text();
      if (controller?.signal.aborted) {
        return { kind: 'error' };
      }

      if (response.status === 200) {
        this.setCachedBody(prefix, body);
      }

      return { kind: 'ok', body };
    } catch {
      return { kind: 'error' };
    }
  }
}

function isAsciiWhitespace(code: number): boolean {
  return code === 32 || code === 9 || code === 13 || code === 11 || code === 12;
}

function toUpperAscii(code: number): number {
  return code >= 97 && code <= 122 ? code - 32 : code;
}

function findSuffixMatch(body: string, suffix: string): number {
  const len = body.length;
  const suffixLen = suffix.length;
  if (len === 0 || suffixLen === 0) {
    return 0;
  }

  const upperSuffix = suffix.toUpperCase();
  const firstUpper = upperSuffix.charCodeAt(0);
  const firstLower = firstUpper >= 65 && firstUpper <= 90 ? firstUpper + 32 : firstUpper;

  let lineStart = 0;

  while (lineStart < len) {
    let lineEnd = body.indexOf('\n', lineStart);
    if (lineEnd === -1) {
      lineEnd = len;
    }

    const nextLineStart = lineEnd + 1;
    if (lineEnd > lineStart && body.charCodeAt(lineEnd - 1) === 13) {
      lineEnd--;
    }

    let start = lineStart;
    if (start < lineEnd) {
      let firstCode = body.charCodeAt(start);
      if (firstCode <= 32 && isAsciiWhitespace(firstCode)) {
        start++;
        while (start < lineEnd && isAsciiWhitespace(body.charCodeAt(start))) {
          start++;
        }
        firstCode = start < lineEnd ? body.charCodeAt(start) : -1;
      }

      if ((firstCode === firstUpper || firstCode === firstLower) && start + suffixLen < lineEnd) {
        let matched = true;
        for (let i = 1; i < suffixLen; i++) {
          if (toUpperAscii(body.charCodeAt(start + i)) !== upperSuffix.charCodeAt(i)) {
            matched = false;
            break;
          }
        }

        if (matched) {
          let afterSuffix = start + suffixLen;
          while (afterSuffix < lineEnd && isAsciiWhitespace(body.charCodeAt(afterSuffix))) {
            afterSuffix++;
          }
          if (afterSuffix < lineEnd && body.charCodeAt(afterSuffix) === 58) {
            const count = parseInt(body.slice(afterSuffix + 1, lineEnd).trim(), 10);
            // Padding rows (not in breach) have count 0; treat them as no match.
            return Number.isFinite(count) && count > 0 ? count : 0;
          }
        }
      }
    }

    lineStart = nextLineStart;
  }

  return 0;
}
