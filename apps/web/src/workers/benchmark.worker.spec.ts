import { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

let originalReadableStream: typeof globalThis.ReadableStream | undefined;

beforeAll(() => {
  originalReadableStream = globalThis.ReadableStream;
  if (typeof globalThis.ReadableStream === 'undefined') {
    Object.defineProperty(globalThis, 'ReadableStream', {
      value: NodeReadableStream,
      configurable: true,
      writable: true,
    });
  }
});

afterAll(() => {
  if (originalReadableStream === undefined) {
    Reflect.deleteProperty(globalThis, 'ReadableStream');
  } else {
    Object.defineProperty(globalThis, 'ReadableStream', {
      value: originalReadableStream,
      configurable: true,
      writable: true,
    });
  }
});

describe('benchmark.worker', () => {
  const originalPostMessage = self.postMessage;
  const originalOnMessage = self.onmessage;

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    self.postMessage = originalPostMessage;
    self.onmessage = originalOnMessage;
  });

  async function loadWorker() {
    vi.resetModules();
    const postMessageMock = vi.fn();
    self.postMessage = postMessageMock as unknown as typeof self.postMessage;
    await import('./benchmark.worker');
    return {
      postMessageMock,
      dispatch: async (data: unknown) => {
        await (self.onmessage as unknown as (event: MessageEvent) => Promise<void>)(
          new MessageEvent('message', { data }),
        );
      },
    };
  }

  it('aborts a pending delayed request on cancel and posts no response for that requestId', async () => {
    vi.useFakeTimers();
    const { postMessageMock, dispatch } = await loadWorker();

    const pendingReq = dispatch({
      type: 'request',
      requestId: 'req-delay-1',
      payload: { payloadBytes: 64, delayMs: 5000, cpuBurnMs: 0 },
    });

    await dispatch({
      type: 'cancel',
      requestId: 'req-delay-1',
    });

    await pendingReq;
    await vi.runAllTimersAsync();

    expect(postMessageMock).not.toHaveBeenCalled();
  });

  it('aborts only the cancelled requestId while unrelated requests still respond', async () => {
    vi.useFakeTimers();
    const { postMessageMock, dispatch } = await loadWorker();

    const cancelledReq = dispatch({
      type: 'request',
      requestId: 'req-cancelled',
      payload: { payloadBytes: 32, delayMs: 1000, cpuBurnMs: 0 },
    });
    const activeReq = dispatch({
      type: 'request',
      requestId: 'req-active',
      payload: { payloadBytes: 32, delayMs: 100, cpuBurnMs: 0 },
    });

    await dispatch({
      type: 'cancel',
      requestId: 'req-cancelled',
    });

    await vi.advanceTimersByTimeAsync(1000);
    await Promise.all([cancelledReq, activeReq]);

    expect(postMessageMock).toHaveBeenCalledTimes(1);
    expect(postMessageMock.mock.calls[0][0]).toMatchObject({
      type: 'response',
      requestId: 'req-active',
    });
  });

  it('cancels a streaming request batched with a cancel message and posts no response', async () => {
    const { postMessageMock, dispatch } = await loadWorker();

    await dispatch({
      type: 'batch',
      messages: [
        {
          type: 'request',
          requestId: 'req-stream-1',
          payload: { payloadBytes: 512 * 1024, delayMs: 500, cpuBurnMs: 0, streaming: true },
        },
        {
          type: 'cancel',
          requestId: 'req-stream-1',
        },
      ],
    });

    expect(postMessageMock).not.toHaveBeenCalled();
  });
});
