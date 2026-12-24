import {
  Component,
  inject,
  Injector,
  input,
  type OnDestroy,
  runInInjectionContext,
  signal,
} from '@angular/core';
import {
  CacheApiTransport,
  IndexedDBTransport,
  WebStorageTransport,
  type StorageLogger,
} from '@angular-helpers/storage/transports';
import { extractErrorMessage } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { STORAGE_SNIPPETS } from '../storage.snippets';

export type BenchmarkEngineResult =
  | { status: 'ok'; durationMs: number }
  | { status: 'unavailable'; reason: string };

export interface BenchmarkResults {
  indexeddb: BenchmarkEngineResult;
  cacheapi: BenchmarkEngineResult;
  local: BenchmarkEngineResult;
}

const BENCHMARK_ITERATIONS = 25;
const BENCHMARK_IDB_DB = 'ah_benchmark_db';
const BENCHMARK_IDB_STORE = 'bench_kv';
const BENCHMARK_CACHE_NAME = 'ah_benchmark_cache';
const BENCHMARK_IDB_PREFIX = 'ah_bench_idb_';
const BENCHMARK_CACHE_PREFIX = 'ah_bench_cache_';
const BENCHMARK_LOCAL_PREFIX = 'ah_bench_local_';

export class StorageBenchmarkState {
  readonly benchmarkIterations = BENCHMARK_ITERATIONS;
  readonly isBenchmarking = signal<boolean>(false);
  readonly benchmarkResults = signal<BenchmarkResults | null>(null);
  private benchmarkRunSeq = 0;
  private isDestroyed = false;

  constructor(private readonly injector: Injector) {}

  async runBenchmark(): Promise<void> {
    if (this.isBenchmarking() || this.isDestroyed) return;

    const runSeq = ++this.benchmarkRunSeq;
    this.isBenchmarking.set(true);
    this.benchmarkResults.set(null);

    try {
      const indexeddb = await this.benchmarkIndexedDb(runSeq);
      if (this.isDestroyed || runSeq !== this.benchmarkRunSeq) return;

      const cacheapi = await this.benchmarkCacheApi(runSeq);
      if (this.isDestroyed || runSeq !== this.benchmarkRunSeq) return;

      const local = await this.benchmarkLocalStorage(runSeq);
      if (this.isDestroyed || runSeq !== this.benchmarkRunSeq) return;

      this.benchmarkResults.set({ indexeddb, cacheapi, local });
    } finally {
      if (!this.isDestroyed && runSeq === this.benchmarkRunSeq) {
        this.isBenchmarking.set(false);
      }
    }
  }

  private async benchmarkIndexedDb(runSeq: number): Promise<BenchmarkEngineResult> {
    if (typeof globalThis.indexedDB === 'undefined' || globalThis.indexedDB === null) {
      return {
        status: 'unavailable',
        reason: 'IndexedDB is unavailable in this browser context.',
      };
    }

    const transport = new IndexedDBTransport();
    const options = {
      storageType: 'indexeddb' as const,
      dbName: BENCHMARK_IDB_DB,
      storeName: BENCHMARK_IDB_STORE,
      serializer: 'json' as const,
    };
    const writtenKeys: string[] = [];

    try {
      const start = performance.now();
      for (let i = 0; i < BENCHMARK_ITERATIONS; i++) {
        if (this.isDestroyed || runSeq !== this.benchmarkRunSeq) {
          return { status: 'unavailable', reason: 'Benchmark cancelled.' };
        }
        const key = `${BENCHMARK_IDB_PREFIX}${runSeq}_${i}`;
        writtenKeys.push(key);
        await transport.write(key, this.createBenchmarkPayload(i), options);
      }
      for (const key of writtenKeys) {
        if (this.isDestroyed || runSeq !== this.benchmarkRunSeq) {
          return { status: 'unavailable', reason: 'Benchmark cancelled.' };
        }
        await transport.read(key, options);
      }
      const durationMs = Math.max(0, performance.now() - start);
      return { status: 'ok', durationMs };
    } catch (error: unknown) {
      return {
        status: 'unavailable',
        reason: this.formatCapabilityError('IndexedDB', error),
      };
    } finally {
      for (const key of writtenKeys) {
        try {
          await transport.delete(key, options);
        } catch {
          // Ignore cleanup errors for partial writes
        }
      }
    }
  }

