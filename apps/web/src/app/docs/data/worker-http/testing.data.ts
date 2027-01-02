import type { ServiceDoc } from '../../models/doc-meta.model';

export const WORKER_HTTP_TESTING_ENTRIES: ServiceDoc[] = [
  {
    id: 'provide-worker-http-testing',
    name: 'provideWorkerHttpTesting',
    symbolKind: 'function',
    apiName: 'Worker HTTP Testing Harness',
    description:
      'Configures Angular `TestBed` with an in-memory `WorkerHttpTestingBackend` and injectable `WorkerHttpTestingController` so `WorkerHttpClient`, `workerHttpResource`, `workerHttpInfiniteResource`, `workerHttpMutation`, routes, context serializers, telemetry, and cache invalidation can be unit-tested without Web Workers.',
    scope: 'provided',
    importPath: '@angular-helpers/worker-http/testing',
    requiresSecureContext: false,
    browserSupport: 'Test environment (Vitest / Jest / Jasmine)',
    ssrSupport: 'ssr-safe',
    related: [
      'worker-http-testing-controller',
      'test-worker-request',
      'backend',
      'worker-http-resource',
      'worker-http-infinite-resource',
      'worker-http-mutation',
    ],
    notes: [
      'Replaces provideWorkerHttpClient() and provideHttpClient() in TestBed — do not register them alongside provideWorkerHttpTesting().',
      'Accepts an optional leading WorkerHttpTestingOptions object followed by any WorkerHttpFeature (such as withWorkerRoutes(), withWorkerContextSerializers(), withTelemetry(), withWorkerInterceptors()) and Angular HttpFeature (such as withInterceptors()).',
      'By default executeWorkerInterceptors is false so unit tests intercept requests directly; set { executeWorkerInterceptors: true } to execute worker interceptors in-process before capturing the final request.',
      'Registers WorkerHttpTestingBackend as HttpBackend and aliases WorkerHttpTestingController to the same instance, implementing WorkerHttpBackendCapabilities so isWorkerHttpBackend(), invalidateCache(), and clearCache() match production.',
    ],
    methods: [
      {
        name: 'provideWorkerHttpTesting',
        signature:
          'provideWorkerHttpTesting(...features: WorkerHttpTestingFeature[]): EnvironmentProviders',
        description:
          'Registers WorkerHttpClient, WorkerHttpTestingBackend (as HttpBackend), WorkerHttpTestingController, and the provided WorkerHttpFeature / HttpFeature list in TestBed.',
        returns: 'EnvironmentProviders',
      },
      {
        name: 'provideWorkerHttpTesting (with options)',
        signature:
          'provideWorkerHttpTesting(options: WorkerHttpTestingOptions, ...features: WorkerHttpTestingFeature[]): EnvironmentProviders',
        description:
          'Registers the worker HTTP testing harness with WorkerHttpTestingOptions (such as { executeWorkerInterceptors: true }) and optional worker or Angular HTTP features.',
        returns: 'EnvironmentProviders',
      },
      {
        name: 'WorkerHttpTestingBackend',
        signature:
          'class WorkerHttpTestingBackend extends HttpBackend implements WorkerHttpTestingController, WorkerHttpBackendCapabilities',
        description:
          'In-memory HttpBackend registered by provideWorkerHttpTesting(). Resolves worker targets via resolveWorkerTarget(), records invalidateCache() / clearCache() calls, emits cacheInvalidations$, and optionally executes worker interceptors in-process.',
        returns: 'WorkerHttpTestingBackend',
      },
    ],
    example: `import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { WorkerHttpClient, withWorkerRoutes } from '@angular-helpers/worker-http/backend';
import {
  WorkerHttpTestingController,
  provideWorkerHttpTesting,
} from '@angular-helpers/worker-http/testing';

export async function runWorkerHttpTest(): Promise<{ ok: boolean }> {
  TestBed.configureTestingModule({
    providers: [
      provideWorkerHttpTesting(
        { executeWorkerInterceptors: false },
        withWorkerRoutes([{ pattern: /^\\/api\\//, worker: 'api' }]),
      ),
    ],
  });

  const http = TestBed.inject(WorkerHttpClient);
  const controller = TestBed.inject(WorkerHttpTestingController);

  const pending = firstValueFrom(http.get<{ ok: boolean }>('/api/health'));
  const req = controller.expectOne({ method: 'GET', url: '/api/health', worker: 'api' });
  req.flush({ ok: true });

  const result = await pending;
  controller.verify();
  return result;
}`,
  },
  {
    id: 'worker-http-testing-controller',
    name: 'WorkerHttpTestingController',
    symbolKind: 'service',
    apiName: 'Worker HTTP Testing Controller',
    description:
      'Injectable `TestBed` controller registered by `provideWorkerHttpTesting()`. Mirrors Angular `HttpTestingController` with worker-aware request matching (`workerId`), open-request verification, and recorded cache invalidation assertions.',
    scope: 'provided',
    importPath: '@angular-helpers/worker-http/testing',
    requiresSecureContext: false,
    browserSupport: 'Test environment (Vitest / Jest / Jasmine)',
    ssrSupport: 'ssr-safe',
    related: [
      'provide-worker-http-testing',
      'test-worker-request',
      'backend',
      'worker-http-resource',
      'worker-http-mutation',
    ],
    notes: [
      'Inject via TestBed.inject(WorkerHttpTestingController) after registering provideWorkerHttpTesting().',
      'Accepts a WorkerRequestMatcher: exact URL string (urlWithParams), a WorkerRequestMatch object ({ method?, url?, worker? }), or a predicate (req, testReq) => boolean.',
      'Call verify() in afterEach() to fail tests that leave unexpected or unfulfilled worker HTTP requests open; pass { ignoreCancelled: true } to ignore unsubscribed or aborted requests.',
      'Inspect cacheInvalidations or assert individual invalidateCache() / clearCache() calls with expectCacheInvalidation(matcher?) and clearRecordedCacheInvalidations().',
    ],
    methods: [
      {
        name: 'match',
        signature: 'match(match: WorkerRequestMatcher): TestWorkerRequest[]',
        description:
          'Searches for open requests matching the URL string, WorkerRequestMatch object, or predicate without assertions, removing matched requests from the open queue.',
        returns: 'TestWorkerRequest[]',
      },
      {
        name: 'expectOne',
        signature:
          'expectOne(match: WorkerRequestMatcher, description?: string): TestWorkerRequest',
        description:
          'Expects exactly one open request matching the given WorkerRequestMatcher and returns its TestWorkerRequest handle. Throws if zero or more than one request matches.',
        returns: 'TestWorkerRequest',
      },
      {
        name: 'expectNone',
        signature: 'expectNone(match: WorkerRequestMatcher, description?: string): void',
        description:
          'Expects that no open requests match the given WorkerRequestMatcher. Throws if one or more requests match.',
        returns: 'void',
      },
      {
        name: 'verify',
        signature: 'verify(opts?: { ignoreCancelled?: boolean }): void',
        description:
          'Verifies that no unmatched requests remain open. Set ignoreCancelled: true to exclude cancelled or aborted requests from the check.',
        returns: 'void',
      },
      {
        name: 'cacheInvalidations',
        signature: 'readonly cacheInvalidations: readonly RecordedCacheInvalidation[]',
        description:
          'Read-only snapshot of all invalidateCache() and clearCache() calls recorded by WorkerHttpTestingBackend.',
        returns: 'readonly RecordedCacheInvalidation[]',
      },
      {
        name: 'expectCacheInvalidation',
        signature:
          'expectCacheInvalidation(matcher?: CacheInvalidationMatcher, description?: string): RecordedCacheInvalidation',
        description:
          'Expects an unconsumed invalidateCache() or clearCache() record matching the given CacheInvalidationMatcher (filter object or predicate), consuming and returning the matched RecordedCacheInvalidation.',
        returns: 'RecordedCacheInvalidation',
      },
      {
        name: 'clearRecordedCacheInvalidations',
        signature: 'clearRecordedCacheInvalidations(): void',
        description:
          'Clears all recorded and unconsumed cache invalidation history from the controller.',
        returns: 'void',
      },
    ],
    example: `import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { WorkerHttpClient, withWorkerRoutes } from '@angular-helpers/worker-http/backend';
import {
  WorkerHttpTestingController,
  provideWorkerHttpTesting,
} from '@angular-helpers/worker-http/testing';

export async function verifyRoutingAndCacheInvalidation(): Promise<number> {
  TestBed.configureTestingModule({
    providers: [
      provideWorkerHttpTesting(
        withWorkerRoutes([
          { pattern: /^\\/api\\/admin\\//, worker: 'admin', priority: 10 },
          { pattern: /^\\/api\\//, worker: 'api', priority: 1 },
        ]),
      ),
    ],
  });

  const http = TestBed.inject(WorkerHttpClient);
  const controller = TestBed.inject(WorkerHttpTestingController);

  const pending = firstValueFrom(http.post<{ id: number }>('/api/admin/users', { name: 'Ada' }));
  controller.expectNone({ url: '/api/admin/users', worker: 'api' });

  const req = controller.expectOne({ method: 'POST', url: '/api/admin/users', worker: 'admin' });
  req.flush({ id: 7 });
  await pending;

  await http.invalidateCache({ tags: ['users'] }, { worker: 'admin' });
  const invalidation = controller.expectCacheInvalidation({
    type: 'invalidate',
    worker: 'admin',
    tags: ['users'],
  });

  controller.verify();
  controller.clearRecordedCacheInvalidations();
  return invalidation.evicted;
}`,
  },
  {
    id: 'test-worker-request',
    name: 'TestWorkerRequest',
    symbolKind: 'class',
    apiName: 'Test Worker Request Handle',
    description:
      'Represents a single pending HTTP request captured by `WorkerHttpTestingBackend`. Mirrors Angular `TestRequest` (`flush`, `error`, `event`, `request`, `cancelled`) while exposing worker-specific metadata: resolved `workerId`, `serializableRequest`, `workerContext`, `signal`, and `timeout`.',
    scope: 'helper',
    importPath: '@angular-helpers/worker-http/testing',
    requiresSecureContext: false,
    browserSupport: 'Test environment (Vitest / Jest / Jasmine)',
    ssrSupport: 'ssr-safe',
    related: [
      'worker-http-testing-controller',
      'provide-worker-http-testing',
      'worker-http-resource',
      'worker-http-mutation',
    ],
    notes: [
      'Returned by WorkerHttpTestingController.expectOne() and WorkerHttpTestingController.match().',
      'Calling flush(body, opts) with a non-2xx status emits an HttpErrorResponse with body as error, matching Angular TestRequest semantics.',
      'Throws if flush(), error(), or event() is called after the request has already been cancelled (via unsubscribe or AbortSignal) or settled.',
      'Inspect workerId, workerContext, serializableRequest, signal, and timeout to assert worker routing, custom context serializers, and per-request timeout overrides.',
    ],
    methods: [
      {
        name: 'flush',
        signature:
          'flush(body: TestWorkerRequestFlushBody, opts?: TestWorkerRequestFlushOptions): void',
        description:
          'Resolves the request with the given body and optional status, statusText, and headers. Non-2xx status codes emit an HttpErrorResponse.',
        returns: 'void',
      },
      {
        name: 'error',
        signature:
          'error(error: ProgressEvent | Error | unknown, opts?: TestWorkerRequestErrorOptions): void',
        description:
          'Fails the request by emitting an HttpErrorResponse wrapping a network ProgressEvent, Error, or custom error payload.',
        returns: 'void',
      },
      {
        name: 'event',
        signature: 'event(event: HttpEvent<unknown>): void',
        description:
          'Delivers an arbitrary HttpEvent (such as upload/download progress or HttpHeaderResponse) to the subscriber. Passing an HttpResponse completes the request.',
        returns: 'void',
      },
      {
        name: 'request',
        signature: 'readonly request: HttpRequest<unknown>',
        description: 'The Angular HttpRequest captured by WorkerHttpTestingBackend.',
        returns: 'HttpRequest<unknown>',
      },
      {
        name: 'workerId',
        signature: 'readonly workerId: string | null',
        description:
          'Effective worker ID resolved from WORKER_TARGET or withWorkerRoutes(), or null when routed to fallback fetch.',
        returns: 'string | null',
      },
      {
        name: 'serializableRequest',
        signature: 'readonly serializableRequest: SerializableRequest',
        description:
          'Full serialized request payload crossing the worker boundary, including serialized body and context.',
        returns: 'SerializableRequest',
      },
      {
        name: 'workerContext',
        signature: 'readonly workerContext: Readonly<Record<string, unknown>>',
        description:
          'Frozen snapshot of serialized worker context metadata (including entries from WORKER_HTTP_CONTEXT and withWorkerContextSerializers()).',
        returns: 'Readonly<Record<string, unknown>>',
      },
      {
        name: 'signal',
        signature: 'readonly signal: AbortSignal | null',
        description: 'External AbortSignal attached via WORKER_HTTP_SIGNAL, or null if none.',
        returns: 'AbortSignal | null',
      },
      {
        name: 'timeout',
        signature: 'readonly timeout: number | null',
        description:
          'Per-request timeout in milliseconds attached via WORKER_HTTP_TIMEOUT, or null if unset.',
        returns: 'number | null',
      },
      {
        name: 'cancelled',
        signature: 'get cancelled(): boolean',
        description:
          'Whether the request was cancelled via Observable unsubscribe or an attached AbortSignal.',
        returns: 'boolean',
      },
    ],
    example: `import { TestBed } from '@angular/core/testing';
import { HttpEventType } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { WorkerHttpClient } from '@angular-helpers/worker-http/backend';
import {
  WorkerHttpTestingController,
  provideWorkerHttpTesting,
} from '@angular-helpers/worker-http/testing';

export async function inspectAndFlushRequest(): Promise<{
  workerId: string | null;
  timeout: number | null;
  body: string;
}> {
  TestBed.configureTestingModule({
    providers: [provideWorkerHttpTesting()],
  });

  const http = TestBed.inject(WorkerHttpClient);
  const controller = TestBed.inject(WorkerHttpTestingController);

  const pending = firstValueFrom(
    http.get('/api/report.txt', {
      worker: 'reports',
      timeout: 4000,
      workerContext: { cacheTags: ['reports'] },
      responseType: 'text',
    }),
  );

  const req = controller.expectOne('/api/report.txt');
  req.event({ type: HttpEventType.DownloadProgress, loaded: 128, total: 256 });
  req.flush('ok', { status: 200, statusText: 'OK', headers: { 'X-Worker': 'reports' } });

  const body = await pending;
  controller.verify();
  return { workerId: req.workerId, timeout: req.timeout, body };
}`,
  },
];

