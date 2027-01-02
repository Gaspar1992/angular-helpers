import { isPlatformBrowser } from '@angular/common';
import {
  HttpContextToken,
  HttpErrorResponse,
  type HttpEvent,
  type HttpHandlerFn,
  type HttpInterceptorFn,
  HttpRequest,
} from '@angular/common/http';
import { EnvironmentInjector, PLATFORM_ID, inject, type Injector } from '@angular/core';
import {
  type Observable,
  catchError,
  defer,
  finalize,
  from,
  isObservable,
  map,
  of,
  shareReplay,
  switchMap,
  take,
  throwError,
} from 'rxjs';
import type { BearerTokenOptions } from './bearer-token.interceptor';
import {
  isHttpProtocol,
  isOriginAllowed,
  normalizeAllowedOrigins,
  resolveCurrentOrigin,
} from '../services/origin-match.internal';

export type TokenRefreshValue = string | null | undefined;

export type TokenSourceResult =
  | TokenRefreshValue
  | Promise<TokenRefreshValue>
  | Observable<TokenRefreshValue>;

export type TokenGetter = () => TokenSourceResult;

export type TokenRefreshHandler = () => TokenSourceResult;

/**
 * Policy controlling how `withTokenRefresh` behaves during Server-Side Rendering (SSR).
 *
 * - `'bypass'` (default): Skips token attachment and `401` refresh handling without calling
 *   `getToken` or `refreshToken` or touching browser globals.
 * - `'execute'`: Runs token attachment and refresh handling on the server using `ssrOrigin`
 *   and/or `allowedOrigins` without accessing browser globals.
 */
export type TokenRefreshSsrPolicy = 'bypass' | 'execute';

export interface TokenRefreshOptions extends BearerTokenOptions {
  /** Returns the current access token (sync, `Promise`, or `Observable`). */
  getToken: TokenGetter;
  /**
   * Refreshes the access token after an eligible `401 Unauthorized` response.
   * Concurrent `401` failures share a single in-flight refresh call.
   */
  refreshToken: TokenRefreshHandler;
  /**
   * Optional callback invoked once per failed refresh flight (when `refreshToken` throws,
   * rejects, errors, or resolves to an empty/null token).
   */
  onRefreshFailure?: (error: unknown) => void;
  /**
   * Optional predicate controlling which HTTP error responses trigger a token refresh.
   * Defaults to `error.status === 401`.
   */
  shouldRefresh?: (error: HttpErrorResponse, request: HttpRequest<unknown>) => boolean;
  /**
   * Behavior when executed on a non-browser (SSR) platform.
   * @default 'bypass'
   */
  ssrPolicy?: TokenRefreshSsrPolicy;
  /**
   * Optional HTTP(S) origin used to resolve relative URLs when `ssrPolicy` is `'execute'`.
   */
  ssrOrigin?: string;
}

/**
 * `HttpContextToken` that bypasses both bearer token attachment and `401` refresh handling
 * in {@link withTokenRefresh}. Attach to refresh endpoints and public routes to prevent loops.
 *
 * @example
 * ```ts
 * http.post('/api/auth/refresh', {}, {
 *   context: new HttpContext().set(BYPASS_TOKEN_REFRESH, true),
 * });
 * ```
 */
export const BYPASS_TOKEN_REFRESH = new HttpContextToken<boolean>(() => false);

const IS_TOKEN_REFRESH_RETRY = new HttpContextToken<boolean>(() => false);

const DEFAULT_HEADER_NAME = 'Authorization';
const DEFAULT_SCHEME = 'Bearer';
const DEFAULT_SSR_POLICY: TokenRefreshSsrPolicy = 'bypass';

interface RefreshFlightState {
  inFlight$: Observable<string | null> | null;
}

function isPromiseLike(value: unknown): value is PromiseLike<TokenRefreshValue> {
  return (
    value instanceof Promise ||
    (typeof value === 'object' &&
      value !== null &&
      typeof (value as { then?: unknown }).then === 'function')
  );
}

