import { describe, expect, it, vi } from 'vitest';

import { attachPortLoop } from './worker-port-loop';

describe('attachPortLoop', () => {
  it('detects and transfers response body transferables zero-copy', async () => {
    const postMessageSpy = vi.fn();
    const mockPort = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      postMessage: postMessageSpy,
    };

    const buffer = new ArrayBuffer(8);
    const mockChain = vi.fn(async () => {
      return { body: buffer, status: 200, headers: {} };
    });

    const cleanup = attachPortLoop(mockPort as any, mockChain);

    // Call the listener registered by attachPortLoop
    expect(mockPort.addEventListener).toHaveBeenCalledWith('message', expect.any(Function));
    const messageHandler = mockPort.addEventListener.mock.calls[0][1];

    // Simulate sending a request
    messageHandler({
      data: {
        type: 'request',
        requestId: 'req-1',
        payload: { url: '/api/bin' },
      },
    } as MessageEvent);

    // Wait for the microtask to flush the buffer
    await new Promise((resolve) => queueMicrotask(resolve));

    expect(postMessageSpy).toHaveBeenCalledTimes(1);
    const postMessageArg1 = postMessageSpy.mock.calls[0][0];
    const postMessageArg2 = postMessageSpy.mock.calls[0][1];

    expect(postMessageArg1.type).toBe('batch-response');
    expect(postMessageArg1.responses[0].requestId).toBe('req-1');
    expect(postMessageArg1.responses[0].result.body).toBe(buffer);

    // Verify that the ArrayBuffer is included in the transferables list
    expect(postMessageArg2).toContain(buffer);

    cleanup();
  });

  it('decodes large request bodies from ArrayBuffer back to string', async () => {
    const postMessageSpy = vi.fn();
    const mockPort = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      postMessage: postMessageSpy,
    };

    const mockChain = vi.fn(async (req) => {
      return { body: `Echo: ${req.body}`, status: 200, headers: {} };
    });

    const cleanup = attachPortLoop(mockPort as any, mockChain);

    const messageHandler = mockPort.addEventListener.mock.calls[0][1];

    const originalString = 'large-string-content-'.repeat(5000);
    const encoded = new TextEncoder().encode(originalString);

    messageHandler({
      data: {
        type: 'request',
        requestId: 'req-2',
        payload: {
          url: '/api/echo',
          body: encoded.buffer,
          _bodyWasString: true,
        },
      },
    } as MessageEvent);

    await new Promise((resolve) => queueMicrotask(resolve));

    expect(mockChain).toHaveBeenCalledTimes(1);
    const chainArgReq = mockChain.mock.calls[0][0];
    expect(chainArgReq.body).toBe(originalString);
    expect(chainArgReq._bodyWasString).toBeUndefined();

    cleanup();
  });

  it('encodes large string response bodies to ArrayBuffer zero-copy', async () => {
    const postMessageSpy = vi.fn();
    const mockPort = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      postMessage: postMessageSpy,
    };

    const largeResponseString = 'a'.repeat(102400 + 1024);
    const mockChain = vi.fn(async () => {
      return { body: largeResponseString, status: 200, headers: {} };
    });

    const cleanup = attachPortLoop(mockPort as any, mockChain);

    const messageHandler = mockPort.addEventListener.mock.calls[0][1];

    messageHandler({
      data: {
        type: 'request',
        requestId: 'req-3',
        payload: { url: '/api/large' },
      },
    } as MessageEvent);

    await new Promise((resolve) => queueMicrotask(resolve));

    expect(postMessageSpy).toHaveBeenCalledTimes(1);
    const postMessageArg1 = postMessageSpy.mock.calls[0][0];
    const postMessageArg2 = postMessageSpy.mock.calls[0][1];

    expect(postMessageArg1.responses[0].result.body).toBeInstanceOf(ArrayBuffer);
    expect(postMessageArg1.responses[0].result._bodyWasString).toBe(true);
    expect(postMessageArg2).toContain(postMessageArg1.responses[0].result.body);

    cleanup();
  });

  it('does not call TextEncoder.prototype.encode for response strings with length <= 34133', async () => {
    const encodeSpy = vi.spyOn(TextEncoder.prototype, 'encode');
    const postMessageSpy = vi.fn();
    const mockPort = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      postMessage: postMessageSpy,
    };

    const boundaryString = 'a'.repeat(34133);
    const mockChain = vi.fn(async () => {
      return { body: boundaryString, status: 200, headers: {} };
    });

    const cleanup = attachPortLoop(mockPort as any, mockChain);
    try {
      const messageHandler = mockPort.addEventListener.mock.calls[0][1];

      messageHandler({
        data: {
          type: 'request',
          requestId: 'req-small-str',
          payload: { url: '/api/small' },
        },
      } as MessageEvent);

      await new Promise((resolve) => queueMicrotask(resolve));

      expect(encodeSpy).not.toHaveBeenCalled();
      expect(postMessageSpy).toHaveBeenCalledTimes(1);
      const postMessageArg1 = postMessageSpy.mock.calls[0][0];
      const postMessageArg2 = postMessageSpy.mock.calls[0][1];
      expect(postMessageArg1.responses[0].result.body).toBe(boundaryString);
      expect(postMessageArg1.responses[0].result._bodyWasString).toBeUndefined();
      expect(postMessageArg2).toEqual([]);
    } finally {
      cleanup();
      encodeSpy.mockRestore();
    }
  });

  it('encodes multi-byte UTF-8 response strings between 34134 and 102400 code units when encoded bytes exceed 102400', async () => {
    const postMessageSpy = vi.fn();
    const mockPort = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      postMessage: postMessageSpy,
    };

    // '€' encodes to 3 UTF-8 bytes: 34134 * 3 = 102402 > 102400 bytes
    const multiByteString = '€'.repeat(34134);
    const mockChain = vi.fn(async () => {
      return { body: multiByteString, status: 200, headers: {} };
    });

    const cleanup = attachPortLoop(mockPort as any, mockChain);
    try {
      const messageHandler = mockPort.addEventListener.mock.calls[0][1];

      messageHandler({
        data: {
          type: 'request',
          requestId: 'req-multibyte',
          payload: { url: '/api/multibyte' },
        },
      } as MessageEvent);

      await new Promise((resolve) => queueMicrotask(resolve));

      expect(postMessageSpy).toHaveBeenCalledTimes(1);
      const postMessageArg1 = postMessageSpy.mock.calls[0][0];
      const postMessageArg2 = postMessageSpy.mock.calls[0][1];
      expect(postMessageArg1.responses[0].result.body).toBeInstanceOf(ArrayBuffer);
      expect((postMessageArg1.responses[0].result.body as ArrayBuffer).byteLength).toBe(102402);
      expect(postMessageArg1.responses[0].result._bodyWasString).toBe(true);
      expect(postMessageArg2).toEqual([postMessageArg1.responses[0].result.body]);
    } finally {
      cleanup();
    }
  });

  it('streams non-terminal event frames when reportProgress is true and sends zero extra frames when false', async () => {
    const postMessageSpy = vi.fn();
    const mockPort = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      postMessage: postMessageSpy,
    };

    const mockChain = vi.fn(async (req, _signal, onEvent) => {
      onEvent?.({ kind: 'sent' });
      onEvent?.({
        kind: 'response-header',
        status: 200,
        statusText: 'OK',
        headers: {},
        url: req.url,
      });
      onEvent?.({ kind: 'download-progress', loaded: 5, total: 10 });
      return { body: { ok: true }, status: 200, statusText: 'OK', headers: {}, url: req.url };
    });

    const cleanup = attachPortLoop(mockPort as any, mockChain);
    try {
      const messageHandler = mockPort.addEventListener.mock.calls[0][1];

      // 1. reportProgress: false -> no onEvent passed, single batch-response postMessage
      messageHandler({
        data: {
          type: 'request',
          requestId: 'req-no-progress',
          payload: { url: '/api/fast', reportProgress: false },
        },
      } as MessageEvent);

      await new Promise((resolve) => queueMicrotask(resolve));
      expect(postMessageSpy).toHaveBeenCalledTimes(1);
      expect(postMessageSpy.mock.calls[0][0].type).toBe('batch-response');
      expect(mockChain.mock.calls[0][2]).toBeUndefined();

      postMessageSpy.mockClear();

      // 2. reportProgress: true -> 3 event messages followed by 1 batch-response
      messageHandler({
        data: {
          type: 'request',
          requestId: 'req-with-progress',
          payload: { url: '/api/stream', reportProgress: true },
        },
      } as MessageEvent);

      await new Promise((resolve) => queueMicrotask(resolve));
      expect(postMessageSpy).toHaveBeenCalledTimes(4);
      expect(postMessageSpy.mock.calls[0][0]).toEqual({
        type: 'event',
        requestId: 'req-with-progress',
        event: { kind: 'sent' },
      });
      expect(postMessageSpy.mock.calls[1][0]).toEqual({
        type: 'event',
        requestId: 'req-with-progress',
        event: {
          kind: 'response-header',
          status: 200,
          statusText: 'OK',
          headers: {},
          url: '/api/stream',
        },
      });
      expect(postMessageSpy.mock.calls[2][0]).toEqual({
        type: 'event',
        requestId: 'req-with-progress',
        event: { kind: 'download-progress', loaded: 5, total: 10 },
      });
      expect(postMessageSpy.mock.calls[3][0].type).toBe('batch-response');
      expect(postMessageSpy.mock.calls[3][0].responses[0].type).toBe('response');
    } finally {
      cleanup();
    }
  });

  it('preserves optional status and statusText on thrown errors (e.g. retryInterceptor)', async () => {
    const postMessageSpy = vi.fn();
    const mockPort = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      postMessage: postMessageSpy,
    };

    const mockChain = vi.fn(async () => {
      throw Object.assign(new Error('Max retries exceeded (status: 503)'), {
        status: 503,
        statusText: 'Service Unavailable',
      });
    });

    const cleanup = attachPortLoop(mockPort as any, mockChain);
    try {
      const messageHandler = mockPort.addEventListener.mock.calls[0][1];

      messageHandler({
        data: {
          type: 'request',
          requestId: 'req-retry-err',
          payload: { url: '/api/flaky' },
        },
      } as MessageEvent);

      await new Promise((resolve) => queueMicrotask(resolve));

      expect(postMessageSpy).toHaveBeenCalledTimes(1);
      const errMsg = postMessageSpy.mock.calls[0][0].responses[0];
      expect(errMsg.type).toBe('error');
      expect(errMsg.error.status).toBe(503);
      expect(errMsg.error.statusText).toBe('Service Unavailable');
      expect(errMsg.error.message).toContain('503');
    } finally {
      cleanup();
    }
  });

  it('does not mutate the original response object when encoding large strings to ArrayBuffer', async () => {
    const postMessageSpy = vi.fn();
    const mockPort = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      postMessage: postMessageSpy,
    };

    const largeResponseString = 'x'.repeat(102400 + 512);
    const originalResponse = {
      body: largeResponseString,
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': ['text/plain'] },
      url: '/api/large-immutable',
    };
    const mockChain = vi.fn(async () => originalResponse);

    const cleanup = attachPortLoop(mockPort as any, mockChain);
    try {
      const messageHandler = mockPort.addEventListener.mock.calls[0][1];

      messageHandler({
        data: {
          type: 'request',
          requestId: 'req-large-immutable',
          payload: { url: '/api/large-immutable' },
        },
      } as MessageEvent);

      await new Promise((resolve) => queueMicrotask(resolve));

      expect(postMessageSpy).toHaveBeenCalledTimes(1);
      const postedResult = postMessageSpy.mock.calls[0][0].responses[0].result;
      expect(postedResult).not.toBe(originalResponse);
      expect(postedResult.body).toBeInstanceOf(ArrayBuffer);
      expect(postedResult._bodyWasString).toBe(true);

      // Original response envelope must remain unmutated
      expect(originalResponse.body).toBe(largeResponseString);
      expect((originalResponse as Record<string, unknown>)['_bodyWasString']).toBeUndefined();
    } finally {
      cleanup();
    }
  });

  it('does not mutate the original response object when wrapping a polyfilled ReadableStream', async () => {
    const streamsPolyfill = await import('@angular-helpers/worker-http/streams-polyfill');
    const needsPolyfillSpy = vi.spyOn(streamsPolyfill, 'needsPolyfill').mockReturnValue(true);
    const fakeStreamPort = { postMessage: vi.fn() } as unknown as MessagePort;
    const serializeSpy = vi
      .spyOn(streamsPolyfill, 'serializeStreamToPort')
      .mockReturnValue(fakeStreamPort);

    const OriginalReadableStream = globalThis.ReadableStream;
    class FakeReadableStream {}
    if (typeof globalThis.ReadableStream === 'undefined') {
      (globalThis as Record<string, unknown>)['ReadableStream'] = FakeReadableStream;
    }

    const postMessageSpy = vi.fn();
    const mockPort = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      postMessage: postMessageSpy,
    };

    const streamBody = new globalThis.ReadableStream();
    const originalResponse = {
      body: streamBody,
      status: 200,
      statusText: 'OK',
      headers: {},
      url: '/api/stream-immutable',
    };
    const mockChain = vi.fn(async () => originalResponse);

    const cleanup = attachPortLoop(mockPort as any, mockChain);
    try {
      const messageHandler = mockPort.addEventListener.mock.calls[0][1];

      messageHandler({
        data: {
          type: 'request',
          requestId: 'req-stream-immutable',
          payload: { url: '/api/stream-immutable' },
        },
      } as MessageEvent);

      await new Promise((resolve) => queueMicrotask(resolve));

      expect(postMessageSpy).toHaveBeenCalledTimes(1);
      const postedResult = postMessageSpy.mock.calls[0][0].responses[0].result;
      const postedTransfer = postMessageSpy.mock.calls[0][1];
      expect(postedResult).not.toBe(originalResponse);
      expect(postedResult.body).toEqual({ __isStreamPolyfillPort: true, port: fakeStreamPort });
      expect(postedTransfer).toEqual([fakeStreamPort]);

      // Original response envelope must remain unmutated
      expect(originalResponse.body).toBe(streamBody);
    } finally {
      cleanup();
      needsPolyfillSpy.mockRestore();
      serializeSpy.mockRestore();
      if (OriginalReadableStream === undefined) {
        delete (globalThis as Record<string, unknown>)['ReadableStream'];
      }
    }
  });
});
