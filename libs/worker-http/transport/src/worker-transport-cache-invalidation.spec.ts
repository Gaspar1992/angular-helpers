import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstValueFrom } from 'rxjs';

import { createWorkerTransport } from './create-worker-transport';
import { WorkerHttpTimeoutError } from './worker-http-timeout-error';

class MockWorker {
  readonly listeners = new Map<string, Set<(event: any) => void>>();
  readonly posted: any[] = [];
  terminated = false;

  constructor(private readonly onMessage?: (msg: any, worker: MockWorker) => void) {}

  addEventListener(type: string, listener: (event: any) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: (event: any) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  postMessage(data: any): void {
    this.posted.push(data);
    this.onMessage?.(data, this);
  }

  emitMessage(data: any): void {
    for (const listener of this.listeners.get('message') ?? []) {
      listener({ data });
    }
  }

  terminate(): void {
    this.terminated = true;
  }
}

describe('createWorkerTransport — invalidateCache control protocol', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves as a safe no-op with { evicted: 0 } when no worker has been initialized yet or after terminate()', async () => {
    const factory = vi.fn(() => new MockWorker() as unknown as Worker);
    const transport = createWorkerTransport({ workerFactory: factory });

    await expect(transport.invalidateCache!({ all: true })).resolves.toEqual({ evicted: 0 });
    expect(factory).not.toHaveBeenCalled();

    transport.terminate();
    await expect(transport.invalidateCache!({ all: true })).resolves.toEqual({ evicted: 0 });
  });

  it('broadcasts cache-invalidate to every active instance in a worker pool (maxInstances > 1)', async () => {
    const workers: MockWorker[] = [];
    const transport = createWorkerTransport<{ url: string }, { ok: boolean }>({
      maxInstances: 2,
      workerFactory: () => {
        const w = new MockWorker((data, self) => {
          if (data.type === 'batch') {
            for (const msg of data.messages) {
              if (msg.type === 'request') {
                queueMicrotask(() => {
                  self.emitMessage({
                    type: 'response',
                    requestId: msg.requestId,
                    result: { ok: true },
                  });
                });
              }
            }
          } else if (data.type === 'cache-invalidate') {
            queueMicrotask(() => {
              self.emitMessage({
                type: 'cache-invalidate-ack',
                requestId: data.requestId,
                result: { evicted: 2 },
              });
            });
          }
        });
        workers.push(w);
        return w as unknown as Worker;
      },
    });

    // Spawn 2 pool instances
    await firstValueFrom(transport.execute({ url: '/api/1' }));
    await firstValueFrom(transport.execute({ url: '/api/2' }));
    expect(workers).toHaveLength(2);

    const result = await transport.invalidateCache!({ urlPrefix: '/api/' });
    expect(result).toEqual({ evicted: 4 });

    for (const w of workers) {
      expect(w.posted).toContainEqual(
        expect.objectContaining({
          type: 'cache-invalidate',
          payload: { urlPrefix: '/api/' },
        }),
      );
    }

    transport.terminate();
  });

  it('broadcasts cache-invalidate over SharedWorker MessagePort', async () => {
    const port = new MockWorker((data, self) => {
      if (data.type === 'batch') {
        for (const msg of data.messages) {
          if (msg.type === 'request') {
            queueMicrotask(() => {
              self.emitMessage({
                type: 'response',
                requestId: msg.requestId,
                result: { ok: true },
              });
            });
          }
        }
      } else if (data.type === 'cache-invalidate') {
        queueMicrotask(() => {
          self.emitMessage({
            type: 'cache-invalidate-ack',
            requestId: data.requestId,
            result: { evicted: 3 },
          });
        });
      }
    });
    const sharedWorker = {
      port: Object.assign(port, { start: vi.fn(), close: vi.fn() }),
    } as unknown as SharedWorker;

    const transport = createWorkerTransport({
      mode: 'shared',
      workerFactory: () => sharedWorker,
    });

    await firstValueFrom(transport.execute({ url: '/api/shared' }));
    const result = await transport.invalidateCache!({ tags: ['shared'] });
    expect(result).toEqual({ evicted: 3 });

    transport.terminate();
  });

  it('rejects when a worker responds with an error or times out', async () => {
    vi.useFakeTimers();

    const errorTransport = createWorkerTransport({
      workerFactory: () =>
        new MockWorker((data, self) => {
          if (data.type === 'batch') {
            for (const msg of data.messages) {
              if (msg.type === 'request') {
                queueMicrotask(() => {
                  self.emitMessage({
                    type: 'response',
                    requestId: msg.requestId,
                    result: { ok: true },
                  });
                });
              }
            }
          } else if (data.type === 'cache-invalidate') {
            queueMicrotask(() => {
              self.emitMessage({
                type: 'error',
                requestId: data.requestId,
                error: { name: 'SyntaxError', message: 'Invalid regex' },
              });
            });
          }
        }) as unknown as Worker,
    });

    const initReq = firstValueFrom(errorTransport.execute({ url: '/api/init' }));
    await vi.runAllTimersAsync();
    await initReq;

    const errPromise = errorTransport.invalidateCache!({ urlPattern: '[' });
    const errExpectation = expect(errPromise).rejects.toThrow('Invalid regex');
    await vi.runAllTimersAsync();
    await errExpectation;
    errorTransport.terminate();

    const timeoutTransport = createWorkerTransport({
      requestTimeout: 500,
      workerFactory: () =>
        new MockWorker((data, self) => {
          if (data.type === 'batch') {
            for (const msg of data.messages) {
              if (msg.type === 'request') {
                queueMicrotask(() => {
                  self.emitMessage({
                    type: 'response',
                    requestId: msg.requestId,
                    result: { ok: true },
                  });
                });
              }
            }
          }
          // Intentionally never reply to cache-invalidate
        }) as unknown as Worker,
    });

    const initReq2 = firstValueFrom(timeoutTransport.execute({ url: '/api/init' }));
    await vi.runAllTimersAsync();
    await initReq2;

    const timeoutPromise = timeoutTransport.invalidateCache!({ all: true });
    const timeoutExpectation =
      expect(timeoutPromise).rejects.toBeInstanceOf(WorkerHttpTimeoutError);
    await vi.advanceTimersByTimeAsync(501);
    await timeoutExpectation;
    timeoutTransport.terminate();
  });
});
