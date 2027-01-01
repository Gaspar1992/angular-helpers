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

  it('announces abortTask and resetTask actions via LiveAnnouncerService and guards Reset button', async () => {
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

    // Initially idle with no output -> Reset is disabled
    expect(resetBtn.disabled).toBe(true);

    runBtn.click();
    fixture.detectChanges();

    // Wait for partial output while still generating so Stop and Reset states can be verified
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(stopBtn.disabled).toBe(false);
      expect(resetBtn.disabled).toBe(true);
      expect(
        host.querySelector('[data-testid="ai-tasks-text-output"]')?.textContent?.trim().length,
      ).toBeGreaterThan(0);
    });

    stopBtn.click();
    fixture.detectChanges();
    expect(announceSpy).toHaveBeenCalledWith('Summarize task stopped.');
    expect(resetBtn.disabled).toBe(false);

    announceSpy.mockClear();
    resetBtn.click();
    fixture.detectChanges();
    expect(announceSpy).toHaveBeenCalledWith('Summarize task reset.');
    expect(resetBtn.disabled).toBe(true);

    fixture.destroy();
  });

  it('aborts in-flight task on mode switch without misattributing completion and preserves active mode state on repeat click', async () => {
    TestBed.configureTestingModule({
      imports: [AiTasksSuiteWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 30, structuredDelayMs: 0 })],
    });

    const liveAnnouncer = TestBed.inject(LiveAnnouncerService);
    const announceSpy = vi.spyOn(liveAnnouncer, 'announce');

    const fixture = TestBed.createComponent(AiTasksSuiteWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const textarea = host.querySelector<HTMLTextAreaElement>('[data-testid="ai-tasks-input"]')!;
    const runBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-tasks-run-btn"]')!;
    const stopBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-tasks-stop-btn"]')!;
    const summarizeBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-task-mode-summarize"]',
    )!;
    const translateBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-task-mode-translate"]',
    )!;

    // Edit input and click already-active mode -> must not wipe edited input
    textarea.value = 'Custom edited summarize prompt';
    textarea.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    summarizeBtn.click();
    fixture.detectChanges();
    expect(textarea.value).toBe('Custom edited summarize prompt');

    // Start Summarize task, then click already-active mode -> must not abort
    runBtn.click();
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(stopBtn.disabled).toBe(false);
    });

    announceSpy.mockClear();
    summarizeBtn.click();
    fixture.detectChanges();
    expect(stopBtn.disabled).toBe(false);
    expect(announceSpy).not.toHaveBeenCalledWith('Summarize task stopped.');

    // Switching to Translate aborts Summarize and never announces Translate or Summarize complete
    translateBtn.click();
    fixture.detectChanges();
    expect(announceSpy).toHaveBeenCalledWith('Summarize task stopped.');
    expect(fixture.componentInstance.summarizer.isGenerating()).toBe(false);

    await new Promise((resolve) => setTimeout(resolve, 100));
    fixture.detectChanges();
    expect(announceSpy).not.toHaveBeenCalledWith('Translate task complete.');
    expect(announceSpy).not.toHaveBeenCalledWith('Summarize task complete.');

    fixture.destroy();
  });

  it('aborts an in-flight translation when target language changes', async () => {
    TestBed.configureTestingModule({
      imports: [AiTasksSuiteWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 30, structuredDelayMs: 0 })],
    });

    const liveAnnouncer = TestBed.inject(LiveAnnouncerService);
    const announceSpy = vi.spyOn(liveAnnouncer, 'announce');

    const fixture = TestBed.createComponent(AiTasksSuiteWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const translateBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-task-mode-translate"]',
    )!;
    translateBtn.click();
    fixture.detectChanges();

    const runBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-tasks-run-btn"]')!;
    const stopBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-tasks-stop-btn"]')!;
    const select = host.querySelector<HTMLSelectElement>(
      '[data-testid="ai-translate-target-select"]',
    )!;

    runBtn.click();
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(stopBtn.disabled).toBe(false);
    });

    announceSpy.mockClear();
    select.value = 'fr';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(announceSpy).toHaveBeenCalledWith('Translate task stopped.');
    expect(fixture.componentInstance.translatorEs.isGenerating()).toBe(false);

    await new Promise((resolve) => setTimeout(resolve, 100));
    fixture.detectChanges();
    expect(announceSpy).not.toHaveBeenCalledWith('Translate task complete.');

    fixture.destroy();
  });
});
