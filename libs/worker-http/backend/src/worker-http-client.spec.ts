import '@angular/compiler';
import { describe, it, expect, expectTypeOf, vi, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  HttpClient,
  HttpContext,
  HttpContextToken,
  HttpRequest,
  type HttpEvent,
  type HttpResponse,
} from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { WorkerHttpClient } from './worker-http-client';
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
});
