import { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { Observable, of } from 'rxjs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { WorkerHttpAbortError } from '@angular-helpers/worker-http/transport';
import type { WorkerExecuteOptions, WorkerTransport } from '@angular-helpers/worker-http/transport';

import type { BenchmarkScenario, ScenarioRequestSpec } from './benchmark-scenarios';
import type { BenchmarkResponse } from './benchmark-workload';

const transportMocks = vi.hoisted(() => ({
  createWorkerTransport: vi.fn(),
  collectorStart: vi.fn(),
  collectorStop: vi.fn(),
}));

vi.mock('@angular-helpers/worker-http/transport', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/worker-http/transport')>();
  return {
    ...actual,
    createWorkerTransport: transportMocks.createWorkerTransport,
  };
});

vi.mock('./metrics-collector', () => {
  class MockMetricsCollector {
    start = transportMocks.collectorStart;
    stop = transportMocks.collectorStop;
  }
  return {
    MetricsCollector: MockMetricsCollector,
  };
});

import { BenchmarkRunnerService } from './benchmark-runner.service';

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

function defaultMetrics() {
  return {
    totalMs: 12,
    longTaskCount: 0,
    longTaskTotalMs: 0,
    droppedFrames: 0,
    totalFrames: 10,
    longTaskSupported: true,
  };
}

function makeScenario(overrides: Partial<BenchmarkScenario> = {}): BenchmarkScenario {
  return {
    id: 'test-scenario',
    title: 'Test scenario',
    description: 'Unit test scenario',
    mode: 'sequential',
    requestCount: 3,
    request: { payloadBytes: 16, delayMs: 0, cpuBurnMs: 0 },
    ...overrides,
  };
}