export const WORKER_HTTP_TESTING_INTERFACES = [
  {
    name: 'WorkerHttpTestingOptions',
    description: 'Configuration options accepted by provideWorkerHttpTesting().',
    fields: [
      {
        name: 'executeWorkerInterceptors?',
        type: 'boolean',
        description:
          'When true, executes worker interceptors registered via withWorkerInterceptors() in-process before capturing the final request (default: false).',
      },
    ],
  },
  {
    name: 'WorkerHttpTestingFeature',
    description:
      'Feature union accepted by provideWorkerHttpTesting(): WorkerHttpFeature<WorkerHttpFeatureKind> | HttpFeature<HttpFeatureKind>.',
    fields: [
      {
        name: 'WorkerHttpFeature',
        type: 'WorkerHttpFeature<WorkerHttpFeatureKind>',
        description:
          'Any worker HTTP provider feature such as withWorkerRoutes(), withWorkerContextSerializers(), withTelemetry(), or withWorkerInterceptors().',
      },
      {
        name: 'HttpFeature',
        type: 'HttpFeature<HttpFeatureKind>',
        description:
          'Any Angular HttpClient feature such as withInterceptors() forwarded to provideHttpClient().',
      },
    ],
  },
  {
    name: 'WorkerRequestMatch',
    description: 'Declarative matcher for pending requests in WorkerHttpTestingController.',
    fields: [
      {
        name: 'method?',
        type: 'string',
        description: 'HTTP method to match (case-insensitive).',
      },
      {
        name: 'url?',
        type: 'string',
        description: 'Exact request urlWithParams to match.',
      },
      {
        name: 'worker?',
        type: 'string | null',
        description: 'Resolved workerId to match (or null for fallback-fetch requests).',
      },
    ],
  },
  {
    name: 'WorkerRequestMatcher',
    description:
      'Matcher accepted by expectOne(), expectNone(), and match(): string | WorkerRequestMatch | ((req: HttpRequest<unknown>, testReq: TestWorkerRequest) => boolean).',
    fields: [
      {
        name: 'url',
        type: 'string',
        description: 'Exact urlWithParams string match.',
      },
      {
        name: 'criteria',
        type: 'WorkerRequestMatch',
        description: 'Declarative { method?, url?, worker? } filter object.',
      },
      {
        name: 'predicate',
        type: '(req: HttpRequest<unknown>, testReq: TestWorkerRequest) => boolean',
        description:
          'Custom predicate inspecting both the Angular HttpRequest and TestWorkerRequest.',
      },
    ],
  },
  {
    name: 'TestWorkerRequestFlushBody',
    description:
      'Body union accepted by TestWorkerRequest.flush(): ArrayBuffer | Blob | boolean | string | number | object | readonly (boolean | string | number | object | null)[] | null.',
    fields: [
      {
        name: 'body',
        type: 'ArrayBuffer | Blob | boolean | string | number | object | readonly (boolean | string | number | object | null)[] | null',
        description: 'JSON, text, primitive, binary Blob/ArrayBuffer, or null response body.',
      },
    ],
  },
  {
    name: 'TestWorkerRequestFlushOptions',
    description: 'Optional response metadata for TestWorkerRequest.flush().',
    fields: [
      {
        name: 'headers?',
        type: 'HttpHeaders | Record<string, string | string[]>',
        description: 'Response headers attached to the flushed HttpResponse or HttpErrorResponse.',
      },
      {
        name: 'status?',
        type: 'number',
        description: 'HTTP status code (default: 200; non-2xx emits an HttpErrorResponse).',
      },
      {
        name: 'statusText?',
        type: 'string',
        description: 'HTTP status text (default: "OK").',
      },
    ],
  },
  {
    name: 'TestWorkerRequestErrorOptions',
    description: 'Optional error metadata for TestWorkerRequest.error().',
    fields: [
      {
        name: 'headers?',
        type: 'HttpHeaders | Record<string, string | string[]>',
        description: 'Headers attached to the synthesized HttpErrorResponse.',
      },
      {
        name: 'status?',
        type: 'number',
        description: 'HTTP status code for the error response (default: 0).',
      },
      {
        name: 'statusText?',
        type: 'string',
        description: 'HTTP status text for the error response (default: "").',
      },
    ],
  },
  {
    name: 'RecordedCacheInvalidation',
    description:
      'Record of a WorkerHttpClient.invalidateCache() or clearCache() call captured by WorkerHttpTestingBackend.',
    fields: [
      {
        name: 'type',
        type: "'invalidate' | 'clear'",
        description: 'Whether the call came from invalidateCache() or clearCache().',
      },
      {
        name: 'filter',
        type: 'CacheInvalidationFilter',
        description: 'Sanitized cache invalidation filter applied by the backend.',
      },
      {
        name: 'options?',
        type: 'CacheInvalidationOptions',
        description: 'Optional invalidation options supplied by the caller.',
      },
      {
        name: 'worker?',
        type: 'string',
        description: 'Target worker ID if scoped to a specific worker.',
      },
      {
        name: 'evicted',
        type: 'number',
        description: 'Total number of in-process cache entries evicted.',
      },
      {
        name: 'timestamp',
        type: 'number',
        description: 'High-resolution timestamp when the invalidation completed.',
      },
    ],
  },
  {
    name: 'CacheInvalidationMatcher',
    description:
      'Filter criteria or predicate for WorkerHttpTestingController.expectCacheInvalidation().',
    fields: [
      {
        name: 'filter',
        type: "CacheInvalidationFilter & { readonly worker?: string; readonly type?: 'invalidate' | 'clear' }",
        description:
          'Partial filter matching type, worker, tags, url, urlPrefix, urlPattern, or all.',
      },
      {
        name: 'predicate',
        type: '(record: RecordedCacheInvalidation) => boolean',
        description: 'Custom predicate inspecting a RecordedCacheInvalidation entry.',
      },
    ],
  },
];
