import {
  HttpErrorResponse,
  HttpEventType,
  HttpHeaderResponse,
  HttpHeaders,
  HttpRequest,
  HttpResponse,
  type HttpDownloadProgressEvent,
  type HttpEvent,
  type HttpSentEvent,
} from '@angular/common/http';

import type {
  SerializableProgressEvent,
  SerializableRequest,
  SerializableResponse,
  SerializedFormDataBody,
  SerializedFormDataEntry,
  SerializedUrlSearchParamsBody,
} from './worker-http-backend.types';

function encodeRequestBody(body: unknown): unknown {
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    const entries: SerializedFormDataEntry[] = [];
    body.forEach((value, name) => {
      if (typeof File !== 'undefined' && value instanceof File) {
        entries.push({ name, value, filename: value.name });
      } else {
        entries.push({ name, value });
      }
    });
    const descriptor: SerializedFormDataBody = {
      __workerHttpBodyType: 'form-data',
      entries,
    };
    return descriptor;
  }

  if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
    const descriptor: SerializedUrlSearchParamsBody = {
      __workerHttpBodyType: 'url-search-params',
      value: body.toString(),
    };
    return descriptor;
  }

  return body;
}

/**
 * Converts an Angular `HttpRequest` into a structured-clone-safe POJO
 * that can be sent to a web worker via `postMessage`.
 *
 * Notes:
 * - `urlWithParams` is used so query params embedded via `HttpParams` are included.
 * - The `context` field is intentionally left empty: `HttpContext` uses class references
 *   as keys which cannot cross the worker boundary.
 * - `FormData` and `URLSearchParams` bodies are encoded into structured-clone-safe
 *   descriptors so they cross `postMessage` without `DataCloneError`.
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
    body: encodeRequestBody(req.body),
    responseType: req.responseType as SerializableRequest['responseType'],
    withCredentials: req.withCredentials,
    reportProgress: req.reportProgress,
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

function toHttpHeaders(headers: Record<string, string[]>): HttpHeaders {
  let headerInit: Record<string, string[]> = headers;
  let hasEmptyHeader = false;

  for (const key in headers) {
    if (Object.prototype.hasOwnProperty.call(headers, key) && headers[key].length === 0) {
      hasEmptyHeader = true;
      break;
    }
  }

  if (hasEmptyHeader) {
    headerInit = {};
    for (const [key, values] of Object.entries(headers)) {
      if (values.length > 0) {
        headerInit[key] = values;
      }
    }
  }

  return new HttpHeaders(headerInit);
}

/**
 * Type guard for non-terminal `SerializableProgressEvent` frames emitted by the worker.
 */
export function isSerializableProgressEvent(value: unknown): value is SerializableProgressEvent {
  if (typeof value !== 'object' || value === null || !('kind' in value)) {
    return false;
  }
  const kind = (value as { kind?: unknown }).kind;
  return kind === 'sent' || kind === 'response-header' || kind === 'download-progress';
}

/**
 * Converts a worker `SerializableProgressEvent` into its corresponding Angular `HttpEvent`.
 */
export function toHttpProgressEvent(
  event: SerializableProgressEvent,
  req: HttpRequest<unknown>,
  partialTextBuffer?: { text: string },
): HttpEvent<unknown> {
  switch (event.kind) {
    case 'sent': {
      if (partialTextBuffer) {
        partialTextBuffer.text = '';
      }
      const sentEvent: HttpSentEvent = { type: HttpEventType.Sent };
      return sentEvent;
    }
    case 'response-header':
      if (partialTextBuffer) {
        partialTextBuffer.text = '';
      }
      return new HttpHeaderResponse({
        headers: toHttpHeaders(event.headers),
        status: event.status,
        statusText: event.statusText,
        url: event.url || req.urlWithParams,
      });
    case 'download-progress': {
      let partialText: string | undefined;
      if (event.partialTextDelta !== undefined) {
        if (partialTextBuffer) {
          partialTextBuffer.text += event.partialTextDelta;
          partialText = partialTextBuffer.text;
        } else {
          partialText = event.partialTextDelta;
        }
      } else if (event.partialText !== undefined) {
        if (partialTextBuffer) {
          partialTextBuffer.text = event.partialText;
        }
        partialText = event.partialText;
      }

      const progressEvent: HttpDownloadProgressEvent = {
        type: HttpEventType.DownloadProgress,
        loaded: event.loaded,
        ...(event.total !== undefined ? { total: event.total } : {}),
        ...(partialText !== undefined ? { partialText } : {}),
      };
      return progressEvent;
    }
  }
}

/**
 * Converts a worker `SerializableResponse` back into an Angular `HttpResponse`.
 */
export function toHttpResponse(
  res: SerializableResponse,
  req: HttpRequest<unknown>,
): HttpResponse<unknown> {
  return new HttpResponse({
    body: res.body,
    headers: toHttpHeaders(res.headers),
    status: res.status,
    statusText: res.statusText,
    url: res.url || req.urlWithParams,
  });
}

/**
 * Converts a failed worker `SerializableResponse` into an Angular `HttpErrorResponse`.
 */
export function toHttpErrorResponse(
  res: SerializableResponse,
  req: HttpRequest<unknown>,
): HttpErrorResponse {
  return new HttpErrorResponse({
    error: res.body,
    headers: toHttpHeaders(res.headers),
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
