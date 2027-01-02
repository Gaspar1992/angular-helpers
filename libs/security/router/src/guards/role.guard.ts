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
import { JwtService, type JwtStandardClaims } from '@angular-helpers/security/auth';
import type { Observable } from 'rxjs';
import {
  buildPathFromSegments,
  createSafeRedirectUrlTree,
  resolveAsyncValue,
  type GuardCheckResult,
  type GuardRedirectTarget,
  type GuardSsrPolicy,
  type GuardTokenGetter,
} from '../utils/return-url';

export type RoleMatchMode = 'any' | 'all';

export type RoleGetter = () =>
  | readonly string[]
  | null
  | undefined
  | Promise<readonly string[] | null | undefined>
  | Observable<readonly string[] | null | undefined>;

export interface RoleGuardOptions<
  TClaims extends JwtStandardClaims & Record<string, unknown> = JwtStandardClaims &
    Record<string, unknown>,
> {
  /**
   * Required role names matched against roles returned by `getRoles` or extracted from `getToken`.
   */
  roles?: readonly string[];
  /**
   * Whether the user must hold `'any'` (at least one) or `'all'` of `roles`.
   * @default 'any'
   */
  match?: RoleMatchMode;
  /**
   * Custom role or claim predicate (sync, `Promise`, or `Observable`).
   * Receives decoded JWT claims when `getToken` is provided, or `null` otherwise.
   */
  hasAccess?: (claims: TClaims | null) => GuardCheckResult;
  /**
   * Optional getter returning the current user's roles (sync, `Promise`, or `Observable`).
   */
  getRoles?: RoleGetter;
  /**
   * Optional JWT token getter for client-side UX role/claim extraction via {@link JwtService}.
   * Expired or malformed tokens fail closed (`false`).
   */
  getToken?: GuardTokenGetter;
  /**
   * JWT claim property containing roles (string or `string[]`) when using `getToken` + `roles`.
   * @default 'roles'
   */
  rolesClaim?: string;
  /**
   * Optional clock-skew tolerance in seconds when checking JWT expiration via `getToken`.
   * @default 0
   */
  leewaySeconds?: number;
  /**
   * Route path or commands array to redirect to via `Router.createUrlTree()` when unauthorized.
   * Set to `null` or `false` to deny navigation by returning `false`.
   * @default '/unauthorized'
   */
  redirectTo?: GuardRedirectTarget;
  /**
   * Optional query parameter name used to preserve the sanitized return URL on redirect.
   * Set to `null` or `false` to omit the return URL parameter.
   * @default null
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

const DEFAULT_REDIRECT_TO: GuardRedirectTarget = '/unauthorized';
const DEFAULT_ROLES_CLAIM = 'roles';
const DEFAULT_MATCH_MODE: RoleMatchMode = 'any';
const DEFAULT_SSR_POLICY: GuardSsrPolicy = 'deny';

function extractRolesFromClaim(claimValue: unknown): readonly string[] {
  if (typeof claimValue === 'string') {
    const trimmed = claimValue.trim();
    return trimmed.length > 0 ? [trimmed] : [];
  }
  if (Array.isArray(claimValue)) {
    return claimValue.filter(
      (entry): entry is string => typeof entry === 'string' && entry.trim().length > 0,
    );
  }
  return [];
}

function matchRoles(
  requiredRoles: readonly string[],
  userRoles: readonly string[],
  mode: RoleMatchMode,
): boolean {
  if (requiredRoles.length === 0) {
    return true;
  }
  if (userRoles.length === 0) {
    return false;
  }
  const roleSet = new Set(userRoles);
  return mode === 'all'
    ? requiredRoles.every((role) => roleSet.has(role))
    : requiredRoles.some((role) => roleSet.has(role));
}

async function evaluateRoleAccess<TClaims extends JwtStandardClaims & Record<string, unknown>>(
  options: RoleGuardOptions<TClaims>,
  jwtService: JwtService,
): Promise<boolean> {
  if (!options.hasAccess && !options.roles?.length) {
    return false;
  }

  let decodedClaims: TClaims | null = null;
  if (options.getToken) {
    try {
      const token = await resolveAsyncValue(options.getToken());
      if (typeof token !== 'string' || token.trim().length === 0) {
        return false;
      }
      const trimmedToken = token.trim();
      if (jwtService.isExpired(trimmedToken, options.leewaySeconds ?? 0)) {
        return false;
      }
      decodedClaims = jwtService.decode<TClaims>(trimmedToken);
    } catch {
      return false;
    }
  }

  if (options.roles && options.roles.length > 0) {
    let userRoles: readonly string[] = [];
    if (options.getRoles) {
      try {
        userRoles = (await resolveAsyncValue(options.getRoles())) ?? [];
      } catch {
        return false;
      }
    } else if (decodedClaims) {
      const claimKey = options.rolesClaim ?? DEFAULT_ROLES_CLAIM;
      userRoles = extractRolesFromClaim(decodedClaims[claimKey]);
    } else {
      return false;
    }

    if (!matchRoles(options.roles, userRoles, options.match ?? DEFAULT_MATCH_MODE)) {
      return false;
    }
  }

  if (options.hasAccess) {
    try {
      const allowed = await resolveAsyncValue(options.hasAccess(decodedClaims));
      if (!allowed) {
        return false;
      }
    } catch {
      return false;
    }
  }

  return true;
}

function runRoleGuard<TClaims extends JwtStandardClaims & Record<string, unknown>>(
  options: RoleGuardOptions<TClaims>,
  attemptedUrl: string,
): boolean | UrlTree | Promise<boolean | UrlTree> {
  const router = inject(Router);
  const platformId = inject(PLATFORM_ID);
  const ssrPolicy = options.ssrPolicy ?? DEFAULT_SSR_POLICY;
  const redirectTo = options.redirectTo !== undefined ? options.redirectTo : DEFAULT_REDIRECT_TO;
  const returnUrlParam = options.returnUrlParam !== undefined ? options.returnUrlParam : null;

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
  return evaluateRoleAccess(options, jwtService).then((allowed) => (allowed ? true : deny()));
}

/**
 * Functional `CanActivateFn` guard factory that enforces role or custom claim predicates.
 *
 * - Supports role lists (`roles` + `match: 'any' | 'all'`), custom `hasAccess(claims)` predicates,
 *   and optional client-side `JwtService` claim decoding for UX routing.
 * - Redirects via Angular Router `UrlTree` with open-redirect protection on return URLs.
 * - Explicit SSR policy (`ssrPolicy`, defaults to `'deny'`) prevents hanging on client-only stores.
 */
export function roleGuard<
  TClaims extends JwtStandardClaims & Record<string, unknown> = JwtStandardClaims &
    Record<string, unknown>,
>(options: RoleGuardOptions<TClaims>): CanActivateFn {
  return (_route: ActivatedRouteSnapshot, state: RouterStateSnapshot) =>
    runRoleGuard(options, state.url);
}

/**
 * Functional `CanMatchFn` guard factory that enforces role or custom claim predicates on lazy routes.
 *
 * - Supports role lists (`roles` + `match: 'any' | 'all'`), custom `hasAccess(claims)` predicates,
 *   and optional client-side `JwtService` claim decoding for UX routing.
 * - Redirects via Angular Router `UrlTree` with open-redirect protection on return URLs.
 * - Explicit SSR policy (`ssrPolicy`, defaults to `'deny'`) prevents hanging on client-only stores.
 */
export function roleMatchGuard<
  TClaims extends JwtStandardClaims & Record<string, unknown> = JwtStandardClaims &
    Record<string, unknown>,
>(options: RoleGuardOptions<TClaims>): CanMatchFn {
  return (_route: Route, segments: UrlSegment[]) =>
    runRoleGuard(options, buildPathFromSegments(segments));
}
