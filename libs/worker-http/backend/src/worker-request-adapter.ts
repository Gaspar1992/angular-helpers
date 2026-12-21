import { HttpHeaders, HttpRequest, HttpResponse } from '@angular/common/http';

import type { SerializableRequest, SerializableResponse } from './worker-http-backend.types';

/**
 * Converts an Angular `HttpRequest` into a structured-clone-safe POJO
 * that can be sent to a web worker via `postMessage`.
 *
 * Notes:
 * - `urlWithParams` is used so query params embedded via `HttpParams` are included.
 * - The `context` field is intentionally left empty: `HttpContext` uses class references
 *   as keys which cannot cross the worker boundary.
 */
export function toSerializableRequest(req: HttpRequest<unknown>): SerializableRequest {
  const headers: Record<string, string[]> = {};
  for (const name of req.headers.keys()) {
    headers[name.toLowerCase()] = req.headers.getAll(name) ?? [];
  }

  const params: Record<string, string[]> = {};
  for (const name of req.params.keys()) {
    params[name] = req.params.getAll(name) ?? [];
  }

  return {
    method: req.method,
    url: req.url,
    headers,
    params,
    body: req.body,
    responseType: req.responseType as SerializableRequest['responseType'],
    withCredentials: req.withCredentials,
    context: {},
  };
}

interface WorkerRouteRule {
  pattern: RegExp | string;
  worker: string;
  priority?: number;
}

interface CompiledWorkerRoute {
  readonly regex: RegExp;
  readonly worker: string;
}

interface CompiledRouteSnapshot {
  readonly route: WorkerRouteRule;
  readonly pattern: RegExp | string;
  readonly worker: string;
  readonly priority: number | undefined;
}

interface CompiledRouteCacheEntry {
  readonly length: number;
  readonly snapshot: readonly CompiledRouteSnapshot[];
  readonly compiled: readonly CompiledWorkerRoute[];
}

const compiledRoutesCache = new WeakMap<readonly WorkerRouteRule[], CompiledRouteCacheEntry>();

function isCacheEntryValid(
  routes: readonly WorkerRouteRule[],
  entry: CompiledRouteCacheEntry,
): boolean {
  if (entry.length !== routes.length) {
    return false;
  }

  for (let i = 0; i < routes.length; i++) {
    const route = routes[i];
    const snap = entry.snapshot[i];
    if (
      route !== snap.route ||
      route.pattern !== snap.pattern ||
      route.worker !== snap.worker ||
      route.priority !== snap.priority
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Sorts routes in descending priority order (default priority `0`, preserving
 * relative order for equal priorities) and pre-compiles string patterns into
 * `RegExp` instances without mutating the input array.
 */
export function compileWorkerRoutes(routes: readonly WorkerRouteRule[]): CompiledWorkerRoute[] {
  if (routes.length === 0) {
    return [];
  }

  return [...routes]
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
    .map((route) => ({
      regex: typeof route.pattern === 'string' ? new RegExp(route.pattern) : route.pattern,
      worker: route.worker,
    }));
}

/**
 * Evaluates a URL against a pre-sorted, pre-compiled route list.
 * Returns the matched worker ID or `null` if no rule matches.
 */
export function matchCompiledWorkerRoute(
  url: string,
  compiledRoutes: readonly CompiledWorkerRoute[],
): string | null {
  for (let i = 0; i < compiledRoutes.length; i++) {
    const route = compiledRoutes[i];
    if (route.regex.test(url)) {
      return route.worker;
    }
  }

  return null;
}

/**
 * Converts a worker `SerializableResponse` back into an Angular `HttpResponse`.
 */
export function toHttpResponse(
  res: SerializableResponse,
  req: HttpRequest<unknown>,
): HttpResponse<unknown> {
  let headerInit: Record<string, string[]> = res.headers;
  let hasEmptyHeader = false;

  for (const key in res.headers) {
    if (Object.prototype.hasOwnProperty.call(res.headers, key) && res.headers[key].length === 0) {
      hasEmptyHeader = true;
      break;
    }
  }

  if (hasEmptyHeader) {
    headerInit = {};
    for (const [key, values] of Object.entries(res.headers)) {
      if (values.length > 0) {
        headerInit[key] = values;
      }
    }
  }

  return new HttpResponse({
    body: res.body,
    headers: new HttpHeaders(headerInit),
    status: res.status,
    statusText: res.statusText,
    url: res.url || req.urlWithParams,
  });
}

/**
 * Matches a URL against a sorted list of `WorkerRoute` rules.
 * Rules with higher `priority` are evaluated first.
 * Returns the matched worker ID or `null` if no rule matches.
 */
export function matchWorkerRoute(
  url: string,
  routes: Array<{ pattern: RegExp | string; worker: string; priority?: number }>,
): string | null {
  if (routes.length === 0) {
    return null;
  }

  let entry = compiledRoutesCache.get(routes);
  if (!entry || !isCacheEntryValid(routes, entry)) {
    const compiled = compileWorkerRoutes(routes);
    const snapshot: CompiledRouteSnapshot[] = routes.map((route) => ({
      route,
      pattern: route.pattern,
      worker: route.worker,
      priority: route.priority,
    }));
    entry = { length: routes.length, snapshot, compiled };
    compiledRoutesCache.set(routes, entry);
  }

  return matchCompiledWorkerRoute(url, entry.compiled);
}
