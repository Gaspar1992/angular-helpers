import type { Params, Router, UrlSegment, UrlTree } from '@angular/router';
import { type Observable, firstValueFrom, isObservable, take } from 'rxjs';

const SCHEME_PREFIX_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const DUMMY_ORIGIN = 'https://angular-helpers.invalid';

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Policy controlling how security route guards behave during Server-Side Rendering (SSR),
 * where client-only token stores or browser globals may be unavailable.
 *
 * - `'deny'` (default): Fails closed by returning `false` without invoking client-only token stores.
 * - `'allow'`: Allows route activation/matching so SSR renders cleanly and hydrates in the browser.
 * - `'redirect'`: Redirects via the configured `redirectTo` `UrlTree` without invoking token stores.
 * - `'execute'`: Executes the guard predicate/token check on the server (for SSR-aware auth providers).
 */
export type GuardSsrPolicy = 'allow' | 'deny' | 'redirect' | 'execute';

/**
 * Redirect target passed to Angular Router, or `null` / `false` to disable redirects and return `false`.
 */
export type GuardRedirectTarget = string | readonly unknown[] | null | false;

/**
 * Synchronous or asynchronous boolean result accepted by guard predicates.
 */
export type GuardCheckResult = boolean | Promise<boolean> | Observable<boolean>;

/**
 * Token getter accepted by security route guards (sync, `Promise`, or `Observable`).
 */
export type GuardTokenGetter = () =>
  | string
  | null
  | undefined
  | Promise<string | null | undefined>
  | Observable<string | null | undefined>;

/**
 * Validates and normalizes an application-relative return URL to prevent open-redirect vulnerabilities.
 *
 * Accepts only paths starting with a single `/` (e.g. `/dashboard`, `/admin/users?tab=1#top`).
 * Rejects external origins (`https://evil.com`), protocol-relative URLs (`//evil.com`),
 * backslash tricks (`/\evil.com`), dangerous schemes (`javascript:`, `data:`), and control characters.
 *
 * @returns The sanitized relative URL string, or `null` if the input is invalid or unsafe.
 */
export function sanitizeReturnUrl(url: string | null | undefined): string | null {
  if (typeof url !== 'string') {
    return null;
  }

  const trimmed = url.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (
    hasControlChars(trimmed) ||
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\')
  ) {
    return null;
  }

  try {
    const parsed = new URL(trimmed, DUMMY_ORIGIN);
    if (parsed.origin !== DUMMY_ORIGIN || !parsed.pathname.startsWith('/')) {
      return null;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

export function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return (
    value instanceof Promise ||
    (typeof value === 'object' &&
      value !== null &&
      typeof (value as { then?: unknown }).then === 'function')
  );
}

export async function resolveAsyncValue<T>(value: T | Promise<T> | Observable<T>): Promise<T> {
  if (isObservable(value)) {
    return firstValueFrom(value.pipe(take(1)));
  }
  if (isPromiseLike<T>(value)) {
    return value;
  }
  return value;
}

export function buildPathFromSegments(segments: readonly UrlSegment[]): string {
  if (segments.length === 0) {
    return '/';
  }
  return `/${segments.map((segment) => segment.path).join('/')}`;
}

export interface RedirectTreeOptions {
  readonly redirectTo: GuardRedirectTarget;
  readonly returnUrlParam: string | null | false;
  readonly queryParams?: Params;
  readonly attemptedUrl?: string | null;
}

function isSafeRedirectCommand(command: unknown): boolean {
  if (typeof command !== 'string') {
    return true;
  }
  const trimmed = command.trim();
  if (
    hasControlChars(trimmed) ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    SCHEME_PREFIX_PATTERN.test(trimmed)
  ) {
    return false;
  }
  return true;
}

export function createSafeRedirectUrlTree(
  router: Router,
  options: RedirectTreeOptions,
): boolean | UrlTree {
  const { redirectTo, returnUrlParam, queryParams, attemptedUrl } = options;

  if (redirectTo === null || redirectTo === false) {
    return false;
  }

  const safeReturnUrl =
    typeof returnUrlParam === 'string' && returnUrlParam.trim().length > 0
      ? sanitizeReturnUrl(attemptedUrl)
      : null;

  if (typeof redirectTo === 'string') {
    const safeRedirectPath = sanitizeReturnUrl(redirectTo);
    if (!safeRedirectPath) {
      return false;
    }

    const urlTree = router.parseUrl(safeRedirectPath);
    const mergedQueryParams: Params = { ...urlTree.queryParams, ...queryParams };

    if (
      typeof returnUrlParam === 'string' &&
      returnUrlParam.trim().length > 0 &&
      safeReturnUrl &&
      safeReturnUrl !== safeRedirectPath
    ) {
      mergedQueryParams[returnUrlParam.trim()] = safeReturnUrl;
    }

    urlTree.queryParams = mergedQueryParams;
    return urlTree;
  }

  if (redirectTo.length === 0 || !isSafeRedirectCommand(redirectTo[0])) {
    return false;
  }

  const mergedQueryParams: Params = { ...queryParams };
  if (typeof returnUrlParam === 'string' && returnUrlParam.trim().length > 0 && safeReturnUrl) {
    const candidateBase = router.serializeUrl(router.createUrlTree([...redirectTo]));
    if (safeReturnUrl !== candidateBase) {
      mergedQueryParams[returnUrlParam.trim()] = safeReturnUrl;
    }
  }

  const hasQueryParams = Object.keys(mergedQueryParams).length > 0;
  return router.createUrlTree(
    [...redirectTo],
    hasQueryParams ? { queryParams: mergedQueryParams } : undefined,
  );
}
