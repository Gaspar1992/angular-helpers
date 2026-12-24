import {
  afterNextRender,
  Component,
  Injector,
  runInInjectionContext,
  signal,
  computed,
  inject,
  type OnInit,
  type OnDestroy,
  effect,
} from '@angular/core';
import { form, required, disabled, FormRoot, FormField } from '@angular/forms/signals';
import { JsonPipe } from '@angular/common';
import { STORAGE_WORKER_FACTORY } from '@angular-helpers/storage';
import { injectEntityStore } from '@angular-helpers/storage/entity-store';
import {
  CacheApiTransport,
  IndexedDBTransport,
  LocalStorageTransport,
  WebStorageTransport,
  WorkerStorageTransport,
  type StorageLogger,
} from '@angular-helpers/storage/transports';
import { serializeData } from '@angular-helpers/storage/worker';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { DemoStatusBannerComponent } from '../shared/demo-status-banner.component';
import { createAsyncAction, extractErrorMessage } from '../shared/demo-async-action';
import { WidgetErrorFallbackComponent } from '../../shared/components/widget-error-fallback/widget-error-fallback.component';
import { DemoCardComponent } from '../shared/demo-card.component';
import { STORAGE_SNIPPETS } from './storage.snippets';
import { ScrollableRegionDirective } from '../../shared/directives/scrollable-region.directive';
import { RovingFocusDirective } from '../../shared/directives/roving-focus.directive';

// Native factory to load our background app storage worker in Vite/Esbuild
export function storageWorkerFactory(): Worker | undefined {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return undefined;
  }
  const workerUrl =
    typeof document !== 'undefined'
      ? new URL('assets/workers/storage.worker.js', document.baseURI)
      : new URL('assets/workers/storage.worker.js', 'https://example.com');
  return new Worker(workerUrl, {
    type: 'module',
  });
}

interface RPCMessageLog {
  timestamp: string;
  type: 'sent' | 'received' | 'error';
  payload: any;
}

interface TaskEntity {
  id: string;
  title: string;
  category: string;
  priority: 'low' | 'medium' | 'high';
  completed: boolean;
}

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

@Component({
  selector: 'app-storage-demo',
  imports: [
    FormField,
    FormRoot,
    JsonPipe,
    DemoHeroComponent,
    DemoStatusBannerComponent,
    WidgetErrorFallbackComponent,
    DemoCardComponent,
    ScrollableRegionDirective,
    RovingFocusDirective,
  ],
  templateUrl: './storage-demo.component.html',
  providers: [
    { provide: STORAGE_WORKER_FACTORY, useValue: storageWorkerFactory },
    {
      provide: WorkerStorageTransport,
      useFactory: () => new WorkerStorageTransport(),
    },
  ],
})
export class StorageDemoComponent implements OnInit, OnDestroy {
  protected readonly snippets = STORAGE_SNIPPETS;

  protected readonly tabs: ReadonlyArray<{
    id: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities';
    icon: string;
    label: string;
  }> = [
    { id: 'crypto', icon: '🛡️', label: 'Crypto in Worker' },
    { id: 'sync', icon: '👥', label: 'Multi-Tab Sync' },
    { id: 'toon', icon: '⚡', label: 'TOON vs JSON' },
    { id: 'benchmark', icon: '📊', label: 'Engine Benchmark' },
    { id: 'entities', icon: '📦', label: 'Entity Store (IndexedDB)' },
  ];

  protected readonly activeTab = signal<'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'>(
    'crypto',
  );

  protected setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void {
    this.activeTab.set(tab);
  }

  // Entity Store Tab
  protected readonly taskStore = injectEntityStore<string, TaskEntity>({
    idKey: 'id',
    persistKey: 'tasks_list',
    storageOptions: {
      storageType: 'indexeddb',
      dbName: 'ah_db',
      storeName: 'kv',
    },
  });

  protected readonly taskModel = signal({
    id: '',
    title: '',
    category: 'Work',
    priority: 'medium' as 'low' | 'medium' | 'high',
    completed: false,
  });

  protected readonly taskForm = form(this.taskModel, (p) => {
    required(p.id);
    required(p.title);
    required(p.category);
    required(p.priority);
    disabled(p.id, { when: () => true });
  });

  protected readonly selectedTaskId = signal<string | null>(null);
  protected readonly selectedTaskSignal = computed(() => {
    const id = this.selectedTaskId();
    return id ? this.taskStore.entitySignal(id)() : undefined;
  });

