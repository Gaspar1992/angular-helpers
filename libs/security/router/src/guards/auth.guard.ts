import { isPlatformBrowser } from '@angular/common';
import { PLATFORM_ID, inject } from '@angular/core';
import {
  type ActivatedRouteSnapshot,
  type CanActivateFn,
  type CanMatchFn,
  type Params,
  type Route,
  Router,
  type RouterStateSnapshot,
  type UrlSegment,
  type UrlTree,
} from '@angular/router';
import { JwtService } from '@angular-helpers/security/auth';
import {
  buildPathFromSegments,
  createSafeRedirectUrlTree,
  resolveAsyncValue,
  type GuardCheckResult,
  type GuardRedirectTarget,
  type GuardSsrPolicy,
  type GuardTokenGetter,
} from '../utils/return-url';

export interface AuthGuardOptions {
  /**
   * Predicate returning whether the user is authenticated.
   * Supports synchronous booleans, `Promise<boolean>`, and `Observable<boolean>`.
   * Optional when `getToken` is provided.
   */
  isAuthenticated?: () => GuardCheckResult;
  /**
   * Optional JWT token getter for client-side UX authentication checks via {@link JwtService}.
   * When provided, a non-empty token that is not expired (`!jwtService.isExpired(token, leewaySeconds)`)
   * is required. If both `isAuthenticated` and `getToken` are provided, both must succeed.
   */
  getToken?: GuardTokenGetter;
  /**
   * Optional clock-skew tolerance in seconds when checking JWT expiration via `getToken`.
   * @default 0
   */
  leewaySeconds?: number;
  /**
   * Route path or commands array to redirect to via `Router.createUrlTree()` when unauthenticated.
   * Set to `null` or `false` to deny navigation by returning `false`.
   * @default '/login'
   */
  redirectTo?: GuardRedirectTarget;
  /**
   * Query parameter name used to preserve the sanitized return URL on redirect.
   * Set to `null` or `false` to omit the return URL parameter.
   * @default 'returnUrl'
   */
  returnUrlParam?: string | null | false;
  /**
   * Additional query parameters attached to the redirect `UrlTree`.
   */
  queryParams?: Params;
  /**
   * Behavior when executed on a non-browser (SSR) platform.
   * @default 'deny'
   */
  ssrPolicy?: GuardSsrPolicy;
}

const DEFAULT_REDIRECT_TO: GuardRedirectTarget = '/login';
const DEFAULT_RETURN_URL_PARAM = 'returnUrl';
const DEFAULT_SSR_POLICY: GuardSsrPolicy = 'deny';

async function evaluateAuth(options: AuthGuardOptions, jwtService: JwtService): Promise<boolean> {
  if (!options.isAuthenticated && !options.getToken) {
    return false;
  }

  if (options.isAuthenticated) {
    try {
      const authenticated = await resolveAsyncValue(options.isAuthenticated());
      if (!authenticated) {
        return false;
      }
    } catch {
      return false;
    }
  }

  if (options.getToken) {
    try {
      const token = await resolveAsyncValue(options.getToken());
      if (typeof token !== 'string' || token.trim().length === 0) {
        return false;
      }
      if (jwtService.isExpired(token.trim(), options.leewaySeconds ?? 0)) {
        return false;
      }
    } catch {
      return false;
    }
  }

  return true;
}

function runAuthGuard(
  options: AuthGuardOptions,
  attemptedUrl: string,
): boolean | UrlTree | Promise<boolean | UrlTree> {
  const router = inject(Router);
  const platformId = inject(PLATFORM_ID);
  const ssrPolicy = options.ssrPolicy ?? DEFAULT_SSR_POLICY;
  const redirectTo = options.redirectTo !== undefined ? options.redirectTo : DEFAULT_REDIRECT_TO;
  const returnUrlParam =
    options.returnUrlParam !== undefined ? options.returnUrlParam : DEFAULT_RETURN_URL_PARAM;

  const deny = (): boolean | UrlTree =>
    createSafeRedirectUrlTree(router, {
      redirectTo,
      returnUrlParam,
      queryParams: options.queryParams,
      attemptedUrl,
    });

  if (!isPlatformBrowser(platformId)) {
    if (ssrPolicy === 'allow') {
      return true;
    }
    if (ssrPolicy === 'deny') {
      return false;
    }
    if (ssrPolicy === 'redirect') {
      return deny();
    }
  }

  const jwtService = inject(JwtService, { optional: true }) ?? new JwtService();
  return evaluateAuth(options, jwtService).then((allowed) => (allowed ? true : deny()));
}

/**
 * Functional `CanActivateFn` guard factory that protects routes behind an authentication check.
 *
 * - Supports synchronous, `Promise`, and `Observable` predicates and optional `JwtService` expiry checks.
 * - Redirects via Angular Router `UrlTree` with open-redirect protection on the return URL query parameter.
 * - Explicit SSR policy (`ssrPolicy`, defaults to `'deny'`) prevents hanging on client-only token stores.
 */
export function authGuard(options: AuthGuardOptions): CanActivateFn {
  return (_route: ActivatedRouteSnapshot, state: RouterStateSnapshot) =>
    runAuthGuard(options, state.url);
}

/**
 * Functional `CanMatchFn` guard factory that protects lazy routes behind an authentication check.
 *
 * - Supports synchronous, `Promise`, and `Observable` predicates and optional `JwtService` expiry checks.
 * - Redirects via Angular Router `UrlTree` with open-redirect protection on the return URL query parameter.
 * - Explicit SSR policy (`ssrPolicy`, defaults to `'deny'`) prevents hanging on client-only token stores.
 */
export function authMatchGuard(options: AuthGuardOptions): CanMatchFn {
  return (_route: Route, segments: UrlSegment[]) =>
    runAuthGuard(options, buildPathFromSegments(segments));
}
