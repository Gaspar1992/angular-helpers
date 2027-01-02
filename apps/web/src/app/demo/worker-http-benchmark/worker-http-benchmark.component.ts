import {
  ChangeDetectionStrategy,
  afterNextRender,
  Component,
  type OnDestroy,
  type OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';

import { SCENARIOS } from './services/benchmark-scenarios';
import type { BenchmarkScenario } from './services/benchmark-scenarios';
import {
  BenchmarkRunnerService,
  type BenchmarkMode,
  calculateStageAverages,
} from './services/benchmark-runner.service';
import type { BenchmarkRunResult } from './services/benchmark-runner.service';
import type { RequestMetrics } from './services/metrics-collector';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import {
  DemoStatusBannerComponent,
  type DemoBannerTone,
} from '../shared/demo-status-banner.component';
import { createAsyncAction, extractErrorMessage } from '../shared/demo-async-action';
import { ScrollableRegionDirective } from '../../shared/directives/scrollable-region.directive';

const MODES: readonly BenchmarkMode[] = ['main-thread', 'worker-pool-1', 'worker-pool-4'];

const MODE_LABELS: Record<BenchmarkMode, string> = {
  'main-thread': 'Main thread',
  'worker-pool-1': 'Worker (pool=1)',
  'worker-pool-4': 'Worker (pool=4)',
};

interface ScenarioState {
  scenario: BenchmarkScenario;
  runningMode: BenchmarkMode | null;
  results: Partial<Record<BenchmarkMode, BenchmarkRunResult>>;
  errors: Partial<Record<BenchmarkMode, string>>;
  /** Granular request metrics for performance analysis */
  granularMetrics?: Partial<Record<BenchmarkMode, RequestMetrics[]>>;
}

interface BenchmarkBannerState {
  tone: DemoBannerTone;
  title: string;
  message: string;
  canRetry: boolean;
}

type RunTarget = { type: 'all' } | { type: 'scenario'; scenario: BenchmarkScenario };

@Component({
  selector: 'app-worker-http-benchmark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, DemoHeroComponent, DemoStatusBannerComponent, ScrollableRegionDirective],
  providers: [BenchmarkRunnerService],
  template: `
    <div class="demo-page">
      <app-demo-hero
        icon="📊"
        eyebrow="@angular-helpers/worker-http"
        title="Worker HTTP — Benchmark Suite"
        subtitle="Reproducible measurements: main thread vs worker transports."
        [tags]="[
          { label: 'Long Tasks', tone: 'primary' },
          { label: 'Dropped Frames', tone: 'secondary' },
          { label: 'Wall Clock', tone: 'accent' },
        ]"
      />

      <div
        class="bg-base-200 border border-base-300 rounded-xl p-5 mb-6 text-sm text-base-content/80 leading-relaxed"
      >
        <p class="m-0 mb-2">
          <strong class="text-base-content">How this works:</strong>
          each scenario simulates identical "server" work (CPU burn + delay + payload generation).
          The only difference between modes is where the work runs.
        </p>
        <p class="m-0">
          <strong class="text-base-content">Long Tasks</strong> are PerformanceObserver
          <code class="docs-inline-code">longtask</code>
          entries (Chromium-only). <strong class="text-base-content">Dropped frames</strong> are
          <code class="docs-inline-code">requestAnimationFrame</code>
          gaps &gt; 25ms — works in every browser.
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-2 mb-6">
        <button
          type="button"
          class="btn btn-primary btn-sm"
          [disabled]="isAnyRunning()"
          (click)="runAll()"
        >
          <svg aria-hidden="true" class="w-3 h-3 fill-current shrink-0" viewBox="0 0 16 16">
            <path
              d="M4 3.2v9.6a.6.6 0 0 0 .92.5l7.4-4.8a.6.6 0 0 0 0-1L4.92 2.7A.6.6 0 0 0 4 3.2z"
            ></path>
          </svg>
          <span>Run all scenarios</span>
        </button>
        <button
          type="button"
          class="btn btn-error btn-outline btn-sm"
          data-testid="benchmark-cancel-btn"
          [disabled]="!isAnyRunning()"
          (click)="cancelRun()"
        >
          <svg aria-hidden="true" class="w-3 h-3 fill-current shrink-0" viewBox="0 0 16 16">
            <rect x="3" y="3" width="10" height="10" rx="1.5"></rect>
          </svg>
          <span>Cancel</span>
        </button>
        <button
          type="button"
          class="btn btn-outline btn-sm"
          [disabled]="isAnyRunning()"
          (click)="reset()"
        >
          Reset results
        </button>
        @if (isAnyRunning() && totalRuns() > 0) {
          <span
            role="status"
            aria-live="polite"
            data-testid="benchmark-progress"
            class="inline-flex items-center gap-2 text-xs font-mono text-base-content/80 bg-base-200 border border-base-300 rounded-lg px-3 py-1.5"
          >
            <span
              class="loading loading-spinner loading-xs motion-reduce:animate-none"
              aria-hidden="true"
            ></span>
            <span>{{ completedRuns() }} / {{ totalRuns() }}</span>
            @if (activeScenarioTitle(); as activeTitle) {
              <span class="text-base-content/70">· {{ activeTitle }}</span>
            }
            @if (activeMode(); as mode) {
              <span class="text-primary">({{ modeLabel(mode) }})</span>
            }
          </span>
        }
        @if (longTaskUnsupported()) {
          <span class="badge badge-warning badge-sm self-center">
            Long Task API unsupported in this browser — using dropped frames only
          </span>
        }
      </div>

      @if (banner(); as statusBanner) {
        <app-demo-status-banner
          class="mb-6"
          [tone]="statusBanner.tone"
          [title]="statusBanner.title"
          [message]="statusBanner.message"
          [dismissible]="true"
          [retryLabel]="statusBanner.canRetry ? 'Retry' : ''"
          [retryDisabled]="isAnyRunning()"
          testId="benchmark-status-banner"
          (retry)="retryLastRun()"
          (dismiss)="dismissBanner()"
        />
      }

      <div class="space-y-6">
        @for (state of states(); track state.scenario.id) {
          <section class="bg-base-200 border border-base-300 rounded-xl p-5 sm:p-6">
            <header class="flex flex-wrap items-start justify-between gap-3 mb-3">
              <div class="flex-1 min-w-0">
                <h2 class="text-lg font-bold text-base-content m-0">{{ state.scenario.title }}</h2>
                <p class="text-sm text-base-content/80 m-0 mt-1">
                  {{ state.scenario.description }}
                </p>
              </div>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                [disabled]="isAnyRunning()"
                (click)="runScenario(state.scenario)"
              >
                @if (state.runningMode) {
                  <span
                    class="loading loading-spinner loading-xs motion-reduce:animate-none"
                    aria-hidden="true"
                  ></span>
                  Running ({{ modeLabel(state.runningMode) }})
                } @else {
                  <svg aria-hidden="true" class="w-3 h-3 fill-current shrink-0" viewBox="0 0 16 16">
                    <path
                      d="M4 3.2v9.6a.6.6 0 0 0 .92.5l7.4-4.8a.6.6 0 0 0 0-1L4.92 2.7A.6.6 0 0 0 4 3.2z"
                    ></path>
                  </svg>
                  <span>Run</span>
                }
              </button>
            </header>

            <div
              class="overflow-x-auto"
              [appScrollableRegion]="state.scenario.title + ' benchmark results table'"
            >
              <table class="table table-sm w-full">
                <caption class="sr-only">
                  {{
                    state.scenario.title
                  }}
                  benchmark results
                </caption>
                <thead>
                  <tr>
                    <th scope="col" class="text-base-content/70">Mode</th>
                    <th scope="col" class="text-base-content/70 text-right">Total time</th>
                    <th scope="col" class="text-base-content/70 text-right">Long tasks</th>
                    <th scope="col" class="text-base-content/70 text-right">Long task time</th>
                    <th scope="col" class="text-base-content/70 text-right">Dropped frames</th>
                    <th scope="col" class="text-base-content/70 text-right">OK / Fail</th>
                  </tr>
                </thead>
                <tbody>
                  @for (mode of modes; track mode) {
                    @let result = state.results[mode];
                    @let modeError = state.errors[mode];
                    <tr>
                      <th scope="row" class="text-left font-semibold text-base-content">
                        {{ modeLabel(mode) }}
                      </th>
                      @if (result) {
                        <td class="text-right font-mono">
                          {{ result.metrics.totalMs | number: '1.0-0' }} ms
                        </td>
                        <td class="text-right font-mono">
                          @if (result.metrics.longTaskSupported) {
                            {{ result.metrics.longTaskCount }}
                          } @else {
                            <span class="text-text-muted">n/a</span>
                          }
                        </td>
                        <td class="text-right font-mono">
                          @if (result.metrics.longTaskSupported) {
                            {{ result.metrics.longTaskTotalMs | number: '1.0-0' }} ms
                          } @else {
                            <span class="text-text-muted">n/a</span>
                          }
                        </td>
                        <td class="text-right font-mono">
                          {{ result.metrics.droppedFrames }} /
                          <span class="text-base-content/60">{{ result.metrics.totalFrames }}</span>
                        </td>
                        <td class="text-right font-mono">
                          <span class="text-success">{{ result.successCount }}</span> /
                          <span class="text-error">{{ result.failureCount }}</span>
                        </td>
                      } @else if (modeError) {
                        <td colspan="5" class="text-center text-error text-xs font-medium">
                          Failed: {{ modeError }}
                        </td>
                      } @else {
                        <td colspan="5" class="text-center text-text-muted italic">not run yet</td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }
      </div>

      <footer class="mt-8 text-xs text-base-content/60 text-center">
        Numbers vary by hardware, browser and current system load. Run a scenario multiple times and
        watch the trend, not a single value.
      </footer>
    </div>
  `,
})
export class WorkerHttpBenchmarkComponent implements OnInit, OnDestroy {
  private readonly runner = inject(BenchmarkRunnerService);

  protected readonly modes = MODES;
  protected readonly states = signal<ScenarioState[]>(
    SCENARIOS.map((scenario) => ({ scenario, results: {}, errors: {}, runningMode: null })),
  );

  protected readonly suiteAction = createAsyncAction<void>();
  protected readonly completedRuns = signal(0);
  protected readonly totalRuns = signal(0);
  protected readonly failedRuns = signal(0);
  protected readonly activeScenarioTitle = signal<string | null>(null);
  protected readonly activeMode = signal<BenchmarkMode | null>(null);
  protected readonly banner = signal<BenchmarkBannerState | null>(null);
  private readonly lastRunTarget = signal<RunTarget | null>(null);

  protected readonly isAnyRunning = computed(
    () => this.suiteAction.isPending() || this.states().some((s) => s.runningMode !== null),
  );

  protected readonly longTaskUnsupported = signal(false);

  constructor() {
    afterNextRender(() => {
      const supported =
        typeof PerformanceObserver !== 'undefined' &&
        (PerformanceObserver.supportedEntryTypes ?? []).includes('longtask');
      this.longTaskUnsupported.set(!supported);
    });
  }

  protected modeLabel(mode: BenchmarkMode): string {
    return MODE_LABELS[mode];
  }

  protected async runScenario(scenario: BenchmarkScenario): Promise<void> {
    await this.executeSuite([scenario], { type: 'scenario', scenario });
  }

  protected async runAll(): Promise<void> {
    const scenarios = this.states().map((s) => s.scenario);
    await this.executeSuite(scenarios, { type: 'all' });
  }

  protected cancelRun(): void {
    if (!this.isAnyRunning()) {
      return;
    }
    this.suiteAction.cancel();
    this.banner.set({
      tone: 'warning',
      title: 'Cancelling benchmark…',
      message: 'Stopping active run…',
      canRetry: false,
    });
  }

  protected async retryLastRun(): Promise<void> {
    const target = this.lastRunTarget();
    if (!target || this.isAnyRunning()) {
      return;
    }
    if (target.type === 'all') {
      await this.runAll();
    } else {
      await this.runScenario(target.scenario);
    }
  }

  protected dismissBanner(): void {
    this.banner.set(null);
  }

  protected reset(): void {
    this.suiteAction.reset();
    this.completedRuns.set(0);
    this.totalRuns.set(0);
    this.failedRuns.set(0);
    this.activeScenarioTitle.set(null);
    this.activeMode.set(null);
    this.banner.set(null);
    this.lastRunTarget.set(null);
    this.states.set(
      SCENARIOS.map((scenario) => ({ scenario, results: {}, errors: {}, runningMode: null })),
    );
  }

  ngOnInit(): void {
    // Expose metrics to global window for Playwright tests
    this.setupGlobalTestInterface();
  }

  ngOnDestroy(): void {
    this.suiteAction.cancel();
    this.runner.dispose();
    this.teardownGlobalTestInterface();
  }

  private async executeSuite(
    scenarios: readonly BenchmarkScenario[],
    target: RunTarget,
  ): Promise<void> {
    const total = scenarios.length * MODES.length;
    this.lastRunTarget.set(target);
    this.completedRuns.set(0);
    this.totalRuns.set(total);
    this.failedRuns.set(0);
    this.banner.set(null);

    let lastErrorMessage = '';

    await this.suiteAction.run(async (signal) => {
      try {
        for (const scenario of scenarios) {
          if (signal.aborted) {
            break;
          }

          for (const mode of MODES) {
            if (signal.aborted) {
              break;
            }

            this.activeScenarioTitle.set(scenario.title);
            this.activeMode.set(mode);
            this.updateState(scenario.id, (s) => {
              const nextErrors = { ...s.errors };
              delete nextErrors[mode];
              return { ...s, runningMode: mode, errors: nextErrors };
            });

            try {
              const result = await this.runner.run(scenario, mode, signal);
              if (signal.aborted) {
                break;
              }
              this.updateState(scenario.id, (s) => ({
                ...s,
                results: { ...s.results, [mode]: result },
              }));
              this.completedRuns.update((count) => count + 1);
            } catch (error: unknown) {
              if (signal.aborted || isAbortError(error)) {
                break;
              }
              const message = extractErrorMessage(error, `Failed to run ${this.modeLabel(mode)}.`);
              lastErrorMessage = `${scenario.title} (${this.modeLabel(mode)}): ${message}`;
              this.failedRuns.update((count) => count + 1);
              this.completedRuns.update((count) => count + 1);
              this.updateState(scenario.id, (s) => ({
                ...s,
                errors: { ...s.errors, [mode]: message },
              }));
              this.banner.set({
                tone: 'error',
                title: 'Scenario execution error',
                message: lastErrorMessage,
                canRetry: true,
              });
            } finally {
              this.updateState(scenario.id, (s) => ({ ...s, runningMode: null }));
            }

            if (signal.aborted) {
              break;
            }
            // Brief idle gap between modes so the previous run's effects settle.
            await wait(150, signal);
          }
        }
      } finally {
        this.activeScenarioTitle.set(null);
        this.activeMode.set(null);
      }

      const completed = this.completedRuns();
      const failed = this.failedRuns();

      if (signal.aborted) {
        this.banner.set({
          tone: 'warning',
          title: 'Benchmark cancelled',
          message: `Stopped after ${completed} / ${total} runs.`,
          canRetry: true,
        });
        return;
      }

      if (failed > 0) {
        const succeeded = completed - failed;
        this.banner.set({
          tone: 'error',
          title: 'Benchmark completed with errors',
          message: `Completed ${succeeded} / ${total} runs (${failed} failed). ${lastErrorMessage}`,
          canRetry: true,
        });
        return;
      }

      this.banner.set({
        tone: 'success',
        title: 'Benchmark complete',
        message: `Completed ${completed} / ${total} runs successfully.`,
        canRetry: false,
      });
    });
  }

  private updateState(scenarioId: string, mutator: (s: ScenarioState) => ScenarioState): void {
    this.states.update((arr) => arr.map((s) => (s.scenario.id === scenarioId ? mutator(s) : s)));
  }

  /**
   * Sets up global window interface for Playwright test instrumentation.
   * Exposes:
   * - window.__benchmarkMetrics - granular per-request stage timings
   * - window.__droppedFramesWorker / __droppedFramesFetch - UI smoothness metrics
   * - window.__benchmarkComplete - completion flag
   * - window.__runBenchmark - programmatic execution for tests
   */
  private setupGlobalTestInterface(): void {
    if (typeof window === 'undefined') return;

    // Expose granular metrics from all scenarios
    Object.defineProperty(window, '__benchmarkMetrics', {
      get: () => this.getAllGranularMetrics(),
      configurable: true,
    });

    // Expose dropped frames by mode
    Object.defineProperty(window, '__droppedFramesWorker', {
      get: () => this.getDroppedFramesForMode('worker-pool-1'),
      configurable: true,
    });
    Object.defineProperty(window, '__droppedFramesFetch', {
      get: () => this.getDroppedFramesForMode('main-thread'),
      configurable: true,
    });

    // Completion flag - set when any scenario finishes
    window.__benchmarkComplete = false;

    // Programmatic runner for tests
    window.__runBenchmark = async (scenarioId: string, mode: string) => {
      const scenario = this.states().find((s) => s.scenario.id === scenarioId)?.scenario;
      if (!scenario) {
        // oxlint-disable-next-line no-console -- benchmark helper exposed on window for perf tests; surfaces errors to stdout
        console.error(`Scenario not found: ${scenarioId}`);
        return;
      }

      // Map transport mode to BenchmarkMode
      const modeMap: Record<string, BenchmarkMode> = {
        worker: 'worker-pool-1',
        fetch: 'main-thread',
        'worker-pool-4': 'worker-pool-4',
      };
      const benchmarkMode = modeMap[mode] || (mode as BenchmarkMode);

      await this.runScenarioWithGranularMetrics(scenario, benchmarkMode);
      window.__benchmarkComplete = true;
    };
  }

  private teardownGlobalTestInterface(): void {
    if (typeof window === 'undefined') return;

    delete window.__benchmarkMetrics;
    delete window.__droppedFramesWorker;
    delete window.__droppedFramesFetch;
    delete window.__benchmarkComplete;
    delete window.__runBenchmark;
  }

  /**
   * Collects granular metrics from all completed scenario runs.
   */
  private getAllGranularMetrics(): RequestMetrics[] {
    const allMetrics: RequestMetrics[] = [];
    for (const state of this.states()) {
      if (!state.granularMetrics) continue;
      for (const metrics of Object.values(state.granularMetrics)) {
        if (metrics) allMetrics.push(...metrics);
      }
    }
    return allMetrics;
  }

  /**
   * Gets dropped frames for a specific transport mode.
   */
  private getDroppedFramesForMode(mode: BenchmarkMode): number {
    for (const state of this.states()) {
      const result = state.results[mode];
      if (result) return result.metrics.droppedFrames;
    }
    return 0;
  }

  /**
   * Runs a scenario with granular metrics collection for stage analysis.
   */
  private async runScenarioWithGranularMetrics(
    scenario: BenchmarkScenario,
    mode: BenchmarkMode,
  ): Promise<void> {
    this.updateState(scenario.id, (s) => ({ ...s, runningMode: mode }));

    try {
      const result = await this.runner.run(scenario, mode);

      // Store granular metrics if available in result
      const granularMetrics = result.requestMetrics || [];

      this.updateState(scenario.id, (s) => ({
        ...s,
        results: { ...s.results, [mode]: result },
        granularMetrics: { ...s.granularMetrics, [mode]: granularMetrics },
        runningMode: null,
      }));

      // Log stage breakdown for debugging
      if (granularMetrics.length > 0 && mode === 'worker-pool-1') {
        const averages = calculateStageAverages(granularMetrics);
        // oxlint-disable-next-line no-console -- benchmark diagnostics consumed by perf tests via console output
        console.log(`Scenario "${scenario.id}" stage averages:`, averages);
      }
    } finally {
      this.updateState(scenario.id, (s) => ({ ...s, runningMode: null }));
    }
  }
}

function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return true;
  }
  return (
    error instanceof Error && (error.name === 'AbortError' || error.name === 'WorkerHttpAbortError')
  );
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
