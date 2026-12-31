import {
  inject,
  InjectionToken,
  makeEnvironmentProviders,
  type EnvironmentProviders,
} from '@angular/core';
import {
  type ActivatedRouteSnapshot,
  type CanActivateFn,
  type Params,
  Router,
  type RouterStateSnapshot,
  type UrlTree,
} from '@angular/router';
import {
  BROWSER_API_LOGGER,
  injectIsBrowser,
  PermissionsService,
  type PermissionNameExt,
} from '@angular-helpers/browser-web-apis/common';

/**
 * Policy controlling how `permissionGuard` behaves during Server-Side Rendering (SSR),
 * where browser permission APIs are unavailable.
 *
 * - `'allow'`: Allows route activation so SSR renders cleanly and hydrates in the browser (default).
 * - `'deny'`: Cancels route activation by returning `false` without navigating.
 * - `'redirect'`: Resolves denial using the configured `fallback` or `redirectTo` `UrlTree`.
 */
export type PermissionGuardSsrPolicy = 'allow' | 'deny' | 'redirect';

/**
 * Redirect target passed to `Router.createUrlTree()`, or `null` / `false` to disable redirects.
 */
export type PermissionGuardRedirectTarget = string | readonly unknown[] | null | false;

/**
 * Reason why permission activation did not succeed.
 */
export type PermissionGuardReason = 'denied' | 'error' | 'ssr';

/**
 * Contextual information supplied to dynamic `queryParams` and `fallback` callbacks.
 */
export interface PermissionGuardFallbackContext {
  permission: PermissionNameExt;
  state?: PermissionState;
  reason: PermissionGuardReason;
  error?: unknown;
  route: ActivatedRouteSnapshot;
  routerState: RouterStateSnapshot;
  router: Router;
}

/**
 * Configures query parameters attached to the redirect `UrlTree`.
 *
 * - `undefined` (default): passes `{ permission }`.
 * - `null` or `false`: omits query parameters.
 * - `Params` object: attaches the given query parameters.
 * - Function: dynamically computes query parameters from the guard context.
 */
export type PermissionGuardQueryParams =
  | Params
  | ((context: PermissionGuardFallbackContext) => Params | null | undefined)
  | null
  | false;

/**
 * Custom fallback handler invoked when permission is denied, an error occurs,
 * or SSR executes with `ssrPolicy: 'redirect'`.
 */
export type PermissionGuardFallback = (
  context: PermissionGuardFallbackContext,
) => boolean | UrlTree;

/**
 * Configuration options for `permissionGuard` and `PERMISSION_GUARD_CONFIG`.
 */
export interface PermissionGuardOptions {
  /**
   * Route path or commands array to redirect to via `Router.createUrlTree()`.
   * Set to `null` or `false` to disable redirects and return `false`.
   * @default '/permission-denied'
   */
  redirectTo?: PermissionGuardRedirectTarget;

  /**
   * Query parameter behavior for the redirect `UrlTree`.
   * Defaults to `{ permission }`. Set to `null` or `false` to omit query parameters.
   */
  queryParams?: PermissionGuardQueryParams;

  /**
   * Behavior when executed on a non-browser (SSR) platform.
   * @default 'allow'
   */
  ssrPolicy?: PermissionGuardSsrPolicy;

  /**
   * Permission states that allow route activation.
   * @default ['granted']
   */
  allowedStates?: readonly PermissionState[];

  /**
   * Optional custom fallback callback returning `boolean | UrlTree`.
   * Set to `null` on a route to override a globally configured fallback.
   */
  fallback?: PermissionGuardFallback | null;
}

/**
 * Application-wide default configuration for `permissionGuard`.
 */
export type PermissionGuardConfig = PermissionGuardOptions;

const DEFAULT_REDIRECT_TO = '/permission-denied';
const DEFAULT_SSR_POLICY: PermissionGuardSsrPolicy = 'allow';
const DEFAULT_ALLOWED_STATES: readonly PermissionState[] = ['granted'];

/**
 * Injection token for application-wide `permissionGuard` defaults.
 * Configure using `providePermissionGuardConfig(...)`.
 */
export const PERMISSION_GUARD_CONFIG = new InjectionToken<PermissionGuardConfig>(
  'PERMISSION_GUARD_CONFIG',
  {
    providedIn: 'root',
    factory: () => ({}),
  },
);

/**
 * Registers application-wide default options for `permissionGuard`.
 *
 * @example
 * ```ts
 * export const appConfig: ApplicationConfig = {
 *   providers: [
 *     providePermissionGuardConfig({
 *       redirectTo: '/access-denied',
 *       ssrPolicy: 'allow',
 *     }),
 *   ],
 * };
 * ```
 */
