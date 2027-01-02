/// <reference lib="webworker" />
import {
  simulateBenchmarkResponse,
  type BenchmarkRequest,
  type BenchmarkResponse,
} from '../app/demo/worker-http-benchmark/services/benchmark-workload';

/**
 * Benchmark worker — deterministic synthetic backend.
 *
 * Receives a request describing what work to simulate, performs that work
 * inside the worker (cpu burn, payload generation, delay), then returns a
 * synthetic response. By keeping the simulated server work identical across
 * transports (Worker vs main-thread baseline), the only variable measured
 * is the cost of the transport itself.
 *
 * Request payload shape:
 * {
 *   payloadBytes: number;   // generated synthetic JSON of ~this size
 *   delayMs: number;        // setTimeout to simulate network/server latency
 *   cpuBurnMs: number;      // synchronous work to simulate parsing/serialization on the server side
 * }
 */

const activeRequests = new Map<string, AbortController>();

function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return true;
  }
  return (
    error instanceof Error && (error.name === 'AbortError' || error.name === 'WorkerHttpAbortError')
  );
}

/**
 * Benchmark worker — deterministic synthetic backend with granular timing.
 *
 * Receives a request describing what work to simulate, performs that work
 * inside the worker (cpu burn, payload generation, delay), then returns a
 * synthetic response with detailed stage timing for performance analysis.
 */
async function handleMessage(data: {
  type: string;
  requestId?: string;
  payload?: BenchmarkRequest;
  timing?: unknown;
}): Promise<void> {
  const { type, requestId, payload } = data;

  if (type === 'cancel') {
    if (requestId) {
      const controller = activeRequests.get(requestId);
      if (controller) {
        activeRequests.delete(requestId);
        controller.abort();
      }
    }
    return;
  }

  if (type !== 'request') {
    return;
  }

  const controller = new AbortController();
  if (requestId) {
    activeRequests.set(requestId, controller);
  }

  try {
    // Capture entry timestamp for transfer-in timing
    const workerReceivedAt = performance.now();

    const req = (payload as BenchmarkRequest) ?? { payloadBytes: 0, delayMs: 0, cpuBurnMs: 0 };

    // Deserialize request (minimal for this synthetic worker)
    const deserializationStart = performance.now();
    // In a real worker-http scenario, this would deserialize SerializableRequest
    const deserializationEnd = performance.now();

    // Worker processing stage
    const processingStart = performance.now();
    const result: BenchmarkResponse = await simulateBenchmarkResponse(req, controller.signal);
    const processingEnd = performance.now();

    if (controller.signal.aborted) {
      if (result.body instanceof ReadableStream) {
        void result.body.cancel(controller.signal.reason).catch(() => undefined);
      }
      return;
    }

    // Serialize response
    const serializationStart = performance.now();
    const serializationEnd = performance.now();

    // Capture exit timestamp for transfer-out timing
    const workerSendingAt = performance.now();

    const transferables: Transferable[] = [];
    if (result.body instanceof ReadableStream) {
      const { needsPolyfill, serializeStreamToPort } =
        await import('@angular-helpers/worker-http/streams-polyfill');
      if (controller.signal.aborted) {
        void result.body.cancel(controller.signal.reason).catch(() => undefined);
        return;
      }
      if (needsPolyfill()) {
        const port = serializeStreamToPort(result.body);
        result.body = { __isStreamPolyfillPort: true, port };
        transferables.push(port);
      } else {
        transferables.push(result.body);
      }
    }

    if (controller.signal.aborted) {
      return;
    }

    const workerTiming = {
      // Time from message received to start of processing
      deserializationMs: deserializationEnd - deserializationStart,
      // Time spent doing actual work
      processingMs: processingEnd - processingStart,
      // Time to serialize response
      serializationMs: serializationEnd - serializationStart,
      // Total time in worker (for transfer calculations)
      totalInWorkerMs: workerSendingAt - workerReceivedAt,
      // Timestamps for calculating transfer times on main thread
      workerReceivedAt,
      workerSendingAt,
    };

    (result as unknown as { workerTiming: typeof workerTiming }).workerTiming = workerTiming;

    self.postMessage(
      {
        type: 'response',
        requestId,
        result,
        workerTiming,
      },
      transferables,
    );
  } catch (error: unknown) {
    if (controller.signal.aborted || isAbortError(error)) {
      return;
    }
    throw error;
  } finally {
    if (requestId && activeRequests.get(requestId) === controller) {
      activeRequests.delete(requestId);
    }
  }
}

/**
 * onmessage — handles both direct messages and the batch envelope
 * sent by createWorkerTransport (which wraps requests in
 * `{ type: 'batch', messages: [...] }` via queueMicrotask).
 */
self.onmessage = async (event: MessageEvent) => {
  const data = event.data;

  if (data?.type === 'batch' && Array.isArray(data.messages)) {
    await Promise.all(data.messages.map((msg: any) => handleMessage(msg)));
  } else {
    await handleMessage(data);
  }
};