  private async benchmarkCacheApi(runSeq: number): Promise<BenchmarkEngineResult> {
    if (typeof globalThis.caches === 'undefined' || globalThis.caches === null) {
      return {
        status: 'unavailable',
        reason: 'Cache API requires a secure context (HTTPS or localhost).',
      };
    }

    let capturedError: unknown = null;
    const errorCapturingLogger: StorageLogger = {
      warn: () => undefined,
      error: (...args: unknown[]) => {
        if (capturedError === null) {
          capturedError = args[args.length - 1] ?? new Error('Cache API operation failed');
        }
      },
    };
    const transport = runInInjectionContext(
      this.injector,
      () => new CacheApiTransport(undefined, errorCapturingLogger),
    );
    const options = {
      storageType: 'cacheapi' as const,
      cacheName: BENCHMARK_CACHE_NAME,
      serializer: 'json' as const,
    };
    const writtenKeys: string[] = [];

    try {
      const start = performance.now();
      for (let i = 0; i < BENCHMARK_ITERATIONS; i++) {
        if (this.isDestroyed || runSeq !== this.benchmarkRunSeq) {
          return { status: 'unavailable', reason: 'Benchmark cancelled.' };
        }
        const key = `${BENCHMARK_CACHE_PREFIX}${runSeq}_${i}`;
        writtenKeys.push(key);
        await transport.write(key, this.createBenchmarkPayload(i), options);
        if (capturedError !== null) {
          throw capturedError;
        }
      }
      for (const key of writtenKeys) {
        if (this.isDestroyed || runSeq !== this.benchmarkRunSeq) {
          return { status: 'unavailable', reason: 'Benchmark cancelled.' };
        }
        await transport.read(key, options);
        if (capturedError !== null) {
          throw capturedError;
        }
      }
      const durationMs = Math.max(0, performance.now() - start);
      return { status: 'ok', durationMs };
    } catch (error: unknown) {
      return {
        status: 'unavailable',
        reason: this.formatCapabilityError('Cache API', error),
      };
    } finally {
      for (const key of writtenKeys) {
        try {
          await transport.delete(key, options);
        } catch {
          // Ignore cleanup errors for partial writes
        }
      }
      try {
        await globalThis.caches?.delete(BENCHMARK_CACHE_NAME);
      } catch {
        // Ignore cache namespace deletion errors
      }
    }
  }

  private async benchmarkLocalStorage(runSeq: number): Promise<BenchmarkEngineResult> {
    let storage: Storage | null = null;
    try {
      storage = typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null;
    } catch (error: unknown) {
      return {
        status: 'unavailable',
        reason: this.formatCapabilityError('LocalStorage', error),
      };
    }

    if (!storage) {
      return {
        status: 'unavailable',
        reason: 'LocalStorage is unavailable in this browser context.',
      };
    }

    const transport = runInInjectionContext(this.injector, () => new WebStorageTransport());
    const options = {
      storageType: 'local' as const,
      serializer: 'json' as const,
    };
    const writtenKeys: string[] = [];

    try {
      const start = performance.now();
      for (let i = 0; i < BENCHMARK_ITERATIONS; i++) {
        if (this.isDestroyed || runSeq !== this.benchmarkRunSeq) {
          return { status: 'unavailable', reason: 'Benchmark cancelled.' };
        }
        const key = `${BENCHMARK_LOCAL_PREFIX}${runSeq}_${i}`;
        writtenKeys.push(key);
        await transport.write(key, this.createBenchmarkPayload(i), options);
      }
      for (const key of writtenKeys) {
        if (this.isDestroyed || runSeq !== this.benchmarkRunSeq) {
          return { status: 'unavailable', reason: 'Benchmark cancelled.' };
        }
        await transport.read(key, options);
      }
      const durationMs = Math.max(0, performance.now() - start);
      return { status: 'ok', durationMs };
    } catch (error: unknown) {
      return {
        status: 'unavailable',
        reason: this.formatCapabilityError('LocalStorage', error),
      };
    } finally {
      for (const key of writtenKeys) {
        try {
          await transport.delete(key, options);
        } catch {
          // Ignore cleanup errors for partial writes
        }
      }
    }
  }