describe('BenchmarkRunnerService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    transportMocks.createWorkerTransport.mockReset();
    transportMocks.collectorStart.mockReset();
    transportMocks.collectorStop.mockReset();
  });

  it('forwards AbortSignal to transport.execute(), stops MetricsCollector in finally, and keeps pools warm', async () => {
    transportMocks.collectorStop.mockImplementation(defaultMetrics);

    const terminate = vi.fn();
    const executeCalls: Array<{
      req: ScenarioRequestSpec;
      options?: WorkerExecuteOptions;
    }> = [];

    const mockTransport: Partial<WorkerTransport<ScenarioRequestSpec, BenchmarkResponse>> = {
      execute: vi.fn((req: ScenarioRequestSpec, options?: WorkerExecuteOptions) => {
        executeCalls.push({ req, options });
        if (executeCalls.length === 1) {
          // Warm-up request resolves immediately
          return of({ generatedAt: Date.now(), bytes: 1, payload: 'a' });
        }
        return new Observable<BenchmarkResponse>((subscriber) => {
          const onAbort = () => {
            subscriber.error(new WorkerHttpAbortError(options?.signal?.reason));
          };
          if (options?.signal?.aborted) {
            onAbort();
            return;
          }
          options?.signal?.addEventListener('abort', onAbort, { once: true });
          return () => {
            options?.signal?.removeEventListener('abort', onAbort);
          };
        });
      }),
      terminate,
    };

    transportMocks.createWorkerTransport.mockReturnValue(mockTransport);

    const service = new BenchmarkRunnerService();
    const controller = new AbortController();
    const scenario = makeScenario({ mode: 'parallel', requestCount: 2 });

    const runPromise = service.run(scenario, 'worker-pool-1', controller.signal);

    // Wait a tick for warm-up to finish and real requests to be dispatched
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(executeCalls.length).toBe(3); // 1 warm-up + 2 parallel requests
    expect(executeCalls[1].options?.signal).toBe(controller.signal);
    expect(executeCalls[2].options?.signal).toBe(controller.signal);

    controller.abort('user cancelled');

    await expect(runPromise).rejects.toBeInstanceOf(WorkerHttpAbortError);
    expect(transportMocks.collectorStart).toHaveBeenCalledTimes(1);
    expect(transportMocks.collectorStop).toHaveBeenCalledTimes(1);
    // Worker pool stays warm for subsequent Retry
    expect(terminate).not.toHaveBeenCalled();

    service.dispose();
    expect(terminate).toHaveBeenCalledTimes(1);
  });

  it('stops sequential request chains immediately when signal aborts', async () => {
    transportMocks.collectorStop.mockImplementation(defaultMetrics);

    let callIndex = 0;
    const controller = new AbortController();

    const mockTransport: Partial<WorkerTransport<ScenarioRequestSpec, BenchmarkResponse>> = {
      execute: vi.fn((_req: ScenarioRequestSpec, options?: WorkerExecuteOptions) => {
        callIndex += 1;
        if (callIndex === 1) {
          // Warm-up
          return of({ generatedAt: Date.now(), bytes: 1, payload: 'a' });
        }
        if (callIndex === 2) {
          // First real request finishes, then abort triggers before second request
          controller.abort();
          return of({ generatedAt: Date.now(), bytes: 16, payload: '0123456789abcdef' });
        }
        return new Observable<BenchmarkResponse>((subscriber) => {
          if (options?.signal?.aborted) {
            subscriber.error(new WorkerHttpAbortError());
          }
        });
      }),
      terminate: vi.fn(),
    };

    transportMocks.createWorkerTransport.mockReturnValue(mockTransport);

    const service = new BenchmarkRunnerService();
    const scenario = makeScenario({ mode: 'sequential', requestCount: 10 });

    await expect(service.run(scenario, 'worker-pool-1', controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });

    // Only warm-up + first sequential request ran; remaining 9 were skipped
    expect(callIndex).toBe(2);
    expect(transportMocks.collectorStop).toHaveBeenCalledTimes(1);
  });

  it('cancels ReadableStream reader in drainResponseStream() when signal aborts', async () => {
    transportMocks.collectorStop.mockImplementation(defaultMetrics);

    const streamCancel = vi.fn();
    let emitSecondChunk: (() => void) | null = null;
    const controller = new AbortController();

    const stream = new ReadableStream<Uint8Array>({
      start(streamController) {
        streamController.enqueue(new Uint8Array([1, 2, 3, 4]));
        emitSecondChunk = () => {
          streamController.enqueue(new Uint8Array([5, 6]));
          streamController.close();
        };
      },
      cancel: streamCancel,
    });

    let callIndex = 0;
    const mockTransport: Partial<WorkerTransport<ScenarioRequestSpec, BenchmarkResponse>> = {
      execute: vi.fn(() => {
        callIndex += 1;
        if (callIndex === 1) {
          return of({ generatedAt: Date.now(), bytes: 1, payload: 'a' });
        }
        return of({ generatedAt: Date.now(), bytes: 6, body: stream });
      }),
      terminate: vi.fn(),
    };

    transportMocks.createWorkerTransport.mockReturnValue(mockTransport);

    const service = new BenchmarkRunnerService();
    const scenario = makeScenario({
      mode: 'sequential',
      requestCount: 1,
      request: { payloadBytes: 6, delayMs: 0, cpuBurnMs: 0, streaming: true },
    });

    const runPromise = service.run(scenario, 'worker-pool-1', controller.signal);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(emitSecondChunk).not.toBeNull();

    controller.abort();

    await expect(runPromise).rejects.toMatchObject({ name: 'AbortError' });
    expect(streamCancel).toHaveBeenCalledTimes(1);
    expect(transportMocks.collectorStop).toHaveBeenCalledTimes(1);
  });

  it('rejects before warm-up or collector.start() if signal is already aborted', async () => {
    const execute = vi.fn();
    transportMocks.createWorkerTransport.mockReturnValue({ execute, terminate: vi.fn() });

    const service = new BenchmarkRunnerService();
    const controller = new AbortController();
    controller.abort();

    await expect(
      service.run(makeScenario(), 'worker-pool-1', controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });

    expect(execute).not.toHaveBeenCalled();
    expect(transportMocks.collectorStart).not.toHaveBeenCalled();
    expect(transportMocks.collectorStop).not.toHaveBeenCalled();
  });

  it('runs main-thread mode successfully and aborts delayed main-thread runs cleanly', async () => {
    transportMocks.collectorStop.mockImplementation(defaultMetrics);

    const service = new BenchmarkRunnerService();
    const okResult = await service.run(
      makeScenario({ mode: 'sequential', requestCount: 2 }),
      'main-thread',
    );

    expect(okResult.successCount).toBe(2);
    expect(okResult.failureCount).toBe(0);
    expect(okResult.requestMetrics?.length).toBe(2);

    const controller = new AbortController();
    const delayedRun = service.run(
      makeScenario({
        mode: 'sequential',
        requestCount: 1,
        request: { payloadBytes: 32, delayMs: 5000, cpuBurnMs: 0 },
      }),
      'main-thread',
      controller.signal,
    );

    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.abort();

    await expect(delayedRun).rejects.toMatchObject({ name: 'AbortError' });
    expect(transportMocks.collectorStop).toHaveBeenCalledTimes(2);
  });

  it('counts non-abort request errors as failures without aborting the run', async () => {
    transportMocks.collectorStop.mockImplementation(defaultMetrics);

    let callIndex = 0;
    const mockTransport: Partial<WorkerTransport<ScenarioRequestSpec, BenchmarkResponse>> = {
      execute: vi.fn(() => {
        callIndex += 1;
        if (callIndex === 1) {
          return of({ generatedAt: Date.now(), bytes: 1, payload: 'a' });
        }
        return new Observable<BenchmarkResponse>((subscriber) => {
          subscriber.error(new Error('Transient worker error'));
        });
      }),
      terminate: vi.fn(),
    };

    transportMocks.createWorkerTransport.mockReturnValue(mockTransport);

    const service = new BenchmarkRunnerService();
    const result = await service.run(
      makeScenario({ mode: 'parallel', requestCount: 2 }),
      'worker-pool-4',
    );

    expect(result.successCount).toBe(0);
    expect(result.failureCount).toBe(2);
    expect(transportMocks.collectorStop).toHaveBeenCalledTimes(1);
  });
});
