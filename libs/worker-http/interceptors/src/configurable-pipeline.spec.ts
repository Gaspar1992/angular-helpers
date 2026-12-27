import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  __clearCustomRegistry,
  createConfigurableWorkerPipeline,
  registerInterceptor,
  resolveSpec,
} from './configurable-pipeline';
import type { WorkerInterceptorSpec } from './interceptor-spec.types';
import type { WorkerInterceptorFn } from './worker-interceptor.types';

describe('resolveSpec', () => {
  afterEach(() => {
    __clearCustomRegistry();
  });

  it('resolves built-in specs to functions', () => {
    const builtins: WorkerInterceptorSpec[] = [
      { kind: 'logging' },
      { kind: 'retry' },
      { kind: 'cache' },
      { kind: 'rate-limit' },
      { kind: 'content-integrity' },
      { kind: 'hmac-signing', config: { keyMaterial: new Uint8Array([1, 2, 3]) } },
    ];

    for (const spec of builtins) {
      const fn = resolveSpec(spec);
      expect(typeof fn).toBe('function');
      expect(fn.length).toBe(2); // (req, next)
    }
  });

  it('resolves custom specs through the registry', async () => {
    const passthrough: WorkerInterceptorFn = async (req, next) => next(req);
    const factory = vi.fn((_config?: unknown) => passthrough);
    registerInterceptor('my-custom', factory);

    const fn = resolveSpec({ kind: 'custom', name: 'my-custom', config: { foo: 1 } });
    expect(typeof fn).toBe('function');
    expect(factory).toHaveBeenCalledWith({ foo: 1 });
  });

  it('throws a clear error when a custom spec name is not registered', () => {
    expect(() => resolveSpec({ kind: 'custom', name: 'unknown', config: undefined })).toThrowError(
      /Custom interceptor "unknown" was not registered/,
    );
  });

  it('throws when the spec kind is unknown', () => {
    expect(() => resolveSpec({ kind: 'bogus' } as unknown as WorkerInterceptorSpec)).toThrowError(
      /Unknown interceptor spec kind/,
    );
  });
});

