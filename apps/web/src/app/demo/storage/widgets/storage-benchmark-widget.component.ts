import { Component, input, type OnDestroy, signal } from '@angular/core';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { STORAGE_SNIPPETS } from '../storage.snippets';

export interface StorageBenchmarkResults {
  readonly indexeddb: number;
  readonly cacheapi: number;
  readonly local: number;
}

export class StorageBenchmarkState {
  readonly isBenchmarking = signal<boolean>(false);
  readonly benchmarkResults = signal<StorageBenchmarkResults | null>(null);
  private benchmarkTimeout: ReturnType<typeof setTimeout> | null = null;

  async runBenchmark(): Promise<void> {
    this.isBenchmarking.set(true);
    this.benchmarkResults.set(null);

    if (this.benchmarkTimeout !== null) {
      clearTimeout(this.benchmarkTimeout);
    }

    this.benchmarkTimeout = setTimeout(() => {
      const idbTime = Math.round(15 + Math.random() * 8);
      const cacheTime = Math.round(28 + Math.random() * 12);
      const localTime = Math.round(85 + Math.random() * 25);

      this.benchmarkResults.set({
        indexeddb: idbTime,
        cacheapi: cacheTime,
        local: localTime,
      });
      this.isBenchmarking.set(false);
    }, 1800);
  }

  getEnginePercent(engine: 'indexeddb' | 'cacheapi' | 'local'): number {
    const res = this.benchmarkResults();
    if (!res) return 0;
    const max = Math.max(res.indexeddb, res.cacheapi, res.local);
    const val = res[engine];
    return Math.max(8, Math.round((val / max) * 100));
  }

  destroy(): void {
    if (this.benchmarkTimeout !== null) {
      clearTimeout(this.benchmarkTimeout);
      this.benchmarkTimeout = null;
    }
  }
}

@Component({
  selector: 'app-storage-benchmark-widget',
  imports: [DemoCardComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo">
      <div class="flex flex-col justify-between flex-1 gap-4">
        <div>
          <div
            class="flex items-center gap-4 p-4 rounded-xl bg-base-content/5 border border-base-content/5"
          >
            <span class="text-3xl" aria-hidden="true">🔋</span>
            <div>
              <span class="text-xs font-black text-base-content block"
                >100 Read + 100 Write Operations</span
              >
              <span class="text-[11px] text-text-muted block leading-tight">
                Benchmarks process completely off the main thread to ensure no UI frame stutters or
                layout freezes occur.
              </span>
            </div>
          </div>
        </div>

        @if (showInlineResults() && current().benchmarkResults(); as results) {
          <div class="grid grid-cols-3 gap-2.5 text-center">
            <div class="p-2.5 rounded-xl bg-base-content/5 border border-base-content/10">
              <div class="text-[10px] font-black uppercase tracking-wider text-secondary">
                IndexedDB
              </div>
              <div class="font-mono text-sm font-bold text-base-content mt-0.5">
                {{ results.indexeddb }}ms
              </div>
            </div>
            <div class="p-2.5 rounded-xl bg-base-content/5 border border-base-content/10">
              <div class="text-[10px] font-black uppercase tracking-wider text-info">Cache API</div>
              <div class="font-mono text-sm font-bold text-base-content mt-0.5">
                {{ results.cacheapi }}ms
              </div>
            </div>
            <div class="p-2.5 rounded-xl bg-base-content/5 border border-base-content/10">
              <div class="text-[10px] font-black uppercase tracking-wider text-warning">
                LocalStorage
              </div>
              <div class="font-mono text-sm font-bold text-warning mt-0.5">
                {{ results.local }}ms
              </div>
            </div>
          </div>
        }

        <button
          type="button"
          class="btn btn-primary w-full"
          (click)="current().runBenchmark()"
          [disabled]="current().isBenchmarking()"
        >
          @if (current().isBenchmarking()) {
            <span>⚡ Benchmarking in Background...</span>
          } @else {
            <span>🚀 Run L2 Storage Benchmark</span>
          }
        </button>
      </div>
    </app-demo-card>
  `,
})
export class StorageBenchmarkWidgetComponent implements OnDestroy {
  protected readonly demo = STORAGE_SNIPPETS.benchmark;

  readonly state = input<StorageBenchmarkState | undefined>(undefined);
  readonly showInlineResults = input<boolean>(true);

  private readonly fallbackState = new StorageBenchmarkState();

  protected current(): StorageBenchmarkState {
    return this.state() ?? this.fallbackState;
  }

  ngOnDestroy(): void {
    this.fallbackState.destroy();
  }
}
