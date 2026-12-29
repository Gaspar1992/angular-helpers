import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoreDemoComponent } from './core-demo.component';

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

  it('executes concurrent WorkerPool jobs and records completions', async () => {
    const fixture = TestBed.createComponent(CoreDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const runBtn = host.querySelector('[data-testid="core-run-batch"]') as HTMLButtonElement;
    runBtn.click();
    fixture.detectChanges();

    await new Promise((resolve) => setTimeout(resolve, 250));
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="core-completed-jobs"]')?.textContent?.trim()).toBe(
      '4',
    );

    const clearBtn = Array.from(host.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === 'Clear',
    ) as HTMLButtonElement;
    clearBtn.click();
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="core-completed-jobs"]')?.textContent?.trim()).toBe(
      '0',
    );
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

    await new Promise((resolve) => setTimeout(resolve, 150));
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="core-completed-jobs"]')?.textContent?.trim()).toBe(
      '1',
    );

    fixture.destroy();
  });

  it('marks a WorkerPool job as failed if execution rejects', async () => {
    const fixture = TestBed.createComponent(CoreDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const instance = fixture.componentInstance as unknown as {
      pool: { execute: () => Promise<number> };
      runSingleJob: () => Promise<void>;
    };
    vi.spyOn(instance.pool, 'execute').mockRejectedValueOnce(new Error('Simulated failure'));

    await instance.runSingleJob();
    fixture.detectChanges();

    expect(host.textContent).toContain('Task failed');
    expect(host.textContent).toContain('Failed');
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

    const titleInput = host.querySelector(
      '[data-testid="core-widget-title-input"]',
    ) as HTMLInputElement;
    titleInput.value = 'Updated Overview';
    titleInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(host.textContent).toContain('Updated Overview');

    const alertsBtn = host.querySelector(
      '[data-testid="core-widget-btn-alerts"]',
    ) as HTMLButtonElement;
    alertsBtn.click();
    fixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(host.textContent).toContain('Monitoring severity level');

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
  });
});
