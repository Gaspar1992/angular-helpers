// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firstValueFrom, lastValueFrom, take, toArray } from 'rxjs';

import { createWorkerTransport } from './create-worker-transport';
import { WorkerHttpAbortError } from './worker-http-abort-error';
import { WorkerHttpTimeoutError } from './worker-http-timeout-error';

/**
 * Minimal test double for `Worker`.
 *
 * Exposes `respond()` / `respondError()` / `emitError()` for the spec to drive
 * the lifecycle manually and records every `postMessage` invocation with its
 * transfer list so tests can assert transferable detection.
 */
class FakeWorker {
  static instances: FakeWorker[] = [];

  readonly postedMessages: Array<{ message: unknown; transfer: Transferable[] }> = [];
  terminated = false;
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  constructor(public readonly scriptUrl: string | URL) {
    FakeWorker.instances.push(this);
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  postMessage(message: unknown, transferOrOptions?: Transferable[]): void {
    this.postedMessages.push({
      message,
      transfer: Array.isArray(transferOrOptions) ? transferOrOptions : [],
    });
  }

  start(): void {
    // SharedWorker port start
  }

  close(): void {
    this.terminated = true;
  }

  terminate(): void {
    this.terminated = true;
  }

  /** Manually deliver a `message` event to the transport. */
  respond(requestId: string, result: unknown): void {
    this.dispatchMessage({ type: 'response', requestId, result });
  }

  respondError(requestId: string, message: string): void {
    this.dispatchMessage({
      type: 'error',
      requestId,
      error: { name: 'TestError', message },
    });
  }

  emitError(message: string): void {
    const event = { message } as ErrorEvent;
    for (const listener of this.listeners.get('error') ?? []) {
      listener(event);
    }
  }

  private dispatchMessage(data: unknown): void {
    const event = { data } as MessageEvent;
    for (const listener of this.listeners.get('message') ?? []) {
      listener(event);
    }
  }

  get lastRequest(): { requestId: string } | undefined {
    for (let i = this.postedMessages.length - 1; i >= 0; i--) {
      const payload = this.postedMessages[i].message as any;
      if (payload?.type === 'request' && payload.requestId) {
        return { requestId: payload.requestId };
      }
      if (payload?.type === 'batch' && Array.isArray(payload.messages)) {
        for (let j = payload.messages.length - 1; j >= 0; j--) {
          const inner = payload.messages[j];
          if (inner?.type === 'request' && inner.requestId) {
            return { requestId: inner.requestId };
          }
        }
      }
    }
    return undefined;
  }
}

class FakeSharedWorker {
  static instances: FakeSharedWorker[] = [];
  readonly port: FakeWorker;