export function providePermissionGuardConfig(config: PermissionGuardConfig): EnvironmentProviders {
  return makeEnvironmentProviders([{ provide: PERMISSION_GUARD_CONFIG, useValue: config }]);
}

interface ResolvedPermissionGuardOptions {
  redirectTo: PermissionGuardRedirectTarget;
  queryParams: PermissionGuardQueryParams | undefined;
  ssrPolicy: PermissionGuardSsrPolicy;
  allowedStates: readonly PermissionState[];
  fallback: PermissionGuardFallback | null | undefined;
}

function resolveOptions(
  options: PermissionGuardOptions | undefined,
  config: PermissionGuardConfig | null,
): ResolvedPermissionGuardOptions {
  return {
    redirectTo:
      options?.redirectTo !== undefined
        ? options.redirectTo
        : config?.redirectTo !== undefined
          ? config.redirectTo
          : DEFAULT_REDIRECT_TO,
    queryParams: options?.queryParams !== undefined ? options.queryParams : config?.queryParams,
    ssrPolicy: options?.ssrPolicy ?? config?.ssrPolicy ?? DEFAULT_SSR_POLICY,
    allowedStates: options?.allowedStates ?? config?.allowedStates ?? DEFAULT_ALLOWED_STATES,
    fallback: options?.fallback !== undefined ? options.fallback : config?.fallback,
  };
}

function resolveQueryParams(
  queryParams: PermissionGuardQueryParams | undefined,
  context: PermissionGuardFallbackContext,
): Params | undefined {
  if (queryParams === undefined) {
    return { permission: context.permission };
  }

  if (queryParams === null || queryParams === false) {
    return undefined;
  }

  if (typeof queryParams === 'function') {
    const computed = queryParams(context);
    return computed ?? undefined;
  }

  return queryParams;
}

function resolveDenial(
  resolved: ResolvedPermissionGuardOptions,
  context: PermissionGuardFallbackContext,
): boolean | UrlTree {
  if (typeof resolved.fallback === 'function') {
    return resolved.fallback(context);
  }

  if (resolved.redirectTo === null || resolved.redirectTo === false) {
    return false;
  }

  const commands =
    typeof resolved.redirectTo === 'string' ? [resolved.redirectTo] : [...resolved.redirectTo];
  const queryParams = resolveQueryParams(resolved.queryParams, context);

  return queryParams
    ? context.router.createUrlTree(commands, { queryParams })
    : context.router.createUrlTree(commands);
}

/**
 * Functional route guard that checks if the user has the required browser permission.
 *
 * - Safe for SSR: checks `injectIsBrowser()` before querying `PermissionsService`.
 * - Declarative redirects: returns a `UrlTree` via `Router.createUrlTree()` instead of calling `Router.navigate()`.
 * - Supports app-wide defaults via `providePermissionGuardConfig()` and per-route overrides via `options`.
 *
 * @example
 * ```ts
 * { path: 'camera', canActivate: [permissionGuard('camera')] }
 * { path: 'location', canActivate: [permissionGuard('geolocation', { redirectTo: '/location-help' })] }
 * ```
 */
export const permissionGuard = (
  permission: PermissionNameExt,
  options?: PermissionGuardOptions,
): CanActivateFn => {
  return async (route: ActivatedRouteSnapshot, routerState: RouterStateSnapshot) => {
    if (!permission) {
      return true;
    }

    const config = inject(PERMISSION_GUARD_CONFIG, { optional: true });
    const resolved = resolveOptions(options, config);

    if (!injectIsBrowser()) {
      if (resolved.ssrPolicy === 'allow') {
        return true;
      }

      if (resolved.ssrPolicy === 'deny') {
        return false;
      }

      const router = inject(Router);
      return resolveDenial(resolved, {
        permission,
        reason: 'ssr',
        route,
        routerState,
        router,
      });
    }

    const permissionsService = inject(PermissionsService);
    const router = inject(Router);
    const logger = inject(BROWSER_API_LOGGER);

    try {
      const status = await permissionsService.query({ name: permission as PermissionName });

      if (resolved.allowedStates.includes(status.state)) {
        return true;
      }

      return resolveDenial(resolved, {
        permission,
        state: status.state,
        reason: 'denied',
        route,
        routerState,
        router,
      });
    } catch (error) {
      logger.error('Permission guard error:', error);
      return resolveDenial(resolved, {
        permission,
        reason: 'error',
        error,
        route,
        routerState,
        router,
      });
    }
  };
};

// Re-export for backwards compatibility during migration
export { permissionGuard as createPermissionGuard };
