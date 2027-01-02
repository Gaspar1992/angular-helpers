import { DestroyRef, inject, signal, type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import {
  ActivatedRoute,
  NavigationEnd,
  Router,
  type ActivatedRouteSnapshot,
} from '@angular/router';

/**
 * Minimal subscribable contract matching Angular Router's RxJS Observables
 * without importing `rxjs` as a dependency of `@angular-helpers/core`.
 */
export interface SubscribableStream<T> {
  subscribe(observer: (value: T) => void): { unsubscribe(): void };
}

/**
 * Controls which `ActivatedRoute` nodes in the active route tree are read when resolving
 * route parameters or route data:
 * - `'self'` (default): only the local `ActivatedRoute`
 * - `'ancestors'`: root-to-self chain (closer routes override distant ancestors)
 * - `'descendants'`: self-to-active-leaf chain (deeper active child routes override parents)
 * - `'all'`: full active route chain from root through self to active leaves (deeper routes win)
 */
export type RouteScope = 'self' | 'ancestors' | 'descendants' | 'all';

export interface RouteScopeOptions extends InjectorOptions {
  /** Optional route hierarchy scope (`'self'` by default). */
  readonly scope?: RouteScope;
}

export interface RouteTransformOptions<Input, Output> extends RouteScopeOptions {
  /** Optional synchronous transform applied to the extracted value when present. */
  readonly transform?: (value: Input) => Output;
  /** Optional fallback value returned when the key/value or router provider is absent. */
  readonly defaultValue?: Output;
}

/**
 * Resolves a single key or whole record from an `ActivatedRoute` record map (`params`, `queryParams`, or `data`).
 */
export function resolveRecordValue<TRecord extends Record<string, unknown>, TResult>(
  record: TRecord | null | undefined,
  key: string | undefined,
  options: RouteTransformOptions<never, TResult> | undefined,
  hasDefaultValue: boolean,
): TResult {
  const safeRecord = (record ?? {}) as TRecord;

  if (key === undefined) {
    if (options?.transform) {
      return (options.transform as (value: unknown) => TResult)(safeRecord);
    }
    return safeRecord as unknown as TResult;
  }

  const raw = safeRecord[key];
  if (raw === undefined || raw === null) {
    return (hasDefaultValue ? options?.defaultValue : undefined) as TResult;
  }

  if (options?.transform) {
    return (options.transform as (value: unknown) => TResult)(raw);
  }

  return raw as TResult;
}

function readRawRecordInput<TRecord extends Record<string, unknown>>(
  record: TRecord | null | undefined,
  key: string | undefined,
): unknown {
  if (key === undefined) {
    return record;
  }
  return record?.[key];
}

function isSameRawRecordInput(
  previousRaw: unknown,
  nextRaw: unknown,
  key: string | undefined,
): boolean {
  if (Object.is(previousRaw, nextRaw)) {
    return true;
  }
  if (key !== undefined) {
    return (
      (previousRaw === null || previousRaw === undefined) &&
      (nextRaw === null || nextRaw === undefined)
    );
  }
  return false;
}

function collectAncestorChain(route: ActivatedRoute): ActivatedRoute[] {
  if (Array.isArray(route.pathFromRoot) && route.pathFromRoot.length > 0) {
    return route.pathFromRoot;
  }

  const chain: ActivatedRoute[] = [];
  const visited = new Set<ActivatedRoute>();
  let current: ActivatedRoute | null | undefined = route;
  while (current && !visited.has(current)) {
    visited.add(current);
    chain.push(current);
    current = current.parent;
  }
  chain.reverse();
  return chain;
}

function collectDescendantChain(route: ActivatedRoute): ActivatedRoute[] {
  const result: ActivatedRoute[] = [];
  const visited = new Set<ActivatedRoute>();
  const queue: ActivatedRoute[] = [route];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) {
      continue;
    }
    visited.add(current);
    result.push(current);

    if (Array.isArray(current.children) && current.children.length > 0) {
      for (const child of current.children) {
        if (child && !visited.has(child)) {
          queue.push(child);
        }
      }
    } else if (current.firstChild && !visited.has(current.firstChild)) {
      queue.push(current.firstChild);
    }
  }

  return result;
}

