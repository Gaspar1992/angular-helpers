import { inject, signal, type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { Router, type ActivatedRouteSnapshot } from '@angular/router';
import { collectPrimarySnapshotChain, subscribeToNavigationEnd } from './router-signal.internal';

/**
 * Synchronous callback used to derive a breadcrumb label from an `ActivatedRouteSnapshot`.
 * Returning `null`, `undefined`, or an empty/whitespace string skips the route.
 */
export type BreadcrumbLabelResolver = (route: ActivatedRouteSnapshot) => string | null | undefined;

/**
 * Configuration for an optional root breadcrumb entry prepended to the trail.
 */
export interface BreadcrumbRootItem {
  /** Human-readable label for the root breadcrumb entry (e.g. `'Home'`). */
  readonly label: string;
  /** URL for the root breadcrumb entry (defaults to `'/'`). */
  readonly url?: string;
}

/**
 * A single ordered entry in the active breadcrumb trail returned by `injectBreadcrumbs`.
 */
export interface BreadcrumbItem {
  /** Human-readable breadcrumb label. */
  readonly label: string;
  /** Accumulated absolute URL path for this breadcrumb entry (e.g. `'/users/42'`). */
  readonly url: string;
  /** `true` only for the final active breadcrumb entry, suitable for `aria-current="page"`. */
  readonly isCurrent: boolean;
  /** The `ActivatedRouteSnapshot` associated with this breadcrumb entry. */
  readonly route: ActivatedRouteSnapshot;
}

/**
 * Options for `injectBreadcrumbs`.
 */
export interface InjectBreadcrumbsOptions extends InjectorOptions {
  /**
   * Key in `ActivatedRouteSnapshot.data` used to read the breadcrumb label.
   * Defaults to `'breadcrumb'`.
   *
   * Supports static strings or a synchronous function `(route: ActivatedRouteSnapshot) => string | null | undefined`.
   */
  readonly dataKey?: string;
  /**
   * Whether to fall back to `ActivatedRouteSnapshot.title` when no label is found via `dataKey`.
   * Defaults to `false`.
   */
  readonly fallbackToTitle?: boolean;
  /**
   * Custom synchronous label resolver. When provided, takes precedence over `dataKey` and `fallbackToTitle`.
   * Returning `null`, `undefined`, or an empty/whitespace string skips the route.
   */
  readonly labelResolver?: BreadcrumbLabelResolver;
  /**
   * Whether to collapse consecutive breadcrumb entries that resolve to the same `url`.
   * When collapsing, the deeper (more specific) entry's label and snapshot are kept.
   * Defaults to `true`.
   */
  readonly deduplicate?: boolean;
  /**
   * Optional root breadcrumb item prepended to the trail (e.g. `'Home'` or `{ label: 'Home', url: '/' }`).
   * Respects `deduplicate` when the first resolved route shares the same URL.
   */
  readonly root?: BreadcrumbRootItem | string;
}

function normalizeLabel(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  return value.trim().length > 0 ? value : null;
}

function hasOwnRouteDataKey(snapshot: ActivatedRouteSnapshot, dataKey: string): boolean {
  const routeConfig = snapshot.routeConfig;
  if (!routeConfig) {
    return true;
  }
  const hasInData =
    routeConfig.data !== undefined &&
    Object.prototype.hasOwnProperty.call(routeConfig.data, dataKey);
  const hasInResolve =
    routeConfig.resolve !== undefined &&
    Object.prototype.hasOwnProperty.call(routeConfig.resolve, dataKey);
  return hasInData || hasInResolve;
}

function resolveSnapshotLabel(
  snapshot: ActivatedRouteSnapshot,
  dataKey: string,
  fallbackToTitle: boolean,
  labelResolver: BreadcrumbLabelResolver | undefined,
): string | null {
  if (labelResolver) {
    return normalizeLabel(labelResolver(snapshot));
  }

  if (snapshot.data && hasOwnRouteDataKey(snapshot, dataKey)) {
    const raw = snapshot.data[dataKey];
    const resolved = typeof raw === 'function' ? (raw as BreadcrumbLabelResolver)(snapshot) : raw;
    const label = normalizeLabel(resolved);
    if (label !== null) {
      return label;
    }
  }

  if (fallbackToTitle) {
    return normalizeLabel(snapshot.title);
  }

  return null;
}

function buildBreadcrumbs(
  router: Router,
  dataKey: string,
  fallbackToTitle: boolean,
  labelResolver: BreadcrumbLabelResolver | undefined,
  deduplicate: boolean,
  rootOption: BreadcrumbRootItem | string | undefined,
): readonly BreadcrumbItem[] {
  const snapshots = collectPrimarySnapshotChain(router);
  if (snapshots.length === 0) {
    return [];
  }

  const rawItems: Array<{
    readonly label: string;
    readonly url: string;
    readonly route: ActivatedRouteSnapshot;
  }> = [];

  if (rootOption !== undefined) {
    const rootLabel = normalizeLabel(
      typeof rootOption === 'string' ? rootOption : rootOption.label,
    );
    if (rootLabel !== null) {
      const rootUrl = typeof rootOption === 'string' ? '/' : (rootOption.url ?? '/');
      rawItems.push({
        label: rootLabel,
        url: rootUrl,
        route: snapshots[0],
      });
    }
  }

  let accumulatedPath = '';
  for (const snapshot of snapshots) {
    const segmentPaths = Array.isArray(snapshot.url)
      ? snapshot.url.map((segment) => segment.path).filter((segment) => segment.length > 0)
      : [];
    if (segmentPaths.length > 0) {
      accumulatedPath += `/${segmentPaths.join('/')}`;
    }

    const label = resolveSnapshotLabel(snapshot, dataKey, fallbackToTitle, labelResolver);
    if (label === null) {
      continue;
    }

    const url = accumulatedPath || '/';
    const candidate = { label, url, route: snapshot };

    if (deduplicate && rawItems.length > 0 && rawItems[rawItems.length - 1].url === url) {
      rawItems[rawItems.length - 1] = candidate;
    } else {
      rawItems.push(candidate);
    }
  }

  const lastIndex = rawItems.length - 1;
  return rawItems.map((item, index) => ({
    label: item.label,
    url: item.url,
    isCurrent: index === lastIndex,
    route: item.route,
  }));
}

function areBreadcrumbsEqual(
  previous: readonly BreadcrumbItem[],
  next: readonly BreadcrumbItem[],
): boolean {
  if (previous.length !== next.length) {
    return false;
  }
  for (let i = 0; i < previous.length; i++) {
    const a = previous[i];
    const b = next[i];
    if (
      a.label !== b.label ||
      a.url !== b.url ||
      a.isCurrent !== b.isCurrent ||
      a.route !== b.route
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Traverses the active primary route tree from `Router.routerState.root` and exposes an ordered,
 * deduplicated breadcrumb trail as a readonly `Signal<readonly BreadcrumbItem[]>`.
 *
 * Updates synchronously on initialization and on every `NavigationEnd` event, with automatic
 * `DestroyRef` cleanup. Only the final entry has `isCurrent: true` for direct binding to
 * `aria-current="page"`.
 *
 * When `Router` is absent (e.g. under SSR or isolated unit tests), returns a stable readonly
 * signal holding `[]`.
 */
export function injectBreadcrumbs(
  options?: InjectBreadcrumbsOptions,
): Signal<readonly BreadcrumbItem[]> {
  return assertInjector(injectBreadcrumbs, options?.injector, () => {
    const router = inject(Router, { optional: true });
    if (!router) {
      return signal<readonly BreadcrumbItem[]>([]).asReadonly();
    }

    const dataKey = options?.dataKey ?? 'breadcrumb';
    const fallbackToTitle = options?.fallbackToTitle ?? false;
    const labelResolver = options?.labelResolver;
    const deduplicate = options?.deduplicate ?? true;
    const rootOption = options?.root;

    const readTrail = (): readonly BreadcrumbItem[] =>
      buildBreadcrumbs(router, dataKey, fallbackToTitle, labelResolver, deduplicate, rootOption);

    const state = signal<readonly BreadcrumbItem[]>(readTrail());

    subscribeToNavigationEnd(router, () => {
      const nextTrail = readTrail();
      if (!areBreadcrumbsEqual(state(), nextTrail)) {
        state.set(nextTrail);
      }
    });

    return state.asReadonly();
  });
}
