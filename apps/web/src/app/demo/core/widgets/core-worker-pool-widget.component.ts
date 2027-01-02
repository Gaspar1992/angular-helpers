import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { injectPlatform, injectWorkerPool } from '@angular-helpers/core';
import {
  countPrimesUpTo,
  type PrimeCountExecutionMode,
  type PrimeCountRequest,
  type PrimeCountResult,
} from '../../../../workers/prime-count';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { CORE_SNIPPETS } from '../core.snippets';

interface WorkerJobLog {
  readonly id: number;
  readonly label: string;
  readonly limit: number;
  readonly status: 'running' | 'completed' | 'failed';
  readonly durationMs: number | null;
  readonly mode: PrimeCountExecutionMode | null;
  readonly result: string;
}

@Component({
  selector: 'app-core-worker-pool-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent],
  host: { class: 'block' },
  template: `
    <app-demo-card [demo]="demo" data-testid="core-worker-pool-card">
      <div class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="btn btn-primary btn-sm"
            [disabled]="runningJobs() > 0"
            data-testid="core-run-batch"
            (click)="runParallelBatch()"
          >
            Run 4 Concurrent Tasks
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm border border-base-content/15"
            [disabled]="runningJobs() > 0"
            (click)="runSingleJob()"
          >
            Run Single Task
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm text-base-content border border-base-content/15"
            [disabled]="jobLogs().length === 0 || runningJobs() > 0"
            (click)="clearJobs()"
          >
            Clear
          </button>
        </div>

        <div
          class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-base-100/90 border border-base-content/10 px-3 py-2 text-xs"
        >
          <span class="font-medium text-text-muted">Execution mode</span>
          <span
            class="px-2.5 py-0.5 rounded-full text-[11px] font-bold border"
            data-testid="core-worker-execution-mode"
            [class.bg-success/15]="executionMode() === 'worker'"
            [class.text-success]="executionMode() === 'worker'"
            [class.border-success/30]="executionMode() === 'worker'"
            [class.bg-info/15]="executionMode() === 'ready'"
            [class.text-info]="executionMode() === 'ready'"
            [class.border-info/30]="executionMode() === 'ready'"
            [class.bg-warning/15]="executionMode() === 'fallback'"
            [class.text-warning]="executionMode() === 'fallback'"
            [class.border-warning/30]="executionMode() === 'fallback'"
          >
            {{ executionModeLabel() }}
          </span>
        </div>

        @if (executionMode() === 'fallback') {
          <p class="text-xs text-text-muted m-0 px-1" data-testid="core-worker-fallback-note">
            Web Workers are unavailable or blocked in this environment; tasks execute on the main
            thread via <code>fallbackExecutor</code>.
          </p>
        }

        <div class="grid grid-cols-3 gap-3">
          <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
            <div class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
              Active Tasks
            </div>
            <div class="text-lg font-mono font-bold text-primary mt-0.5">{{ runningJobs() }}</div>
          </div>
          <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
            <div class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
              Completed
            </div>
            <div
              class="text-lg font-mono font-bold text-success mt-0.5"
              data-testid="core-completed-jobs"
            >
              {{ completedJobs() }}
            </div>
          </div>
          <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
            <div class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
              Avg Duration
            </div>
            <div class="text-lg font-mono font-bold text-base-content mt-0.5">
              {{ avgDurationMs() }}ms
            </div>
          </div>
        </div>

        <div
          class="rounded-xl bg-base-100/90 border border-base-content/10 p-3 flex flex-col gap-2 min-h-[120px]"
          aria-live="polite"
        >
          @if (jobLogs().length === 0) {
            <p class="text-xs text-text-muted m-0 py-6 text-center">
              Click "Run 4 Concurrent Tasks" to execute queued jobs via <code>WorkerPool</code>.
            </p>
          } @else {
            @for (job of jobLogs(); track job.id) {
              <div
                class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-base-200/70 border border-base-content/10 text-xs"
              >
                <span class="font-mono font-semibold text-base-content">
                  #{{ job.id }} · {{ job.label }}
                </span>
                <span class="font-mono text-base-content/80">{{ job.result }}</span>
                <div class="flex items-center gap-2">
                  @if (job.status === 'failed') {
                    <button
                      type="button"
                      class="btn btn-ghost btn-xs border border-base-content/20"
                      [disabled]="runningJobs() > 0"
                      [attr.data-testid]="'core-retry-job-' + job.id"
                      (click)="retryJob(job)"
                    >
                      Retry
                    </button>
                  }
                  <span
                    class="px-2 py-0.5 rounded-full text-[11px] font-bold"
                    [class.bg-success/15]="job.status === 'completed'"
                    [class.text-success]="job.status === 'completed'"
                    [class.bg-warning/15]="job.status === 'running'"
                    [class.text-warning]="job.status === 'running'"
                    [class.bg-error/15]="job.status === 'failed'"
                    [class.text-error]="job.status === 'failed'"
                  >
                    {{
                      job.status === 'completed'
                        ? 'Done (' + job.durationMs + 'ms)'
                        : job.status === 'running'
                          ? 'Running...'
                          : 'Failed'
                    }}
                  </span>
                </div>
              </div>
            }
          }
        </div>
      </div>
    </app-demo-card>
  `,
})
export class CoreWorkerPoolWidgetComponent {
  protected readonly demo = CORE_SNIPPETS.workerPool;
  private readonly platform = injectPlatform();
  private readonly destroyRef = inject(DestroyRef);
  private destroyed = false;