describe('createConfigurableWorkerPipeline', () => {
  let originalOnMessage: any;
  let originalAddEventListener: any;
  let originalDispatchEvent: any;
  let originalRemoveEventListener: any;
  let originalPostMessage: any;

  let mockListeners: Set<Function>;

  beforeEach(() => {
    mockListeners = new Set();
    originalOnMessage = self.onmessage;
    originalAddEventListener = self.addEventListener;
    originalDispatchEvent = self.dispatchEvent;
    originalRemoveEventListener = self.removeEventListener;
    originalPostMessage = self.postMessage;

    self.onmessage = null;
    self.postMessage = vi.fn();
    self.addEventListener = vi.fn((type: string, listener: any) => {
      if (type === 'message') {
        mockListeners.add(listener);
      }
    }) as any;
    self.removeEventListener = vi.fn((type: string, listener: any) => {
      if (type === 'message') {
        mockListeners.delete(listener);
      }
    }) as any;
    self.dispatchEvent = vi.fn((event: any) => {
      for (const listener of mockListeners) {
        listener(event);
      }
      return true;
    }) as any;
  });

  afterEach(() => {
    self.onmessage = originalOnMessage;
    self.addEventListener = originalAddEventListener;
    self.dispatchEvent = originalDispatchEvent;
    self.removeEventListener = originalRemoveEventListener;
    self.postMessage = originalPostMessage;
  });

  it('buffers messages before init and replays them upon init', async () => {
    createConfigurableWorkerPipeline();

    expect(self.onmessage).toBeTypeOf('function');
    const initialHandler = self.onmessage!;

    // Send a regular request message - it should be buffered
    const reqEvent = new MessageEvent('message', {
      data: { type: 'request', requestId: '1', payload: { url: '/api/test' } },
    });
    initialHandler(reqEvent);

    // Verify it wasn't processed yet (no event listeners called)
    expect(self.dispatchEvent).not.toHaveBeenCalled();

    // Send the initialization handshake
    const initEvent = new MessageEvent('message', {
      data: {
        type: 'init-interceptors',
        specs: [],
      },
    });
    initialHandler(initEvent);

    // self.onmessage must be cleared
    expect(self.onmessage).toBeNull();

    // self.dispatchEvent must have been called with the buffered request
    expect(self.dispatchEvent).toHaveBeenCalledWith(reqEvent);
  });

  it('buffers batch, request, cancel, and ping messages before init and replays them with configured interceptors', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const seenUrls: string[] = [];
    registerInterceptor('capture-url', () => async (req, next) => {
      seenUrls.push(req.url);
      return next(req);
    });

    try {
      createConfigurableWorkerPipeline();
      const initialHandler = self.onmessage!;

      const batchEvent = new MessageEvent('message', {
        data: {
          type: 'batch',
          messages: [
            {
              type: 'request',
              requestId: 'b1',
              payload: {
                url: '/api/batched',
                method: 'GET',
                headers: {},
                params: {},
                body: null,
                responseType: 'json',
                withCredentials: false,
                reportProgress: false,
              },
            },
          ],
        },
      });
      const pingEvent = new MessageEvent('message', {
        data: { type: 'ping', requestId: 'p1' },
      });
      const cancelEvent = new MessageEvent('message', {
        data: { type: 'cancel', requestId: 'c1' },
      });

      initialHandler(batchEvent);
      initialHandler(pingEvent);
      initialHandler(cancelEvent);

      expect(self.dispatchEvent).not.toHaveBeenCalled();

      initialHandler(
        new MessageEvent('message', {
          data: {
            type: 'init-interceptors',
            specs: [{ kind: 'custom', name: 'capture-url', config: undefined }],
          },
        }),
      );

      expect(self.onmessage).toBeNull();
      expect(self.dispatchEvent).toHaveBeenCalledWith(batchEvent);
      expect(self.dispatchEvent).toHaveBeenCalledWith(pingEvent);
      expect(self.dispatchEvent).toHaveBeenCalledWith(cancelEvent);

      await vi.waitFor(() => {
        expect(self.postMessage).toHaveBeenCalledWith({ type: 'pong', requestId: 'p1' });
        expect(seenUrls).toEqual(['/api/batched']);
      });
    } finally {
      __clearCustomRegistry();
      fetchSpy.mockRestore();
    }
  });

  it('falls back to an empty interceptor chain for batch and request messages when no init-interceptors arrives', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input) =>
        new Response(JSON.stringify({ url: String(input) }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );

    try {
      createConfigurableWorkerPipeline();
      const initialHandler = self.onmessage!;

      const reqEvent = new MessageEvent('message', {
        data: {
          type: 'request',
          requestId: 'single-1',
          payload: {
            url: '/api/single',
            method: 'GET',
            headers: {},
            params: {},
            body: null,
            responseType: 'json',
            withCredentials: false,
            reportProgress: false,
          },
        },
      });
      const batchEvent = new MessageEvent('message', {
        data: {
          type: 'batch',
          messages: [
            {
              type: 'request',
              requestId: 'batch-1',
              payload: {
                url: '/api/batch',
                method: 'GET',
                headers: {},
                params: {},
                body: null,
                responseType: 'json',
                withCredentials: false,
                reportProgress: false,
              },
            },
          ],
        },
      });

      initialHandler(reqEvent);
      initialHandler(batchEvent);

      // Still buffered synchronously before the microtask fallback
      expect(self.dispatchEvent).not.toHaveBeenCalled();

      // Flush microtask fallback -> attaches empty chain and replays both events
      await vi.waitFor(() => {
        expect(self.onmessage).toBeNull();
        expect(fetchSpy).toHaveBeenCalledTimes(2);
      });

      expect(self.dispatchEvent).toHaveBeenCalledWith(reqEvent);
      expect(self.dispatchEvent).toHaveBeenCalledWith(batchEvent);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('fails loudly when init-interceptors references an unregistered custom factory', async () => {
    createConfigurableWorkerPipeline();
    const initialHandler = self.onmessage!;

    const reqEvent = new MessageEvent('message', {
      data: { type: 'request', requestId: 'r1', payload: { url: '/api/fail', method: 'GET' } },
    });
    initialHandler(reqEvent);

    const initEvent = new MessageEvent('message', {
      data: {
        type: 'init-interceptors',
        specs: [{ kind: 'custom', name: 'missing-factory', config: undefined }],
      },
    });

    expect(() => initialHandler(initEvent)).toThrowError(
      /Custom interceptor "missing-factory" was not registered/,
    );

    // Ensure the scheduled fallback microtask does not silently attach an empty chain
    await Promise.resolve();
    expect(self.dispatchEvent).not.toHaveBeenCalled();
  });
});
