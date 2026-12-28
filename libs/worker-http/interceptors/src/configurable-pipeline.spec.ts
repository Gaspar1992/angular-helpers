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

interface MockSharedPort {
  start: ReturnType<typeof vi.fn>;
  postMessage: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  dispatchEvent: ReturnType<typeof vi.fn>;
  emitMessage: (data: unknown) => MessageEvent;
  getListenerCount: () => number;
}

function createMockSharedPort(): MockSharedPort {
  const listeners = new Set<(event: MessageEvent) => void>();

  const port: MockSharedPort = {
    start: vi.fn(),
    postMessage: vi.fn(),
    addEventListener: vi.fn((type: string, listener: (event: MessageEvent) => void) => {
      if (type === 'message') {
        listeners.add(listener);
      }
    }),
    removeEventListener: vi.fn((type: string, listener: (event: MessageEvent) => void) => {
      if (type === 'message') {
        listeners.delete(listener);
      }
    }),
    dispatchEvent: vi.fn((event: MessageEvent) => {
      for (const listener of Array.from(listeners)) {
        listener(event);
      }
      return true;
    }),
    emitMessage: (data: unknown) => {
      const event = new MessageEvent('message', { data });
      port.dispatchEvent(event);
      return event;
    },
    getListenerCount: () => listeners.size,
  };

  return port;
}

function makeRequestMessage(requestId: string, url: string) {
  return {
    type: 'request',
    requestId,
    payload: {
      url,
      method: 'GET',
      headers: {},
      params: {},
      body: null,
      responseType: 'json',
      withCredentials: false,
      reportProgress: false,
    },
  };
}

