import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { WorkerPool, debouncedSignal, injectPlatform, previousSignal } from '@angular-helpers/core';
import { DemoHeroComponent } from '../shared/demo-hero.component';

interface WorkerJobLog {
  readonly id: number;
  readonly label: string;
  readonly status: 'running' | 'completed' | 'failed';
  readonly durationMs: number | null;
  readonly result: string;
}

@Component({
  selector: 'app-core-demo',
  imports: [DemoHeroComponent],
  template: `
    <div class="demo-page flex flex-col gap-6">
      <app-demo-hero
        icon="⚡"
        eyebrow="@angular-helpers/core"
        title="Core Foundation Playground"
        subtitle="Experiment with pure signal operators, SSR-safe platform detection tokens, and WorkerPool concurrency."
        [tags]="[
          { label: 'debouncedSignal()', tone: 'primary' },
          { label: 'previousSignal()', tone: 'secondary' },
          { label: 'injectPlatform()', tone: 'accent' },
          { label: 'WorkerPool', tone: 'info' },
        ]"
      />

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <!-- 1. Signal Operators: debouncedSignal() & previousSignal() -->
        <section
          class="demo-card flex flex-col gap-4 p-6"
          aria-labelledby="core-signals-heading"
          data-testid="core-signals-card"
        >
          <div>
            <h2 id="core-signals-heading" class="text-lg font-bold text-base-content m-0 mb-1">
              debouncedSignal() &amp; previousSignal()
            </h2>
            <p class="text-xs text-text-muted m-0">
              Type rapidly or click presets to compare raw signal updates against debounced output
              and the previous emitted value.
            </p>
          </div>

          <div class="flex flex-col gap-2">
            <label for="core-signal-query" class="text-xs font-semibold text-base-content/85">
              Source Signal Value
            </label>
            <input
              id="core-signal-query"
              type="text"
              class="input input-bordered w-full bg-base-100 text-sm text-base-content"
              [value]="query()"
              placeholder="Type a search term..."
              (input)="onQueryInput($event)"
            />
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs font-semibold text-base-content/75">Debounce delay:</span>
            @for (ms of delayOptions; track ms) {
              <button
                type="button"
                class="px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
                [class.bg-primary]="delayMs() === ms"
                [class.text-primary-content]="delayMs() === ms"
                [class.border-primary]="delayMs() === ms"
                [class.bg-base-200]="delayMs() !== ms"
                [class.text-base-content]="delayMs() !== ms"
                [class.border-base-content/15]="delayMs() !== ms"
                (click)="delayMs.set(ms)"
              >
                {{ ms }}ms
              </button>
            }
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs font-semibold text-base-content/75">Presets:</span>
            @for (preset of queryPresets; track preset) {
              <button
                type="button"
                class="px-2.5 py-1 rounded-lg text-xs font-medium bg-base-200 hover:bg-base-300 border border-base-content/15 text-base-content transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
                (click)="applyPreset(preset)"
              >
                {{ preset }}
              </button>
            }
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
              <div class="text-[11px] font-semibold text-text-muted uppercase tracking-wider mb-1">
                Raw Signal
              </div>
              <code
                class="text-sm font-mono font-bold text-base-content break-all"
                data-testid="core-raw-value"
              >
                {{ query() || '(empty)' }}
              </code>
              <div class="text-[11px] text-text-muted mt-1">Updates: {{ rawUpdates() }}</div>
            </div>

            <div class="rounded-xl bg-base-100/90 border border-primary/25 p-3">
              <div class="text-[11px] font-semibold text-primary uppercase tracking-wider mb-1">
                Debounced
              </div>
              <code
                class="text-sm font-mono font-bold text-primary break-all"
                data-testid="core-debounced-value"
              >
                {{ debouncedQuery() || '(empty)' }}
              </code>
              <div class="text-[11px] text-text-muted mt-1">
                Emissions: {{ debouncedUpdates() }}
              </div>
            </div>

            <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
              <div class="text-[11px] font-semibold text-text-muted uppercase tracking-wider mb-1">
                Previous
              </div>
              <code
                class="text-sm font-mono font-bold text-secondary break-all"
                data-testid="core-previous-value"
              >
                {{ previousQuery() || '(initial)' }}
              </code>
              <div class="text-[11px] text-text-muted mt-1">Zero effect() overhead</div>
            </div>
          </div>
        </section>

        <!-- 2. SSR-Safe Platform Detection -->
        <section
          class="demo-card flex flex-col gap-4 p-6"
          aria-labelledby="core-platform-heading"
          data-testid="core-platform-card"
        >
          <div class="flex items-start justify-between gap-3">
            <div>
              <h2 id="core-platform-heading" class="text-lg font-bold text-base-content m-0 mb-1">
                injectPlatform() &amp; DI Tokens
              </h2>
              <p class="text-xs text-text-muted m-0">
                Resolves browser globals safely across SSR prerendering and client hydration without
                touching bare globals.
              </p>
            </div>
            <span
              class="shrink-0 px-2.5 py-1 rounded-full text-xs font-bold border"
              [class.bg-success/15]="platform.isBrowser"
              [class.text-success]="platform.isBrowser"
              [class.border-success/35]="platform.isBrowser"
              [class.bg-info/15]="!platform.isBrowser"
              [class.text-info]="!platform.isBrowser"
              [class.border-info/35]="!platform.isBrowser"
              data-testid="core-platform-badge"
            >
              {{ platform.isBrowser ? 'Browser' : 'Server (SSR)' }}
            </span>
          </div>

          <dl class="grid grid-cols-2 gap-3 m-0">
            <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
              <dt class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
                isBrowser
              </dt>
              <dd class="text-sm font-mono font-bold text-base-content m-0 mt-1">
                {{ platform.isBrowser }}
              </dd>
            </div>
            <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
              <dt class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
                isServer
              </dt>
              <dd class="text-sm font-mono font-bold text-base-content m-0 mt-1">
                {{ platform.isServer }}
              </dd>
            </div>
            <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
              <dt class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
                WINDOW Token
              </dt>
              <dd class="text-sm font-mono font-bold text-base-content m-0 mt-1">
                {{ platform.window ? 'Resolved' : 'null (SSR safe)' }}
              </dd>
            </div>
            <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
              <dt class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
                DOCUMENT Token
              </dt>
              <dd class="text-sm font-mono font-bold text-base-content m-0 mt-1">
                {{ platform.document ? 'Resolved' : 'null (SSR safe)' }}
              </dd>
            </div>
            <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
              <dt class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
                Hardware Cores
              </dt>
              <dd class="text-sm font-mono font-bold text-base-content m-0 mt-1">
                {{ hardwareCores() }}
              </dd>
            </div>
            <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
              <dt class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
                Viewport
              </dt>
              <dd class="text-sm font-mono font-bold text-base-content m-0 mt-1">
                {{ viewportSummary() }}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <!-- 3. WorkerPool Concurrency Playground -->
      <section
        class="demo-card flex flex-col gap-4 p-6"
        aria-labelledby="core-worker-pool-heading"
        data-testid="core-worker-pool-card"
      >
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="core-worker-pool-heading" class="text-lg font-bold text-base-content m-0 mb-1">
              WorkerPool Task Queue &amp; Concurrency
            </h2>
            <p class="text-xs text-text-muted m-0">
              Dispatch queued tasks through <code>WorkerPool.execute()</code> with automatic SSR /
              fallback execution and deterministic completion tracking.
            </p>
          </div>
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
      </section>
    </div>
  `,
})
export class CoreDemoComponent {
  protected readonly platform = injectPlatform();
  private readonly destroyRef = inject(DestroyRef);