  // Direct Multi-Entry Tab properties
  protected readonly directEntries = signal<{ key: string; value: any }[]>([]);
  private readonly isGeneratingDirect = signal<boolean>(false);
  protected readonly clearDirectAction = createAsyncAction<void>();
  protected readonly isDirectLoading = computed(
    () => this.isGeneratingDirect() || this.clearDirectAction.isPending(),
  );

  // RPC Telemetry Signals
  protected readonly rpcLatency = signal<number | null>(null);
  protected readonly rpcLogs = signal<RPCMessageLog[]>([]);
  protected readonly isBroadcastChannelSupported = signal<boolean>(
    typeof globalThis !== 'undefined' && typeof globalThis.BroadcastChannel !== 'undefined',
  );

  // Crypto Tab
  protected readonly cryptoModel = signal('');
  protected readonly cryptoForm = form(this.cryptoModel, (p) => {
    required(p);
  });
  protected readonly isEncrypted = signal<boolean>(false);
  protected readonly cryptoAction = createAsyncAction<void>();
  protected readonly pendingCryptoOp = signal<'encrypt' | 'decrypt' | null>(null);
  protected readonly lastCryptoOp = signal<'encrypt' | 'decrypt' | null>(null);

  // Multi-Tab Sync Tab
  protected readonly profileModel = signal({
    name: '',
    role: '',
    avatarColor: '#a855f7',
  });
  protected readonly profileForm = form(this.profileModel, (p) => {
    required(p.name);
    required(p.role);
    required(p.avatarColor);
  });
  protected readonly activeProfile = signal<{ name: string; role: string; avatarColor: string }>({
    name: 'Gaston',
    role: 'Architect GDE',
    avatarColor: '#a855f7',
  });
  protected readonly toasterAlert = signal<{ show: boolean; message: string } | null>(null);
  private toastTimeout: any = null;

  // TOON Tab
  protected readonly toonModel = signal('');
  protected readonly toonForm = form(this.toonModel);
  protected readonly toonParseError = signal<string | null>(null);
  protected readonly toonFallbackToJson = signal<boolean>(false);
  protected readonly toonBytes = signal<number>(0);
  protected readonly jsonBytes = signal<number>(0);
  protected readonly toonRatio = computed(() => {
    if (this.toonParseError() !== null) return 0;
    const json = this.jsonBytes();
    const toon = this.toonBytes();
    if (json === 0) return 0;
    return Math.round((toon / json) * 100);
  });
  protected readonly savingPercent = computed(() => {
    if (this.toonParseError() !== null || this.jsonBytes() === 0) return 0;
    return 100 - this.toonRatio();
  });
  protected readonly jsonBarPercent = computed(() => {
    if (this.toonParseError() !== null) return 0;
    const json = this.jsonBytes();
    const toon = this.toonBytes();
    const max = Math.max(json, toon);
    if (max === 0) return 0;
    return Math.round((json / max) * 100);
  });
  protected readonly toonBarPercent = computed(() => {
    if (this.toonParseError() !== null) return 0;
    const json = this.jsonBytes();
    const toon = this.toonBytes();
    const max = Math.max(json, toon);
    if (max === 0) return 0;
    return Math.round((toon / max) * 100);
  });

  // Benchmark Tab
  protected readonly benchmarkIterations = BENCHMARK_ITERATIONS;
  protected readonly isBenchmarking = signal<boolean>(false);
  protected readonly benchmarkResults = signal<BenchmarkResults | null>(null);

  // Fluency Tracker Signals
  protected readonly fps = signal(60);
  private lastTime = typeof performance !== 'undefined' ? performance.now() : 0;
  private frames = 0;
  private animFrameId: number | null = null;

  // Dependency Injections
  private readonly injector = inject(Injector);
  private readonly workerTransport = inject(WorkerStorageTransport);
  private readonly localTransport = inject(LocalStorageTransport);
  private readonly textEncoder = new TextEncoder();
  private syncSubscription?: () => void;
  private toonCalcSeq = 0;
  private benchmarkRunSeq = 0;
  private isDestroyed = false;

  constructor() {
    // Serialization Dynamic Listener with automatic injection-context lifecycle unsubscribe
    effect(() => {
      void this.calculateSerializationWeights(this.toonModel());
    });

    afterNextRender(() => {
      // Handle incoming Multi-Tab Sync changes from the Web Worker BroadcastChannel
      this.syncSubscription = this.workerTransport.onChange('user_profile', (newValue: any) => {
        if (newValue) {
          this.activeProfile.set(newValue);
          this.profileModel.set(newValue);
          this.triggerToast(`Profile for "${newValue.name}" synced in the background.`);
        }
      });

      this.runFpsTracker();
      this.loadInitialProfile();
      this.generateNewTaskId();
      this.readDirectEntries();
    });
  }

