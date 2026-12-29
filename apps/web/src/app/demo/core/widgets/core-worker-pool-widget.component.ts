import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { WorkerPool } from '@angular-helpers/core';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { CORE_SNIPPETS } from '../core.snippets';

interface WorkerJobLog {
  readonly id: number;
  readonly label: string;
  readonly status: 'running' | 'completed' | 'failed';
  readonly durationMs: number | null;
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
            }
          }
        </div>
      </div>
    </app-demo-card>
  `,
})
export class CoreWorkerPoolWidgetComponent {
  protected readonly demo = CORE_SNIPPETS.workerPool;
  private readonly destroyRef = inject(DestroyRef);

  protected readonly jobLogs = signal<readonly WorkerJobLog[]>([]);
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

  readonly pool = new WorkerPool({
    lazy: true,
    workerFactory: () => {
      throw new Error('Use fallbackExecutor in interactive playground');
    },
    fallbackExecutor: async (type: string, data: unknown) => {
      const payload = data as { n: number; delay: number };
      await new Promise((resolve) => setTimeout(resolve, payload.delay));
      if (type === 'prime-count') {
        return countPrimesUpTo(payload.n);
      }
      return payload.n;
    },
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.pool.terminate();
    });
  }

  async runSingleJob(): Promise<void> {
    await this.dispatchJob('Prime count (N=1500)', 1500, 60);
  }

  protected async runParallelBatch(): Promise<void> {
    await Promise.all([
      this.dispatchJob('Prime count (N=1000)', 1000, 45),
      this.dispatchJob('Prime count (N=2000)', 2000, 75),
      this.dispatchJob('Prime count (N=3000)', 3000, 95),
      this.dispatchJob('Prime count (N=4000)', 4000, 120),
    ]);
  }

  protected clearJobs(): void {
    this.jobLogs.set([]);
  }

  private async dispatchJob(label: string, n: number, delay: number): Promise<void> {
    const id = this.nextJobId++;
    const started = performance.now();

    this.jobLogs.update((logs) => [
      { id, label, status: 'running', durationMs: null, result: 'Executing...' },
      ...logs.slice(0, 11),
    ]);

    try {
      const primes = await this.pool.execute<number>('prime-count', { n, delay });
      const durationMs = Math.max(1, Math.round(performance.now() - started));
      this.jobLogs.update((logs) =>
        logs.map((job) =>
          job.id === id
            ? { ...job, status: 'completed', durationMs, result: `${primes} primes found` }
            : job,
        ),
      );
    } catch {
      this.jobLogs.update((logs) =>
        logs.map((job) =>
          job.id === id ? { ...job, status: 'failed', result: 'Task failed' } : job,
        ),
      );
    }
  }
}

function countPrimesUpTo(limit: number): number {
  let count = 0;
  for (let num = 2; num <= limit; num++) {
    let isPrime = true;
    for (let div = 2; div * div <= num; div++) {
      if (num % div === 0) {
        isPrime = false;
        break;
      }
    }
    if (isPrime) count++;
  }
  return count;
}
