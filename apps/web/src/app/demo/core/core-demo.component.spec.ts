import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoreDemoComponent } from './core-demo.component';
import { CoreComponentResourceWidgetComponent } from './widgets/core-component-resource-widget.component';

describe('CoreDemoComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CoreDemoComponent],
      providers: [provideRouter([])],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders signal operators, platform detection, and WorkerPool playground sections', () => {
    const fixture = TestBed.createComponent(CoreDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelectorAll('app-demo-card').length).toBe(4);
    expect(host.querySelectorAll('section.demo-card').length).toBe(0);
    expect(host.querySelector('[data-testid="core-component-resource-card"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="core-signals-card"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="core-platform-card"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="core-worker-pool-card"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="core-raw-value"]')?.textContent?.trim()).toBe(
      'signals',
    );
  });

  it('updates raw, previous, and debounced signal values when input changes', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(CoreDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const input = host.querySelector('#core-signal-query') as HTMLInputElement;
    input.value = 'zoneless';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="core-raw-value"]')?.textContent?.trim()).toBe(
      'zoneless',
    );
    expect(host.querySelector('[data-testid="core-previous-value"]')?.textContent?.trim()).toBe(
      'signals',
    );

    vi.advanceTimersByTime(350);
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="core-debounced-value"]')?.textContent?.trim()).toBe(
      'zoneless',
    );
  });

  it('executes concurrent WorkerPool jobs on main-thread fallback when Worker is unavailable and discloses fallback mode', async () => {
    const fixture = TestBed.createComponent(CoreDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    expect(
      host.querySelector('[data-testid="core-worker-execution-mode"]')?.textContent?.trim(),
    ).toBe('Main-thread fallback');
    expect(host.querySelector('[data-testid="core-worker-fallback-note"]')).toBeTruthy();

    const runBtn = host.querySelector('[data-testid="core-run-batch"]') as HTMLButtonElement;
    runBtn.click();
    fixture.detectChanges();

    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="core-completed-jobs"]')?.textContent?.trim()).toBe(
      '4',
    );
    expect(
      host.querySelector('[data-testid="core-worker-execution-mode"]')?.textContent?.trim(),
    ).toBe('Main-thread fallback');
    expect(host.textContent).toContain('main-thread fallback');

    const clearBtn = Array.from(host.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === 'Clear',
    ) as HTMLButtonElement;
    clearBtn.click();
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="core-completed-jobs"]')?.textContent?.trim()).toBe(
      '0',
    );
  });

  it('executes jobs in a real Web Worker when Worker is available and discloses Web Worker mode', async () => {
    const originalWorker = globalThis.Worker;
    const requestedUrls: string[] = [];

    class MockPrimeWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;

      constructor(url: URL | string) {
        requestedUrls.push(String(url));
      }

      postMessage(task: { id: string; type: string; data: { n: number } }): void {
        queueMicrotask(() => {
          this.onmessage?.({
            data: {
              id: task.id,
              data: { primes: 239, mode: 'worker' },
            },
          } as MessageEvent);
        });
      }

      terminate(): void {
        // no-op
      }
    }

    vi.stubGlobal('Worker', MockPrimeWorker);
    try {
      const fixture = TestBed.createComponent(CoreDemoComponent);
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;

      expect(
        host.querySelector('[data-testid="core-worker-execution-mode"]')?.textContent?.trim(),
      ).toBe('Web Worker (ready)');
      expect(host.querySelector('[data-testid="core-worker-fallback-note"]')).toBeNull();

      const instance = fixture.componentInstance as unknown as {
        runSingleJob: () => Promise<void>;
      };
      await instance.runSingleJob();
      fixture.detectChanges();

      expect(
        requestedUrls.some((url) => url.endsWith('assets/workers/prime-count.worker.js')),
      ).toBe(true);
      expect(host.querySelector('[data-testid="core-completed-jobs"]')?.textContent?.trim()).toBe(
        '1',
      );
      expect(
        host.querySelector('[data-testid="core-worker-execution-mode"]')?.textContent?.trim(),
      ).toBe('Web Worker');
      expect(host.textContent).toContain('239 primes found (worker)');

      fixture.destroy();
    } finally {
      vi.stubGlobal('Worker', originalWorker);
    }
  });

  it('supports delay option selection, query presets, empty value fallback, and single job execution', async () => {
    const fixture = TestBed.createComponent(CoreDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const buttons = Array.from(host.querySelectorAll('button'));
    const delay150Btn = buttons.find((btn) => btn.textContent?.trim() === '150ms');
    delay150Btn?.click();

    const presetBtn = buttons.find((btn) => btn.textContent?.trim() === 'worker-pool');
    presetBtn?.click();
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="core-raw-value"]')?.textContent?.trim()).toBe(
      'worker-pool',
    );

    const input = host.querySelector('#core-signal-query') as HTMLInputElement;
    input.value = '';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="core-raw-value"]')?.textContent?.trim()).toBe(
      '(empty)',
    );

    const singleBtn = buttons.find((btn) => btn.textContent?.trim() === 'Run Single Task');
    singleBtn?.click();
    fixture.detectChanges();

    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="core-completed-jobs"]')?.textContent?.trim()).toBe(
      '1',
    );

    fixture.destroy();
  });

  it('renders actionable error reasons when a WorkerPool job fails and recovers via Retry', async () => {
    const fixture = TestBed.createComponent(CoreDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const instance = fixture.componentInstance as unknown as {
      pool: { execute: () => Promise<{ primes: number; mode: 'worker' | 'fallback' }> };
      runSingleJob: () => Promise<void>;
    };
    vi.spyOn(instance.pool, 'execute').mockRejectedValueOnce(new Error('Simulated failure'));

    await instance.runSingleJob();
    fixture.detectChanges();

    expect(host.textContent).toContain('Task failed: Simulated failure');
    expect(host.textContent).toContain('Failed');

    const retryBtn = host.querySelector('[data-testid="core-retry-job-1"]') as HTMLButtonElement;
    expect(retryBtn).toBeTruthy();

    retryBtn.click();
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="core-completed-jobs"]')?.textContent?.trim()).toBe(
      '1',
    );
    expect(host.querySelector('[data-testid="core-retry-job-1"]')).toBeNull();
    expect(host.textContent).toContain('239 primes found');
  });

  it('skips signal updates when a pending WorkerPool job settles after component destruction', async () => {
    const fixture = TestBed.createComponent(CoreDemoComponent);
    fixture.detectChanges();

    let resolveTask!: (value: { primes: number; mode: 'worker' | 'fallback' }) => void;
    const pendingPromise = new Promise<{ primes: number; mode: 'worker' | 'fallback' }>(
      (resolve) => {
        resolveTask = resolve;
      },
    );

    const instance = fixture.componentInstance as unknown as {
      pool: { execute: () => Promise<{ primes: number; mode: 'worker' | 'fallback' }> };
      runSingleJob: () => Promise<void>;
    };
    vi.spyOn(instance.pool, 'execute').mockReturnValueOnce(pendingPromise);

    const jobPromise = instance.runSingleJob();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-testid="core-completed-jobs"]')?.textContent?.trim()).toBe(
      '0',
    );

    fixture.destroy();
    resolveTask({ primes: 239, mode: 'worker' });
    await jobPromise;

    expect(host.querySelector('[data-testid="core-completed-jobs"]')?.textContent?.trim()).toBe(
      '0',
    );
  });

  it('preserves live interactive state when switching between Preview, TypeScript, and HTML tabs', () => {
    const fixture = TestBed.createComponent(CoreDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const card = host.querySelector('[data-testid="core-signals-card"]') as HTMLElement;
    const input = card.querySelector('#core-signal-query') as HTMLInputElement;
    input.value = 'persisted-state';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const tabs = Array.from(card.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    const previewTab = tabs.find((t) => t.textContent?.trim() === 'Preview')!;
    const tsTab = tabs.find((t) => t.textContent?.trim() === 'TypeScript')!;
    const htmlTab = tabs.find((t) => t.textContent?.trim() === 'HTML')!;

    tsTab.click();
    fixture.detectChanges();
    expect(tsTab.getAttribute('aria-selected')).toBe('true');

    htmlTab.click();
    fixture.detectChanges();
    expect(htmlTab.getAttribute('aria-selected')).toBe('true');

    previewTab.click();
    fixture.detectChanges();
    expect(previewTab.getAttribute('aria-selected')).toBe('true');
    expect((card.querySelector('#core-signal-query') as HTMLInputElement).value).toBe(
      'persisted-state',
    );
    expect(card.querySelector('[data-testid="core-raw-value"]')?.textContent?.trim()).toBe(
      'persisted-state',
    );
  });

  it('switches componentResource widgets, updates inputs without remounting, and recovers from errors via retry()', async () => {
    const fixture = TestBed.createComponent(CoreDemoComponent);
    fixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(
      host.querySelector('[data-testid="core-component-resource-status"]')?.textContent?.trim(),
    ).toBe('status: resolved');
    expect(
      host.querySelector('[data-testid="core-component-resource-mounts"]')?.textContent?.trim(),
    ).toBe('mounts: 1');

    const titleInput = host.querySelector(
      '[data-testid="core-widget-title-input"]',
    ) as HTMLInputElement;
    titleInput.value = 'Updated Overview';
    titleInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(host.textContent).toContain('Updated Overview');
    expect(
      host.querySelector('[data-testid="core-component-resource-mounts"]')?.textContent?.trim(),
    ).toBe('mounts: 1');

    const alertsBtn = host.querySelector(
      '[data-testid="core-widget-btn-alerts"]',
    ) as HTMLButtonElement;
    alertsBtn.click();
    fixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(host.textContent).toContain('Monitoring severity level');
    expect(
      host.querySelector('[data-testid="core-component-resource-mounts"]')?.textContent?.trim(),
    ).toBe('mounts: 2');

    // Simulate failure on uncached widget after clearing cache.
    const clearCacheBtn = Array.from(host.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === 'Clear Cache',
    ) as HTMLButtonElement;
    clearCacheBtn.click();

    const simCheckbox = host.querySelector(
      '[data-testid="core-component-resource-card"] input[type="checkbox"]',
    ) as HTMLInputElement;
    simCheckbox.checked = true;
    simCheckbox.dispatchEvent(new Event('change'));

    const activityBtn = host.querySelector(
      '[data-testid="core-widget-btn-activity"]',
    ) as HTMLButtonElement;
    activityBtn.click();
    fixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(
      host.querySelector('[data-testid="core-component-resource-status"]')?.textContent?.trim(),
    ).toBe('status: error');
    expect(
      host.querySelector('[data-testid="core-component-resource-mounts"]')?.textContent?.trim(),
    ).toBe('mounts: 2');
    expect(host.querySelector('[data-testid="core-component-resource-retry"]')).toBeTruthy();

    // Disable failure and click Retry to recover.
    simCheckbox.checked = false;
    simCheckbox.dispatchEvent(new Event('change'));
    (
      host.querySelector('[data-testid="core-component-resource-retry"]') as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(
      host.querySelector('[data-testid="core-component-resource-status"]')?.textContent?.trim(),
    ).toBe('status: resolved');
    expect(
      host.querySelector('[data-testid="core-component-resource-mounts"]')?.textContent?.trim(),
    ).toBe('mounts: 3');
  });

  it('tracks mountCount independently per CoreComponentResourceWidgetComponent instance', async () => {
    const firstFixture = TestBed.createComponent(CoreComponentResourceWidgetComponent);
    expect(firstFixture.componentInstance.mountCount()).toBe(0);

    firstFixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    firstFixture.detectChanges();

    expect(firstFixture.componentInstance.mountCount()).toBe(1);

    const firstHost = firstFixture.nativeElement as HTMLElement;
    (
      firstHost.querySelector('[data-testid="core-widget-btn-alerts"]') as HTMLButtonElement
    ).click();
    firstFixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    firstFixture.detectChanges();

    expect(firstFixture.componentInstance.mountCount()).toBe(2);

    const secondFixture = TestBed.createComponent(CoreComponentResourceWidgetComponent);
    expect(secondFixture.componentInstance.mountCount()).toBe(0);

    secondFixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    secondFixture.detectChanges();

    expect(secondFixture.componentInstance.mountCount()).toBe(1);
    expect(
      (secondFixture.nativeElement as HTMLElement)
        .querySelector('[data-testid="core-component-resource-mounts"]')
        ?.textContent?.trim(),
    ).toBe('mounts: 1');
    expect(firstFixture.componentInstance.mountCount()).toBe(2);

    firstFixture.destroy();
    secondFixture.destroy();
  });
});
