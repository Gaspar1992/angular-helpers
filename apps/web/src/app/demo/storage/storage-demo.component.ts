import {
  afterNextRender,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  signal,
  computed,
  inject,
  type OnDestroy,
  effect,
  viewChild,
} from '@angular/core';
import { JsonPipe } from '@angular/common';
import { STORAGE_WORKER_FACTORY } from '@angular-helpers/storage';
import { LocalStorageTransport, WorkerStorageTransport } from '@angular-helpers/storage/transports';
import { serializeData } from '@angular-helpers/storage/worker';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { DemoStatusBannerComponent } from '../shared/demo-status-banner.component';
import { createAsyncAction } from '../shared/demo-async-action';
import { WidgetErrorFallbackComponent } from '../../shared/components/widget-error-fallback/widget-error-fallback.component';
import { ScrollableRegionDirective } from '../../shared/directives/scrollable-region.directive';
import { RovingFocusDirective } from '../../shared/directives/roving-focus.directive';
import { storageWorkerFactory } from './storage-worker.factory';
import {
  StorageCryptoState,
  StorageCryptoWidgetComponent,
} from './widgets/storage-crypto-widget.component';
import {
  StorageSyncState,
  StorageSyncWidgetComponent,
} from './widgets/storage-sync-widget.component';
import {
  StorageToonState,
  StorageToonWidgetComponent,
} from './widgets/storage-toon-widget.component';
import {
  StorageBenchmarkState,
  StorageBenchmarkWidgetComponent,
  type BenchmarkEngineResult,
  type BenchmarkResults,
} from './widgets/storage-benchmark-widget.component';
import {
  StorageEntitiesState,
  StorageEntitiesWidgetComponent,
  type TaskEntity,
} from './widgets/storage-entities-widget.component';

export { storageWorkerFactory, type BenchmarkEngineResult, type BenchmarkResults };

interface RPCMessageLog {
  timestamp: string;
  type: 'sent' | 'received' | 'error';
  payload: unknown;
}

