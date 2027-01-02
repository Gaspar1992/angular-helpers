import { type EnvironmentProviders, type Provider, makeEnvironmentProviders } from '@angular/core';
import {
  FetchBackend,
  HttpBackend,
  type HttpFeature,
  type HttpFeatureKind,
  provideHttpClient,
  withFetch,
} from '@angular/common/http';

import { WorkerHttpBackend } from './worker-http-backend';
import { WorkerHttpClient } from './worker-http-client';
import {
  WORKER_HTTP_CONFIGS_TOKEN,
  WORKER_HTTP_CONTEXT_SERIALIZERS_TOKEN,
  WORKER_HTTP_FALLBACK_TOKEN,
  WORKER_HTTP_INTERCEPTORS_TOKEN,
  WORKER_HTTP_ROUTES_TOKEN,
  WORKER_HTTP_SERIALIZER_TOKEN,
  WORKER_HTTP_STREAMS_POLYFILL_TOKEN,
  WORKER_HTTP_TELEMETRY_TOKEN,
  WORKER_HTTP_MIN_PAYLOAD_SIZE_TOKEN,
  WORKER_HTTP_RESOURCE_DEFAULTS_TOKEN,
} from './worker-http-tokens';
import type { WorkerInterceptorSpecsMap } from './worker-http-tokens';
import type { WorkerHttpTelemetry } from './worker-http-telemetry';
import type { WorkerSerializer } from '@angular-helpers/worker-http/serializer';
import type { WorkerInterceptorSpec } from '@angular-helpers/worker-http/interceptors';
import type {
  WorkerConfig,
  WorkerContextSerializer,
  WorkerFallbackStrategy,
  WorkerHttpFeature,
  WorkerHttpFeatureKind,
  WorkerHttpResourceDefaults,
  WorkerRoute,
} from './worker-http-backend.types';

/**
 * Sets up the worker HTTP infrastructure and replaces Angular's `HttpBackend`
 * with `WorkerHttpBackend`.
 *
 * Drop-in companion to `provideHttpClient()`. Can be used INSTEAD of it —
 * `HttpClient` and the full interceptor chain are included automatically.
 *
 * @example
 * ```typescript
 * // app.config.ts
 * export const appConfig: ApplicationConfig = {
 *   providers: [
 *     provideWorkerHttpClient(
 *       withWorkerConfigs([
 *         { id: 'public', workerUrl: new URL('./workers/public.worker', import.meta.url) },
 *       ]),
 *       withWorkerRoutes([
 *         { pattern: /\/api\//, worker: 'public', priority: 1 },
 *       ]),
 *       withWorkerFallback('main-thread'),
 *     ),
 *   ],
 * };
 * ```
 */
export function provideWorkerHttpClient(
  ...features: Array<WorkerHttpFeature<WorkerHttpFeatureKind> | HttpFeature<HttpFeatureKind>>
): EnvironmentProviders {
  const workerFeatures: WorkerHttpFeature<WorkerHttpFeatureKind>[] = [];
  const httpFeatures: HttpFeature<HttpFeatureKind>[] = [];

  for (const feature of features) {
    if ('kind' in feature) {
      workerFeatures.push(feature);
    } else {
      httpFeatures.push(feature);
    }
  }

  const featureProviders: Provider[] = workerFeatures.flatMap((f) => f.providers);

  return makeEnvironmentProviders([
    provideHttpClient(withFetch(), ...httpFeatures),
    FetchBackend,
    { provide: HttpBackend, useClass: WorkerHttpBackend },
    WorkerHttpClient,
    ...featureProviders,
  ]);
}

/**
 * Registers worker definitions (id + workerUrl + optional pool size).
 *
 * At least one config is required for any request to reach a worker.
 *
 * @example
 * ```typescript
 * withWorkerConfigs([
 *   { id: 'public', workerUrl: new URL('./workers/public.worker', import.meta.url) },
 *   { id: 'secure', workerUrl: new URL('./workers/secure.worker', import.meta.url), maxInstances: 2 },
 * ])
 * ```
 */
export function withWorkerConfigs(configs: WorkerConfig[]): WorkerHttpFeature<'WorkerConfigs'> {
  return {
    kind: 'WorkerConfigs',
    providers: [{ provide: WORKER_HTTP_CONFIGS_TOKEN, useValue: configs }],
  };
}

/**
 * Declares URL-pattern → worker routing rules evaluated in priority order.
 *
 * When a request URL matches a pattern, the associated worker handles it.
 * Explicit `WORKER_TARGET` context always takes precedence over routes.
 *
 * @example
 * ```typescript
 * withWorkerRoutes([
 *   { pattern: /\/api\/secure\//, worker: 'secure', priority: 10 },
 *   { pattern: /\/api\//, worker: 'public', priority: 1 },
 * ])
 * ```
 */