function normalizeToken(token: TokenRefreshValue): string | null {
  if (typeof token !== 'string') {
    return null;
  }
  const trimmed = token.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function formatHeaderValue(token: TokenRefreshValue, scheme: string): string | null {
  const normalized = normalizeToken(token);
  if (!normalized) {
    return null;
  }
  return scheme ? `${scheme} ${normalized}` : normalized;
}

function toTokenObservable(source: TokenSourceResult): Observable<TokenRefreshValue> {
  if (isObservable(source)) {
    return source.pipe(take(1));
  }
  if (isPromiseLike(source)) {
    return from(source);
  }
  return of(source);
}

function normalizeOrigin(origin: string | undefined): string | null {
  if (!origin) {
    return null;
  }
  try {
    const parsed = new URL(origin);
    return isHttpProtocol(parsed.protocol) ? parsed.origin : null;
  } catch {
    return null;
  }
}

function isAbsoluteAllowedOrigin(requestUrl: string, allowedOrigins: ReadonlySet<string>): boolean {
  if (allowedOrigins.size === 0) {
    return false;
  }
  try {
    const parsed = new URL(requestUrl);
    if (!isHttpProtocol(parsed.protocol)) {
      return false;
    }
    return allowedOrigins.has(parsed.origin);
  } catch {
    return false;
  }
}

function defaultShouldRefresh(error: HttpErrorResponse): boolean {
  return error.status === 401;
}

function getFlightState(
  flightsByInjector: WeakMap<Injector, RefreshFlightState>,
  injector: Injector,
): RefreshFlightState {
  let state = flightsByInjector.get(injector);
  if (!state) {
    state = { inFlight$: null };
    flightsByInjector.set(injector, state);
  }
  return state;
}

/**
 * Functional HTTP interceptor that attaches bearer tokens, intercepts `401 Unauthorized`
 * responses, coalesces concurrent refresh calls into a single in-flight operation, and
 * retries each queued request at most once with the refreshed token.
 *
 * Security & SSR guarantees:
 * - Enforces same-origin and {@link TokenRefreshOptions.allowedOrigins} checks so tokens
 *   never leak to untrusted origins.
 * - Skips token injection and refresh handling when {@link BYPASS_TOKEN_REFRESH} is set
 *   or when the request already specifies `headerName`.
 * - Scopes in-flight refresh state per Angular `EnvironmentInjector` inside the factory
 *   closure (no module-level globals) to prevent cross-request leaks in SSR.
 * - Defaults to `ssrPolicy: 'bypass'` so SSR renders never touch browser globals or hang
 *   on client-only token stores.
 */
export function withTokenRefresh(options: TokenRefreshOptions): HttpInterceptorFn {
  const headerName = options.headerName ?? DEFAULT_HEADER_NAME;
  const scheme = (options.scheme ?? DEFAULT_SCHEME).trim();
  const allowedOrigins = normalizeAllowedOrigins(options.allowedOrigins);
  const ssrPolicy = options.ssrPolicy ?? DEFAULT_SSR_POLICY;
  const normalizedSsrOrigin = normalizeOrigin(options.ssrOrigin);
  const shouldRefresh = options.shouldRefresh ?? defaultShouldRefresh;
  const flightsByInjector = new WeakMap<Injector, RefreshFlightState>();

  function getOrStartRefresh(flightState: RefreshFlightState): Observable<string | null> {
    if (!flightState.inFlight$) {
      let failureNotified = false;
      const notifyFailureOnce = (err: unknown): void => {
        if (!failureNotified) {
          failureNotified = true;
          options.onRefreshFailure?.(err);
        }
      };

      const shared$: Observable<string | null> = defer(() =>
        toTokenObservable(options.refreshToken()),
      ).pipe(
        map((refreshedToken) => {
          const normalized = normalizeToken(refreshedToken);
          if (!normalized) {
            notifyFailureOnce(null);
          }
          return normalized;
        }),
        catchError((refreshError: unknown) => {
          if (flightState.inFlight$ === shared$) {
            flightState.inFlight$ = null;
          }
          notifyFailureOnce(refreshError);
          return throwError(() => refreshError);
        }),
        finalize(() => {
          if (flightState.inFlight$ === shared$) {
            flightState.inFlight$ = null;
          }
        }),
        shareReplay({ bufferSize: 1, refCount: false }),
      );

      flightState.inFlight$ = shared$;
    }

    return flightState.inFlight$;
  }

  function applyHeader(
    request: HttpRequest<unknown>,
    token: TokenRefreshValue,
  ): HttpRequest<unknown> {
    const headerValue = formatHeaderValue(token, scheme);
    if (!headerValue) {
      return request;
    }
    return request.clone({ setHeaders: { [headerName]: headerValue } });
  }

  return (request: HttpRequest<unknown>, next: HttpHandlerFn): Observable<HttpEvent<unknown>> => {
    if (request.context.get(BYPASS_TOKEN_REFRESH) || request.headers.has(headerName)) {
      return next(request);
    }

    const platformId = inject(PLATFORM_ID);
    const isBrowser = isPlatformBrowser(platformId);

    if (!isBrowser && ssrPolicy === 'bypass') {
      return next(request);
    }

    const isAllowed = isBrowser
      ? (() => {
          const currentOrigin = resolveCurrentOrigin();
          return (
            currentOrigin !== null && isOriginAllowed(request.url, currentOrigin, allowedOrigins)
          );
        })()
      : normalizedSsrOrigin !== null
        ? isOriginAllowed(request.url, normalizedSsrOrigin, allowedOrigins)
        : isAbsoluteAllowedOrigin(request.url, allowedOrigins);

    if (!isAllowed) {
      return next(request);
    }

    const injector = inject(EnvironmentInjector);
    const flightState = getFlightState(flightsByInjector, injector);

    const executeRequest = (
      outboundRequest: HttpRequest<unknown>,
    ): Observable<HttpEvent<unknown>> =>
      next(outboundRequest).pipe(
        catchError((error: unknown) => {
          if (
            request.context.get(IS_TOKEN_REFRESH_RETRY) ||
            !(error instanceof HttpErrorResponse) ||
            !shouldRefresh(error, request)
          ) {
            return throwError(() => error);
          }

          return getOrStartRefresh(flightState).pipe(
            switchMap((refreshedToken) => {
              const headerValue = formatHeaderValue(refreshedToken, scheme);
              if (!headerValue) {
                return throwError(() => error);
              }

              const retryRequest = request.clone({
                setHeaders: { [headerName]: headerValue },
                context: request.context.set(IS_TOKEN_REFRESH_RETRY, true),
              });
              return next(retryRequest);
            }),
          );
        }),
      );

    let tokenSource: TokenSourceResult;
    try {
      tokenSource = options.getToken();
    } catch (error) {
      return throwError(() => error);
    }

    if (isObservable(tokenSource) || isPromiseLike(tokenSource)) {
      return toTokenObservable(tokenSource).pipe(
        switchMap((resolvedToken) => executeRequest(applyHeader(request, resolvedToken))),
      );
    }

    return executeRequest(applyHeader(request, tokenSource));
  };
}
