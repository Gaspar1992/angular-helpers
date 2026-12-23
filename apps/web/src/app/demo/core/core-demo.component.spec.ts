import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoreDemoComponent } from './core-demo.component';

describe('CoreDemoComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CoreDemoComponent],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders signal operators, platform detection, and WorkerPool playground sections', () => {
    const fixture = TestBed.createComponent(CoreDemoComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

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
});