function collectScopedRoutes(route: ActivatedRoute, scope: RouteScope): ActivatedRoute[] {
  if (scope === 'self') {
    return [route];
  }
  if (scope === 'ancestors') {
    return collectAncestorChain(route);
  }
  if (scope === 'descendants') {
    return collectDescendantChain(route);
  }

  const ancestors = collectAncestorChain(route);
  const descendants = collectDescendantChain(route);
  const seen = new Set<ActivatedRoute>(ancestors);
  const combined = [...ancestors];
  for (const descendant of descendants) {
    if (!seen.has(descendant)) {
      seen.add(descendant);
      combined.push(descendant);
    }
  }
  return combined;
}

const PRIMARY_OUTLET = 'primary';

function findPrimaryChild<T extends { readonly outlet?: string }>(
  children: readonly T[] | undefined,
  firstChild: T | null | undefined,
): T | null {
  if (Array.isArray(children) && children.length > 0) {
    const primary = children.find(
      (child) => child && (child.outlet === undefined || child.outlet === PRIMARY_OUTLET),
    );
    if (primary) {
      return primary;
    }
  }
  if (firstChild && (firstChild.outlet === undefined || firstChild.outlet === PRIMARY_OUTLET)) {
    return firstChild;
  }
  return null;
}

/**
 * Walks from a root `ActivatedRoute` through active primary child routes with cycle protection.
 */
export function collectPrimaryRouteChain(root: ActivatedRoute): ActivatedRoute[] {
  const chain: ActivatedRoute[] = [];
  const visited = new Set<ActivatedRoute>();
  let current: ActivatedRoute | null | undefined = root;
  while (current && !visited.has(current)) {
    visited.add(current);
    chain.push(current);
    current = findPrimaryChild(current.children, current.firstChild);
  }
  return chain;
}

/**
 * Walks from `Router.routerState.root` through active primary child snapshots.
 * Falls back to `Router.routerState.snapshot.root` when `routerState.root` is absent.
 */
export function collectPrimarySnapshotChain(router: Router): ActivatedRouteSnapshot[] {
  const rootRoute = router.routerState?.root;
  if (rootRoute) {
    const routes = collectPrimaryRouteChain(rootRoute);
    const snapshots: ActivatedRouteSnapshot[] = [];
    for (const route of routes) {
      if (route.snapshot) {
        snapshots.push(route.snapshot);
      }
    }
    if (snapshots.length > 0) {
      return snapshots;
    }
  }

  const rootSnapshot = router.routerState?.snapshot?.root;
  if (!rootSnapshot) {
    return [];
  }

  const snapshots: ActivatedRouteSnapshot[] = [];
  const visited = new Set<ActivatedRouteSnapshot>();
  let current: ActivatedRouteSnapshot | null | undefined = rootSnapshot;
  while (current && !visited.has(current)) {
    visited.add(current);
    snapshots.push(current);
    current = findPrimaryChild(current.children, current.firstChild);
  }
  return snapshots;
}

/**
 * Subscribes to `NavigationEnd` events on `Router.events` using the RxJS-free
 * `SubscribableStream` contract and automatically unsubscribes via `DestroyRef`.
 */
export function subscribeToNavigationEnd(
  router: Router | null | undefined,
  onNavigationEnd: (event: NavigationEnd) => void,
): void {
  const events = router?.events as SubscribableStream<unknown> | undefined;
  if (!events) {
    return;
  }

  const destroyRef = inject(DestroyRef, { optional: true });
  const subscription = events.subscribe((event) => {
    if (event instanceof NavigationEnd) {
      onNavigationEnd(event);
    }
  });
  destroyRef?.onDestroy(() => {
    subscription.unsubscribe();
  });
}

function mergeScopedRouteRecords<TRecord extends Record<string, unknown>>(
  route: ActivatedRoute,
  scope: RouteScope,
  getSnapshotRecord: (route: ActivatedRoute) => TRecord | undefined,
  localOverride?: { readonly hasValue: boolean; readonly record: TRecord | undefined },
): TRecord {
  const routes = collectScopedRoutes(route, scope);
  const merged: Record<string, unknown> = {};
  for (const current of routes) {
    const record =
      localOverride?.hasValue && current === route
        ? localOverride.record
        : getSnapshotRecord(current);
    if (!record) {
      continue;
    }
    for (const [entryKey, entryValue] of Object.entries(record)) {
      if (entryValue !== undefined) {
        merged[entryKey] = entryValue;
      }
    }
  }
  return merged as TRecord;
}

