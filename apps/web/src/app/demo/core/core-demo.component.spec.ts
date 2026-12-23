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
  });
});
