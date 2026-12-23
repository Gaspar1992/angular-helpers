import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalStorageTransport, WorkerStorageTransport } from '@angular-helpers/storage/transports';
import { StorageDemoComponent } from './storage-demo.component';

describe('StorageDemoComponent', () => {
  const originalBroadcastChannel = globalThis.BroadcastChannel;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (originalBroadcastChannel === undefined) {
      delete (globalThis as Record<string, unknown>)['BroadcastChannel'];
    } else {
      globalThis.BroadcastChannel = originalBroadcastChannel;
    }
  });

  function setup(options?: {
    workerWrite?: ReturnType<typeof vi.fn>;
    workerRead?: ReturnType<typeof vi.fn>;
    localDelete?: ReturnType<typeof vi.fn>;
    localRead?: ReturnType<typeof vi.fn>;
    localWrite?: ReturnType<typeof vi.fn>;
  }) {
    let onChangeCallback: ((val: unknown) => void) | null = null;

    const workerTransport = {
      write: options?.workerWrite ?? vi.fn().mockResolvedValue(undefined),
      read: options?.workerRead ?? vi.fn().mockResolvedValue(null),
      onChange: vi.fn((_key: string, cb: (val: unknown) => void) => {
        onChangeCallback = cb;
        return () => undefined;
      }),
    };

    const localTransport = {
      write: options?.localWrite ?? vi.fn().mockResolvedValue(undefined),
      read: options?.localRead ?? vi.fn().mockResolvedValue(null),
      delete: options?.localDelete ?? vi.fn().mockResolvedValue(undefined),
    };

    TestBed.overrideComponent(StorageDemoComponent, {
      set: {
        providers: [
          { provide: WorkerStorageTransport, useValue: workerTransport },
          { provide: LocalStorageTransport, useValue: localTransport },
        ],
      },
    });

    const fixture = TestBed.createComponent(StorageDemoComponent);
    fixture.detectChanges();
    return {
      fixture,
      workerTransport,
      localTransport,
      triggerSync: (val: unknown) => onChangeCallback?.(val),
    };
  }

  it('disables crypto buttons with spinner while pending and shows error banner on encrypt/decrypt failure', async () => {
    let resolveWrite!: () => void;
    const workerWrite = vi.fn().mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveWrite = resolve;
        }),
    );

    const { fixture, workerTransport } = setup({ workerWrite });
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      cryptoModel: { set(v: string): void };
      onEncrypt(): Promise<void>;
      onDecrypt(): Promise<void>;
      clearLogs(): void;
    };

    component.cryptoModel.set('Top secret payload');
    fixture.detectChanges();

    const encryptBtn = el.querySelector('[data-testid="crypto-encrypt-btn"]') as HTMLButtonElement;
    const decryptBtn = el.querySelector('[data-testid="crypto-decrypt-btn"]') as HTMLButtonElement;

    const encryptPromise = component.onEncrypt();
    fixture.detectChanges();

    expect(encryptBtn.disabled).toBe(true);
    expect(decryptBtn.disabled).toBe(true);
    expect(encryptBtn.textContent).toContain('Encrypting...');

    resolveWrite();
    await encryptPromise;
    fixture.detectChanges();

    expect(encryptBtn.disabled).toBe(false);
    expect(decryptBtn.disabled).toBe(false);

    // Trigger encrypt failure and retry
    workerTransport.write.mockRejectedValueOnce(new Error('Worker write crashed'));
    await component.onEncrypt();
    fixture.detectChanges();

    let errorBanner = el.querySelector('[data-testid="crypto-error-banner"]');
    expect(errorBanner?.getAttribute('role')).toBe('alert');
    expect(errorBanner?.textContent).toContain('Worker write crashed');

    workerTransport.write.mockResolvedValueOnce(undefined);
    let retryBtn = Array.from(errorBanner?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent?.trim() === 'Retry',
    ) as HTMLButtonElement;
    retryBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="crypto-error-banner"]')).toBeNull();

    // Trigger decrypt failure and retry
    workerTransport.read.mockRejectedValueOnce(new Error('Ciphertext corrupted'));
    await component.onDecrypt();
    fixture.detectChanges();

    errorBanner = el.querySelector('[data-testid="crypto-error-banner"]');
    expect(errorBanner?.getAttribute('role')).toBe('alert');
    expect(errorBanner?.textContent).toContain('Ciphertext corrupted');

    workerTransport.read.mockResolvedValueOnce('Recovered plaintext');
    retryBtn = Array.from(errorBanner?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent?.trim() === 'Retry',
    ) as HTMLButtonElement;
    retryBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="crypto-error-banner"]')).toBeNull();
    component.clearLogs();
    fixture.destroy();
  });

  it('shows inline parse error and hides stale metrics for invalid JSON in TOON tab', () => {
    const { fixture } = setup();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
      toonModel: { set(v: string): void };
    };

    component.setTab('toon');
    fixture.detectChanges();

    const panel = el.querySelector('#storage-panel-toon');
    expect(panel?.classList.contains('animate-fade-in-up')).toBe(true);
    expect(el.querySelector('[data-testid="toon-parse-error"]')).toBeNull();
    expect(el.querySelector('[data-testid="toon-savings-card"]')).toBeTruthy();

    // Simple primitive / small JSON object
    component.toonModel.set('{"a":1}');
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="toon-parse-error"]')).toBeNull();

    // Enter invalid JSON
    component.toonModel.set('{ invalid json');
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="toon-parse-error"]')?.getAttribute('role')).toBe(
      'alert',
    );
    expect(el.querySelector('[data-testid="toon-stale-banner"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="toon-savings-card"]')).toBeNull();
    expect(el.querySelector('[data-testid="toon-json-bytes"]')?.textContent?.trim()).toBe('--');
    expect(el.querySelector('[data-testid="toon-compressed-bytes"]')?.textContent?.trim()).toBe(
      '--',
    );

    // Empty input also marks metrics unavailable
    component.toonModel.set('   ');
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="toon-parse-error"]')).toBeTruthy();

    fixture.destroy();
  });

  it('surfaces clearDirectEntries() errors in both inline banner and toast and manages entity store actions', async () => {
    const localRead = vi.fn().mockResolvedValue({ id: 'direct_task_1', title: 'Task 1' });
    const localDelete = vi.fn().mockRejectedValueOnce(new Error('IndexedDB transaction blocked'));

    const { fixture, localTransport } = setup({ localRead, localDelete });
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
      clearDirectEntries(): Promise<void>;
      generateDirectEntries(): Promise<void>;
      addSampleTasks(): void;
      addTask(): void;
      taskModel: {
        set(v: {
          id: string;
          title: string;
          category: string;
          priority: 'low' | 'medium' | 'high';
          completed: boolean;
        }): void;
      };
      selectTaskForTelemetry(id: string): void;
      toggleTaskCompletion(task: {
        id: string;
        title: string;
        category: string;
        priority: 'low' | 'medium' | 'high';
        completed: boolean;
      }): void;
      deleteTask(id: string): void;
      toasterAlert(): { show: boolean; message: string } | null;
    };

    component.setTab('entities');
    fixture.detectChanges();

    await component.clearDirectEntries();
    fixture.detectChanges();

    const errorBanner = el.querySelector('[data-testid="direct-clear-error-banner"]');
    expect(errorBanner?.getAttribute('role')).toBe('alert');
    expect(errorBanner?.textContent).toContain('IndexedDB transaction blocked');

    // Subsequent clear succeeds
    localDelete.mockResolvedValue(undefined);
    localRead.mockResolvedValue(null);
    await component.clearDirectEntries();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="direct-clear-success-banner"]')?.textContent).toContain(
      'Cleared independent entries from IndexedDB.',
    );

    // Direct entries generation success + error
    await component.generateDirectEntries();
    expect(localTransport.write).toHaveBeenCalledTimes(5);

    localTransport.write.mockRejectedValueOnce(new Error('Write failed'));
    await component.generateDirectEntries();
    expect(component.toasterAlert()).toEqual({
      show: true,
      message: 'Error writing directly to IndexedDB.',
    });

    // Entity store operations
    component.addSampleTasks();
    component.taskModel.set({
      id: 'task_custom',
      title: 'Custom Task',
      category: 'Work',
      priority: 'high',
      completed: false,
    });
    component.addTask();
    component.selectTaskForTelemetry('task_custom');
    component.toggleTaskCompletion({
      id: 'task_custom',
      title: 'Custom Task',
      category: 'Work',
      priority: 'high',
      completed: false,
    });
    component.deleteTask('task_custom');
    fixture.detectChanges();

    fixture.destroy();
  });

  it('reflects BroadcastChannel availability, saves profile, runs benchmark, and uses animate-fade-in-up on all five tab panels', async () => {
    vi.useFakeTimers();
    delete (globalThis as Record<string, unknown>)['BroadcastChannel'];

    const workerRead = vi
      .fn()
      .mockResolvedValue({ name: 'Ada', role: 'Engineer', avatarColor: '#10b981' });
    const { fixture, workerTransport, triggerSync } = setup({ workerRead });
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
      saveProfile(): Promise<void>;
      runBenchmark(): Promise<void>;
      getEnginePercent(engine: 'indexeddb' | 'cacheapi' | 'local'): number;
    };

    expect(el.querySelector('[data-testid="multi-tab-sync-status"]')?.textContent?.trim()).toBe(
      'Unsupported',
    );

    for (const tab of ['crypto', 'sync', 'toon', 'benchmark', 'entities'] as const) {
      component.setTab(tab);
      fixture.detectChanges();
      const panel = el.querySelector(`#storage-panel-${tab}`);
      expect(panel?.classList.contains('animate-fade-in-up')).toBe(true);
      expect(panel?.classList.contains('animation-fade-in-up')).toBe(false);
    }

    // Sync event and save profile
    triggerSync({ name: 'Grace', role: 'Lead', avatarColor: '#3b82f6' });
    await component.saveProfile();
    expect(workerTransport.write).toHaveBeenCalledWith('user_profile', {
      name: 'Grace',
      role: 'Lead',
      avatarColor: '#3b82f6',
    });

    workerTransport.write.mockRejectedValueOnce(new Error('Save failed'));
    await component.saveProfile();

    // Benchmark tab
    expect(component.getEnginePercent('indexeddb')).toBe(0);
    await component.runBenchmark();
    vi.advanceTimersByTime(1800);
    fixture.detectChanges();
    expect(component.getEnginePercent('indexeddb')).toBeGreaterThan(0);

    // Toast auto-dismiss timer
    vi.advanceTimersByTime(4000);
    fixture.detectChanges();

    fixture.destroy();
  });

  it('does not apply infinite animate-pulse to static status dots across telemetry cards and sync profile badge', () => {
    const { fixture } = setup();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
    };

    expect(el.querySelectorAll('.animate-pulse').length).toBe(0);

    component.setTab('sync');
    fixture.detectChanges();

    expect(el.querySelectorAll('.animate-pulse').length).toBe(0);
    fixture.destroy();
  });

  it('renders a single-row telemetry strip and avoids nested .demo-card wrappers across all tabs', () => {
    const { fixture } = setup();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
    };
    const telemetryStrip = el.querySelector('[data-testid="storage-telemetry-strip"]');
    expect(telemetryStrip).toBeTruthy();
    expect(telemetryStrip?.textContent).toContain('UI Thread Fluency');
    expect(telemetryStrip?.textContent).toContain('Worker RPC Latency');
    expect(telemetryStrip?.textContent).toContain('Multi-Tab Sync');

    for (const tab of ['crypto', 'sync', 'toon', 'benchmark', 'entities'] as const) {
      component.setTab(tab);
      fixture.detectChanges();
      const card = el.querySelector('app-demo-card');
      expect(card).toBeTruthy();
      expect(card?.querySelector('.demo-card')).toBeNull();
      expect(card?.querySelectorAll('h2').length).toBe(1);
    }
    fixture.destroy();
  });
});