  constructor(
    public readonly scriptUrl: string | URL,
    public readonly options?: SharedWorkerOptions,
  ) {
    this.port = new FakeWorker(scriptUrl);
    FakeSharedWorker.instances.push(this);
  }
}

function makeFactory(): () => Worker {
  return () => new FakeWorker('/fake') as unknown as Worker;
}

function makeSharedFactory(): () => SharedWorker {
  return () => new FakeSharedWorker('/fake') as unknown as SharedWorker;
}

describe('createWorkerTransport', () => {
  let originalQueueMicrotask: typeof queueMicrotask;

  beforeEach(() => {
    originalQueueMicrotask = globalThis.queueMicrotask;
    globalThis.queueMicrotask = (fn) => fn();

    FakeWorker.instances = [];
    FakeSharedWorker.instances = [];
    // Ensure a deterministic hardwareConcurrency so the pool size cap is not
    // accidentally smaller than the requested maxInstances.
    Object.defineProperty(globalThis.navigator, 'hardwareConcurrency', {
      value: 4,
      configurable: true,
    });

    // Mock Worker and SharedWorker globals
    (globalThis as any).Worker = FakeWorker;
    (globalThis as any).SharedWorker = FakeSharedWorker;
  });

  afterEach(() => {
    globalThis.queueMicrotask = originalQueueMicrotask;
    delete (globalThis as any).Worker;
    delete (globalThis as any).SharedWorker;
    vi.useRealTimers();
    FakeWorker.instances.length = 0;
    FakeSharedWorker.instances.length = 0;
  });

  describe('SharedWorker mode', () => {
    it('uses SharedWorker constructor when mode is "shared"', async () => {
      const transport = createWorkerTransport({
        workerUrl: '/shared.worker.js',
        mode: 'shared',
        sharedWorkerName: 'test-shared',
      });

      const response$ = transport.execute('test');
      const promise = firstValueFrom(response$);

      expect(FakeSharedWorker.instances).toHaveLength(1);
      const sw = FakeSharedWorker.instances[0];
      expect(sw.options?.name).toBe('test-shared');
      expect(sw.port.postedMessages).toHaveLength(1);

      sw.port.respond(sw.port.lastRequest!.requestId, 'shared-ok');
      const result = await promise;
      expect(result).toBe('shared-ok');
    });

    it('creates multiple named SharedWorkers when maxInstances > 1', async () => {
      const transport = createWorkerTransport({
        workerUrl: '/shared.worker.js',
        mode: 'shared',
        sharedWorkerName: 'api',
        maxInstances: 2,
      });

      // Request 1 -> api-0
      const res1$ = transport.execute('req1');
      firstValueFrom(res1$);
      expect(FakeSharedWorker.instances).toHaveLength(1);
      expect(FakeSharedWorker.instances[0].options?.name).toBe('api-0');

      // Request 2 -> api-1
      const res2$ = transport.execute('req2');
      firstValueFrom(res2$);
      expect(FakeSharedWorker.instances).toHaveLength(2);
      expect(FakeSharedWorker.instances[1].options?.name).toBe('api-1');

      // Request 3 -> round-robin back to api-0
      transport.execute('req3');
      expect(FakeSharedWorker.instances).toHaveLength(2);
    });

    it('uses workerFactory if provided', async () => {
      const transport = createWorkerTransport({
        workerFactory: makeSharedFactory(),
        mode: 'shared',
      });

      transport.execute('test').subscribe();
      expect(FakeSharedWorker.instances).toHaveLength(1);
    });

    it('terminates SharedWorker ports by calling close()', () => {
      const transport = createWorkerTransport({
        workerUrl: '/shared.worker.js',
        mode: 'shared',
      });

      transport.execute('test').subscribe();
      const sw = FakeSharedWorker.instances[0];
      const closeSpy = vi.spyOn(sw.port, 'close');

      transport.terminate();
      expect(closeSpy).toHaveBeenCalled();
    });
  });

  describe('Dedicated Worker mode (default)', () => {
    it('uses Worker constructor (standard behavior)', () => {
      const transport = createWorkerTransport({
        workerUrl: '/worker.js',
      });

      transport.execute('test').subscribe();
      expect(FakeWorker.instances).toHaveLength(1);
      expect(FakeSharedWorker.instances).toHaveLength(0);
    });
  });

  it('creates no worker until the first execute() call (lazy)', () => {
    const factory = vi.fn(makeFactory());
    const transport = createWorkerTransport({ workerFactory: factory });

    expect(factory).not.toHaveBeenCalled();
    expect(transport.isActive).toBe(false);

    const sub = transport.execute({ hello: 'world' }).subscribe();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(transport.isActive).toBe(true);
    sub.unsubscribe();
  });

  it('posts the init handshake BEFORE the first request message', () => {
    const transport = createWorkerTransport({
      workerFactory: makeFactory(),
      initMessage: { type: 'init-interceptors', specs: [] },
    });
    transport.execute({ payload: 1 }).subscribe();

    const worker = FakeWorker.instances[0];
    expect(worker).toBeDefined();

    const types = worker.postedMessages.map((m) => (m.message as { type: string }).type);
    expect(types).toEqual(['init-interceptors', 'batch']);
  });

  it('correlates responses by requestId and does not cross-talk', async () => {
    const transport = createWorkerTransport<{ q: number }, { a: number }>({
      workerFactory: makeFactory(),
    });

    const a$ = transport.execute({ q: 1 });
    const b$ = transport.execute({ q: 2 });

    const aP = firstValueFrom(a$);
    const bP = firstValueFrom(b$);

    const worker = FakeWorker.instances[0];
    const requests = worker.postedMessages
      .filter((m) => (m.message as { type: string }).type === 'batch')
      .flatMap((m) => (m.message as any).messages)
      .filter((m: any) => m.type === 'request');
    expect(requests).toHaveLength(2);
    const [reqA, reqB] = requests as any[];

    // Respond in reverse order — subscribers must still receive the right payload.
    worker.respond(reqB.requestId, { a: 200 });
    worker.respond(reqA.requestId, { a: 100 });

    await expect(aP).resolves.toEqual({ a: 100 });
    await expect(bP).resolves.toEqual({ a: 200 });
  });

  it('dispatches across a pool in round-robin order when maxInstances > 1', () => {
    const transport = createWorkerTransport({
      workerFactory: makeFactory(),
      maxInstances: 2,
    });

    const subs = [
      transport.execute({ n: 1 }).subscribe(),
      transport.execute({ n: 2 }).subscribe(),
      transport.execute({ n: 3 }).subscribe(),
    ];

    expect(FakeWorker.instances).toHaveLength(2);
    // req #1 → worker[0], req #2 → worker[1], req #3 → worker[0] (wraps)
    expect(FakeWorker.instances[0].postedMessages).toHaveLength(2);
    expect(FakeWorker.instances[1].postedMessages).toHaveLength(1);

    for (const s of subs) s.unsubscribe();
  });

  it('posts a cancel message to the worker on unsubscribe', () => {
    const transport = createWorkerTransport({ workerFactory: makeFactory() });

    const sub = transport.execute({ foo: 'bar' }).subscribe();
    const worker = FakeWorker.instances[0];
    const requestId = worker.lastRequest!.requestId;

    sub.unsubscribe();

    const cancel = worker.postedMessages
      .flatMap((m) =>
        (m.message as any).type === 'batch' ? (m.message as any).messages : [m.message],
      )
      .find((m: any) => m.type === 'cancel');

    expect(cancel).toBeDefined();
    expect((cancel as { requestId: string }).requestId).toBe(requestId);
  });

  it('errors on worker error event and stops leaking listeners', async () => {
    const transport = createWorkerTransport({ workerFactory: makeFactory() });

    const promise = firstValueFrom(transport.execute({ x: 1 }));
    const worker = FakeWorker.instances[0];
    worker.emitError('boom');

    await expect(promise).rejects.toThrow('boom');
  });

  it('propagates worker-side error payloads as Error subscriber events', async () => {
    const transport = createWorkerTransport({ workerFactory: makeFactory() });

    const promise = firstValueFrom(transport.execute({ q: 1 }));
    const worker = FakeWorker.instances[0];
    worker.respondError(worker.lastRequest!.requestId, 'handler crashed');

    await expect(promise).rejects.toThrow('handler crashed');
  });

  it('terminate() stops all workers and releases resources', async () => {
    const transport = createWorkerTransport({
      workerFactory: makeFactory(),
      maxInstances: 2,
    });
    transport.execute({ a: 1 }).subscribe();
    transport.execute({ b: 2 }).subscribe();

    transport.terminate();
    expect(FakeWorker.instances.every((w) => w.terminated)).toBe(true);
    expect(transport.isActive).toBe(false);

    await expect(firstValueFrom(transport.execute({ c: 3 }))).rejects.toThrow(
      'WorkerTransport has been terminated',
    );
  });

  describe('requestTimeout', () => {
    it('rejects with WorkerHttpTimeoutError after the configured ms', async () => {
      vi.useFakeTimers();
      const transport = createWorkerTransport({
        workerFactory: makeFactory(),
        requestTimeout: 100,
      });

      const promise = firstValueFrom(transport.execute({ slow: true }));

      vi.advanceTimersByTime(100);

      await expect(promise).rejects.toBeInstanceOf(WorkerHttpTimeoutError);

      const worker = FakeWorker.instances[0];
      const lastPostedBatch = worker.postedMessages.at(-1)!.message as {
        type: string;
        messages: any[];
      };
      const lastPosted = lastPostedBatch.messages?.at(-1);
      expect(lastPosted.type).toBe('cancel');
    });

    it('does NOT fire the timeout when the response arrives first', async () => {
      vi.useFakeTimers();
      const transport = createWorkerTransport({
        workerFactory: makeFactory(),
        requestTimeout: 100,
      });

      const promise = firstValueFrom(transport.execute({ fast: true }));
      const worker = FakeWorker.instances[0];

      // Respond BEFORE timeout expires.
      vi.advanceTimersByTime(50);
      worker.respond(worker.lastRequest!.requestId, { ok: true });

      await expect(promise).resolves.toEqual({ ok: true });

      // Advance past the original timeout — no extra error should be emitted.
      vi.advanceTimersByTime(200);
    });

    it('disables the timeout when requestTimeout is 0', async () => {
      vi.useFakeTimers();
      const transport = createWorkerTransport({
        workerFactory: makeFactory(),
        requestTimeout: 0,
      });

      const promise = firstValueFrom(transport.execute({ forever: true }));

      vi.advanceTimersByTime(60_000);

      // No rejection yet — manually resolve.
      const worker = FakeWorker.instances[0];
      worker.respond(worker.lastRequest!.requestId, { eventual: true });

      await expect(promise).resolves.toEqual({ eventual: true });
    });

    it('defaults to 30000 ms when requestTimeout is omitted', async () => {
      vi.useFakeTimers();
      const transport = createWorkerTransport({ workerFactory: makeFactory() });
      const promise = firstValueFrom(transport.execute({ n: 1 }));

      vi.advanceTimersByTime(29_999);
      // Still pending: race the rejection by attaching a settle flag.
      let settled = false;
      promise
        .catch(() => {
          settled = true;
        })
        .then(() => {
          /* no-op */
        });
      await Promise.resolve();
      expect(settled).toBe(false);

      vi.advanceTimersByTime(2);
      await expect(promise).rejects.toBeInstanceOf(WorkerHttpTimeoutError);
    });
  });

  describe('transferDetection', () => {
    it('auto: passes detected ArrayBuffers as transfer list', () => {
      const transport = createWorkerTransport({
        workerFactory: makeFactory(),
        transferDetection: 'auto',
      });

      const buffer = new ArrayBuffer(1024);
      transport.execute({ data: buffer }).subscribe();

      const worker = FakeWorker.instances[0];
      const req = worker.postedMessages.find(
        (m) => (m.message as { type: string }).type === 'batch',
      )!;
      expect(req.transfer).toContain(buffer);
    });

    it('auto: passes empty transfer list for primitive-only payloads', () => {
      const transport = createWorkerTransport({
        workerFactory: makeFactory(),
        transferDetection: 'auto',
      });

      transport.execute({ x: 1, y: 'hello' }).subscribe();

      const worker = FakeWorker.instances[0];
      const req = worker.postedMessages.find(
        (m) => (m.message as { type: string }).type === 'batch',
      )!;
      expect(req.transfer).toEqual([]);
    });

    it('none (default): never passes a transfer list', () => {
      const transport = createWorkerTransport({ workerFactory: makeFactory() });

      const buffer = new ArrayBuffer(1024);
      transport.execute({ data: buffer }).subscribe();

      const worker = FakeWorker.instances[0];
      const req = worker.postedMessages.find(
        (m) => (m.message as { type: string }).type === 'batch',
      )!;
      expect(req.transfer).toEqual([]);
    });
  });

  describe('cancellation via AbortSignal', () => {
    it('rejects with WorkerHttpAbortError when external signal fires', async () => {
      const transport = createWorkerTransport({ workerFactory: makeFactory() });
      const ac = new AbortController();

      const promise = firstValueFrom(transport.execute({ slow: true }, { signal: ac.signal }));
      const worker = FakeWorker.instances[0];

      ac.abort('user navigated');

      await expect(promise).rejects.toBeInstanceOf(WorkerHttpAbortError);
      const cancel = worker.postedMessages
        .flatMap((m) =>
          (m.message as any).type === 'batch' ? (m.message as any).messages : [m.message],
        )
        .find((m: any) => m.type === 'cancel');
      expect(cancel).toBeDefined();
      expect((cancel as { requestId: string }).requestId).toBe(worker.lastRequest!.requestId);
    });

    it('preserves the abort reason on the error', async () => {
      const transport = createWorkerTransport({ workerFactory: makeFactory() });
      const ac = new AbortController();

      const promise = firstValueFrom(transport.execute({ x: 1 }, { signal: ac.signal }));

      ac.abort('navigation');

      try {
        await promise;
        throw new Error('promise should have rejected');
      } catch (err) {
        expect(err).toBeInstanceOf(WorkerHttpAbortError);
        expect((err as WorkerHttpAbortError).reason).toBe('navigation');
      }
    });

    it('fails fast when signal is already aborted at execute() time', async () => {
      const transport = createWorkerTransport({ workerFactory: makeFactory() });
      const ac = new AbortController();
      ac.abort('preempted');

      // No worker should be touched: the FakeWorker pool is created lazily on
      // first request, but execute() should error before any postMessage.
      const promise = firstValueFrom(transport.execute({ x: 1 }, { signal: ac.signal }));

      await expect(promise).rejects.toBeInstanceOf(WorkerHttpAbortError);
    });

    it('removes the abort listener on successful response', async () => {
      const transport = createWorkerTransport({ workerFactory: makeFactory() });
      const ac = new AbortController();
      const removeSpy = vi.spyOn(ac.signal, 'removeEventListener');

      const promise = firstValueFrom(transport.execute({ x: 1 }, { signal: ac.signal }));
      const worker = FakeWorker.instances[0];
      worker.respond(worker.lastRequest!.requestId, { ok: true });

      await expect(promise).resolves.toEqual({ ok: true });
      expect(removeSpy).toHaveBeenCalledWith('abort', expect.any(Function));
    });

    it('does not error after subscriber already settled (race)', async () => {
      const transport = createWorkerTransport({ workerFactory: makeFactory() });
      const ac = new AbortController();

      const promise = firstValueFrom(transport.execute({ x: 1 }, { signal: ac.signal }));
      const worker = FakeWorker.instances[0];

      // Settle first, then abort. The abort listener must be a no-op.
      worker.respond(worker.lastRequest!.requestId, { ok: true });
      ac.abort('late');

      await expect(promise).resolves.toEqual({ ok: true });
    });
  });

  describe('per-request timeout override', () => {
    it('uses options.timeout instead of the transport-level requestTimeout', async () => {
      vi.useFakeTimers();
      const transport = createWorkerTransport({
        workerFactory: makeFactory(),
        requestTimeout: 60_000,
      });

      const promise = firstValueFrom(transport.execute({ slow: true }, { timeout: 50 }));

      vi.advanceTimersByTime(50);

      await expect(promise).rejects.toBeInstanceOf(WorkerHttpTimeoutError);
    });

    it('options.timeout=0 disables timeout for this request only', async () => {
      vi.useFakeTimers();
      const transport = createWorkerTransport({
        workerFactory: makeFactory(),
        requestTimeout: 100,
      });

      const promise = firstValueFrom(transport.execute({ forever: true }, { timeout: 0 }));

      vi.advanceTimersByTime(60_000);

      const worker = FakeWorker.instances[0];
      worker.respond(worker.lastRequest!.requestId, { eventual: true });

      await expect(promise).resolves.toEqual({ eventual: true });
    });
  });

  it('emits exactly one value then completes on success', async () => {
    const transport = createWorkerTransport<{ q: number }, { a: number }>({
      workerFactory: makeFactory(),
    });

    const collect = lastValueFrom(transport.execute({ q: 1 }).pipe(take(1), toArray()));

    const worker = FakeWorker.instances[0];
    worker.respond(worker.lastRequest!.requestId, { a: 1 });

    await expect(collect).resolves.toEqual([{ a: 1 }]);
  });

  describe('heartbeat and resilience', () => {
    it('sends periodic pings when heartbeatInterval is set', () => {
      vi.useFakeTimers();
      const transport = createWorkerTransport({
        workerFactory: makeFactory(),
        heartbeatInterval: 1000,
        heartbeatTimeout: 500,
      });

      transport.execute({ foo: 'bar' }).subscribe();
      const worker = FakeWorker.instances[0];

      // Advance by heartbeatInterval
      vi.advanceTimersByTime(1000);

      const ping = worker.postedMessages.find((m) => (m.message as any).type === 'ping');
      expect(ping).toBeDefined();
    });

    it('clears heartbeat timeout when pong is received', () => {
      vi.useFakeTimers();
      const transport = createWorkerTransport({
        workerFactory: makeFactory(),
        heartbeatInterval: 1000,
        heartbeatTimeout: 500,
      });

      transport.execute({ foo: 'bar' }).subscribe();
      const worker = FakeWorker.instances[0];

      // Advance by heartbeatInterval to trigger ping
      vi.advanceTimersByTime(1000);

      // Respond with pong
      worker.respond('some-ping-request-id', { type: 'pong' });

      // Trigger pong listener
      const event = { data: { type: 'pong' } } as MessageEvent;
      (worker as any).listeners.get('message').forEach((l: any) => l(event));

      // Advance by more than heartbeatTimeout - should not crash
      vi.advanceTimersByTime(600);
      expect(transport.isActive).toBe(true);
    });

    it('fails active requests and replaces worker on heartbeat timeout (OOM mock)', async () => {
      vi.useFakeTimers();
      const transport = createWorkerTransport({
        workerFactory: makeFactory(),
        heartbeatInterval: 1000,
        heartbeatTimeout: 500,
      });

      const promise = firstValueFrom(transport.execute({ slow: true }));
      const worker1 = FakeWorker.instances[0];

      // Trigger ping
      vi.advanceTimersByTime(1000);

      // Do NOT respond with pong, let heartbeatTimeout expire
      vi.advanceTimersByTime(501);

      // The active request must be failed with a crash error
      await expect(promise).rejects.toThrow('Web Worker heartbeat timeout (possible OOM crash)');

      // The crashed worker must be terminated
      expect(worker1.terminated).toBe(true);

      // Spawning a new request should create a fresh healthy worker
      const nextPromise = firstValueFrom(transport.execute({ next: true }));
      expect(FakeWorker.instances).toHaveLength(2);
      const worker2 = FakeWorker.instances[1];
      expect(worker2).not.toBe(worker1);

      worker2.respond(worker2.lastRequest!.requestId, 'recovered');
      await expect(nextPromise).resolves.toBe('recovered');
    });

    it('updates status$ to degraded on crash and back to healthy on pong', async () => {
      vi.useFakeTimers();
      const transport = createWorkerTransport({
        workerFactory: makeFactory(),
        heartbeatInterval: 1000,
        heartbeatTimeout: 500,
      });

      const states: string[] = [];
      const sub = transport.status$.subscribe((s) => states.push(s));

      expect(states).toEqual(['healthy']);

      // Trigger a request to spin up the worker
      const promise = firstValueFrom(transport.execute({ test: true }));

      // Advance to trigger ping and let heartbeat expire to OOM
      vi.advanceTimersByTime(1501);

      await expect(promise).rejects.toThrow();
      expect(states).toEqual(['healthy', 'degraded']);

      // Spawning a new request should create a fresh healthy worker
      firstValueFrom(transport.execute({ next: true }));
      const worker2 = FakeWorker.instances[1];

      // Advance by 1000ms to trigger a new ping
      vi.advanceTimersByTime(1000);

      // Trigger a pong response on worker2
      const event = { data: { type: 'pong' } } as MessageEvent;
      (worker2 as any).listeners.get('message').forEach((l: any) => l(event));

      expect(states).toEqual(['healthy', 'degraded', 'healthy']);
      sub.unsubscribe();
    });
  });

  describe('zero-copy transferables', () => {
    it('transfers large string request bodies as ArrayBuffer zero-copy', async () => {
      const transport = createWorkerTransport({ workerFactory: makeFactory() });

      // 105 KB string
      const largeString = 'a'.repeat(102400 + 1024);
      const response$ = transport.execute({ body: largeString });
      firstValueFrom(response$);

      const worker = FakeWorker.instances[0];
      const req = worker.postedMessages.find(
        (m) => (m.message as { type: string }).type === 'batch',
      )!;
      const batchMsg = (req.message as any).messages[0];

      // Should be transformed to ArrayBuffer
      expect(batchMsg.payload.body).toBeInstanceOf(ArrayBuffer);
      expect(batchMsg.payload._bodyWasString).toBe(true);
      expect(req.transfer).toContain(batchMsg.payload.body);
    });

    it('does not transfer small string request bodies (< 100 KB)', async () => {
      const transport = createWorkerTransport({ workerFactory: makeFactory() });

      // 50 KB string
      const smallString = 'a'.repeat(51200);
      const response$ = transport.execute({ body: smallString });
      firstValueFrom(response$);

      const worker = FakeWorker.instances[0];
      const req = worker.postedMessages.find(
        (m) => (m.message as { type: string }).type === 'batch',
      )!;
      const batchMsg = (req.message as any).messages[0];

      expect(batchMsg.payload.body).toBe(smallString);
      expect(batchMsg.payload._bodyWasString).toBeUndefined();
      expect(req.transfer).not.toContain(batchMsg.payload.body);
    });

    it('does not call TextEncoder.prototype.encode for strings with length <= 34133', () => {
      const encodeSpy = vi.spyOn(TextEncoder.prototype, 'encode');
      try {
        const transport = createWorkerTransport({ workerFactory: makeFactory() });

        const boundaryString = 'a'.repeat(34133);
        const sub = transport.execute({ body: boundaryString }).subscribe();
        sub.unsubscribe();

        expect(encodeSpy).not.toHaveBeenCalled();

        const worker = FakeWorker.instances[0];
        const req = worker.postedMessages.find(
          (m) => (m.message as { type: string }).type === 'batch',
        )!;
        const batchMsg = (req.message as any).messages[0];
        expect(batchMsg.payload.body).toBe(boundaryString);
        expect(batchMsg.payload._bodyWasString).toBeUndefined();
      } finally {
        encodeSpy.mockRestore();
      }
    });

    it('transfers multi-byte UTF-8 strings between 34134 and 102400 code units when encoded bytes exceed 102400', () => {
      const transport = createWorkerTransport({ workerFactory: makeFactory() });

      // '€' encodes to 3 UTF-8 bytes: 34134 * 3 = 102402 > 102400 bytes
      const multiByteString = '€'.repeat(34134);
      const sub = transport.execute({ body: multiByteString }).subscribe();
      sub.unsubscribe();

      const worker = FakeWorker.instances[0];
      const req = worker.postedMessages.find(
        (m) => (m.message as { type: string }).type === 'batch',
      )!;
      const batchMsg = (req.message as any).messages[0];

      expect(batchMsg.payload.body).toBeInstanceOf(ArrayBuffer);
      expect((batchMsg.payload.body as ArrayBuffer).byteLength).toBe(102402);
      expect(batchMsg.payload._bodyWasString).toBe(true);
      expect(req.transfer).toContain(batchMsg.payload.body);
    });

    it('decodes large string response bodies from ArrayBuffer back to string', async () => {
      const transport = createWorkerTransport({ workerFactory: makeFactory() });

      const response$ = transport.execute({ query: 'test' });
      const promise = firstValueFrom(response$);

      const worker = FakeWorker.instances[0];
      const reqId = worker.lastRequest!.requestId;

      // Simulate worker responding with a transferred string
      const originalString = 'response-data-'.repeat(10000);
      const encoded = new TextEncoder().encode(originalString);

      worker.respond(reqId, {
        body: encoded.buffer,
        _bodyWasString: true,
      });

      const res = (await promise) as any;
      expect(res.body).toBe(originalString);
      expect(res._bodyWasString).toBeUndefined();
    });
  });

  describe('non-terminal event streaming and error status propagation', () => {
    it('emits non-terminal event frames without settling until final response arrives', async () => {
      const transport = createWorkerTransport({ workerFactory: makeFactory() });
      const emitted: unknown[] = [];
      let completed = false;

      transport.execute({ url: '/stream' }).subscribe({
        next: (v) => emitted.push(v),
        complete: () => {
          completed = true;
        },
      });

      const worker = FakeWorker.instances[0];
      const reqId = worker.lastRequest!.requestId;

      (worker as any).dispatchMessage({ type: 'event', requestId: reqId, event: { kind: 'sent' } });
      (worker as any).dispatchMessage({
        type: 'event',
        requestId: reqId,
        event: { kind: 'download-progress', loaded: 50, total: 100 },
      });

      expect(completed).toBe(false);
      expect(emitted).toEqual([
        { kind: 'sent' },
        { kind: 'download-progress', loaded: 50, total: 100 },
      ]);

      worker.respond(reqId, { status: 200, body: 'done' });
      expect(completed).toBe(true);
      expect(emitted).toHaveLength(3);
      expect(emitted[2]).toEqual({ status: 200, body: 'done' });
    });

    it('preserves status and statusText on WorkerErrorResponse errors', async () => {
      const transport = createWorkerTransport({ workerFactory: makeFactory() });
      const promise = firstValueFrom(transport.execute({ url: '/retry' }));

      const worker = FakeWorker.instances[0];
      const reqId = worker.lastRequest!.requestId;

      (worker as any).dispatchMessage({
        type: 'error',
        requestId: reqId,
        error: {
          name: 'Error',
          message: 'Max retries exceeded (status: 503)',
          status: 503,
          statusText: 'Service Unavailable',
        },
      });

      await expect(promise).rejects.toMatchObject({
        message: 'Max retries exceeded (status: 503)',
        status: 503,
        statusText: 'Service Unavailable',
      });
    });

    it('posts cancel and ignores subsequent event frames after mid-stream unsubscribe', () => {
      const transport = createWorkerTransport({ workerFactory: makeFactory() });
      const emitted: unknown[] = [];

      const sub = transport.execute({ url: '/stream' }).subscribe((v) => emitted.push(v));
      const worker = FakeWorker.instances[0];
      const reqId = worker.lastRequest!.requestId;

      (worker as any).dispatchMessage({ type: 'event', requestId: reqId, event: { kind: 'sent' } });
      expect(emitted).toHaveLength(1);

      sub.unsubscribe();

      // Subsequent events are ignored after teardown
      (worker as any).dispatchMessage({
        type: 'event',
        requestId: reqId,
        event: { kind: 'download-progress', loaded: 10 },
      });
      expect(emitted).toHaveLength(1);

      // Cancel message was dispatched
      const cancelPosted = worker.postedMessages.some((m) => {
        const msg = m.message as any;
        return (
          msg.type === 'batch' &&
          msg.messages.some((inner: any) => inner.type === 'cancel' && inner.requestId === reqId)
        );
      });
      expect(cancelPosted).toBe(true);
    });
  });
});