  protected readonly delayOptions = [150, 300, 600] as const;
  protected readonly queryPresets = ['angular', 'signals', 'worker-pool', 'zoneless'] as const;

  protected readonly query = signal('signals');
  protected readonly delayMs = signal<number>(300);
  protected readonly debouncedQuery = debouncedSignal(this.query, this.delayMs);
  protected readonly previousQuery = previousSignal(this.query, { initialValue: '(initial)' });

  protected readonly rawUpdates = signal(1);
  protected readonly debouncedUpdates = signal(0);

  protected readonly hardwareCores = computed(() => {
    const nav = this.platform.window?.navigator;
    return nav?.hardwareConcurrency ? `${nav.hardwareConcurrency} logical cores` : 'Unavailable';
  });

  protected readonly viewportSummary = computed(() => {
    const win = this.platform.window;
    return win ? `${win.innerWidth} × ${win.innerHeight}px` : 'SSR (no viewport)';
  });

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

  private readonly pool = new WorkerPool({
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
    effect(() => {
      this.debouncedQuery();
      this.debouncedUpdates.update((n) => n + 1);
    });

    this.destroyRef.onDestroy(() => {
      this.pool.terminate();
    });
  }

  protected onQueryInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.query.set(value);
    this.rawUpdates.update((n) => n + 1);
  }

  protected applyPreset(value: string): void {
    this.query.set(value);
    this.rawUpdates.update((n) => n + 1);
  }

  protected async runSingleJob(): Promise<void> {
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