describe('createConfigurableWorkerPipeline (SharedWorkerGlobalScope)', () => {
  const originalSelf = globalThis.self;
  let connectListeners: Set<(event: MessageEvent) => void>;
  let mockSelf: {
    onconnect: null;
    addEventListener: ReturnType<typeof vi.fn>;
    removeEventListener: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    connectListeners = new Set();
    mockSelf = {
      onconnect: null,
      addEventListener: vi.fn((type: string, listener: (event: MessageEvent) => void) => {
        if (type === 'connect') {
          connectListeners.add(listener);
        }
      }),
      removeEventListener: vi.fn((type: string, listener: (event: MessageEvent) => void) => {
        if (type === 'connect') {
          connectListeners.delete(listener);
        }
      }),
    };
    (globalThis as unknown as { self: typeof mockSelf }).self = mockSelf;
  });

  afterEach(() => {
    (globalThis as unknown as { self: typeof originalSelf }).self = originalSelf;
    __clearCustomRegistry();
    vi.restoreAllMocks();
  });

  function emitConnect(port: MockSharedPort) {
    const event = { ports: [port] } as unknown as MessageEvent;
    for (const listener of Array.from(connectListeners)) {
      listener(event);
    }
  }

  it('registers connect listener immediately, buffers batch/request/cancel/ping before init, and replays on originating port', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const seenUrls: string[] = [];
    registerInterceptor('capture-url', () => async (req, next) => {
      seenUrls.push(req.url);
      return next(req);
    });

    createConfigurableWorkerPipeline();
    expect(mockSelf.addEventListener).toHaveBeenCalledWith('connect', expect.any(Function));

    const port = createMockSharedPort();
    emitConnect(port);
    expect(port.start).toHaveBeenCalledTimes(1);

    const reqEvent = port.emitMessage(makeRequestMessage('r1', '/api/single'));
    const batchEvent = port.emitMessage({
      type: 'batch',
      messages: [makeRequestMessage('b1', '/api/batched')],
    });
    const pingEvent = port.emitMessage({ type: 'ping', requestId: 'p1' });
    const cancelEvent = port.emitMessage({ type: 'cancel', requestId: 'c1' });

    // Nothing processed until init-interceptors arrives
    expect(port.postMessage).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    port.emitMessage({
      type: 'init-interceptors',
      specs: [{ kind: 'custom', name: 'capture-url', config: undefined }],
    });

    // Temporary listener was removed and replaced by attachPortLoop's single message listener
    expect(port.removeEventListener).toHaveBeenCalledWith('message', expect.any(Function));
    expect(port.getListenerCount()).toBe(1);

    // Buffered events were replayed onto the originating port
    expect(port.dispatchEvent).toHaveBeenCalledWith(reqEvent);
    expect(port.dispatchEvent).toHaveBeenCalledWith(batchEvent);
    expect(port.dispatchEvent).toHaveBeenCalledWith(pingEvent);
    expect(port.dispatchEvent).toHaveBeenCalledWith(cancelEvent);

    await vi.waitFor(() => {
      expect(port.postMessage).toHaveBeenCalledWith({ type: 'pong', requestId: 'p1' });
      expect(seenUrls).toEqual(['/api/single', '/api/batched']);
    });

    await vi.waitFor(() => {
      const batchResponses = port.postMessage.mock.calls
        .map((call) => call[0])
        .filter((msg) => msg?.type === 'batch-response')
        .flatMap((msg) => msg.responses);
      expect(batchResponses.map((r: { requestId: string }) => r.requestId)).toEqual(
        expect.arrayContaining(['r1', 'b1']),
      );
    });
  });

  it('reuses one shared chain across a second port connected after init, ignores duplicate init-interceptors, and shares cache & rate-limit state', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input) =>
        new Response(JSON.stringify({ url: String(input) }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );

    const customFactory = vi.fn(() => async (req: any, next: any) => next(req));
    registerInterceptor('once-only', customFactory);

    createConfigurableWorkerPipeline();

    // First tab connects and initializes with cache + rate-limit + custom interceptor
    const port1 = createMockSharedPort();
    emitConnect(port1);
    port1.emitMessage({
      type: 'init-interceptors',
      specs: [
        { kind: 'custom', name: 'once-only', config: undefined },
        { kind: 'cache', config: { ttl: 60_000 } },
        { kind: 'rate-limit', config: { maxRequests: 2, windowMs: 60_000 } },
      ],
    });

    expect(customFactory).toHaveBeenCalledTimes(1);

    // Tab 1 fetches /api/shared -> populates shared cache & uses 1 of 2 rate-limit tokens
    port1.emitMessage(makeRequestMessage('tab1-req1', '/api/shared'));
    await vi.waitFor(() => {
      const responses = port1.postMessage.mock.calls
        .map((call) => call[0])
        .filter((msg) => msg?.type === 'batch-response')
        .flatMap((msg) => msg.responses);
      expect(responses).toContainEqual(
        expect.objectContaining({ type: 'response', requestId: 'tab1-req1' }),
      );
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Second tab connects AFTER initialization
    const port2 = createMockSharedPort();
    emitConnect(port2);
    expect(port2.start).toHaveBeenCalledTimes(1);
    expect(port2.getListenerCount()).toBe(1);

    // Duplicate init-interceptors from tab 2 is ignored (factory is NOT called again)
    port2.emitMessage({
      type: 'init-interceptors',
      specs: [{ kind: 'custom', name: 'once-only', config: undefined }],
    });
    expect(customFactory).toHaveBeenCalledTimes(1);

    // Tab 2 requests /api/shared -> served from shared cache without hitting fetch again
    port2.emitMessage(makeRequestMessage('tab2-cached', '/api/shared'));
    await vi.waitFor(() => {
      const responses = port2.postMessage.mock.calls
        .map((call) => call[0])
        .filter((msg) => msg?.type === 'batch-response')
        .flatMap((msg) => msg.responses);
      expect(responses).toContainEqual(
        expect.objectContaining({ type: 'response', requestId: 'tab2-cached' }),
      );
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Tab 2 requests /api/other-1 -> uses 2nd of 2 shared rate-limit tokens
    port2.emitMessage(makeRequestMessage('tab2-uncached-1', '/api/other-1'));
    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    // Tab 1 requests /api/other-2 -> exceeds shared rate limit (429) across tabs
    port1.emitMessage(makeRequestMessage('tab1-rate-limited', '/api/other-2'));
    await vi.waitFor(() => {
      const errors = port1.postMessage.mock.calls
        .map((call) => call[0])
        .filter((msg) => msg?.type === 'batch-response')
        .flatMap((msg) => msg.responses)
        .filter((r: { type: string }) => r.type === 'error');
      expect(errors).toContainEqual(
        expect.objectContaining({
          type: 'error',
          requestId: 'tab1-rate-limited',
          error: expect.objectContaining({ status: 429 }),
        }),
      );
    });
  });

  it('replays buffered messages onto each originating port when two ports connect before init', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input) =>
        new Response(JSON.stringify({ url: String(input) }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );

    createConfigurableWorkerPipeline();

    const port1 = createMockSharedPort();
    const port2 = createMockSharedPort();
    emitConnect(port1);
    emitConnect(port2);

    port1.emitMessage(makeRequestMessage('p1-req', '/api/from-port-1'));
    port1.emitMessage({ type: 'ping', requestId: 'p1-ping' });
    port2.emitMessage(makeRequestMessage('p2-req', '/api/from-port-2'));
    port2.emitMessage({ type: 'ping', requestId: 'p2-ping' });

    expect(port1.postMessage).not.toHaveBeenCalled();
    expect(port2.postMessage).not.toHaveBeenCalled();

    // First port delivers init-interceptors -> initializes both ports with one shared chain
    port1.emitMessage({ type: 'init-interceptors', specs: [] });

    await vi.waitFor(() => {
      expect(port1.postMessage).toHaveBeenCalledWith({ type: 'pong', requestId: 'p1-ping' });
      expect(port2.postMessage).toHaveBeenCalledWith({ type: 'pong', requestId: 'p2-ping' });
    });

    await vi.waitFor(() => {
      const p1Responses = port1.postMessage.mock.calls
        .map((call) => call[0])
        .filter((msg) => msg?.type === 'batch-response')
        .flatMap((msg) => msg.responses);
      const p2Responses = port2.postMessage.mock.calls
        .map((call) => call[0])
        .filter((msg) => msg?.type === 'batch-response')
        .flatMap((msg) => msg.responses);

      expect(p1Responses.map((r: { requestId: string }) => r.requestId)).toEqual(['p1-req']);
      expect(p2Responses.map((r: { requestId: string }) => r.requestId)).toEqual(['p2-req']);
    });

    // Neither port receives the other port's pong
    expect(port1.postMessage).not.toHaveBeenCalledWith({ type: 'pong', requestId: 'p2-ping' });
    expect(port2.postMessage).not.toHaveBeenCalledWith({ type: 'pong', requestId: 'p1-ping' });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('falls back to an empty shared chain on the next microtask when no init-interceptors arrives', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    createConfigurableWorkerPipeline();

    const port = createMockSharedPort();
    emitConnect(port);

    port.emitMessage(makeRequestMessage('fallback-1', '/api/no-init'));

    // Still buffered synchronously before microtask fallback
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(port.postMessage).not.toHaveBeenCalled();

    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const responses = port.postMessage.mock.calls
        .map((call) => call[0])
        .filter((msg) => msg?.type === 'batch-response')
        .flatMap((msg) => msg.responses);
      expect(responses).toContainEqual(
        expect.objectContaining({ type: 'response', requestId: 'fallback-1' }),
      );
    });
  });

  it('fails loudly on unregistered custom interceptor in SharedWorker mode and prevents microtask fallback', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    createConfigurableWorkerPipeline();

    const port = createMockSharedPort();
    emitConnect(port);

    port.emitMessage(makeRequestMessage('fail-1', '/api/fail'));

    expect(() =>
      port.emitMessage({
        type: 'init-interceptors',
        specs: [{ kind: 'custom', name: 'missing-shared-factory', config: undefined }],
      }),
    ).toThrowError(/Custom interceptor "missing-shared-factory" was not registered/);

    // Ensure scheduled microtask fallback does not silently attach an empty chain
    await Promise.resolve();
    await Promise.resolve();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(port.postMessage).not.toHaveBeenCalled();
    expect(port.getListenerCount()).toBe(0);

    // Subsequent port connections after fatal init error do not attach an empty chain
    const port2 = createMockSharedPort();
    emitConnect(port2);
    expect(port2.getListenerCount()).toBe(0);
  });
});
