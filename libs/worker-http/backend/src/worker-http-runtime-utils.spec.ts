import {
  HttpErrorResponse,
  HttpEventType,
  HttpHeaders,
  HttpRequest,
  HttpResponse,
  type HttpEvent,
} from '@angular/common/http';
import { describe, expect, it, vi } from 'vitest';
import type { WorkerInterceptorSpec } from '@angular-helpers/worker-http/interceptors';

import {
  createAbortError,
  createAbortHttpError,
  createSerializableResponseObserver,
  createTelemetryEmitter,
  extractHttpHeaders,
  isBinaryOrFormBody,
  normalizeHttpError,
  now,
  resolveInterceptorSpecs,
  sanitizeCacheInvalidationFilter,
} from './worker-http-runtime-utils';
import type { SerializableResponse } from './worker-http-backend.types';
import type {
  WorkerHttpErrorEvent,
  WorkerHttpRequestEvent,
  WorkerHttpResponseEvent,
  WorkerHttpTelemetry,
} from './worker-http-telemetry';

describe('worker-http-runtime-utils', () => {
  describe('now', () => {
    it('returns a finite numeric timestamp', () => {
      expect(typeof now()).toBe('number');
      expect(Number.isFinite(now())).toBe(true);
    });
  });

  describe('abort and error normalization helpers', () => {
    const req = new HttpRequest('GET', '/api/items', { params: undefined });

    it('uses signal.reason when provided to createAbortError', () => {
      const controller = new AbortController();
      const reason = new Error('custom-abort');
      controller.abort(reason);
      expect(createAbortError(controller.signal)).toBe(reason);
    });

    it('creates a WorkerHttpAbortError when no signal reason is provided', () => {
      const err = createAbortError() as Error;
      expect(err).toBeInstanceOf(Error);
      expect(err.name).toBe('WorkerHttpAbortError');
    });

    it('builds an HttpErrorResponse with status 0 for createAbortHttpError', () => {
      const httpErr = createAbortHttpError(req);
      expect(httpErr).toBeInstanceOf(HttpErrorResponse);
      expect(httpErr.status).toBe(0);
      expect(httpErr.statusText).toBe('Request Aborted');
      expect(httpErr.url).toBe('/api/items');
    });

    it('normalizes timeout, abort, generic, and HttpErrorResponse errors', () => {
      const existing = new HttpErrorResponse({ status: 404, statusText: 'Not Found' });
      expect(normalizeHttpError(existing, req)).toBe(existing);

      const timeoutErr = Object.assign(new Error('timed out'), { name: 'WorkerHttpTimeoutError' });
      expect(normalizeHttpError(timeoutErr, req).statusText).toBe('Gateway Timeout');

      const abortErr = Object.assign(new Error('aborted'), { name: 'AbortError' });
      expect(normalizeHttpError(abortErr, req).statusText).toBe('Request Aborted');

      const genericErr = normalizeHttpError(new Error('boom'), req);
      expect(genericErr.status).toBe(0);
      expect(genericErr.statusText).toBe('Worker Error');
    });
  });

  describe('extractHttpHeaders', () => {
    it('normalizes header names to lowercase arrays', () => {
      const headers = new HttpHeaders({ 'X-Custom': 'a', 'Content-Type': 'application/json' });
      expect(extractHttpHeaders(headers)).toEqual({
        'x-custom': ['a'],
        'content-type': ['application/json'],
      });
    });
  });

  describe('isBinaryOrFormBody', () => {
    it('detects binary and form bodies in standard environments', () => {
      expect(isBinaryOrFormBody(new ArrayBuffer(4))).toBe(true);
      expect(isBinaryOrFormBody(new Uint8Array([1, 2]))).toBe(true);
      expect(isBinaryOrFormBody(new Blob(['hi']))).toBe(true);
      expect(isBinaryOrFormBody(new URLSearchParams('a=1'))).toBe(true);
      expect(isBinaryOrFormBody(new FormData())).toBe(true);
      expect(isBinaryOrFormBody({ plain: true })).toBe(false);
      expect(isBinaryOrFormBody('text')).toBe(false);
      expect(isBinaryOrFormBody(null)).toBe(false);
    });

    it('guards Blob, URLSearchParams, and FormData with typeof checks for SSR', () => {
      vi.stubGlobal('Blob', undefined);
      vi.stubGlobal('URLSearchParams', undefined);
      vi.stubGlobal('FormData', undefined);
      try {
        expect(isBinaryOrFormBody({ hello: 'ssr' })).toBe(false);
        expect(isBinaryOrFormBody(new ArrayBuffer(8))).toBe(true);
        expect(isBinaryOrFormBody(new Uint8Array(2))).toBe(true);
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  describe('sanitizeCacheInvalidationFilter', () => {
    it('uses the provided error prefix on invalid inputs and returns sanitized + compiled', () => {
      expect(() =>
        sanitizeCacheInvalidationFilter(null as never, '[WorkerHttpTestingBackend]'),
      ).toThrow('[WorkerHttpTestingBackend] Cache invalidation filter must be a plain object.');

      expect(() =>
        sanitizeCacheInvalidationFilter(
          { urlPattern: /users/ as unknown as string },
          '[WorkerHttpBackend]',
        ),
      ).toThrow(
        '[WorkerHttpBackend] Cache invalidation filter field "urlPattern" cannot be a RegExp',
      );

      expect(() =>
        sanitizeCacheInvalidationFilter(
          { tags: 'not-an-array' as unknown as string[] },
          '[WorkerHttpTestingBackend]',
        ),
      ).toThrow(
        '[WorkerHttpTestingBackend] Cache invalidation filter field "tags" must be an array of strings.',
      );

      const { sanitized, compiled } = sanitizeCacheInvalidationFilter(
        { urlPrefix: '/api', tags: ['users'] },
        '[WorkerHttpTestingBackend]',
      );
      expect(sanitized).toEqual({ urlPrefix: '/api', tags: ['users'] });
      expect(compiled).toBeDefined();
    });
  });

  describe('resolveInterceptorSpecs', () => {
    const wildcardSpec = { kind: 'logging' } as unknown as WorkerInterceptorSpec;
    const workerSpec = { kind: 'retry' } as unknown as WorkerInterceptorSpec;

    it('merges wildcard and worker-specific specs in order', () => {
      expect(resolveInterceptorSpecs({ '*': [wildcardSpec], api: [workerSpec] }, 'api')).toEqual([
        wildcardSpec,
        workerSpec,
      ]);
      expect(resolveInterceptorSpecs({ '*': [wildcardSpec], api: [workerSpec] }, null)).toEqual([
        wildcardSpec,
      ]);
      expect(resolveInterceptorSpecs({ api: [workerSpec] }, 'api')).toEqual([workerSpec]);
      expect(resolveInterceptorSpecs({ '*': [wildcardSpec] }, 'other')).toEqual([wildcardSpec]);
    });
  });

  describe('createSerializableResponseObserver', () => {
    const nextReq = new HttpRequest('GET', '/api/data');

    it('resolves HttpResponse and forwards non-terminal events', () => {
      const forwarded: HttpEvent<unknown>[] = [];
      let resolved: SerializableResponse | undefined;
      const obs = createSerializableResponseObserver({
        nextReq,
        isCancelled: () => false,
        onNonTerminalEvent: (event) => forwarded.push(event),
        emptyResponseErrorMessage: 'empty',
        resolve: (res) => {
          resolved = res;
        },
        reject: vi.fn(),
      });

      obs.next({ type: HttpEventType.Sent });
      obs.next(
        new HttpResponse({
          body: { ok: true },
          status: 200,
          statusText: 'OK',
          headers: new HttpHeaders({ 'X-Test': '1' }),
          url: '/api/data',
        }),
      );

      expect(forwarded).toEqual([{ type: HttpEventType.Sent }]);
      expect(resolved).toEqual({
        status: 200,
        statusText: 'OK',
        headers: { 'x-test': ['1'] },
        body: { ok: true },
        url: '/api/data',
        ok: true,
      });
    });

    it('resolves HTTP errors with status > 0 and rejects network errors or empty completion', () => {
      let resolved: SerializableResponse | undefined;
      const rejectHttp = vi.fn();
      const httpObs = createSerializableResponseObserver({
        nextReq,
        isCancelled: () => false,
        onNonTerminalEvent: vi.fn(),
        emptyResponseErrorMessage: 'empty',
        resolve: (res) => {
          resolved = res;
        },
        reject: rejectHttp,
      });
      httpObs.error(
        new HttpErrorResponse({
          error: 'bad',
          status: 500,
          statusText: 'Server Error',
          url: '/api/data',
        }),
      );
      expect(resolved?.status).toBe(500);
      expect(resolved?.ok).toBe(false);
      expect(rejectHttp).not.toHaveBeenCalled();

      const rejectNetwork = vi.fn();
      const netObs = createSerializableResponseObserver({
        nextReq,
        isCancelled: () => false,
        onNonTerminalEvent: vi.fn(),
        emptyResponseErrorMessage: 'empty',
        resolve: vi.fn(),
        reject: rejectNetwork,
      });
      const netErr = new HttpErrorResponse({ status: 0, statusText: 'Unknown Error' });
      netObs.error(netErr);
      expect(rejectNetwork).toHaveBeenCalledWith(netErr);

      const rejectEmpty = vi.fn();
      const emptyObs = createSerializableResponseObserver({
        nextReq,
        isCancelled: () => false,
        onNonTerminalEvent: vi.fn(),
        emptyResponseErrorMessage: '[Test] empty response',
        resolve: vi.fn(),
        reject: rejectEmpty,
      });
      emptyObs.complete();
      expect(rejectEmpty).toHaveBeenCalledWith(new Error('[Test] empty response'));
    });
  });

  describe('createTelemetryEmitter', () => {
    const req = new HttpRequest('GET', '/api/telemetry');

    it('uses configured requestIdPrefix and logPrefix and swallows throwing subscribers', () => {
      const requests: WorkerHttpRequestEvent[] = [];
      const responses: WorkerHttpResponseEvent[] = [];
      const errors: WorkerHttpErrorEvent[] = [];
      const throwingSubscriber: WorkerHttpTelemetry = {
        onRequest: () => {
          throw new Error('subscriber-crash');
        },
      };
      const recordingSubscriber: WorkerHttpTelemetry = {
        onRequest: (e) => requests.push(e),
        onResponse: (e) => responses.push(e),
        onError: (e) => errors.push(e),
      };

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        const emitter = createTelemetryEmitter({
          subscribers: [throwingSubscriber, recordingSubscriber],
          requestIdPrefix: 'whttp-custom',
          logPrefix: '[CustomBackend]',
        });

        const base = emitter.buildEventBase(req, 'api', 'worker');
        expect(base.requestId).toMatch(/^whttp-custom-/);

        emitter.emitRequest(base);
        emitter.emitResponse(base, 200);
        emitter.emitError(base, new Error('fail'));

        expect(requests).toHaveLength(1);
        expect(responses).toHaveLength(1);
        expect(responses[0].status).toBe(200);
        expect(errors).toHaveLength(1);
        expect(errorSpy).toHaveBeenCalledWith(
          '[CustomBackend] telemetry subscriber threw:',
          expect.any(Error),
        );
      } finally {
        errorSpy.mockRestore();
      }
    });
  });
});
