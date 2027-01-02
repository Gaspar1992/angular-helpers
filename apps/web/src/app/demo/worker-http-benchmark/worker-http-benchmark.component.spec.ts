import { Injectable } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BenchmarkMode, BenchmarkRunResult } from './services/benchmark-runner.service';
import { SCENARIOS, type BenchmarkScenario } from './services/benchmark-scenarios';

const runnerMocks = vi.hoisted(() => ({
  run: vi.fn(),
  dispose: vi.fn(),
}));

vi.mock('./services/benchmark-runner.service', () => {
  @Injectable()
  class MockBenchmarkRunnerService {
    run = runnerMocks.run;
    dispose = runnerMocks.dispose;
  }
  return {
    BenchmarkRunnerService: MockBenchmarkRunnerService,
    calculateStageAverages: vi.fn(() => ({})),
  };
});

import { WorkerHttpBenchmarkComponent } from './worker-http-benchmark.component';

function makeResult(scenarioId: string, mode: BenchmarkMode): BenchmarkRunResult {
  return {
    scenarioId,
    mode,
    metrics: {
      totalMs: 42,
      longTaskCount: 0,
      longTaskTotalMs: 0,
      longTaskSupported: true,
      droppedFrames: 1,
      totalFrames: 60,
    },
    successCount: 1,
    failureCount: 0,
    requestMetrics: [
      {
        requestId: 'req-1',
        stages: [{ stage: 'worker-processing', durationMs: 10 }],
        totalDurationMs: 10,
        payloadSizeBytes: 128,
      },
    ],
  };
}