@Component({
  selector: 'app-storage-demo',
  imports: [
    JsonPipe,
    DemoHeroComponent,
    DemoStatusBannerComponent,
    WidgetErrorFallbackComponent,
    ScrollableRegionDirective,
    RovingFocusDirective,
    StorageCryptoWidgetComponent,
    StorageSyncWidgetComponent,
    StorageToonWidgetComponent,
    StorageBenchmarkWidgetComponent,
    StorageEntitiesWidgetComponent,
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
export class StorageDemoComponent implements OnDestroy {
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
  protected readonly canScrollLeft = signal(false);
  protected readonly canScrollRight = signal(false);
  private readonly tabListRef = viewChild<ElementRef<HTMLElement>>('tabList');

  protected setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void {
    this.activeTab.set(tab);
    this.scrollActiveTabIntoView();
  }

  protected updateScrollCues(): void {
    const el = this.tabListRef()?.nativeElement;
    if (!el) {
      this.canScrollLeft.set(false);
      this.canScrollRight.set(false);
      return;
    }
    const tolerance = 1;
    this.canScrollLeft.set(el.scrollLeft > tolerance);
    this.canScrollRight.set(el.scrollLeft + el.clientWidth < el.scrollWidth - tolerance);
  }

  private scrollActiveTabIntoView(): void {
    afterNextRender(
      () => {
        const nav = this.tabListRef()?.nativeElement;
        if (!nav) return;
        const activeButton = nav.querySelector<HTMLElement>(`#storage-tab-${this.activeTab()}`);
        if (typeof activeButton?.scrollIntoView === 'function') {
          activeButton.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
        this.updateScrollCues();
      },
      { injector: this.injector },
    );
  }

  // Dependency Injections
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly workerTransport = inject(WorkerStorageTransport);
  private readonly localTransport = inject(LocalStorageTransport);

  // RPC Telemetry Signals
  protected readonly rpcLatency = signal<number | null>(null);
  protected readonly rpcLogs = signal<RPCMessageLog[]>([]);
  protected readonly isBroadcastChannelSupported = signal<boolean>(
    typeof globalThis !== 'undefined' && typeof globalThis.BroadcastChannel !== 'undefined',
  );

  // Toast alert
  protected readonly toasterAlert = signal<{ show: boolean; message: string } | null>(null);
  private toastTimeout: ReturnType<typeof setTimeout> | null = null;

  // Extracted Widget States
  protected readonly cryptoState = new StorageCryptoState(this.workerTransport, (event) => {
    if (event.latencyMs !== undefined) {
      this.rpcLatency.set(event.latencyMs);
    }
    this.logRPCMessage(event.type, event.payload);
  });

  protected readonly syncState = new StorageSyncState(this.workerTransport, (message) =>
    this.triggerToast(message),
  );

  protected readonly toonState = new StorageToonState((data) => this.serializeToon(data));
  protected readonly benchmarkState = new StorageBenchmarkState(this.injector);
  protected readonly entitiesState = new StorageEntitiesState((message) =>
    this.triggerToast(message),
  );

  // Forwarded signals for template & tests
  protected readonly taskStore = this.entitiesState.taskStore;
  protected readonly taskModel = this.entitiesState.taskModel;
  protected readonly taskForm = this.entitiesState.taskForm;
  protected readonly selectedTaskId = this.entitiesState.selectedTaskId;
  protected readonly selectedTaskSignal = this.entitiesState.selectedTaskSignal;

  protected readonly cryptoModel = this.cryptoState.cryptoModel;
  protected readonly cryptoForm = this.cryptoState.cryptoForm;
  protected readonly isEncrypted = this.cryptoState.isEncrypted;
  protected readonly cryptoAction = this.cryptoState.cryptoAction;
  protected readonly pendingCryptoOp = this.cryptoState.pendingCryptoOp;
  protected readonly lastCryptoOp = this.cryptoState.lastCryptoOp;

  protected readonly profileModel = this.syncState.profileModel;
  protected readonly profileForm = this.syncState.profileForm;
  protected readonly activeProfile = this.syncState.activeProfile;

  protected readonly toonModel = this.toonState.toonModel;
  protected readonly toonForm = this.toonState.toonForm;
  protected readonly toonParseError = this.toonState.toonParseError;
  protected readonly toonFallbackToJson = this.toonState.toonFallbackToJson;
  protected readonly toonBytes = this.toonState.toonBytes;
  protected readonly jsonBytes = this.toonState.jsonBytes;
  protected readonly toonRatio = this.toonState.toonRatio;
  protected readonly savingPercent = this.toonState.savingPercent;
  protected readonly jsonBarPercent = this.toonState.jsonBarPercent;
  protected readonly toonBarPercent = this.toonState.toonBarPercent;

  protected readonly benchmarkIterations = this.benchmarkState.benchmarkIterations;
  protected readonly isBenchmarking = this.benchmarkState.isBenchmarking;
  protected readonly benchmarkResults = this.benchmarkState.benchmarkResults;

  // Direct Multi-Entry Tab properties
  protected readonly directEntries = signal<{ key: string; value: unknown }[]>([]);
  private readonly isGeneratingDirect = signal<boolean>(false);
  protected readonly clearDirectAction = createAsyncAction<void>();
  protected readonly isDirectLoading = computed(
    () => this.isGeneratingDirect() || this.clearDirectAction.isPending(),
  );

  // Fluency Tracker Signals
  protected readonly fps = signal(60);
  private lastTime = typeof performance !== 'undefined' ? performance.now() : 0;
  private frames = 0;
  private animFrameId: number | null = null;
  private syncSubscription?: () => void;

  constructor() {
    effect(() => {
      void this.toonState.calculateSerializationWeights(this.toonState.toonModel());
    });

    afterNextRender(() => {
      this.syncSubscription = this.workerTransport.onChange('user_profile', (newValue: unknown) => {
        if (
          newValue &&
          typeof newValue === 'object' &&
          'name' in newValue &&
          'role' in newValue &&
          'avatarColor' in newValue
        ) {
          const profile = newValue as { name: string; role: string; avatarColor: string };
          this.syncState.activeProfile.set(profile);
          this.syncState.profileModel.set(profile);
          this.triggerToast(`Profile for "${profile.name}" synced in the background.`);
        }
      });

      this.runFpsTracker();
      void this.syncState.loadInitialProfile();
      this.entitiesState.generateNewTaskId();
      void this.readDirectEntries();

      this.updateScrollCues();
      this.scrollActiveTabIntoView();
      const tabListEl = this.tabListRef()?.nativeElement;
      if (tabListEl && typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(() => this.updateScrollCues());
        observer.observe(tabListEl);
        this.destroyRef.onDestroy(() => observer.disconnect());
      }
    });
  }

  ngOnDestroy(): void {
    this.toonState.destroy();
    this.benchmarkState.destroy();
    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
    }
    if (this.toastTimeout !== null) {
      clearTimeout(this.toastTimeout);
    }
    if (this.syncSubscription) {
      this.syncSubscription();
    }
  }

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

  private triggerToast(message: string): void {
    if (this.toastTimeout !== null) {
      clearTimeout(this.toastTimeout);
    }
    this.toasterAlert.set({ show: true, message });
    this.toastTimeout = setTimeout(() => {
      this.toasterAlert.set({ show: false, message: '' });
    }, 4000);
  }

  // Forwarded methods for existing tests
  async onEncrypt(): Promise<void> {
    await this.cryptoState.onEncrypt();
  }

  async onDecrypt(): Promise<void> {
    await this.cryptoState.onDecrypt();
  }

  protected async retryLastCryptoOp(): Promise<void> {
    await this.cryptoState.retryLastCryptoOp();
  }

  async saveProfile(): Promise<void> {
    await this.syncState.saveProfile();
  }

  protected serializeToon(data: unknown): Promise<string> {
    return serializeData(data, true);
  }

  async runBenchmark(): Promise<void> {
    await this.benchmarkState.runBenchmark();
  }

  protected formatBenchmarkDuration(durationMs: number): string {
    return this.benchmarkState.formatBenchmarkDuration(durationMs);
  }

  protected getEnginePercent(engine: 'indexeddb' | 'cacheapi' | 'local'): number {
    return this.benchmarkState.getEnginePercent(engine);
  }

  private logRPCMessage(type: 'sent' | 'received' | 'error', payload: unknown): void {
    const time = new Date().toLocaleTimeString();
    const newLog: RPCMessageLog = { timestamp: time, type, payload };
    this.rpcLogs.update((logs) => [newLog, ...logs].slice(0, 10));
  }

  protected clearLogs(): void {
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

  protected generateNewTaskId(): void {
    this.entitiesState.generateNewTaskId();
  }

  protected addTask(): void {
    this.entitiesState.addTask();
  }

  protected addSampleTasks(): void {
    this.entitiesState.addSampleTasks();
  }

  protected deleteTask(id: string): void {
    this.entitiesState.deleteTask(id);
  }

  protected clearStore(): void {
    this.entitiesState.clearStore();
  }

  protected toggleTaskCompletion(task: TaskEntity): void {
    this.entitiesState.toggleTaskCompletion(task);
  }

  protected selectTaskForTelemetry(id: string): void {
    this.entitiesState.selectTaskForTelemetry(id);
  }

  protected async generateDirectEntries(): Promise<void> {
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

  protected async readDirectEntries(): Promise<void> {
    const list: { key: string; value: unknown }[] = [];
    for (let i = 1; i <= 5; i++) {
      const key = `direct_task_${i}`;
      try {
        const val = await this.localTransport.read<unknown>(key, {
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

  protected async clearDirectEntries(): Promise<void> {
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