  protected readonly jobLogs = signal<readonly WorkerJobLog[]>([]);
  protected readonly lastExecutionMode = signal<PrimeCountExecutionMode | null>(null);
  private readonly workerAvailable = this.platform.isBrowser && typeof Worker !== 'undefined';

  protected readonly executionMode = computed<'worker' | 'fallback' | 'ready'>(() => {
    const mode = this.lastExecutionMode();
    if (mode) {
      return mode;
    }
    return this.workerAvailable ? 'ready' : 'fallback';
  });

  protected readonly executionModeLabel = computed(() => {
    switch (this.executionMode()) {
      case 'worker':
        return 'Web Worker';
      case 'fallback':
        return 'Main-thread fallback';
      case 'ready':
        return 'Web Worker (ready)';
    }
  });

  protected readonly runningJobs = computed(
    () => this.jobLogs().filter((j) => j.status === 'running').length,
  );
  protected readonly completedJobs = computed(
    () => this.jobLogs().filter((j) => j.status === 'completed').length,
  );
  protected readonly avgDurationMs = computed(() => {
    const done = this.jobLogs().filter((j) => j.status === 'completed' && j.durationMs !== null);
    if (done.length === 0) return 0;
    const total = done.reduce((sum, item) => sum + (item.durationMs ?? 0), 0);
    return Math.round(total / done.length);
  });

  private nextJobId = 1;

  readonly pool = (() => {
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
    });

    const workerUrl = this.platform.document
      ? new URL('assets/workers/prime-count.worker.js', this.platform.document.baseURI)
      : new URL('assets/workers/prime-count.worker.js', 'https://example.com');

    return injectWorkerPool(workerUrl, {
      lazy: true,
      fallbackExecutor: async (type: string, data: unknown): Promise<PrimeCountResult> => {
        if (type !== 'prime-count') {
          throw new Error(`Unknown task type: ${type}`);
        }
        const payload = (data ?? {}) as Partial<PrimeCountRequest>;
        const limit = Number(payload.n ?? 0);
        return {
          primes: countPrimesUpTo(limit),
          mode: 'fallback',
        };
      },
    });
  })();

  async runSingleJob(): Promise<void> {
    await this.dispatchJob('Prime count (N=1500)', 1500);
  }

  protected async runParallelBatch(): Promise<void> {
    await Promise.all([
      this.dispatchJob('Prime count (N=1000)', 1000),
      this.dispatchJob('Prime count (N=2000)', 2000),
      this.dispatchJob('Prime count (N=3000)', 3000),
      this.dispatchJob('Prime count (N=4000)', 4000),
    ]);
  }

  protected async retryJob(job: WorkerJobLog): Promise<void> {
    await this.executeJob(job.id, job.label, job.limit, true);
  }

  protected clearJobs(): void {
    this.jobLogs.set([]);
  }

  private async dispatchJob(label: string, n: number): Promise<void> {
    const id = this.nextJobId++;
    await this.executeJob(id, label, n, false);
  }

  private async executeJob(id: number, label: string, n: number, isRetry: boolean): Promise<void> {
    const started = performance.now();

    if (isRetry) {
      this.jobLogs.update((logs) =>
        logs.map((job) =>
          job.id === id
            ? { ...job, status: 'running', durationMs: null, mode: null, result: 'Retrying...' }
            : job,
        ),
      );
    } else {
      this.jobLogs.update((logs) => [
        {
          id,
          label,
          limit: n,
          status: 'running',
          durationMs: null,
          mode: null,
          result: 'Executing...',
        },
        ...logs.slice(0, 11),
      ]);
    }

    try {
      const response = await this.pool.execute<PrimeCountResult>('prime-count', { n });
      if (this.destroyed) {
        return;
      }
      const durationMs = Math.max(1, Math.round(performance.now() - started));
      this.lastExecutionMode.set(response.mode);
      const modeTag = response.mode === 'worker' ? 'worker' : 'main-thread fallback';
      this.jobLogs.update((logs) =>
        logs.map((job) =>
          job.id === id
            ? {
                ...job,
                status: 'completed',
                durationMs,
                mode: response.mode,
                result: `${response.primes} primes found (${modeTag})`,
              }
            : job,
        ),
      );
    } catch (error: unknown) {
      if (this.destroyed) {
        return;
      }
      const reason = formatJobError(error);
      this.jobLogs.update((logs) =>
        logs.map((job) =>
          job.id === id
            ? {
                ...job,
                status: 'failed',
                durationMs: null,
                mode: null,
                result: `Task failed: ${reason}`,
              }
            : job,
        ),
      );
    }
  }
}

function formatJobError(error: unknown): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  if (typeof error === 'string' && error.trim()) {
    return error.trim();
  }
  return 'Unknown worker error';
}
