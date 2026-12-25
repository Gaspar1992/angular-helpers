import type { BenchmarkRequest } from './benchmark-workload';

/**
 * Benchmark scenarios — deterministic workloads.
 *
 * Each scenario describes WHAT to simulate, not HOW to dispatch. The runner
 * applies the same scenario across all transport modes so the only variable
 * being measured is where the work runs (main thread vs worker), not the
 * shape of the work itself.
 */
export type ScenarioRequestSpec = BenchmarkRequest;

export interface BenchmarkScenario {
  id: string;
  title: string;
  description: string;
  /** Concurrency model for dispatch. */
  mode: 'sequential' | 'parallel';
  /** Number of requests to fire. */
  requestCount: number;
  /** Per-request workload spec. */
  request: ScenarioRequestSpec;
  /**
   * Optional CPU burn on the main thread DURING the run, started in parallel
   * with the requests. Used to demonstrate the off-main-thread benefit when
   * the UI itself is doing real work.
   */
  mainThreadCpuBurnMs?: number;
}

export const SCENARIOS: readonly BenchmarkScenario[] = [
  {
    id: 'small-sequential',
    title: '100 small requests (sequential)',
    description: 'Pure transport overhead: tiny payload, no server work, fired one after another.',
    mode: 'sequential',
    requestCount: 100,
    request: { payloadBytes: 256, delayMs: 0, cpuBurnMs: 0 },
  },
  {
    id: 'large-payload',
    title: '1 large response (10MB JSON)',
    description: 'Serialization cost: a single response with a 10MB string payload.',
    mode: 'sequential',
    requestCount: 1,
    request: { payloadBytes: 10 * 1024 * 1024, delayMs: 0, cpuBurnMs: 0 },
  },
  {
    id: 'parallel-burst',
    title: '50 requests in parallel burst',
    description: 'Pool benefit: 50 requests fired at once, each with 50ms simulated server delay.',
    mode: 'parallel',
    requestCount: 50,
    request: { payloadBytes: 1024, delayMs: 50, cpuBurnMs: 0 },
  },
  {
    id: 'cpu-during-requests',
    title: '20 requests + 500ms main-thread CPU burn',
    description:
      'Real-world jank case: the UI is busy (heavy CPU) while requests run. Workers should keep frames smooth; main-thread cannot.',
    mode: 'parallel',
    requestCount: 20,
    request: { payloadBytes: 4096, delayMs: 30, cpuBurnMs: 20 },
    mainThreadCpuBurnMs: 500,
  },
  {
    id: 'heavy-streaming',
    title: 'Large Dataset Streaming (10MB)',
    description:
      'Zero memory block: progressively streams a 10MB dataset in chunks with simulated latency.',
    mode: 'sequential',
    requestCount: 1,
    request: { payloadBytes: 10 * 1024 * 1024, delayMs: 200, cpuBurnMs: 0, streaming: true },
  },
  {
    id: 'threshold-bypass',
    title: '100 small POST requests (with 1KB threshold)',
    description:
      'Bypass benefit: 100 POST requests (500 bytes each) with threshold configured. Should execute on main thread to avoid IPC overhead.',
    mode: 'sequential',
    requestCount: 100,
    request: { payloadBytes: 500, delayMs: 0, cpuBurnMs: 0 },
  },
  {
    id: 'large-transferable',
    title: '5 large requests & responses (5MB each)',
    description:
      'Transferable benefit: 5 requests and responses of 5MB. Measures the reduction in serialization/deserialization times using zero-copy transfer.',
    mode: 'sequential',
    requestCount: 5,
    request: { payloadBytes: 5 * 1024 * 1024, delayMs: 0, cpuBurnMs: 0 },
  },
];
