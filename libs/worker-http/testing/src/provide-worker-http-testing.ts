import { type EnvironmentProviders, type Provider, makeEnvironmentProviders } from '@angular/core';
import {
  HttpBackend,
  type HttpFeature,
  type HttpFeatureKind,
  provideHttpClient,
} from '@angular/common/http';
import {
  WorkerHttpClient,
  type WorkerHttpFeature,
  type WorkerHttpFeatureKind,
} from '@angular-helpers/worker-http/backend';

import {
  WORKER_HTTP_TESTING_OPTIONS,
  WorkerHttpTestingBackend,
} from './worker-http-testing-backend';
import { WorkerHttpTestingController } from './worker-http-testing-controller';
import type {
  WorkerHttpTestingFeature,
  WorkerHttpTestingOptions,
} from './worker-http-testing.types';

function isWorkerHttpFeature(
  value: WorkerHttpTestingFeature | WorkerHttpTestingOptions,
): value is WorkerHttpFeature<WorkerHttpFeatureKind> {
  return 'kind' in value && 'providers' in value;
}

function isAngularHttpFeature(
  value: WorkerHttpTestingFeature | WorkerHttpTestingOptions,
): value is HttpFeature<HttpFeatureKind> {
  return 'ɵkind' in value && 'ɵproviders' in value;
}

/**
 * Configures Angular `TestBed` with an in-memory `WorkerHttpTestingBackend` and
 * `WorkerHttpTestingController` so `WorkerHttpClient`, `workerHttpResource`,
 * `workerHttpMutation`, routes, context serializers, telemetry, and cache
 * invalidation can be unit-tested without Web Workers.
 *
 * Accepts any `WorkerHttpFeature` (such as `withWorkerRoutes()`,
 * `withWorkerContextSerializers()`, `withTelemetry()`, `withWorkerInterceptors()`)
 * and Angular `HttpFeature` (such as `withInterceptors()`), plus an optional
 * leading `WorkerHttpTestingOptions` object.
 */
export function provideWorkerHttpTesting(
  ...features: WorkerHttpTestingFeature[]
): EnvironmentProviders;
export function provideWorkerHttpTesting(
  options: WorkerHttpTestingOptions,
  ...features: WorkerHttpTestingFeature[]
): EnvironmentProviders;
export function provideWorkerHttpTesting(
  first?: WorkerHttpTestingOptions | WorkerHttpTestingFeature,
  ...rest: WorkerHttpTestingFeature[]
): EnvironmentProviders {
  let options: WorkerHttpTestingOptions = {};
  const allFeatures: WorkerHttpTestingFeature[] = [];

  if (first !== undefined) {
    if (isWorkerHttpFeature(first) || isAngularHttpFeature(first)) {
      allFeatures.push(first);
    } else {
      options = first;
    }
  }
  allFeatures.push(...rest);

  const workerFeatures: WorkerHttpFeature<WorkerHttpFeatureKind>[] = [];
  const httpFeatures: HttpFeature<HttpFeatureKind>[] = [];

  for (const feature of allFeatures) {
    if (isWorkerHttpFeature(feature)) {
      workerFeatures.push(feature);
    } else {
      httpFeatures.push(feature);
    }
  }

  const featureProviders: Provider[] = workerFeatures.flatMap((feature) => feature.providers);

  return makeEnvironmentProviders([
    provideHttpClient(...httpFeatures),
    WorkerHttpClient,
    { provide: WORKER_HTTP_TESTING_OPTIONS, useValue: options },
    WorkerHttpTestingBackend,
    { provide: HttpBackend, useExisting: WorkerHttpTestingBackend },
    { provide: WorkerHttpTestingController, useExisting: WorkerHttpTestingBackend },
    ...featureProviders,
  ]);
}
