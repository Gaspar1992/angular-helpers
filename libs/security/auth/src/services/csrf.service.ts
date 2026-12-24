import { DOCUMENT, Injectable, InjectionToken, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  type HttpHandlerFn,
  type HttpInterceptorFn,
  HttpRequest,
  type HttpEvent,
} from '@angular/common/http';
import { Observable } from 'rxjs';
import { bufferToHex } from '@angular-helpers/core/utils';
import { WebCryptoService } from '@angular-helpers/security/crypto';

export type CsrfStorageTarget = 'local' | 'session';

export type HttpMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface CsrfConfig {
  /** Storage used to persist the token. Default: `'session'`. */
  storage?: CsrfStorageTarget;
  /** Storage key. Default: `'__csrf_token__'`. */
  storageKey?: string;
}

export const CSRF_CONFIG = new InjectionToken<CsrfConfig>('CSRF_CONFIG');

const DEFAULT_STORAGE_KEY = '__csrf_token__';
const DEFAULT_TOKEN_BYTES = 32;

/**
 * CSRF token helper using the double-submit cookie / header pattern.
 *
 * The service stores a cryptographically secure token in the configured storage and exposes
 * it to HTTP interceptors ({@link withCsrfHeader}). Token lifecycle (creation, rotation,
 * clearing) is the application's responsibility — typically the token is issued by the
 * backend at login and stored via {@link storeToken}.
 *
 * Use a different header name than Angular's built-in XSRF ({@link `X-XSRF-TOKEN`}) to avoid
 * interaction with `HttpClientXsrfModule`. Default: {@link `X-CSRF-Token`}.
 */
@Injectable()
export class CsrfService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly webCrypto = inject(WebCryptoService);

  private readonly storageKey: string;
  private readonly storageTarget: CsrfStorageTarget;

  constructor() {
    const config = inject(CSRF_CONFIG, { optional: true }) ?? {};
    this.storageKey = config.storageKey ?? DEFAULT_STORAGE_KEY;
    this.storageTarget = config.storage ?? 'session';
  }

  /** Returns true when running in a browser environment with cookie and DOM access. */
  isSupported(): boolean {
    return isPlatformBrowser(this.platformId) && typeof window !== 'undefined';
  }

  /**
   * Generates a new CSRF token as a 32-byte hex string. The token is NOT persisted
   * automatically — call {@link storeToken} to save it.
   */
  generateToken(): string {
    return bufferToHex(this.webCrypto.generateRandomBytes(DEFAULT_TOKEN_BYTES));
  }

  /**
   * Persists the token to the configured storage.
   */
  storeToken(token: string): void {
    if (!this.isSupported()) return;
    this.nativeStorage.setItem(this.storageKey, token);
  }

  /**
   * Returns the stored token, or `null` when unset or outside a browser environment.
   */
  getToken(): string | null {
    if (!this.isSupported()) return null;
    return this.nativeStorage.getItem(this.storageKey);
  }

  /**
   * Removes the stored token.
   */
  clearToken(): void {
    if (!this.isSupported()) return;
    this.nativeStorage.removeItem(this.storageKey);
  }

  private get nativeStorage(): Storage {
    return this.storageTarget === 'session' ? sessionStorage : localStorage;
  }
}

export interface CsrfHeaderOptions {
  /** Header name to inject. Default: `'X-CSRF-Token'`. */
  headerName?: string;
  /** HTTP methods on which the header is injected. Default: `['POST','PUT','PATCH','DELETE']`. */
  methods?: readonly HttpMethod[];
  /**
   * Additional cross-origin API origins permitted to receive the CSRF header.
   * By default, the header is only attached to same-origin HTTP(S) requests.
   * Entries are normalized via `new URL(entry).origin`; invalid or non-HTTP(S) entries are ignored.
   */
  allowedOrigins?: readonly string[];
}

const DEFAULT_HEADER_NAME = 'X-CSRF-Token';
const DEFAULT_METHODS: readonly HttpMethod[] = ['POST', 'PUT', 'PATCH', 'DELETE'];

function isHttpProtocol(protocol: string): boolean {
  return protocol === 'http:' || protocol === 'https:';
}

function normalizeAllowedOrigins(origins?: readonly string[]): ReadonlySet<string> {
  const normalized = new Set<string>();
  if (!origins) return normalized;

  for (const entry of origins) {
    try {
      const parsed = new URL(entry);
      if (isHttpProtocol(parsed.protocol)) {
        normalized.add(parsed.origin);
      }
    } catch {
      // Ignore invalid origin entries.
    }
  }

  return normalized;
}

function resolveCurrentOrigin(): string | null {
  const platformId = inject(PLATFORM_ID);
  if (!isPlatformBrowser(platformId) || typeof window === 'undefined') {
    return null;
  }

  const doc = inject(DOCUMENT, { optional: true });
  const rawOrigin = doc ? doc.location?.origin : window.location?.origin;
  if (!rawOrigin || rawOrigin === 'null') {
    return null;
  }

  try {
    const parsed = new URL(rawOrigin);
    return isHttpProtocol(parsed.protocol) ? parsed.origin : null;
  } catch {
    return null;
  }
}

function isOriginAllowed(
  requestUrl: string,
  currentOrigin: string,
  allowedOrigins: ReadonlySet<string>,
): boolean {
  try {
    const resolved = new URL(requestUrl, currentOrigin);
    if (!isHttpProtocol(resolved.protocol)) {
      return false;
    }
    return resolved.origin === currentOrigin || allowedOrigins.has(resolved.origin);
  } catch {
    return false;
  }
}

/**
 * Functional HTTP interceptor that injects the current CSRF token as a request header on
 * state-changing methods targeting the same origin (or explicitly allowlisted origins via
 * {@link CsrfHeaderOptions.allowedOrigins}). When the token is absent or the request target
 * is disallowed, the header is omitted silently.
 *
 * Register via `provideHttpClient(withInterceptors([withCsrfHeader()]))`.
 *
 * @example
 * bootstrapApplication(App, {
 *   providers: [
 *     provideSecurity(withCsrf()),
 *     provideHttpClient(
 *       withInterceptors([withCsrfHeader({ allowedOrigins: ['https://api.example.com'] })]),
 *     ),
 *   ],
 * });
 */
export function withCsrfHeader(options: CsrfHeaderOptions = {}): HttpInterceptorFn {
  const headerName = options.headerName ?? DEFAULT_HEADER_NAME;
  const methods = new Set(options.methods ?? DEFAULT_METHODS);
  const allowedOrigins = normalizeAllowedOrigins(options.allowedOrigins);

  return (request: HttpRequest<unknown>, next: HttpHandlerFn): Observable<HttpEvent<unknown>> => {
    if (!methods.has(request.method.toUpperCase() as HttpMethod)) {
      return next(request);
    }

    const currentOrigin = resolveCurrentOrigin();
    if (!currentOrigin || !isOriginAllowed(request.url, currentOrigin, allowedOrigins)) {
      return next(request);
    }

    const csrf = inject(CsrfService);
    const token = csrf.getToken();
    if (!token) return next(request);

    return next(request.clone({ setHeaders: { [headerName]: token } }));
  };
}
