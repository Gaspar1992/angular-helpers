import { Injectable, InjectionToken, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { bytesToBase64Url, hexToBytes } from '@angular-helpers/core/utils';
import { WebCryptoService } from '@angular-helpers/security/crypto';
import { isHttpProtocol } from './origin-match.internal';

export interface OAuthPkceConfig {
  /**
   * Key prefix used in `sessionStorage` for ephemeral PKCE verifier/state records.
   * Default: `'__oauth_pkce__:'`.
   */
  storageKeyPrefix?: string;
  /**
   * Time-to-live in milliseconds for stored PKCE state entries.
   * Set to `0` to disable expiration checks. Default: `600_000` (10 minutes).
   */
  stateTtlMs?: number;
  /**
   * Default random byte length for `code_verifier` (32..96 bytes, yielding 43..128 base64url chars
   * per RFC 7636 §4.1). Default: `32`.
   */
  verifierByteLength?: number;
  /**
   * Default random byte length for the `state` parameter (>= 16 bytes). Default: `32`.
   */
  stateByteLength?: number;
}

export const OAUTH_PKCE_CONFIG = new InjectionToken<OAuthPkceConfig>('OAUTH_PKCE_CONFIG');

export interface OAuthPkceAuthorizationParams {
  /** OAuth 2.0 authorization endpoint URL (must use `http:` or `https:`). */
  authorizationEndpoint: string;
  /** OAuth 2.0 client identifier. */
  clientId: string;
  /** Registered callback URI to receive the authorization code. */
  redirectUri: string;
  /** Optional OAuth scopes as a space-delimited string or list of scope names. */
  scope?: string | readonly string[];
  /** Optional pre-generated `state` parameter; generated automatically when omitted. */
  state?: string;
  /** Optional pre-generated RFC 7636 `code_verifier`; generated automatically when omitted. */
  codeVerifier?: string;
  /** Optional extra query parameters (e.g. `audience`, `prompt`, `login_hint`, `nonce`). */
  extraParams?: Readonly<Record<string, string>>;
}

export interface OAuthPkceAuthorizationResult {
  /** Full authorization URL to redirect the browser to. */
  readonly url: string;
  /** Ephemeral `state` token stored in `sessionStorage`. */
  readonly state: string;
  /** Generated RFC 7636 `code_verifier` stored in `sessionStorage`. */
  readonly codeVerifier: string;
  /** Derived `S256` `code_challenge` included in the authorization URL. */
  readonly codeChallenge: string;
  /** PKCE challenge method (always `'S256'`). */
  readonly codeChallengeMethod: 'S256';
}

export interface OAuthPkceCallbackParams {
  code?: string | null;
  state?: string | null;
  error?: string | null;
  errorDescription?: string | null;
  error_description?: string | null;
}

export type OAuthPkceCallbackInput = string | URLSearchParams | OAuthPkceCallbackParams;

export type OAuthPkceCallbackErrorCode =
  | 'unsupported'
  | 'oauth_error'
  | 'missing_state'
  | 'missing_code'
  | 'invalid_state'
  | 'expired_state';

export interface OAuthPkceCallbackSuccess {
  readonly ok: true;
  readonly code: string;
  readonly state: string;
  readonly codeVerifier: string;
  readonly redirectUri: string;
}

export interface OAuthPkceCallbackFailure {
  readonly ok: false;
  readonly error: OAuthPkceCallbackErrorCode;
  readonly oauthError?: string;
  readonly errorDescription?: string;
  readonly state?: string;
}

export type OAuthPkceCallbackResult = OAuthPkceCallbackSuccess | OAuthPkceCallbackFailure;

interface StoredPkceRecord {
  codeVerifier: string;
  state: string;
  redirectUri: string;
  createdAt: number;
}

const DEFAULT_STORAGE_KEY_PREFIX = '__oauth_pkce__:';
const DEFAULT_STATE_TTL_MS = 10 * 60 * 1000;
const DEFAULT_VERIFIER_BYTES = 32;
const DEFAULT_STATE_BYTES = 32;
const MIN_VERIFIER_BYTES = 32;
const MAX_VERIFIER_BYTES = 96;
const MIN_STATE_BYTES = 16;

const RFC7636_VERIFIER_REGEX = /^[A-Za-z0-9._~-]{43,128}$/;

const RESERVED_AUTH_PARAMS = new Set([
  'response_type',
  'client_id',
  'redirect_uri',
  'code_challenge',
  'code_challenge_method',
  'state',
  'scope',
]);

/**
 * Modular RFC 7636 OAuth 2.0 PKCE helper for browser SPAs.
 *
 * Generates high-entropy `code_verifier` and `state` values using {@link WebCryptoService},
 * derives `S256` `code_challenge` digests via Web Crypto SHA-256, persists ephemeral flow records
 * in `sessionStorage`, and validates single-use callbacks.
 *
 * All browser APIs (`window`, `sessionStorage`, `crypto.subtle`) are guarded for SSR safety.
 */
@Injectable()
export class OAuthPkceService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly webCrypto =
    inject(WebCryptoService, { optional: true }) ?? new WebCryptoService();

  private readonly storageKeyPrefix: string;
  private readonly stateTtlMs: number;
  private readonly verifierByteLength: number;
  private readonly stateByteLength: number;

  constructor() {
    const config = inject(OAUTH_PKCE_CONFIG, { optional: true }) ?? {};
    this.storageKeyPrefix = config.storageKeyPrefix ?? DEFAULT_STORAGE_KEY_PREFIX;
    this.stateTtlMs = config.stateTtlMs ?? DEFAULT_STATE_TTL_MS;
    this.verifierByteLength = config.verifierByteLength ?? DEFAULT_VERIFIER_BYTES;
    this.stateByteLength = config.stateByteLength ?? DEFAULT_STATE_BYTES;
  }

  /**
   * Returns `true` when running in a browser environment with `sessionStorage` and Web Crypto support.
   */
  isSupported(): boolean {
    return (
      isPlatformBrowser(this.platformId) &&
      typeof window !== 'undefined' &&
      this.webCrypto.isSupported() &&
      this.getSessionStorage() !== null
    );
  }

  /**
   * Generates an RFC 7636 compliant `code_verifier` using `byteLength` random bytes
   * encoded as unpadded base64url (default 32 bytes -> 43 characters).
   *
   * Returns `''` in SSR / unsupported environments without throwing.
   */
  generateCodeVerifier(byteLength: number = this.verifierByteLength): string {
    if (!this.isSupported()) {
      return '';
    }
    if (
      !Number.isInteger(byteLength) ||
      byteLength < MIN_VERIFIER_BYTES ||
      byteLength > MAX_VERIFIER_BYTES
    ) {
      throw new RangeError(
        `PKCE code_verifier byteLength must be an integer between ${MIN_VERIFIER_BYTES} and ${MAX_VERIFIER_BYTES}`,
      );
    }
    return bytesToBase64Url(this.webCrypto.generateRandomBytes(byteLength));
  }

  /**
   * Derives an RFC 7636 `S256` `code_challenge` from `codeVerifier` using Web Crypto SHA-256.
   *
   * Returns `''` in SSR / unsupported environments without throwing.
   */
  async generateCodeChallenge(codeVerifier: string): Promise<string> {
    if (!this.isSupported()) {
      return '';
    }
    if (!RFC7636_VERIFIER_REGEX.test(codeVerifier)) {
      throw new Error('Invalid PKCE code_verifier: must be 43-128 RFC 7636 unreserved characters');
    }
    const digestHex = await this.webCrypto.hash(codeVerifier, 'SHA-256');
    return bytesToBase64Url(hexToBytes(digestHex));
  }

  /**
   * Generates a high-entropy base64url-encoded OAuth `state` parameter (default 32 bytes).
   *
   * Returns `''` in SSR / unsupported environments without throwing.
   */
  generateState(byteLength: number = this.stateByteLength): string {
    if (!this.isSupported()) {
      return '';
    }
    if (!Number.isInteger(byteLength) || byteLength < MIN_STATE_BYTES) {
      throw new RangeError(`OAuth state byteLength must be an integer >= ${MIN_STATE_BYTES}`);
    }
    return bytesToBase64Url(this.webCrypto.generateRandomBytes(byteLength));
  }

  /**
   * Creates an OAuth 2.0 PKCE (`S256`) authorization URL and stores the ephemeral verifier and
   * state record in `sessionStorage` for single-use validation in {@link consumeCallback}.
   *
   * Returns `null` in SSR / unsupported environments without throwing.
   */
  async createAuthorizationUrl(
    params: OAuthPkceAuthorizationParams,
  ): Promise<OAuthPkceAuthorizationResult | null> {
    if (!this.isSupported()) {
      return null;
    }

    const storage = this.getSessionStorage();
    if (!storage) {
      return null;
    }

    const url = this.parseAuthorizationEndpoint(params.authorizationEndpoint);
    const codeVerifier = params.codeVerifier ?? this.generateCodeVerifier();
    const codeChallenge = await this.generateCodeChallenge(codeVerifier);
    const state = params.state ?? this.generateState();

    if (!state) {
      throw new Error('OAuth state must be a non-empty string');
    }

    if (params.extraParams) {
      for (const [key, value] of Object.entries(params.extraParams)) {
        if (!RESERVED_AUTH_PARAMS.has(key)) {
          url.searchParams.set(key, value);
        }
      }
    }

    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', params.clientId);
    url.searchParams.set('redirect_uri', params.redirectUri);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('state', state);

    const normalizedScope = this.normalizeScope(params.scope);
    if (normalizedScope) {
      url.searchParams.set('scope', normalizedScope);
    }

    const record: StoredPkceRecord = {
      codeVerifier,
      state,
      redirectUri: params.redirectUri,
      createdAt: Date.now(),
    };
    storage.setItem(this.buildStorageKey(state), JSON.stringify(record));

    return {
      url: url.toString(),
      state,
      codeVerifier,
      codeChallenge,
      codeChallengeMethod: 'S256',
    };
  }

  /**
   * Validates an OAuth 2.0 callback against the stored `sessionStorage` entry, consumes (deletes)
   * the stored entry to prevent replay, and returns the matching `code` and `codeVerifier`.
   *
   * Returns `{ ok: false, error: 'unsupported' }` in SSR / unsupported environments.
   */
  consumeCallback(input: OAuthPkceCallbackInput): OAuthPkceCallbackResult {
    if (!this.isSupported()) {
      return { ok: false, error: 'unsupported' };
    }

    const storage = this.getSessionStorage();
    if (!storage) {
      return { ok: false, error: 'unsupported' };
    }

    const parsed = this.parseCallbackInput(input);
    const state = parsed.state?.trim() ?? '';
    if (!state) {
      return { ok: false, error: 'missing_state' };
    }

    const storageKey = this.buildStorageKey(state);
    const rawRecord = storage.getItem(storageKey);
    storage.removeItem(storageKey);

    const record = this.parseStoredRecord(rawRecord);
    if (!record || record.state !== state) {
      return { ok: false, error: 'invalid_state', state };
    }

    if (this.stateTtlMs > 0 && Date.now() - record.createdAt > this.stateTtlMs) {
      return { ok: false, error: 'expired_state', state };
    }

    const oauthError = parsed.error?.trim() ?? '';
    if (oauthError) {
      const errorDescription = parsed.errorDescription?.trim() || undefined;
      return {
        ok: false,
        error: 'oauth_error',
        oauthError,
        ...(errorDescription ? { errorDescription } : {}),
        state,
      };
    }

    const code = parsed.code?.trim() ?? '';
    if (!code) {
      return { ok: false, error: 'missing_code', state };
    }

    return {
      ok: true,
      code,
      state,
      codeVerifier: record.codeVerifier,
      redirectUri: record.redirectUri,
    };
  }

  /**
   * Removes a pending PKCE state entry from `sessionStorage` without consuming a callback.
   * No-op in SSR / unsupported environments.
   */
  clearPendingState(state: string): void {
    if (!this.isSupported() || !state) {
      return;
    }
    this.getSessionStorage()?.removeItem(this.buildStorageKey(state));
  }

  private buildStorageKey(state: string): string {
    return `${this.storageKeyPrefix}${state}`;
  }

  private getSessionStorage(): Storage | null {
    if (!isPlatformBrowser(this.platformId) || typeof window === 'undefined') {
      return null;
    }
    try {
      return window.sessionStorage ?? null;
    } catch {
      return null;
    }
  }

  private parseAuthorizationEndpoint(endpoint: string): URL {
    let url: URL;
    try {
      url = new URL(endpoint);
    } catch {
      throw new Error('Invalid OAuth authorizationEndpoint URL');
    }
    if (!isHttpProtocol(url.protocol)) {
      throw new Error('OAuth authorizationEndpoint must use http: or https: protocol');
    }
    return url;
  }

  private normalizeScope(scope?: string | readonly string[]): string {
    if (!scope) {
      return '';
    }
    if (typeof scope === 'string') {
      return scope.trim();
    }
    return scope
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0)
      .join(' ');
  }

  private parseCallbackInput(input: OAuthPkceCallbackInput): {
    code?: string | null;
    state?: string | null;
    error?: string | null;
    errorDescription?: string | null;
  } {
    if (typeof input === 'string') {
      const searchParams = this.extractSearchParams(input);
      return {
        code: searchParams.get('code'),
        state: searchParams.get('state'),
        error: searchParams.get('error'),
        errorDescription: searchParams.get('error_description'),
      };
    }

    if (input instanceof URLSearchParams) {
      return {
        code: input.get('code'),
        state: input.get('state'),
        error: input.get('error'),
        errorDescription: input.get('error_description'),
      };
    }

    return {
      code: input.code,
      state: input.state,
      error: input.error,
      errorDescription: input.errorDescription ?? input.error_description,
    };
  }

  private extractSearchParams(raw: string): URLSearchParams {
    try {
      const parsed = new URL(raw);
      return parsed.searchParams;
    } catch {
      const query = raw.startsWith('?') ? raw.slice(1) : raw;
      return new URLSearchParams(query);
    }
  }

  private parseStoredRecord(raw: string | null): StoredPkceRecord | null {
    if (!raw) {
      return null;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null) {
        return null;
      }
      const record = parsed as Record<string, unknown>;
      if (
        typeof record['codeVerifier'] !== 'string' ||
        typeof record['state'] !== 'string' ||
        typeof record['redirectUri'] !== 'string' ||
        typeof record['createdAt'] !== 'number' ||
        !RFC7636_VERIFIER_REGEX.test(record['codeVerifier'])
      ) {
        return null;
      }
      return {
        codeVerifier: record['codeVerifier'],
        state: record['state'],
        redirectUri: record['redirectUri'],
        createdAt: record['createdAt'],
      };
    } catch {
      return null;
    }
  }
}
