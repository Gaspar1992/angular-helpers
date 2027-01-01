import { computed, inject, signal, type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { ActivatedRoute, Router, UrlTree, type IsActiveMatchOptions } from '@angular/router';
import { subscribeToNavigationEnd } from './router-signal.internal';

/**
 * Static route target accepted by `injectIsActiveRoute`:
 * an absolute URL string, a Router command array, or a `UrlTree`.
 */
export type ActiveRouteTarget = string | readonly unknown[] | UrlTree;

/**
 * Static or reactive route target accepted by `injectIsActiveRoute`.
 * When a zero-argument getter (such as a `Signal`) is provided, active matching
 * recomputes whenever any tracked signal inside the getter changes.
 */
export type ActiveRouteTargetInput =
  | ActiveRouteTarget
  | (() => ActiveRouteTarget | null | undefined);

/**
 * Options for `injectIsActiveRoute`.
 */
export interface InjectIsActiveRouteOptions extends InjectorOptions, Partial<IsActiveMatchOptions> {
  /**
   * Shorthand for exact vs subset URL matching:
   * - `true`: `{ paths: 'exact', queryParams: 'exact', fragment: 'ignored', matrixParams: 'ignored' }`
   * - `false` (default): `{ paths: 'subset', queryParams: 'subset', fragment: 'ignored', matrixParams: 'ignored' }`
   *
   * Any explicitly provided `matchOptions` or top-level `IsActiveMatchOptions` fields override this preset.
   */
  readonly exact?: boolean;
  /**
   * Granular Angular Router `IsActiveMatchOptions` (full or partial).
   * Omitted fields fall back to the `exact` preset.
   */
  readonly matchOptions?: Partial<IsActiveMatchOptions>;
  /**
   * Base `ActivatedRoute` used when resolving relative command arrays via `Router.createUrlTree`.
   * Defaults to the locally injected `ActivatedRoute` when available. Pass `null` to resolve from root.
   */
  readonly relativeTo?: ActivatedRoute | null;
}

const EXACT_MATCH_OPTIONS: IsActiveMatchOptions = {
  paths: 'exact',
  queryParams: 'exact',
  fragment: 'ignored',
  matrixParams: 'ignored',
};

const SUBSET_MATCH_OPTIONS: IsActiveMatchOptions = {
  paths: 'subset',
  queryParams: 'subset',
  fragment: 'ignored',
  matrixParams: 'ignored',
};

function resolveMatchOptions(
  options: InjectIsActiveRouteOptions | undefined,
): IsActiveMatchOptions {
  const base = options?.exact ? EXACT_MATCH_OPTIONS : SUBSET_MATCH_OPTIONS;
  const nested = options?.matchOptions;
  return {
    paths: options?.paths ?? nested?.paths ?? base.paths,
    queryParams: options?.queryParams ?? nested?.queryParams ?? base.queryParams,
    fragment: options?.fragment ?? nested?.fragment ?? base.fragment,
    matrixParams: options?.matrixParams ?? nested?.matrixParams ?? base.matrixParams,
  };
}

function evaluateActiveRoute(
  router: Router,
  target: ActiveRouteTarget | null | undefined,
  matchOptions: IsActiveMatchOptions,
  relativeTo: ActivatedRoute | null | undefined,
): boolean {
  if (target === null || target === undefined) {
    return false;
  }

  if (target instanceof UrlTree || typeof target === 'string') {
    return router.isActive(target, matchOptions);
  }

  if (Array.isArray(target)) {
    if (typeof router.createUrlTree !== 'function') {
      return false;
    }
    const urlTree = router.createUrlTree(
      target,
      relativeTo !== undefined ? { relativeTo } : undefined,
    );
    return router.isActive(urlTree, matchOptions);
  }

  return false;
}

/**
 * Returns a readonly `Signal<boolean>` indicating whether the given route target is currently active.
 *
 * Computes active state via Angular `Router.isActive` (and `Router.createUrlTree` for command arrays)
 * on initial read, on every `NavigationEnd` event, and whenever a reactive target getter updates.
 *
 * Suitable for zoneless navigation indicators and `[attr.aria-current]="isActive() ? 'page' : null"`.
 * When `Router` is absent (e.g. under SSR or isolated unit tests), returns a stable readonly signal
 * holding `false`.
 */
export function injectIsActiveRoute(
  target: ActiveRouteTargetInput,
  options?: InjectIsActiveRouteOptions,
): Signal<boolean> {
  return assertInjector(injectIsActiveRoute, options?.injector, () => {
    const router = inject(Router, { optional: true });
    if (!router || typeof router.isActive !== 'function') {
      return signal(false).asReadonly();
    }

    const hasExplicitRelativeTo = options !== undefined && 'relativeTo' in options;
    const relativeTo = hasExplicitRelativeTo
      ? options.relativeTo
      : inject(ActivatedRoute, { optional: true });
    const matchOptions = resolveMatchOptions(options);

    const navVersion = signal(0);
    subscribeToNavigationEnd(router, () => {
      navVersion.update((version) => version + 1);
    });

    return computed(() => {
      navVersion();
      const resolvedTarget = typeof target === 'function' ? target() : target;
      return evaluateActiveRoute(router, resolvedTarget, matchOptions, relativeTo);
    });
  });
}