  private createBenchmarkPayload(index: number): {
    id: number;
    label: string;
    tags: readonly string[];
    timestamp: number;
  } {
    return {
      id: index,
      label: `benchmark-entry-${index}`,
      tags: ['storage', 'benchmark', 'ephemeral'],
      timestamp: Date.now(),
    };
  }

  private formatCapabilityError(engineLabel: string, error: unknown): string {
    if (error && typeof error === 'object' && 'name' in error) {
      const errName = String((error as { name: unknown }).name);
      if (errName === 'QuotaExceededError') {
        return `${engineLabel} storage quota was exceeded.`;
      }
      if (errName === 'SecurityError') {
        return `${engineLabel} access was blocked by browser security or private mode settings.`;
      }
    }
    const detail = extractErrorMessage(error, `${engineLabel} is unavailable in this environment.`);
    return detail.includes(engineLabel) ? detail : `${engineLabel} unavailable: ${detail}`;
  }

  formatBenchmarkDuration(durationMs: number): string {
    return durationMs < 1 ? `${durationMs.toFixed(2)} ms` : `${durationMs.toFixed(1)} ms`;
  }

  getEnginePercent(engine: 'indexeddb' | 'cacheapi' | 'local'): number {
    const res = this.benchmarkResults();
    if (!res) return 0;
    const entry = res[engine];
    if (entry.status !== 'ok') return 0;
    const max = Math.max(
      res.indexeddb.status === 'ok' ? res.indexeddb.durationMs : 0,
      res.cacheapi.status === 'ok' ? res.cacheapi.durationMs : 0,
      res.local.status === 'ok' ? res.local.durationMs : 0,
    );
    if (max <= 0) return 100;
    return Math.max(8, Math.round((entry.durationMs / max) * 100));
  }

  destroy(): void {
    this.isDestroyed = true;
    this.benchmarkRunSeq++;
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
                >{{ current().benchmarkIterations }} Write +
                {{ current().benchmarkIterations }} Read Operations</span
              >
              <span class="text-[11px] text-text-muted block leading-tight">
                Runs live write, read, and cleanup loops on the main thread against
                IndexedDBTransport, CacheApiTransport, and WebStorageTransport using isolated
                temporary keys.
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
                @if (results.indexeddb.status === 'ok') {
                  {{ current().formatBenchmarkDuration(results.indexeddb.durationMs) }}
                } @else {
                  <span class="text-warning">Unavailable</span>
                }
              </div>
            </div>
            <div class="p-2.5 rounded-xl bg-base-content/5 border border-base-content/10">
              <div class="text-[10px] font-black uppercase tracking-wider text-info">Cache API</div>
              <div class="font-mono text-sm font-bold text-base-content mt-0.5">
                @if (results.cacheapi.status === 'ok') {
                  {{ current().formatBenchmarkDuration(results.cacheapi.durationMs) }}
                } @else {
                  <span class="text-warning">Unavailable</span>
                }
              </div>
            </div>
            <div class="p-2.5 rounded-xl bg-base-content/5 border border-base-content/10">
              <div class="text-[10px] font-black uppercase tracking-wider text-warning">
                LocalStorage
              </div>
              <div class="font-mono text-sm font-bold text-warning mt-0.5">
                @if (results.local.status === 'ok') {
                  {{ current().formatBenchmarkDuration(results.local.durationMs) }}
                } @else {
                  <span>Unavailable</span>
                }
              </div>
            </div>
          </div>
        }

        <button
          type="button"
          class="btn btn-primary w-full"
          data-testid="run-benchmark-btn"
          (click)="current().runBenchmark()"
          [disabled]="current().isBenchmarking()"
        >
          @if (current().isBenchmarking()) {
            <span>⚡ Running Storage Benchmark...</span>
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

  private readonly injector = inject(Injector);
  private readonly fallbackState = new StorageBenchmarkState(this.injector);

  protected current(): StorageBenchmarkState {
    return this.state() ?? this.fallbackState;
  }

  ngOnDestroy(): void {
    this.fallbackState.destroy();
  }
}
