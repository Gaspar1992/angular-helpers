import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { describe, expect, it, vi } from 'vitest';
import { provideAiDemo } from '../ai-demo-fallback.provider';
import { AiTasksSuiteWidgetComponent } from './ai-tasks-suite-widget.component';

describe('AiTasksSuiteWidgetComponent', () => {
  it('sets [attr.lang] to target language in translate mode and omits it in other modes', async () => {
    TestBed.configureTestingModule({
      imports: [AiTasksSuiteWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiTasksSuiteWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const runBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-tasks-run-btn"]')!;

    // Default mode is summarize -> no lang attribute
    runBtn.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      const output = host.querySelector<HTMLPreElement>('[data-testid="ai-tasks-text-output"]');
      expect(output).toBeTruthy();
      expect(output?.getAttribute('lang')).toBeNull();
    });

    // Switch to translate mode (default target: es)
    const translateBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-task-mode-translate"]',
    )!;
    translateBtn.click();
    fixture.detectChanges();

    runBtn.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      const output = host.querySelector<HTMLPreElement>('[data-testid="ai-tasks-text-output"]');
      expect(output?.getAttribute('lang')).toBe('es');
    });

    // Switch target language to fr
    const select = host.querySelector<HTMLSelectElement>(
      '[data-testid="ai-translate-target-select"]',
    )!;
    select.value = 'fr';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    runBtn.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      const output = host.querySelector<HTMLPreElement>('[data-testid="ai-tasks-text-output"]');
      expect(output?.getAttribute('lang')).toBe('fr');
    });

    // Switch target language to de
    select.value = 'de';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    runBtn.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      const output = host.querySelector<HTMLPreElement>('[data-testid="ai-tasks-text-output"]');
      expect(output?.getAttribute('lang')).toBe('de');
    });

    // Switch to write mode -> lang attribute removed
    const writeBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-task-mode-write"]')!;
    writeBtn.click();
    fixture.detectChanges();

    runBtn.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      const output = host.querySelector<HTMLPreElement>('[data-testid="ai-tasks-text-output"]');
      expect(output).toBeTruthy();
      expect(output?.getAttribute('lang')).toBeNull();
    });

    fixture.destroy();
  });

  it('announces abortTask and resetTask actions via LiveAnnouncerService', async () => {
    TestBed.configureTestingModule({
      imports: [AiTasksSuiteWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 30, structuredDelayMs: 0 })],
    });

    const liveAnnouncer = TestBed.inject(LiveAnnouncerService);
    const announceSpy = vi.spyOn(liveAnnouncer, 'announce');

    const fixture = TestBed.createComponent(AiTasksSuiteWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const runBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-tasks-run-btn"]')!;
    const stopBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-tasks-stop-btn"]')!;
    const resetBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-tasks-clear-btn"]')!;

    runBtn.click();
    fixture.detectChanges();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(stopBtn.disabled).toBe(false);
    });

    stopBtn.click();
    fixture.detectChanges();
    expect(announceSpy).toHaveBeenCalledWith('Summarize task stopped.');

    announceSpy.mockClear();
    resetBtn.click();
    fixture.detectChanges();
    expect(announceSpy).toHaveBeenCalledWith('Summarize task reset.');

    fixture.destroy();
  });
});