  ngOnInit(): void {
    this.setupToonDefaults();
  }

  ngOnDestroy(): void {
    this.isDestroyed = true;
    this.toonCalcSeq++;
    this.benchmarkRunSeq++;

    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
    }
    if (this.toastTimeout) {
      clearTimeout(this.toastTimeout);
    }
    if (this.syncSubscription) {
      this.syncSubscription();
    }
  }

  // FPS requestAnimationFrame Loop
  private runFpsTracker(): void {
    if (typeof requestAnimationFrame === 'undefined' || typeof performance === 'undefined') return;

    const tick = () => {
      this.frames++;
      const now = performance.now();
      if (now >= this.lastTime + 1000) {
        this.fps.set(Math.round((this.frames * 1000) / (now - this.lastTime)));
        this.frames = 0;
        this.lastTime = now;
      }
      this.animFrameId = requestAnimationFrame(tick);
    };
    this.animFrameId = requestAnimationFrame(tick);
  }

  // Load user profile on startup from database using RPC read
  private async loadInitialProfile() {
    try {
      const data = await this.workerTransport.read('user_profile');
      if (
        data &&
        typeof data === 'object' &&
        'name' in data &&
        'role' in data &&
        'avatarColor' in data
      ) {
        const profile = data as { name: string; role: string; avatarColor: string };
        this.activeProfile.set(profile);
        this.profileModel.set(profile);
      } else {
        // Preset values
        const defaultProfile = { name: 'Gaston', role: 'Architect GDE', avatarColor: '#a855f7' };
        this.activeProfile.set(defaultProfile);
        this.profileModel.set(defaultProfile);
      }
    } catch {
      // Gracefully fall back to defaults when reading from fresh storage
    }
  }

  // Trigger floating glass visual toast notification
  private triggerToast(message: string): void {
    if (this.toastTimeout) {
      clearTimeout(this.toastTimeout);
    }
    this.toasterAlert.set({ show: true, message });
    this.toastTimeout = setTimeout(() => {
      this.toasterAlert.set({ show: false, message: '' });
    }, 4000);
  }

  // RPC Cripto: Action Encrypt
  async onEncrypt() {
    const text = this.cryptoModel();
    if (!text || this.cryptoAction.isPending()) return;

    const start = performance.now();
    const requestId = this.generateRequestId();
    this.pendingCryptoOp.set('encrypt');
    this.lastCryptoOp.set('encrypt');

    // Log the Sent RPC message spec to telemetry
    this.logRPCMessage('sent', {
      type: 'write',
      requestId,
      key: 'secure_msg',
      payload: text,
      options: { useToon: false },
    });

    try {
      await this.cryptoAction.run(async () => {
        try {
          // Execute off-thread write inside the worker
          await this.workerTransport.write('secure_msg', text);
          const end = performance.now();

          this.rpcLatency.set(Math.round(end - start));
          this.isEncrypted.set(true);

          // Log successful received Response
          this.logRPCMessage('received', {
            type: 'response',
            requestId,
            status: 'success',
          });
        } catch (error: unknown) {
          const message = extractErrorMessage(error, 'Worker write runtime error');
          this.logRPCMessage('error', {
            type: 'error',
            requestId,
            error: message,
          });
          throw new Error(message);
        }
      });
    } finally {
      this.pendingCryptoOp.set(null);
    }
  }

  // RPC Cripto: Action Decrypt
  async onDecrypt() {
    if (this.cryptoAction.isPending()) return;

    const start = performance.now();
    const requestId = this.generateRequestId();
    this.pendingCryptoOp.set('decrypt');
    this.lastCryptoOp.set('decrypt');

    this.logRPCMessage('sent', {
      type: 'read',
      requestId,
      key: 'secure_msg',
    });

    try {
      await this.cryptoAction.run(async () => {
        try {
          const result = await this.workerTransport.read('secure_msg');
          const end = performance.now();

          this.rpcLatency.set(Math.round(end - start));
          this.cryptoModel.set(typeof result === 'string' ? result : JSON.stringify(result));
          this.isEncrypted.set(false);

          this.logRPCMessage('received', {
            type: 'response',
            requestId,
            status: 'success',
            payload: result,
          });
        } catch (error: unknown) {
          const message = extractErrorMessage(error, 'Worker read runtime error');
          this.logRPCMessage('error', {
            type: 'error',
            requestId,
            error: message,
          });
          throw new Error(message);
        }
      });
    } finally {
      this.pendingCryptoOp.set(null);
    }
  }

  protected async retryLastCryptoOp(): Promise<void> {
    if (this.lastCryptoOp() === 'decrypt') {
      await this.onDecrypt();
    } else {
      await this.onEncrypt();
    }
  }

  // Tab 2: Profile save via RPC write to background database
  async saveProfile() {
    const value = this.profileModel();
    if (!value.name || !value.role || !value.avatarColor) return;

    try {
      const data = { name: value.name, role: value.role, avatarColor: value.avatarColor };
      await this.workerTransport.write('user_profile', data);
      this.activeProfile.set(data);
      this.triggerToast('Your profile was successfully saved in IndexedDB.');
    } catch {
      this.triggerToast('Failed to save profile. Please check worker state.');
    }
  }

  // Tab 3: Serializer Weights Calculator
  private setupToonDefaults() {
    const obj = {
      project: 'Angular Helpers',
      author: 'Gaston R.',
      skills: ['TypeScript', 'Angular', 'Web Workers', 'Signals'],
      stats: {
        stars: 1500,
        published: true,
        license: 'MIT',
      },
      tags: ['storage', 'performance', 'reactive'],
    };
    this.toonModel.set(JSON.stringify(obj, null, 2));
  }

  protected serializeToon(data: unknown): Promise<string> {
    return serializeData(data, true);
  }

  private async calculateSerializationWeights(value: string): Promise<void> {
    const requestSeq = ++this.toonCalcSeq;

    if (!value.trim()) {
      this.toonParseError.set('Enter valid JSON to calculate byte metrics.');
      this.toonFallbackToJson.set(false);
      this.jsonBytes.set(0);
      this.toonBytes.set(0);
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch (error: unknown) {
      this.toonParseError.set(extractErrorMessage(error, 'Invalid JSON syntax.'));
      this.toonFallbackToJson.set(false);
      this.jsonBytes.set(0);
      this.toonBytes.set(0);
      return;
    }

    const jsonStr = JSON.stringify(parsed);
    const jsonByteCount = this.textEncoder.encode(jsonStr).length;

    try {
      const toonStr = await this.serializeToon(parsed);
      if (this.isDestroyed || requestSeq !== this.toonCalcSeq) {
        return;
      }

      let fellBackToJson = false;
      if (toonStr === jsonStr) {
        if (parsed !== null && typeof parsed === 'object') {
          fellBackToJson = true;
        } else {
          const probe = await this.serializeToon({ _toonProbe: 1 });
          if (this.isDestroyed || requestSeq !== this.toonCalcSeq) {
            return;
          }
          fellBackToJson = probe === '{"_toonProbe":1}';
        }
      }

      this.jsonBytes.set(jsonByteCount);
      this.toonBytes.set(this.textEncoder.encode(toonStr).length);
      this.toonFallbackToJson.set(fellBackToJson);
      this.toonParseError.set(null);
    } catch {
      if (this.isDestroyed || requestSeq !== this.toonCalcSeq) {
        return;
      }
      this.jsonBytes.set(jsonByteCount);
      this.toonBytes.set(jsonByteCount);
      this.toonFallbackToJson.set(true);
      this.toonParseError.set(null);
    }
  }

  // Tab 4: Benchmark Suite (IndexedDB vs Cache API vs LocalStorage)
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

  protected formatBenchmarkDuration(durationMs: number): string {
    return durationMs < 1 ? `${durationMs.toFixed(2)} ms` : `${durationMs.toFixed(1)} ms`;
  }

  protected getEnginePercent(engine: 'indexeddb' | 'cacheapi' | 'local'): number {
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

  // Helpers
  private generateRequestId(): string {
    return Math.random().toString(36).substring(2, 9);
  }

  private logRPCMessage(type: 'sent' | 'received' | 'error', payload: any) {
    const time = new Date().toLocaleTimeString();
    const newLog: RPCMessageLog = { timestamp: time, type, payload };
    this.rpcLogs.update((logs) => [newLog, ...logs].slice(0, 10));
  }

  protected clearLogs() {
    this.rpcLogs.set([]);
  }

  protected getLogClasses(type: 'sent' | 'received' | 'error'): string {
    switch (type) {
      case 'sent':
        return 'bg-secondary/10 border-secondary/20 text-secondary';
      case 'received':
        return 'bg-accent/10 border-accent/20 text-accent';
      case 'error':
        return 'bg-error/10 border-error/20 text-error';
    }
  }

  // EntityStore & Direct DB Methods
  protected generateNewTaskId() {
    this.taskModel.update((m) => ({
      ...m,
      id: 'task_' + Math.random().toString(36).substring(2, 7),
    }));
  }

  protected addTask() {
    const val = this.taskModel();
    if (!val.id || !val.title || !val.category || !val.priority) return;

    const task: TaskEntity = {
      id: val.id,
      title: val.title,
      category: val.category,
      priority: val.priority,
      completed: !!val.completed,
    };

    this.taskStore.setOne(task);
    this.triggerToast(`Task "${task.title}" saved reactively in EntityStore!`);

    // Reset and generate new ID
    this.taskForm().reset();
    this.taskModel.set({
      id: '',
      title: '',
      category: 'Work',
      priority: 'medium',
      completed: false,
    });
    this.generateNewTaskId();
  }

  protected addSampleTasks() {
    const samples: TaskEntity[] = [
      {
        id: 'task_sample_1',
        title: 'Implement Hexagonal Architecture',
        category: 'Dev',
        priority: 'high',
        completed: true,
      },
      {
        id: 'task_sample_2',
        title: 'Optimize Web Workers Latency',
        category: 'Perf',
        priority: 'high',
        completed: false,
      },
      {
        id: 'task_sample_3',
        title: 'Refactor standalone UI Components',
        category: 'Design',
        priority: 'medium',
        completed: false,
      },
      {
        id: 'task_sample_4',
        title: 'Verify WCAG AA Compliance',
        category: 'QA',
        priority: 'low',
        completed: true,
      },
    ];
    this.taskStore.setMany(samples);
    this.triggerToast('Loaded 4 sample entities into the Reactive Store!');
  }

  protected deleteTask(id: string) {
    this.taskStore.deleteOne(id);
    if (this.selectedTaskId() === id) {
      this.selectedTaskId.set(null);
    }
    this.triggerToast(`Task "${id}" deleted.`);
  }

  protected toggleTaskCompletion(task: TaskEntity) {
    const updated = { ...task, completed: !task.completed };
    this.taskStore.setOne(updated);
  }

  protected selectTaskForTelemetry(id: string) {
    this.selectedTaskId.set(this.selectedTaskId() === id ? null : id);
  }

  protected async generateDirectEntries() {
    this.isGeneratingDirect.set(true);
    this.clearDirectAction.reset();
    try {
      const sampleTasks = [
        {
          id: 'direct_task_1',
          title: 'Direct DB Task Alpha',
          priority: 'high',
          date: new Date().toISOString(),
        },
        {
          id: 'direct_task_2',
          title: 'Direct DB Task Beta',
          priority: 'medium',
          date: new Date().toISOString(),
        },
        {
          id: 'direct_task_3',
          title: 'Direct DB Task Gamma',
          priority: 'low',
          date: new Date().toISOString(),
        },
        {
          id: 'direct_task_4',
          title: 'Direct DB Task Delta',
          priority: 'high',
          date: new Date().toISOString(),
        },
        {
          id: 'direct_task_5',
          title: 'Direct DB Task Epsilon',
          priority: 'medium',
          date: new Date().toISOString(),
        },
      ];

      for (const t of sampleTasks) {
        await this.localTransport.write(t.id, t, {
          storageType: 'indexeddb',
          dbName: 'ah_db',
          storeName: 'kv',
          serializer: 'json',
        });
      }

      this.triggerToast('Successfully wrote 5 individual entries directly to IndexedDB!');
      await this.readDirectEntries();
    } catch {
      this.triggerToast('Error writing directly to IndexedDB.');
    } finally {
      this.isGeneratingDirect.set(false);
    }
  }

  protected async readDirectEntries() {
    const list: { key: string; value: any }[] = [];
    for (let i = 1; i <= 5; i++) {
      const key = `direct_task_${i}`;
      try {
        const val = await this.localTransport.read<any>(key, {
          storageType: 'indexeddb',
          dbName: 'ah_db',
          storeName: 'kv',
          serializer: 'json',
        });
        if (val) {
          list.push({ key, value: val });
        }
      } catch {
        // Ignore individual IndexedDB read errors in demo
      }
    }
    this.directEntries.set(list);
  }

  protected async clearDirectEntries() {
    await this.clearDirectAction.run(async () => {
      for (let i = 1; i <= 5; i++) {
        const key = `direct_task_${i}`;
        await this.localTransport.delete(key, {
          storageType: 'indexeddb',
          dbName: 'ah_db',
          storeName: 'kv',
          serializer: 'json',
        });
      }
      await this.readDirectEntries();
    });

    if (this.clearDirectAction.isError()) {
      this.triggerToast(
        this.clearDirectAction.error() ?? 'Failed to clear entries from IndexedDB.',
      );
    } else if (this.clearDirectAction.isSuccess()) {
      this.triggerToast('Cleared independent entries from IndexedDB.');
    }
  }
}
