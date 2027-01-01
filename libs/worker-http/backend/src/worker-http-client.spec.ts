import '@angular/compiler';
import { describe, it, expect, expectTypeOf, vi, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ApplicationRef, PLATFORM_ID } from '@angular/core';
import {
  HttpClient,
  HttpContext,
  HttpContextToken,
  HttpErrorResponse,
  HttpHeaders,
  HttpParams,
  HttpRequest,
  type HttpEvent,
  type HttpResponse,
} from '@angular/common/http';
import { Observable, of, throwError } from 'rxjs';
import { workerCache } from '@angular-helpers/worker-http/interceptors';
import { WorkerHttpClient } from './worker-http-client';
import {
  provideWorkerHttpClient,
  withWorkerFallback,
  withWorkerInterceptors,
} from './worker-http-providers';
import { workerHttpResource } from './worker-http-resource';
import {
  WORKER_TARGET,
  WORKER_HTTP_SIGNAL,
  WORKER_HTTP_TIMEOUT,
  WORKER_HTTP_CONTEXT,
} from './worker-http-tokens';

describe('WorkerHttpClient', () => {
  let client: WorkerHttpClient;
  let mockHttpClient: {
    get: ReturnType<typeof vi.fn>;
    post: ReturnType<typeof vi.fn>;
    query: ReturnType<typeof vi.fn>;
    put: ReturnType<typeof vi.fn>;
    patch: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    head: ReturnType<typeof vi.fn>;
    options: ReturnType<typeof vi.fn>;
    request: ReturnType<typeof vi.fn>;
    jsonp: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockHttpClient = {
      get: vi.fn().mockReturnValue(of({ data: 'ok' })),
      post: vi.fn().mockReturnValue(of({ data: 'created' })),
      query: vi.fn().mockReturnValue(of({ data: 'queried' })),
      put: vi.fn().mockReturnValue(of({ data: 'updated' })),
      patch: vi.fn().mockReturnValue(of({ data: 'patched' })),
      delete: vi.fn().mockReturnValue(of({ data: 'deleted' })),
      head: vi.fn().mockReturnValue(of({ data: 'head' })),
      options: vi.fn().mockReturnValue(of({ data: 'options' })),
      request: vi.fn().mockReturnValue(of({ data: 'request' })),
      jsonp: vi.fn().mockReturnValue(of({ data: 'jsonp' })),
    };

    TestBed.configureTestingModule({
      providers: [WorkerHttpClient, { provide: HttpClient, useValue: mockHttpClient }],
    });

    client = TestBed.inject(WorkerHttpClient);
  });

  it('delegates get and sets default null worker context', () => {
    client.get('/api/users').subscribe();

    expect(mockHttpClient.get).toHaveBeenCalledTimes(1);
    const [url, options] = mockHttpClient.get.mock.calls[0];
    expect(url).toBe('/api/users');
    expect(options.context.get(WORKER_TARGET)).toBeNull();
  });

  it('sets worker, signal, and timeout tokens on the HttpContext', () => {
    const controller = new AbortController();
    client
      .get('/api/secure-data', {
        worker: 'crypto-worker',
        signal: controller.signal,
        timeout: 5000,
      })
      .subscribe();

    const [, options] = mockHttpClient.get.mock.calls[0];
    const ctx: HttpContext = options.context;
    expect(ctx.get(WORKER_TARGET)).toBe('crypto-worker');
    expect(ctx.get(WORKER_HTTP_SIGNAL)).toBe(controller.signal);
    expect(ctx.get(WORKER_HTTP_TIMEOUT)).toBe(5000);
  });

  it('preserves existing HttpContext tokens passed by caller without mutating the caller context', () => {
    const customToken = new HttpContextToken<string>(() => 'default');
    const existingCtx = new HttpContext().set(customToken, 'caller-value');
    client
      .post('/api/items', { title: 'Item 1' }, { worker: 'heavy', context: existingCtx })
      .subscribe();

    expect(mockHttpClient.post).toHaveBeenCalledTimes(1);
    const [url, body, options] = mockHttpClient.post.mock.calls[0];
    expect(url).toBe('/api/items');
    expect(body).toEqual({ title: 'Item 1' });
    expect(options.context).not.toBe(existingCtx);
    expect(options.context.get(customToken)).toBe('caller-value');
    expect(options.context.get(WORKER_TARGET)).toBe('heavy');
    expect(existingCtx.has(WORKER_TARGET)).toBe(false);
    expect(existingCtx.get(customToken)).toBe('caller-value');
  });

  it('does not mutate caller HttpContext when setting worker, signal, timeout, and workerContext', () => {
    const customToken = new HttpContextToken<string>(() => 'default');
    const callerCtx = new HttpContext().set(customToken, 'shared');
    const controller = new AbortController();

    client
      .get('/api/data', {
        context: callerCtx,
        worker: 'api',
        signal: controller.signal,
        timeout: 3000,
        workerContext: { traceId: 't-1' },
      })
      .subscribe();

    const [, options] = mockHttpClient.get.mock.calls[0];
    expect(options.context).not.toBe(callerCtx);
    expect(options.context.get(customToken)).toBe('shared');
    expect(options.context.get(WORKER_TARGET)).toBe('api');
    expect(options.context.get(WORKER_HTTP_SIGNAL)).toBe(controller.signal);
    expect(options.context.get(WORKER_HTTP_TIMEOUT)).toBe(3000);
    expect(options.context.get(WORKER_HTTP_CONTEXT)).toEqual({ traceId: 't-1' });

    expect(callerCtx.has(WORKER_TARGET)).toBe(false);
    expect(callerCtx.has(WORKER_HTTP_SIGNAL)).toBe(false);
    expect(callerCtx.has(WORKER_HTTP_TIMEOUT)).toBe(false);
    expect(callerCtx.has(WORKER_HTTP_CONTEXT)).toBe(false);
  });

  it('isolates per-request tokens when reusing a shared HttpContext across requests', () => {
    const customToken = new HttpContextToken<string>(() => 'default');
    const sharedCtx = new HttpContext().set(customToken, 'shared-value');
    const firstController = new AbortController();

    client
      .get('/api/first', {
        context: sharedCtx,
        worker: 'worker-a',
        signal: firstController.signal,
        timeout: 1000,
        workerContext: { requestId: 1 },
      })
      .subscribe();

    client
      .get('/api/second', {
        context: sharedCtx,
        worker: 'worker-b',
      })
      .subscribe();

    const [, firstOptions] = mockHttpClient.get.mock.calls[0];
    const [, secondOptions] = mockHttpClient.get.mock.calls[1];

    expect(firstOptions.context).not.toBe(sharedCtx);
    expect(secondOptions.context).not.toBe(sharedCtx);
    expect(firstOptions.context).not.toBe(secondOptions.context);

    expect(firstOptions.context.get(customToken)).toBe('shared-value');
    expect(firstOptions.context.get(WORKER_TARGET)).toBe('worker-a');
    expect(firstOptions.context.get(WORKER_HTTP_SIGNAL)).toBe(firstController.signal);
    expect(firstOptions.context.get(WORKER_HTTP_TIMEOUT)).toBe(1000);
    expect(firstOptions.context.get(WORKER_HTTP_CONTEXT)).toEqual({ requestId: 1 });

    expect(secondOptions.context.get(customToken)).toBe('shared-value');
    expect(secondOptions.context.get(WORKER_TARGET)).toBe('worker-b');
    expect(secondOptions.context.has(WORKER_HTTP_SIGNAL)).toBe(false);
    expect(secondOptions.context.has(WORKER_HTTP_TIMEOUT)).toBe(false);
    expect(secondOptions.context.has(WORKER_HTTP_CONTEXT)).toBe(false);

    expect(sharedCtx.has(WORKER_TARGET)).toBe(false);
    expect(sharedCtx.has(WORKER_HTTP_SIGNAL)).toBe(false);
    expect(sharedCtx.has(WORKER_HTTP_TIMEOUT)).toBe(false);
    expect(sharedCtx.has(WORKER_HTTP_CONTEXT)).toBe(false);
  });

  it('preserves pre-set WORKER_TARGET on caller HttpContext when options.worker is omitted', () => {
    const existingCtx = new HttpContext().set(WORKER_TARGET, 'pre-set-worker');

    client.get('/api/users', { context: existingCtx }).subscribe();

    const [, options] = mockHttpClient.get.mock.calls[0];
    expect(options.context).not.toBe(existingCtx);
    expect(options.context.get(WORKER_TARGET)).toBe('pre-set-worker');
    expect(existingCtx.get(WORKER_TARGET)).toBe('pre-set-worker');
  });

  it('overrides pre-set WORKER_TARGET with null when worker: null is explicitly passed', () => {
    const existingCtx = new HttpContext().set(WORKER_TARGET, 'pre-set-worker');

    client.get('/api/users', { worker: null, context: existingCtx }).subscribe();

    const [, options] = mockHttpClient.get.mock.calls[0];
    expect(options.context).not.toBe(existingCtx);
    expect(options.context.get(WORKER_TARGET)).toBeNull();
    expect(existingCtx.get(WORKER_TARGET)).toBe('pre-set-worker');
  });

  it('delegates put with correct parameters', () => {
    client.put('/api/items/1', { title: 'Updated' }, { worker: 'w1' }).subscribe();
    expect(mockHttpClient.put).toHaveBeenCalledWith(
      '/api/items/1',
      { title: 'Updated' },
      expect.objectContaining({
        context: expect.any(HttpContext),
      }),
    );
  });

  it('delegates patch with correct parameters', () => {
    client.patch('/api/items/1', { title: 'Patched' }, { worker: 'w2' }).subscribe();
    expect(mockHttpClient.patch).toHaveBeenCalledWith(
      '/api/items/1',
      { title: 'Patched' },
      expect.objectContaining({
        context: expect.any(HttpContext),
      }),
    );
  });

  it('delegates delete with correct parameters', () => {
    client.delete('/api/items/1', { worker: 'w3' }).subscribe();
    expect(mockHttpClient.delete).toHaveBeenCalledWith(
      '/api/items/1',
      expect.objectContaining({
        context: expect.any(HttpContext),
      }),
    );
  });

  it('delegates head with correct parameters', () => {
    client.head('/api/items/1', { worker: 'w4' }).subscribe();
    expect(mockHttpClient.head).toHaveBeenCalledWith(
      '/api/items/1',
      expect.objectContaining({
        context: expect.any(HttpContext),
      }),
    );
  });

  it('delegates query with body and sets WORKER_TARGET context', () => {
    client.query('/api/search', { q: 'angular' }, { worker: 'api' }).subscribe();

    expect(mockHttpClient.query).toHaveBeenCalledTimes(1);
    const [url, body, options] = mockHttpClient.query.mock.calls[0];
    expect(url).toBe('/api/search');
    expect(body).toEqual({ q: 'angular' });
    expect(options.context.get(WORKER_TARGET)).toBe('api');
  });

  it('forwards workerContext and merges with existing WORKER_HTTP_CONTEXT without mutating caller context', () => {
    const initialWorkerContext = {
      traceId: 'abc',
      cacheBypass: false,
    };
    const existingCtx = new HttpContext().set(WORKER_HTTP_CONTEXT, initialWorkerContext);
    client
      .get('/api/users', {
        worker: 'api',
        context: existingCtx,
        workerContext: { cacheBypass: true, retryMaxRetries: 1 },
      })
      .subscribe();

    const [, options] = mockHttpClient.get.mock.calls[0];
    expect(options.workerContext).toBeUndefined();
    expect(options.context).not.toBe(existingCtx);
    expect(options.context.get(WORKER_HTTP_CONTEXT)).not.toBe(initialWorkerContext);
    expect(options.context.get(WORKER_HTTP_CONTEXT)).toEqual({
      traceId: 'abc',
      cacheBypass: true,
      retryMaxRetries: 1,
    });
    expect(existingCtx.get(WORKER_HTTP_CONTEXT)).toBe(initialWorkerContext);
    expect(initialWorkerContext).toEqual({
      traceId: 'abc',
      cacheBypass: false,
    });
  });

  it('delegates options() with WorkerRequestOptions', () => {
    const controller = new AbortController();
    client
      .options('/api/items', {
        worker: 'api',
        signal: controller.signal,
        timeout: 2500,
        workerContext: { cacheBypass: true },
      })
      .subscribe();

    expect(mockHttpClient.options).toHaveBeenCalledTimes(1);
    const [url, options] = mockHttpClient.options.mock.calls[0];
    expect(url).toBe('/api/items');
    expect(options.context.get(WORKER_TARGET)).toBe('api');
    expect(options.context.get(WORKER_HTTP_SIGNAL)).toBe(controller.signal);
    expect(options.context.get(WORKER_HTTP_TIMEOUT)).toBe(2500);
    expect(options.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheBypass: true });
  });

  it('delegates request(method, url, options) and request(HttpRequest)', () => {
    const controller = new AbortController();
    client
      .request('PATCH', '/api/items/1', {
        body: { title: 'Updated' },
        worker: 'api',
        signal: controller.signal,
        timeout: 1000,
        workerContext: { retryBypass: true },
      })
      .subscribe();

    expect(mockHttpClient.request).toHaveBeenCalledTimes(1);
    const [method, url, options] = mockHttpClient.request.mock.calls[0];
    expect(method).toBe('PATCH');
    expect(url).toBe('/api/items/1');
    expect(options.body).toEqual({ title: 'Updated' });
    expect(options.context.get(WORKER_TARGET)).toBe('api');
    expect(options.context.get(WORKER_HTTP_SIGNAL)).toBe(controller.signal);
    expect(options.context.get(WORKER_HTTP_TIMEOUT)).toBe(1000);
    expect(options.context.get(WORKER_HTTP_CONTEXT)).toEqual({ retryBypass: true });

    const rawReq = new HttpRequest('GET', '/api/raw');
    client.request(rawReq).subscribe();
    expect(mockHttpClient.request).toHaveBeenCalledTimes(2);
    expect(mockHttpClient.request.mock.calls[1]).toEqual([rawReq]);
  });

  it('delegates jsonp() directly to HttpClient.jsonp() on the main thread', () => {
    client.jsonp<{ ok: boolean }>('https://example.com/feed', 'callback').subscribe();

    expect(mockHttpClient.jsonp).toHaveBeenCalledTimes(1);
    expect(mockHttpClient.jsonp).toHaveBeenCalledWith('https://example.com/feed', 'callback');
  });

  it('throws a descriptive error when HttpClient.query is unavailable (Angular 20/21)', () => {
    TestBed.resetTestingModule();
    const legacyHttpClient = {
      get: mockHttpClient.get,
      post: mockHttpClient.post,
      put: mockHttpClient.put,
      patch: mockHttpClient.patch,
      delete: mockHttpClient.delete,
      head: mockHttpClient.head,
    };

    TestBed.configureTestingModule({
      providers: [WorkerHttpClient, { provide: HttpClient, useValue: legacyHttpClient }],
    });

    const legacyClient = TestBed.inject(WorkerHttpClient);
    expect(() => legacyClient.query('/api/search', { q: 'angular' })).toThrow(
      /WorkerHttpClient\.query\(\) requires Angular 22 or newer/,
    );
  });

  it('provides full TypeScript overloads for observe x responseType across all HTTP methods', () => {
    interface User {
      id: number;
    }

    // get
    expectTypeOf(client.get<User>('/u')).toEqualTypeOf<Observable<User>>();
    expectTypeOf(client.get<User>('/u', { observe: 'body', responseType: 'json' })).toEqualTypeOf<
      Observable<User>
    >();
    expectTypeOf(client.get('/u', { responseType: 'text' })).toEqualTypeOf<Observable<string>>();
    expectTypeOf(client.get('/u', { responseType: 'blob' })).toEqualTypeOf<Observable<Blob>>();
    expectTypeOf(client.get('/u', { responseType: 'arraybuffer' })).toEqualTypeOf<
      Observable<ArrayBuffer>
    >();
    expectTypeOf(client.get<User>('/u', { observe: 'response' })).toEqualTypeOf<
      Observable<HttpResponse<User>>
    >();
    expectTypeOf(client.get('/u', { observe: 'response', responseType: 'text' })).toEqualTypeOf<
      Observable<HttpResponse<string>>
    >();
    expectTypeOf(client.get('/u', { observe: 'response', responseType: 'blob' })).toEqualTypeOf<
      Observable<HttpResponse<Blob>>
    >();
    expectTypeOf(
      client.get('/u', { observe: 'response', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpResponse<ArrayBuffer>>>();
    expectTypeOf(client.get<User>('/u', { observe: 'events' })).toEqualTypeOf<
      Observable<HttpEvent<User>>
    >();
    expectTypeOf(client.get('/u', { observe: 'events', responseType: 'text' })).toEqualTypeOf<
      Observable<HttpEvent<string>>
    >();
    expectTypeOf(client.get('/u', { observe: 'events', responseType: 'blob' })).toEqualTypeOf<
      Observable<HttpEvent<Blob>>
    >();
    expectTypeOf(
      client.get('/u', { observe: 'events', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpEvent<ArrayBuffer>>>();

    // post
    expectTypeOf(client.post<User>('/u', {})).toEqualTypeOf<Observable<User>>();
    expectTypeOf(client.post('/u', {}, { responseType: 'text' })).toEqualTypeOf<
      Observable<string>
    >();
    expectTypeOf(client.post('/u', {}, { responseType: 'blob' })).toEqualTypeOf<Observable<Blob>>();
    expectTypeOf(client.post('/u', {}, { responseType: 'arraybuffer' })).toEqualTypeOf<
      Observable<ArrayBuffer>
    >();
    expectTypeOf(client.post<User>('/u', {}, { observe: 'response' })).toEqualTypeOf<
      Observable<HttpResponse<User>>
    >();
    expectTypeOf(
      client.post('/u', {}, { observe: 'response', responseType: 'text' }),
    ).toEqualTypeOf<Observable<HttpResponse<string>>>();
    expectTypeOf(
      client.post('/u', {}, { observe: 'response', responseType: 'blob' }),
    ).toEqualTypeOf<Observable<HttpResponse<Blob>>>();
    expectTypeOf(
      client.post('/u', {}, { observe: 'response', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpResponse<ArrayBuffer>>>();
    expectTypeOf(client.post<User>('/u', {}, { observe: 'events' })).toEqualTypeOf<
      Observable<HttpEvent<User>>
    >();
    expectTypeOf(client.post('/u', {}, { observe: 'events', responseType: 'text' })).toEqualTypeOf<
      Observable<HttpEvent<string>>
    >();
    expectTypeOf(client.post('/u', {}, { observe: 'events', responseType: 'blob' })).toEqualTypeOf<
      Observable<HttpEvent<Blob>>
    >();
    expectTypeOf(
      client.post('/u', {}, { observe: 'events', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpEvent<ArrayBuffer>>>();

    // put
    expectTypeOf(client.put<User>('/u', {})).toEqualTypeOf<Observable<User>>();
    expectTypeOf(client.put('/u', {}, { responseType: 'text' })).toEqualTypeOf<
      Observable<string>
    >();
    expectTypeOf(client.put('/u', {}, { responseType: 'blob' })).toEqualTypeOf<Observable<Blob>>();
    expectTypeOf(client.put('/u', {}, { responseType: 'arraybuffer' })).toEqualTypeOf<
      Observable<ArrayBuffer>
    >();
    expectTypeOf(client.put<User>('/u', {}, { observe: 'response' })).toEqualTypeOf<
      Observable<HttpResponse<User>>
    >();
    expectTypeOf(client.put('/u', {}, { observe: 'response', responseType: 'text' })).toEqualTypeOf<
      Observable<HttpResponse<string>>
    >();
    expectTypeOf(client.put('/u', {}, { observe: 'response', responseType: 'blob' })).toEqualTypeOf<
      Observable<HttpResponse<Blob>>
    >();
    expectTypeOf(
      client.put('/u', {}, { observe: 'response', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpResponse<ArrayBuffer>>>();
    expectTypeOf(client.put<User>('/u', {}, { observe: 'events' })).toEqualTypeOf<
      Observable<HttpEvent<User>>
    >();
    expectTypeOf(client.put('/u', {}, { observe: 'events', responseType: 'text' })).toEqualTypeOf<
      Observable<HttpEvent<string>>
    >();
    expectTypeOf(client.put('/u', {}, { observe: 'events', responseType: 'blob' })).toEqualTypeOf<
      Observable<HttpEvent<Blob>>
    >();
    expectTypeOf(
      client.put('/u', {}, { observe: 'events', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpEvent<ArrayBuffer>>>();

    // patch
    expectTypeOf(client.patch<User>('/u', {})).toEqualTypeOf<Observable<User>>();
    expectTypeOf(client.patch('/u', {}, { responseType: 'text' })).toEqualTypeOf<
      Observable<string>
    >();
    expectTypeOf(client.patch('/u', {}, { responseType: 'blob' })).toEqualTypeOf<
      Observable<Blob>
    >();
    expectTypeOf(client.patch('/u', {}, { responseType: 'arraybuffer' })).toEqualTypeOf<
      Observable<ArrayBuffer>
    >();
    expectTypeOf(client.patch<User>('/u', {}, { observe: 'response' })).toEqualTypeOf<
      Observable<HttpResponse<User>>
    >();
    expectTypeOf(
      client.patch('/u', {}, { observe: 'response', responseType: 'text' }),
    ).toEqualTypeOf<Observable<HttpResponse<string>>>();
    expectTypeOf(
      client.patch('/u', {}, { observe: 'response', responseType: 'blob' }),
    ).toEqualTypeOf<Observable<HttpResponse<Blob>>>();
    expectTypeOf(
      client.patch('/u', {}, { observe: 'response', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpResponse<ArrayBuffer>>>();
    expectTypeOf(client.patch<User>('/u', {}, { observe: 'events' })).toEqualTypeOf<
      Observable<HttpEvent<User>>
    >();
    expectTypeOf(client.patch('/u', {}, { observe: 'events', responseType: 'text' })).toEqualTypeOf<
      Observable<HttpEvent<string>>
    >();
    expectTypeOf(client.patch('/u', {}, { observe: 'events', responseType: 'blob' })).toEqualTypeOf<
      Observable<HttpEvent<Blob>>
    >();
    expectTypeOf(
      client.patch('/u', {}, { observe: 'events', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpEvent<ArrayBuffer>>>();

    // delete
    expectTypeOf(client.delete<User>('/u')).toEqualTypeOf<Observable<User>>();
    expectTypeOf(client.delete('/u', { responseType: 'text' })).toEqualTypeOf<Observable<string>>();
    expectTypeOf(client.delete('/u', { responseType: 'blob' })).toEqualTypeOf<Observable<Blob>>();
    expectTypeOf(client.delete('/u', { responseType: 'arraybuffer' })).toEqualTypeOf<
      Observable<ArrayBuffer>
    >();
    expectTypeOf(client.delete<User>('/u', { observe: 'response' })).toEqualTypeOf<
      Observable<HttpResponse<User>>
    >();
    expectTypeOf(client.delete('/u', { observe: 'response', responseType: 'text' })).toEqualTypeOf<
      Observable<HttpResponse<string>>
    >();
    expectTypeOf(client.delete('/u', { observe: 'response', responseType: 'blob' })).toEqualTypeOf<
      Observable<HttpResponse<Blob>>
    >();
    expectTypeOf(
      client.delete('/u', { observe: 'response', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpResponse<ArrayBuffer>>>();
    expectTypeOf(client.delete<User>('/u', { observe: 'events' })).toEqualTypeOf<
      Observable<HttpEvent<User>>
    >();
    expectTypeOf(client.delete('/u', { observe: 'events', responseType: 'text' })).toEqualTypeOf<
      Observable<HttpEvent<string>>
    >();
    expectTypeOf(client.delete('/u', { observe: 'events', responseType: 'blob' })).toEqualTypeOf<
      Observable<HttpEvent<Blob>>
    >();
    expectTypeOf(
      client.delete('/u', { observe: 'events', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpEvent<ArrayBuffer>>>();

    // head
    expectTypeOf(client.head<User>('/u')).toEqualTypeOf<Observable<User>>();
    expectTypeOf(client.head('/u', { responseType: 'text' })).toEqualTypeOf<Observable<string>>();
    expectTypeOf(client.head('/u', { responseType: 'blob' })).toEqualTypeOf<Observable<Blob>>();
    expectTypeOf(client.head('/u', { responseType: 'arraybuffer' })).toEqualTypeOf<
      Observable<ArrayBuffer>
    >();
    expectTypeOf(client.head<User>('/u', { observe: 'response' })).toEqualTypeOf<
      Observable<HttpResponse<User>>
    >();
    expectTypeOf(client.head('/u', { observe: 'response', responseType: 'text' })).toEqualTypeOf<
      Observable<HttpResponse<string>>
    >();
    expectTypeOf(client.head('/u', { observe: 'response', responseType: 'blob' })).toEqualTypeOf<
      Observable<HttpResponse<Blob>>
    >();
    expectTypeOf(
      client.head('/u', { observe: 'response', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpResponse<ArrayBuffer>>>();
    expectTypeOf(client.head<User>('/u', { observe: 'events' })).toEqualTypeOf<
      Observable<HttpEvent<User>>
    >();
    expectTypeOf(client.head('/u', { observe: 'events', responseType: 'text' })).toEqualTypeOf<
      Observable<HttpEvent<string>>
    >();
    expectTypeOf(client.head('/u', { observe: 'events', responseType: 'blob' })).toEqualTypeOf<
      Observable<HttpEvent<Blob>>
    >();
    expectTypeOf(
      client.head('/u', { observe: 'events', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpEvent<ArrayBuffer>>>();

    // query
    expectTypeOf(client.query<User>('/u', {})).toEqualTypeOf<Observable<User>>();
    expectTypeOf(client.query('/u', {}, { responseType: 'text' })).toEqualTypeOf<
      Observable<string>
    >();
    expectTypeOf(client.query('/u', {}, { responseType: 'blob' })).toEqualTypeOf<
      Observable<Blob>
    >();
    expectTypeOf(client.query('/u', {}, { responseType: 'arraybuffer' })).toEqualTypeOf<
      Observable<ArrayBuffer>
    >();
    expectTypeOf(client.query<User>('/u', {}, { observe: 'response' })).toEqualTypeOf<
      Observable<HttpResponse<User>>
    >();
    expectTypeOf(
      client.query('/u', {}, { observe: 'response', responseType: 'text' }),
    ).toEqualTypeOf<Observable<HttpResponse<string>>>();
    expectTypeOf(
      client.query('/u', {}, { observe: 'response', responseType: 'blob' }),
    ).toEqualTypeOf<Observable<HttpResponse<Blob>>>();
    expectTypeOf(
      client.query('/u', {}, { observe: 'response', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpResponse<ArrayBuffer>>>();
    expectTypeOf(client.query<User>('/u', {}, { observe: 'events' })).toEqualTypeOf<
      Observable<HttpEvent<User>>
    >();
    expectTypeOf(client.query('/u', {}, { observe: 'events', responseType: 'text' })).toEqualTypeOf<
      Observable<HttpEvent<string>>
    >();
    expectTypeOf(client.query('/u', {}, { observe: 'events', responseType: 'blob' })).toEqualTypeOf<
      Observable<HttpEvent<Blob>>
    >();
    expectTypeOf(
      client.query('/u', {}, { observe: 'events', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpEvent<ArrayBuffer>>>();

    // options
    expectTypeOf(client.options<User>('/u')).toEqualTypeOf<Observable<User>>();
    expectTypeOf(client.options('/u', { responseType: 'text' })).toEqualTypeOf<
      Observable<string>
    >();
    expectTypeOf(client.options('/u', { responseType: 'blob' })).toEqualTypeOf<Observable<Blob>>();
    expectTypeOf(client.options('/u', { responseType: 'arraybuffer' })).toEqualTypeOf<
      Observable<ArrayBuffer>
    >();
    expectTypeOf(client.options<User>('/u', { observe: 'response' })).toEqualTypeOf<
      Observable<HttpResponse<User>>
    >();
    expectTypeOf(client.options('/u', { observe: 'response', responseType: 'text' })).toEqualTypeOf<
      Observable<HttpResponse<string>>
    >();
    expectTypeOf(client.options('/u', { observe: 'response', responseType: 'blob' })).toEqualTypeOf<
      Observable<HttpResponse<Blob>>
    >();
    expectTypeOf(
      client.options('/u', { observe: 'response', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpResponse<ArrayBuffer>>>();
    expectTypeOf(client.options<User>('/u', { observe: 'events' })).toEqualTypeOf<
      Observable<HttpEvent<User>>
    >();
    expectTypeOf(client.options('/u', { observe: 'events', responseType: 'text' })).toEqualTypeOf<
      Observable<HttpEvent<string>>
    >();
    expectTypeOf(client.options('/u', { observe: 'events', responseType: 'blob' })).toEqualTypeOf<
      Observable<HttpEvent<Blob>>
    >();
    expectTypeOf(
      client.options('/u', { observe: 'events', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpEvent<ArrayBuffer>>>();

    // request
    expectTypeOf(client.request<User>(new HttpRequest('GET', '/u'))).toEqualTypeOf<
      Observable<HttpEvent<User>>
    >();
    expectTypeOf(client.request<User>('GET', '/u')).toEqualTypeOf<Observable<User>>();
    expectTypeOf(client.request('GET', '/u', { responseType: 'text' })).toEqualTypeOf<
      Observable<string>
    >();
    expectTypeOf(client.request('GET', '/u', { responseType: 'blob' })).toEqualTypeOf<
      Observable<Blob>
    >();
    expectTypeOf(client.request('GET', '/u', { responseType: 'arraybuffer' })).toEqualTypeOf<
      Observable<ArrayBuffer>
    >();
    expectTypeOf(client.request<User>('GET', '/u', { observe: 'response' })).toEqualTypeOf<
      Observable<HttpResponse<User>>
    >();
    expectTypeOf(
      client.request('GET', '/u', { observe: 'response', responseType: 'text' }),
    ).toEqualTypeOf<Observable<HttpResponse<string>>>();
    expectTypeOf(
      client.request('GET', '/u', { observe: 'response', responseType: 'blob' }),
    ).toEqualTypeOf<Observable<HttpResponse<Blob>>>();
    expectTypeOf(
      client.request('GET', '/u', { observe: 'response', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpResponse<ArrayBuffer>>>();
    expectTypeOf(client.request<User>('GET', '/u', { observe: 'events' })).toEqualTypeOf<
      Observable<HttpEvent<User>>
    >();
    expectTypeOf(
      client.request('GET', '/u', { observe: 'events', responseType: 'text' }),
    ).toEqualTypeOf<Observable<HttpEvent<string>>>();
    expectTypeOf(
      client.request('GET', '/u', { observe: 'events', responseType: 'blob' }),
    ).toEqualTypeOf<Observable<HttpEvent<Blob>>>();
    expectTypeOf(
      client.request('GET', '/u', { observe: 'events', responseType: 'arraybuffer' }),
    ).toEqualTypeOf<Observable<HttpEvent<ArrayBuffer>>>();

    // jsonp
    expectTypeOf(client.jsonp<User>('/u', 'cb')).toEqualTypeOf<Observable<User>>();

    expect(mockHttpClient.get).toHaveBeenCalledTimes(13);
    expect(mockHttpClient.post).toHaveBeenCalledTimes(12);
    expect(mockHttpClient.put).toHaveBeenCalledTimes(12);
    expect(mockHttpClient.patch).toHaveBeenCalledTimes(12);
    expect(mockHttpClient.delete).toHaveBeenCalledTimes(12);
    expect(mockHttpClient.head).toHaveBeenCalledTimes(12);
    expect(mockHttpClient.query).toHaveBeenCalledTimes(12);
    expect(mockHttpClient.options).toHaveBeenCalledTimes(12);
    expect(mockHttpClient.request).toHaveBeenCalledTimes(13);
    expect(mockHttpClient.jsonp).toHaveBeenCalledTimes(1);
  });

  describe('prefetch()', () => {
    it('dispatches GET with worker, timeout, signal, params, headers, workerContext, and context without mutating caller context', async () => {
      const customToken = new HttpContextToken<string>(() => 'default');
      const callerCtx = new HttpContext().set(customToken, 'prefetch-caller');
      const controller = new AbortController();
      const params = new HttpParams().set('page', '2');
      const headers = new HttpHeaders({ 'X-Prefetch': '1' });

      const result = await client.prefetch('/api/items', {
        worker: 'http',
        timeout: 4000,
        signal: controller.signal,
        params,
        headers,
        workerContext: { cacheTags: ['items'] },
        context: callerCtx,
      });

      expect(result).toBeUndefined();
      expect(mockHttpClient.get).toHaveBeenCalledTimes(1);
      const [url, options] = mockHttpClient.get.mock.calls[0];
      expect(url).toBe('/api/items');
      expect(options.params).toBe(params);
      expect(options.headers).toBe(headers);
      expect(options.context).not.toBe(callerCtx);
      expect(options.context.get(customToken)).toBe('prefetch-caller');
      expect(options.context.get(WORKER_TARGET)).toBe('http');
      expect(options.context.get(WORKER_HTTP_TIMEOUT)).toBe(4000);
      expect(options.context.get(WORKER_HTTP_SIGNAL)).toBe(controller.signal);
      expect(options.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheTags: ['items'] });

      // Caller context must not be mutated
      expect(callerCtx.has(WORKER_TARGET)).toBe(false);
      expect(callerCtx.has(WORKER_HTTP_TIMEOUT)).toBe(false);
      expect(callerCtx.has(WORKER_HTTP_SIGNAL)).toBe(false);
      expect(callerCtx.has(WORKER_HTTP_CONTEXT)).toBe(false);
    });

    it('swallows HTTP errors and resolves to undefined without unhandled rejection', async () => {
      mockHttpClient.get.mockReturnValueOnce(
        throwError(() => new HttpErrorResponse({ status: 503, statusText: 'Service Unavailable' })),
      );

      await expect(client.prefetch('/api/flaky', { worker: 'http' })).resolves.toBeUndefined();
    });

    it('swallows synchronous errors thrown by HttpClient.get()', async () => {
      mockHttpClient.get.mockImplementationOnce(() => {
        throw new Error('sync failure');
      });

      await expect(client.prefetch('/api/sync-error')).resolves.toBeUndefined();
    });

    it('resolves cleanly without dispatching when AbortSignal is already aborted', async () => {
      const controller = new AbortController();
      controller.abort();

      await expect(
        client.prefetch('/api/aborted', { signal: controller.signal }),
      ).resolves.toBeUndefined();
      expect(mockHttpClient.get).not.toHaveBeenCalled();
    });

    it('unsubscribes and resolves to undefined when AbortSignal aborts mid-flight', async () => {
      let unsubscribed = false;
      const pending$ = new Observable((subscriber) => {
        return () => {
          unsubscribed = true;
          subscriber.complete();
        };
      });
      mockHttpClient.get.mockReturnValueOnce(pending$);

      const controller = new AbortController();
      const promise = client.prefetch('/api/slow', { signal: controller.signal });
      expect(mockHttpClient.get).toHaveBeenCalledTimes(1);

      controller.abort();
      await expect(promise).resolves.toBeUndefined();
      expect(unsubscribed).toBe(true);
    });

    it('skips prefetching on SSR (isPlatformServer) and resolves immediately', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          WorkerHttpClient,
          { provide: HttpClient, useValue: mockHttpClient },
          { provide: PLATFORM_ID, useValue: 'server' },
        ],
      });
      const serverClient = TestBed.inject(WorkerHttpClient);

      await expect(serverClient.prefetch('/api/ssr')).resolves.toBeUndefined();
      expect(mockHttpClient.get).not.toHaveBeenCalled();
    });

    it('warms cache and deduplicates concurrent in-flight requests with workerHttpResource', async () => {
      const originalWorker = globalThis.Worker;
      const originalFetch = globalThis.fetch;
      let fetchCalls = 0;
      const pendingFetches: Array<{
        url: string;
        resolve: (resp: Response) => void;
      }> = [];

      // Force main-thread fallback so cacheInterceptor runs in-process deterministically
      Object.defineProperty(globalThis, 'Worker', { value: undefined, configurable: true });
      Object.defineProperty(globalThis, 'fetch', {
        value: vi.fn((input: string | URL | Request) => {
          fetchCalls++;
          const url =
            typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
          return new Promise<Response>((resolve) => {
            pendingFetches.push({ url, resolve });
          });
        }),
        configurable: true,
      });

      try {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
          providers: [
            provideWorkerHttpClient(
              withWorkerFallback('main-thread'),
              withWorkerInterceptors([workerCache({ ttl: 60_000, deduplicate: true })]),
            ),
          ],
        });

        const workerClient = TestBed.inject(WorkerHttpClient);
        const appRef = TestBed.inject(ApplicationRef);

        // 1. Completed prefetch populates cache for subsequent workerHttpResource
        const prefetch1 = workerClient.prefetch('/api/items', {
          params: { page: 2, sort: 'asc' },
        });
        await Promise.resolve();
        expect(fetchCalls).toBe(1);
        pendingFetches.shift()!.resolve(
          new Response(JSON.stringify({ page: 2 }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        );
        await prefetch1;

        const cachedResource = TestBed.runInInjectionContext(() =>
          workerHttpResource<{ page: number }>(() => ({
            url: '/api/items',
            params: { sort: 'asc', page: 2 },
          })),
        );
        TestBed.tick();
        await appRef.whenStable();
        expect(cachedResource.value()).toEqual({ page: 2 });
        expect(fetchCalls).toBe(1); // Served from cache, no second network fetch

        // 2. Concurrent workerHttpResource joins an in-flight prefetch via deduplication
        const prefetch2 = workerClient.prefetch('/api/items', { params: { page: 3 } });
        const joinedResource = TestBed.runInInjectionContext(() =>
          workerHttpResource<{ page: number }>(() => ({
            url: '/api/items',
            params: { page: 3 },
          })),
        );
        TestBed.tick();
        await Promise.resolve();
        expect(fetchCalls).toBe(2); // Single network fetch shared by prefetch + resource

        pendingFetches.shift()!.resolve(
          new Response(JSON.stringify({ page: 3 }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        );
        await prefetch2;
        await appRef.whenStable();
        expect(joinedResource.value()).toEqual({ page: 3 });
        expect(fetchCalls).toBe(2);
      } finally {
        Object.defineProperty(globalThis, 'Worker', { value: originalWorker, configurable: true });
        Object.defineProperty(globalThis, 'fetch', { value: originalFetch, configurable: true });
      }
    });
  });
});