export function withWorkerRoutes(routes: WorkerRoute[]): WorkerHttpFeature<'WorkerRoutes'> {
  return {
    kind: 'WorkerRoutes',
    providers: [{ provide: WORKER_HTTP_ROUTES_TOKEN, useValue: routes }],
  };
}

/**
 * Sets the fallback strategy when workers are unavailable (SSR, old browsers,
 * or when no route matches).
 *
 * - `'main-thread'` (default) — silently delegates to `FetchBackend`
 * - `'error'` — throws, forcing explicit handling in the application
 *
 * @example
 * ```typescript
 * withWorkerFallback('main-thread') // SSR-safe
 * ```
 */
export function withWorkerFallback(
  strategy: WorkerFallbackStrategy,
): WorkerHttpFeature<'WorkerFallback'> {
  return {
    kind: 'WorkerFallback',
    providers: [{ provide: WORKER_HTTP_FALLBACK_TOKEN, useValue: strategy }],
  };
}

/**
 * Configures a custom serializer for crossing the worker boundary.
 *
 * By default `WorkerHttpBackend` relies on the browser's structured clone algorithm
 * (safe for plain objects, arrays, primitives, `Date`, `ArrayBuffer`).
 * Use `withWorkerSerialization` when your request bodies contain types that
 * structured clone cannot handle (e.g. class instances, circular references, `Map`, `Set`).
 *
 * **Worker-side note:** The serialized form is what the worker receives as `req.body`.
 * If you use `createSerovalSerializer` or similar, add a worker-side interceptor
 * to deserialize the body before calling `fetch()`.
 *
 * @example
 * ```typescript
 * import { createSerovalSerializer } from '@angular-helpers/worker-http/serializer';
 *
 * provideWorkerHttpClient(
 *   withWorkerConfigs([...]),
 *   withWorkerSerialization(createSerovalSerializer()),
 * )
 * ```
 */
export function withWorkerSerialization(
  serializer: WorkerSerializer,
): WorkerHttpFeature<'WorkerSerialization'> {
  return {
    kind: 'WorkerSerialization',
    providers: [{ provide: WORKER_HTTP_SERIALIZER_TOKEN, useValue: serializer }],
  };
}

/**
 * Configures the worker-side interceptor pipeline from Angular DI.
 *
 * Specs are forwarded to each worker via an `init-interceptors` handshake
 * message posted before any HTTP request. Workers must call
 * `createConfigurableWorkerPipeline()` to receive and act on the handshake.
 *
 * Two shapes are accepted:
 *  - `WorkerInterceptorSpec[]` — applied to every registered worker
 *  - `Record<workerId, WorkerInterceptorSpec[]>` — per-worker, with the
 *    special `'*'` key applied to all workers in addition to the
 *    worker-specific specs
 *
 * @example
 * ```typescript
 * provideWorkerHttpClient(
 *   withWorkerConfigs([{ id: 'api', workerUrl: ... }]),
 *   withWorkerInterceptors([
 *     workerLogging(),
 *     workerRetry({ maxRetries: 3 }),
 *     workerCache({ ttl: 30_000 }),
 *   ]),
 * );
 * ```
 *
 * @example Per-worker specs
 * ```typescript
 * withWorkerInterceptors({
 *   '*': [workerLogging()],
 *   'secure': [workerHmacSigning({ keyMaterial })],
 * });
 * ```
 */
export function withWorkerInterceptors(
  specs: readonly WorkerInterceptorSpec[] | WorkerInterceptorSpecsMap,
): WorkerHttpFeature<'WorkerInterceptors'> {
  const map: WorkerInterceptorSpecsMap = Array.isArray(specs)
    ? { '*': [...specs] }
    : (specs as WorkerInterceptorSpecsMap);
  return {
    kind: 'WorkerInterceptors',
    providers: [{ provide: WORKER_HTTP_INTERCEPTORS_TOKEN, useValue: map }],
  };
}

/**
 * Registers a telemetry subscriber for `WorkerHttpBackend`.
 *
 * Telemetry hooks are a main-thread extension point for APM integrations
 * (Sentry, Datadog, OpenTelemetry, ad-hoc logging). They fire synchronously
 * at three lifecycle points of every HTTP request handled by the backend:
 *
 * - `onRequest` — after worker resolution, before dispatch
 * - `onResponse` — when a successful response is emitted
 * - `onError` — when the request fails
 *
 * The feature is repeatable — call `withTelemetry(...)` multiple times to
 * attach independent subscribers. All of them receive every event, in
 * registration order. A throwing subscriber is isolated: the backend
 * catches and logs the error so telemetry bugs never break the request.
 *
 * @example Basic counter
 * ```typescript
 * const counters = { requests: 0, errors: 0 };
 * provideWorkerHttpClient(
 *   withWorkerConfigs([...]),
 *   withTelemetry({
 *     onRequest: () => counters.requests++,
 *     onError: () => counters.errors++,
 *   }),
 * );
 * ```
 *
 * @example Latency histogram
 * ```typescript
 * withTelemetry({
 *   onResponse: (e) => histogram.record(e.durationMs, { workerId: e.workerId }),
 *   onError: (e) => histogram.record(e.durationMs, { workerId: e.workerId, error: true }),
 * });
 * ```
 */