function areRecordsShallowEqual(
  previous: Record<string, unknown> | null | undefined,
  next: Record<string, unknown> | null | undefined,
): boolean {
  if (Object.is(previous, next)) {
    return true;
  }
  if (!previous || !next) {
    return false;
  }
  const prevKeys = Object.keys(previous);
  const nextKeys = Object.keys(next);
  if (prevKeys.length !== nextKeys.length) {
    return false;
  }
  for (const k of prevKeys) {
    if (!Object.prototype.hasOwnProperty.call(next, k) || !Object.is(previous[k], next[k])) {
      return false;
    }
  }
  return true;
}

/**
 * Creates a readonly signal backed by a reactive record property on `ActivatedRoute`
 * (`params`, `queryParams`, or `data`), initialized from `ActivatedRoute.snapshot`
 * and automatically unsubscribed via `DestroyRef`.
 */
export function createRouteRecordSignal<TRecord extends Record<string, unknown>, TResult>(
  fn: Function,
  getSnapshotRecord: (route: ActivatedRoute) => TRecord | undefined,
  getStream: (route: ActivatedRoute) => SubscribableStream<TRecord> | undefined,
  key: string | undefined,
  options: RouteTransformOptions<never, TResult> | undefined,
): Signal<TResult> {
  return assertInjector(fn, options?.injector, () => {
    const hasDefaultValue = options !== undefined && 'defaultValue' in options;
    const scope: RouteScope = options?.scope ?? 'self';
    const route = inject(ActivatedRoute, { optional: true });

    const readRecord = (localOverride?: {
      readonly hasValue: boolean;
      readonly record: TRecord | undefined;
    }): TRecord | undefined => {
      if (!route) {
        return undefined;
      }
      if (scope === 'self') {
        return localOverride?.hasValue ? localOverride.record : getSnapshotRecord(route);
      }
      return mergeScopedRouteRecords(route, scope, getSnapshotRecord, localOverride);
    };

    const initialRecord = readRecord();
    const initialValue = resolveRecordValue<TRecord, TResult>(
      initialRecord,
      key,
      options,
      hasDefaultValue,
    );

    const state = signal<TResult>(initialValue);

    if (!route) {
      return state.asReadonly();
    }

    const subscriptions: Array<{ unsubscribe(): void }> = [];
    let previousRaw: unknown = readRawRecordInput(initialRecord, key);

    const applyNextRecord = (nextRecord: TRecord | undefined): void => {
      const nextRaw: unknown = readRawRecordInput(nextRecord, key);
      const isUnchanged =
        key === undefined && scope !== 'self'
          ? areRecordsShallowEqual(
              previousRaw as Record<string, unknown> | null | undefined,
              nextRaw as Record<string, unknown> | null | undefined,
            )
          : isSameRawRecordInput(previousRaw, nextRaw, key);

      if (isUnchanged) {
        return;
      }
      previousRaw = nextRaw;
      state.set(resolveRecordValue<TRecord, TResult>(nextRecord, key, options, hasDefaultValue));
    };

    const stream = getStream(route);
    if (stream) {
      subscriptions.push(
        stream.subscribe((nextRecord) => {
          applyNextRecord(readRecord({ hasValue: true, record: nextRecord }));
        }),
      );
    }

    if (scope !== 'self') {
      const router = inject(Router, { optional: true });
      const routerEvents = router?.events as SubscribableStream<unknown> | undefined;
      if (routerEvents) {
        subscriptions.push(
          routerEvents.subscribe((nextEvent) => {
            if (nextEvent instanceof NavigationEnd) {
              applyNextRecord(readRecord());
            }
          }),
        );
      }
    }

    if (subscriptions.length > 0) {
      const destroyRef = inject(DestroyRef, { optional: true });
      destroyRef?.onDestroy(() => {
        for (const subscription of subscriptions) {
          subscription.unsubscribe();
        }
      });
    }

    return state.asReadonly();
  });
}
