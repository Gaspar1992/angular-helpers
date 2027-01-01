import {
  type HttpEvent,
  type HttpHandlerFn,
  type HttpInterceptorFn,
  HttpRequest,
} from '@angular/common/http';
import { from, Observable, switchMap } from 'rxjs';
import {
  isOriginAllowed,
  normalizeAllowedOrigins,
  resolveCurrentOrigin,
} from '../services/origin-match.internal';

export type BearerTokenValue = string | null | undefined;

export type BearerTokenGetter = () => BearerTokenValue | Promise<BearerTokenValue>;

export interface BearerTokenOptions {
  /**
   * Additional cross-origin API origins permitted to receive the bearer token header.
   * By default, the header is only attached to same-origin HTTP(S) requests.
   * Entries are normalized via `new URL(entry).origin`; invalid or non-HTTP(S) entries are ignored.
   */
  allowedOrigins?: readonly string[];
  /** Header name to inject. Default: `'Authorization'`. */
  headerName?: string;
  /** Authorization scheme prefix. Pass `''` to send the raw token with no prefix. Default: `'Bearer'`. */
  scheme?: string;
}

const DEFAULT_HEADER_NAME = 'Authorization';
const DEFAULT_SCHEME = 'Bearer';

function isPromiseLike(value: unknown): value is PromiseLike<BearerTokenValue> {
  return (
    value instanceof Promise ||
    (typeof value === 'object' &&
      value !== null &&
      typeof (value as { then?: unknown }).then === 'function')
  );
}

function formatHeaderValue(token: BearerTokenValue, scheme: string): string | null {
  if (typeof token !== 'string') {
    return null;
  }
  const trimmedToken = token.trim();
  if (!trimmedToken) {
    return null;
  }
  return scheme ? `${scheme} ${trimmedToken}` : trimmedToken;
}

/**
 * Functional HTTP interceptor that attaches an `Authorization: Bearer <token>` header to
 * same-origin HTTP(S) requests or explicitly allowlisted origins via
 * {@link BearerTokenOptions.allowedOrigins}.
 *
 * The header is omitted silently when:
 * - the target header is already set on the request,
 * - no non-empty token is returned by `getToken`,
 * - running in SSR or with an opaque/unavailable origin, or
 * - the request target origin is not allowed.
 *
 * Supports both synchronous and asynchronous (`Promise`) token getters.
 * Register via `provideHttpClient(withInterceptors([withBearerToken(() => auth.accessToken())]))`.
 */
export function withBearerToken(
  getToken: BearerTokenGetter,
  options: BearerTokenOptions = {},
): HttpInterceptorFn {
  const headerName = options.headerName ?? DEFAULT_HEADER_NAME;
  const scheme = (options.scheme ?? DEFAULT_SCHEME).trim();
  const allowedOrigins = normalizeAllowedOrigins(options.allowedOrigins);

  return (request: HttpRequest<unknown>, next: HttpHandlerFn): Observable<HttpEvent<unknown>> => {
    if (request.headers.has(headerName)) {
      return next(request);
    }

    const currentOrigin = resolveCurrentOrigin();
    if (!currentOrigin || !isOriginAllowed(request.url, currentOrigin, allowedOrigins)) {
      return next(request);
    }

    const tokenOrPromise = getToken();
    if (isPromiseLike(tokenOrPromise)) {
      return from(tokenOrPromise).pipe(
        switchMap((resolvedToken) => {
          const headerValue = formatHeaderValue(resolvedToken, scheme);
          if (!headerValue) {
            return next(request);
          }
          return next(request.clone({ setHeaders: { [headerName]: headerValue } }));
        }),
      );
    }

    const headerValue = formatHeaderValue(tokenOrPromise, scheme);
    if (!headerValue) {
      return next(request);
    }

    return next(request.clone({ setHeaders: { [headerName]: headerValue } }));
  };
}