describe('WorkerHttpBenchmarkComponent', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    runnerMocks.run.mockReset();
    runnerMocks.dispose.mockReset();
  });

  function setup(
    runImpl: (
      scenario: BenchmarkScenario,
      mode: BenchmarkMode,
      signal?: AbortSignal,
    ) => Promise<BenchmarkRunResult>,
  ) {
    runnerMocks.run.mockImplementation(runImpl);

    const fixture = TestBed.createComponent(WorkerHttpBenchmarkComponent);
    fixture.detectChanges();
    return { fixture };
  }

  it('catches worker errors, shows inline alert with retry, and allows runAll() to report partial completion', async () => {
    vi.useFakeTimers();

    const { fixture } = setup(async (scenario, mode) => {
      if (mode === 'worker-pool-1') {
        throw new Error('Simulated worker failure');
      }
      return makeResult(scenario.id, mode);
    });

    const el = fixture.nativeElement as HTMLElement;
    const runAllBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Run all scenarios'),
    ) as HTMLButtonElement;

    runAllBtn.click();
    fixture.detectChanges();

    await vi.runAllTimersAsync();
    fixture.detectChanges();

    const banner = el.querySelector('[data-testid="benchmark-status-banner"]');
    expect(banner?.getAttribute('role')).toBe('alert');
    expect(banner?.textContent).toContain('Benchmark completed with errors');
    expect(banner?.textContent).toContain('Simulated worker failure');

    const callCountBeforeRetry = runnerMocks.run.mock.calls.length;
    expect(callCountBeforeRetry).toBeGreaterThan(3);

    const retryBtn = Array.from(banner?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent?.trim() === 'Retry',
    ) as HTMLButtonElement;
    expect(retryBtn).toBeTruthy();

    runnerMocks.run.mockImplementation(async (scenario, mode) => makeResult(scenario.id, mode));
    retryBtn.click();
    await vi.runAllTimersAsync();
    fixture.detectChanges();

    expect(runnerMocks.run.mock.calls.length).toBeGreaterThan(callCountBeforeRetry);
    const successBanner = el.querySelector('[data-testid="benchmark-status-banner"]');
    expect(successBanner?.getAttribute('role')).toBe('status');
    expect(successBanner?.textContent).toContain('Benchmark complete');

    const dismissBtn = successBanner?.querySelector(
      'button[aria-label="Dismiss message"]',
    ) as HTMLButtonElement;
    dismissBtn.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="benchmark-status-banner"]')).toBeNull();
  });

  it('displays live progress and cancels remaining modes and scenarios cleanly', async () => {
    vi.useFakeTimers();

    let resolveFirst!: (result: BenchmarkRunResult) => void;
    let receivedSignal: AbortSignal | undefined;
    const { fixture } = setup(
      (scenario, mode, signal) =>
        new Promise<BenchmarkRunResult>((resolve) => {
          if (runnerMocks.run.mock.calls.length === 1) {
            receivedSignal = signal;
            resolveFirst = resolve;
          } else {
            resolve(makeResult(scenario.id, mode));
          }
        }),
    );

    const el = fixture.nativeElement as HTMLElement;
    const runAllBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Run all scenarios'),
    ) as HTMLButtonElement;
    const resetBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Reset results'),
    ) as HTMLButtonElement;
    const cancelBtn = el.querySelector('[data-testid="benchmark-cancel-btn"]') as HTMLButtonElement;

    expect(cancelBtn.disabled).toBe(true);

    runAllBtn.click();
    fixture.detectChanges();

    expect(cancelBtn.disabled).toBe(false);
    expect(runAllBtn.disabled).toBe(true);
    expect(receivedSignal).toBeInstanceOf(AbortSignal);
    expect(receivedSignal?.aborted).toBe(false);
    const progress = el.querySelector('[data-testid="benchmark-progress"]');
    expect(progress?.textContent).toContain('0 /');

    cancelBtn.click();
    fixture.detectChanges();

    // AbortSignal is immediately aborted, and banner shows non-retryable cancelling status while settling
    expect(receivedSignal?.aborted).toBe(true);
    const settlingBanner = el.querySelector('[data-testid="benchmark-status-banner"]');
    expect(settlingBanner?.textContent).toContain('Cancelling benchmark');
    const settlingRetryBtn = Array.from(settlingBanner?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent?.trim() === 'Retry',
    );
    expect(settlingRetryBtn).toBeUndefined();

    resolveFirst(makeResult('first', 'main-thread'));
    await vi.runAllTimersAsync();
    fixture.detectChanges();

    expect(runnerMocks.run).toHaveBeenCalledTimes(1);
    expect(runAllBtn.disabled).toBe(false);
    expect(resetBtn.disabled).toBe(false);
    expect(cancelBtn.disabled).toBe(true);

    const banner = el.querySelector('[data-testid="benchmark-status-banner"]');
    expect(banner?.textContent).toContain('Benchmark cancelled');
    expect(banner?.textContent).toContain('Stopped after 0 /');
    const retryBtn = Array.from(banner?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent?.trim() === 'Retry',
    ) as HTMLButtonElement;
    expect(retryBtn).toBeTruthy();
    expect(retryBtn.disabled).toBe(false);

    // Aborted run wrote zero results and zero errors
    const firstTable = el.querySelector('table');
    expect(firstTable?.querySelectorAll('tbody td[colspan="5"]').length).toBe(3);
    expect(firstTable?.textContent).not.toContain('Failed:');
  });

  it('ignores abort rejections from runner.run() without writing errors or incrementing counters', async () => {
    vi.useFakeTimers();

    const { fixture } = setup(
      (_scenario, _mode, signal) =>
        new Promise<BenchmarkRunResult>((_resolve, reject) => {
          signal?.addEventListener(
            'abort',
            () => {
              const abortErr = new Error('Worker request aborted');
              abortErr.name = 'WorkerHttpAbortError';
              reject(abortErr);
            },
            { once: true },
          );
        }),
    );

    const el = fixture.nativeElement as HTMLElement;
    const firstRunBtn = el.querySelector('section header button') as HTMLButtonElement;
    const cancelBtn = el.querySelector('[data-testid="benchmark-cancel-btn"]') as HTMLButtonElement;

    firstRunBtn.click();
    fixture.detectChanges();

    cancelBtn.click();
    await vi.runAllTimersAsync();
    fixture.detectChanges();

    const banner = el.querySelector('[data-testid="benchmark-status-banner"]');
    expect(banner?.textContent).toContain('Benchmark cancelled');
    expect(banner?.textContent).toContain('Stopped after 0 / 3 runs.');
    expect(banner?.textContent).not.toContain('error');
    expect(firstRunBtn.disabled).toBe(false);

    const firstTable = el.querySelector('table');
    expect(firstTable?.querySelectorAll('tbody td[colspan="5"]').length).toBe(3);
    expect(firstTable?.textContent).not.toContain('Failed:');
  });

  it('supports running a single scenario, retrying it, resetting results, and preserving window.__runBenchmark hooks', async () => {
    vi.useFakeTimers();

    const { fixture } = setup(async (scenario, mode) => {
      if (mode === 'main-thread' && runnerMocks.run.mock.calls.length === 1) {
        throw new Error('First run failed');
      }
      return makeResult(scenario.id, mode);
    });

    const el = fixture.nativeElement as HTMLElement;
    const runScenarioBtn = Array.from(el.querySelectorAll('section button')).find((b) =>
      b.textContent?.includes('Run'),
    ) as HTMLButtonElement;

    runScenarioBtn.click();
    await vi.runAllTimersAsync();
    fixture.detectChanges();

    expect(runnerMocks.run).toHaveBeenCalledTimes(3);
    const retryBtn = Array.from(
      el.querySelectorAll('[data-testid="benchmark-status-banner"] button'),
    ).find((b) => b.textContent?.trim() === 'Retry') as HTMLButtonElement;
    retryBtn.click();
    await vi.runAllTimersAsync();
    fixture.detectChanges();

    expect(runnerMocks.run).toHaveBeenCalledTimes(6);

    // Verify Playwright window hooks
    expect(typeof window.__runBenchmark).toBe('function');
    const firstScenarioId = (
      fixture.componentInstance as unknown as {
        states(): Array<{ scenario: BenchmarkScenario }>;
      }
    ).states()[0].scenario.id;

    const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await window.__runBenchmark?.('unknown-scenario', 'worker');
    expect(consoleErrSpy).toHaveBeenCalled();

    await window.__runBenchmark?.(firstScenarioId, 'worker');
    expect(window.__benchmarkComplete).toBe(true);
    expect(window.__benchmarkMetrics?.length).toBeGreaterThan(0);
    expect(window.__droppedFramesWorker).toBe(1);
    expect(window.__droppedFramesFetch).toBe(1);
    expect(consoleLogSpy).toHaveBeenCalled();

    const resetBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Reset results'),
    ) as HTMLButtonElement;
    resetBtn.click();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="benchmark-status-banner"]')).toBeNull();
    fixture.destroy();
    expect(runnerMocks.dispose).toHaveBeenCalled();

    // All five global Playwright benchmark hooks are removed on destroy
    expect('__benchmarkMetrics' in window).toBe(false);
    expect('__droppedFramesWorker' in window).toBe(false);
    expect('__droppedFramesFetch' in window).toBe(false);
    expect('__benchmarkComplete' in window).toBe(false);
    expect('__runBenchmark' in window).toBe(false);
  });

  it('renders case-sensitive API names with docs-inline-code and Reset results as an outlined button', () => {
    const { fixture } = setup(async (scenario, mode) => makeResult(scenario.id, mode));
    const el = fixture.nativeElement as HTMLElement;

    const inlineCodeElements = Array.from(el.querySelectorAll('code.docs-inline-code'));
    expect(inlineCodeElements.map((node) => node.textContent?.trim())).toEqual([
      'longtask',
      'requestAnimationFrame',
    ]);
    for (const node of inlineCodeElements) {
      expect(node.classList.contains('badge')).toBe(false);
    }

    const resetBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Reset results'),
    ) as HTMLButtonElement;
    expect(resetBtn).toBeTruthy();
    expect(resetBtn.classList.contains('btn-outline')).toBe(true);
    expect(resetBtn.classList.contains('btn-sm')).toBe(true);
    expect(resetBtn.classList.contains('btn-ghost')).toBe(false);
  });

  it('renders monochrome inline SVG icons on action buttons without raw play or stop glyphs', () => {
    const { fixture } = setup(async (scenario, mode) => makeResult(scenario.id, mode));
    const el = fixture.nativeElement as HTMLElement;

    expect(el.textContent).not.toMatch(/[\u25b6\u23f9]/);

    const runAllBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Run all scenarios'),
    ) as HTMLButtonElement;
    const cancelBtn = el.querySelector('[data-testid="benchmark-cancel-btn"]') as HTMLButtonElement;
    const runScenarioBtns = Array.from(
      el.querySelectorAll<HTMLButtonElement>('section header button'),
    );

    expect(runAllBtn).toBeTruthy();
    expect(cancelBtn).toBeTruthy();
    expect(runScenarioBtns.length).toBeGreaterThan(0);

    for (const button of [runAllBtn, cancelBtn, ...runScenarioBtns]) {
      const icon = button.querySelector('svg[aria-hidden="true"]');
      expect(icon).toBeTruthy();
      expect(icon?.classList.contains('fill-current')).toBe(true);
      expect(icon?.classList.contains('shrink-0')).toBe(true);
      expect(button.textContent).not.toMatch(/[\u25b6\u23f9]/);
    }

    expect(runAllBtn.textContent?.trim()).toBe('Run all scenarios');
    expect(cancelBtn.textContent?.trim()).toBe('Cancel');
    for (const button of runScenarioBtns) {
      expect(button.textContent?.trim()).toBe('Run');
    }
  });

  it('renders scenario-specific sr-only captions, scoped column headers, and scoped row headers on all benchmark tables', async () => {
    vi.useFakeTimers();

    const { fixture } = setup(async (scenario, mode) => {
      if (mode === 'worker-pool-1') {
        throw new Error('Simulated failure');
      }
      return makeResult(scenario.id, mode);
    });
    const el = fixture.nativeElement as HTMLElement;

    const assertTableSemantics = () => {
      const tables = Array.from(el.querySelectorAll('table'));
      expect(tables.length).toBe(SCENARIOS.length);

      tables.forEach((table, index) => {
        const scenario = SCENARIOS[index];
        const caption = table.firstElementChild;
        expect(caption?.tagName).toBe('CAPTION');
        expect(caption?.classList.contains('sr-only')).toBe(true);
        expect(caption?.textContent?.trim()).toBe(`${scenario.title} benchmark results`);

        const colHeaders = Array.from(table.querySelectorAll('thead th[scope="col"]'));
        expect(colHeaders.map((th) => th.textContent?.trim())).toEqual([
          'Mode',
          'Total time',
          'Long tasks',
          'Long task time',
          'Dropped frames',
          'OK / Fail',
        ]);

        const rowHeaders = Array.from(table.querySelectorAll('tbody th[scope="row"]'));
        expect(rowHeaders.map((th) => th.textContent?.trim())).toEqual([
          'Main thread',
          'Worker (pool=1)',
          'Worker (pool=4)',
        ]);
        for (const rowHeader of rowHeaders) {
          expect(rowHeader.classList.contains('text-left')).toBe(true);
        }
      });
    };

    // Initial unrun state (rows with spanned placeholder cells)
    assertTableSemantics();
    expect(el.querySelectorAll('table tbody td[colspan="5"]').length).toBe(SCENARIOS.length * 3);

    // Run first scenario so its table contains both result rows and a spanned error row
    const firstRunBtn = el.querySelector('section header button') as HTMLButtonElement;
    firstRunBtn.click();
    await vi.runAllTimersAsync();
    fixture.detectChanges();

    assertTableSemantics();
    const firstTable = el.querySelector('table');
    expect(firstTable?.querySelectorAll('tbody td[colspan="5"]').length).toBe(1);
    expect(firstTable?.textContent).toContain('Failed: Simulated failure');
  });
});