export function withTelemetry(telemetry: WorkerHttpTelemetry): WorkerHttpFeature<'Telemetry'> {
  return {
    kind: 'Telemetry',
    providers: [{ provide: WORKER_HTTP_TELEMETRY_TOKEN, useValue: telemetry, multi: true }],
  };
}

/**
 * Enables the Safari streams polyfill for transferable ReadableStream/TransformStream
 * support in Web Workers.
 *
 * Safari 16-17 lacks native transferable streams. When this feature is enabled,
 * the transport layer dynamically loads a ponyfill that enables stream transfer
 * via postMessage on affected browsers.
 *
 * **When to use:**
 * - Your application uses `responseType: 'stream'` and targets Safari 16-17
 * - You see "DataCloneError" when transferring streams to/from workers
 *
 * **Bundle impact:** The polyfill is lazy-loaded only on Safari 16-17 when
 * streams are actually used. Non-Safari browsers and modern Safari pay 0 bytes.
 *
 * @example
 * ```typescript
 * provideWorkerHttpClient(
 *   withWorkerConfigs([...]),
 *   withWorkerStreamsPolyfill(), // Enable for Safari compatibility
 * )
 * ```
 */
export function withWorkerStreamsPolyfill(): WorkerHttpFeature<'StreamsPolyfill'> {
  return {
    kind: 'StreamsPolyfill',
    providers: [{ provide: WORKER_HTTP_STREAMS_POLYFILL_TOKEN, useValue: true }],
  };
}

/**
 * Configures the minimum payload size (in bytes) required to route a request to a worker.
 * Requests with payloads below this threshold will bypass the worker and run on the main thread.
 *
 * @example
 * ```typescript
 * provideWorkerHttpClient(
 *   withWorkerConfigs([...]),
 *   withMinPayloadSizeForWorker(1024) // 1 KB threshold
 * )
 * ```
 */
export function withMinPayloadSizeForWorker(size: number): WorkerHttpFeature<'MinPayloadSize'> {
  return {
    kind: 'MinPayloadSize',
    providers: [{ provide: WORKER_HTTP_MIN_PAYLOAD_SIZE_TOKEN, useValue: size }],
  };
}

/**
 * Registers serializers that map existing Angular `HttpContextToken` instances
 * to string keys in `SerializableRequest.context`.
 *
 * Repeatable: calling `withWorkerContextSerializers(...)` multiple times
 * appends all registered mappings in order.
 *
 * @example
 * ```typescript
 * const SKIP_CACHE = new HttpContextToken<boolean>(() => false);
 *
 * provideWorkerHttpClient(
 *   withWorkerConfigs([...]),
 *   withWorkerContextSerializers([
 *     { token: SKIP_CACHE, key: 'cacheBypass' },
 *   ]),
 * );
 * ```
 */
export function withWorkerContextSerializers(
  serializers: readonly WorkerContextSerializer[],
): WorkerHttpFeature<'WorkerContextSerializers'> {
  return {
    kind: 'WorkerContextSerializers',
    providers: serializers.map((serializer) => ({
      provide: WORKER_HTTP_CONTEXT_SERIALIZERS_TOKEN,
      useValue: serializer,
      multi: true,
    })),
  };
}

/**
 * Configures application-wide default options for `workerHttpResource` and
 * `workerHttpInfiniteResource` (including `keepPreviousData` and refetch triggers).
 *
 * Individual `workerHttpResource` and `workerHttpInfiniteResource` calls can
 * override any option explicitly (including `placeholderData: undefined` to opt
 * out of `keepPreviousData`).
 *
 * @example
 * ```typescript
 * provideWorkerHttpClient(
 *   withWorkerConfigs([...]),
 *   withWorkerResourceDefaults({
 *     refetchOnInvalidate: true,
 *     refetchOnWindowFocus: true,
 *     refetchOnReconnect: true,
 *     keepPreviousData: true,
 *   }),
 * );
 * ```
 */
export function withWorkerResourceDefaults(
  defaults: WorkerHttpResourceDefaults,
): WorkerHttpFeature<'WorkerResourceDefaults'> {
  return {
    kind: 'WorkerResourceDefaults',
    providers: [
      {
        provide: WORKER_HTTP_RESOURCE_DEFAULTS_TOKEN,
        useValue: {
          refetchOnInvalidate: defaults.refetchOnInvalidate ?? true,
          refetchOnWindowFocus: defaults.refetchOnWindowFocus ?? false,
          refetchOnReconnect: defaults.refetchOnReconnect ?? false,
          refetchInterval: defaults.refetchInterval ?? false,
          refetchIntervalInBackground: defaults.refetchIntervalInBackground ?? false,
          keepPreviousData: defaults.keepPreviousData ?? false,
        },
      },
    ],
  };
}
