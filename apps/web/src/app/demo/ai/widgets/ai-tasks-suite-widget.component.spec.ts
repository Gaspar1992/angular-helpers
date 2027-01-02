import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideAiDemo } from '../ai-demo-fallback.provider';
import { AiTasksSuiteWidgetComponent } from './ai-tasks-suite-widget.component';

describe('AiTasksSuiteWidgetComponent', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('uses aria-disabled with click guards on Run and Stop buttons and preserves keyboard focus', () => {
    TestBed.configureTestingModule({
      imports: [AiTasksSuiteWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 50, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiTasksSuiteWidgetComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();

      const cmp = fixture.componentInstance;
      const runBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-tasks-run-btn"]')!;
      const stopBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-tasks-stop-btn"]')!;
      const input = host.querySelector<HTMLTextAreaElement>('[data-testid="ai-tasks-input"]')!;

      // Initially idle: Run is enabled, Stop is aria-disabled (never native disabled)
      expect(runBtn.disabled).toBe(false);
      expect(runBtn.getAttribute('aria-disabled')).toBeNull();
      expect(stopBtn.disabled).toBe(false);
      expect(stopBtn.getAttribute('aria-disabled')).toBe('true');

      // Clicking aria-disabled Stop is guarded
      const abortSpy = vi.spyOn(cmp.summarizer, 'abort');
      const idleStopEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
      stopBtn.dispatchEvent(idleStopEvent);
      expect(idleStopEvent.defaultPrevented).toBe(true);
      expect(abortSpy).not.toHaveBeenCalled();

      // Focusing and clicking Run starts streaming, sets Run to aria-disabled, and retains focus
      const runSpy = vi.spyOn(cmp.summarizer, 'summarizeStreaming');
      runBtn.focus();
      expect(document.activeElement).toBe(runBtn);

      runBtn.click();
      fixture.detectChanges();

      expect(runSpy).toHaveBeenCalledTimes(1);
      expect(runBtn.disabled).toBe(false);
      expect(runBtn.getAttribute('aria-disabled')).toBe('true');
      expect(stopBtn.getAttribute('aria-disabled')).toBeNull();
      expect(document.activeElement).toBe(runBtn);

      // Repeated click on aria-disabled Run while generating is guarded
      const repeatRunEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
      runBtn.dispatchEvent(repeatRunEvent);
      expect(repeatRunEvent.defaultPrevented).toBe(true);
      expect(runSpy).toHaveBeenCalledTimes(1);

      // Focusing and clicking Stop aborts generation, sets Stop to aria-disabled, and retains focus
      stopBtn.focus();
      expect(document.activeElement).toBe(stopBtn);

      stopBtn.click();
      fixture.detectChanges();

      expect(abortSpy).toHaveBeenCalledTimes(1);
      expect(stopBtn.disabled).toBe(false);
      expect(stopBtn.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(stopBtn);

      // Clearing input marks Run aria-disabled and guards clicks
      input.value = '   ';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      expect(runBtn.disabled).toBe(false);
      expect(runBtn.getAttribute('aria-disabled')).toBe('true');
      runSpy.mockClear();
      const emptyRunEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
      runBtn.dispatchEvent(emptyRunEvent);
      expect(emptyRunEvent.defaultPrevented).toBe(true);
      expect(runSpy).not.toHaveBeenCalled();
    } finally {
      fixture.destroy();
      host.remove();
    }
  });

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

    document.body.appendChild(host);
    try {
      // Initially idle with no output -> Reset is aria-disabled (never native disabled)
      expect(resetBtn.disabled).toBe(false);
      expect(resetBtn.getAttribute('aria-disabled')).toBe('true');

      runBtn.click();
      fixture.detectChanges();

      // Wait for partial output while still generating so Stop and Reset states can be verified
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(stopBtn.disabled).toBe(false);
        expect(stopBtn.getAttribute('aria-disabled')).toBeNull();
        expect(resetBtn.disabled).toBe(false);
        expect(resetBtn.getAttribute('aria-disabled')).toBe('true');
        expect(
          host.querySelector('[data-testid="ai-tasks-text-output"]')?.textContent?.trim().length,
        ).toBeGreaterThan(0);
      });

      stopBtn.click();
      fixture.detectChanges();
      expect(announceSpy).toHaveBeenCalledWith('Summarize task stopped.');
      expect(resetBtn.disabled).toBe(false);
      expect(resetBtn.getAttribute('aria-disabled')).toBeNull();

      announceSpy.mockClear();
      resetBtn.focus();
      resetBtn.click();
      fixture.detectChanges();
      expect(announceSpy).toHaveBeenCalledWith('Summarize task reset.');
      expect(resetBtn.disabled).toBe(false);
      expect(resetBtn.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(resetBtn);

      // Guarded click on aria-disabled Reset is prevented
      const guardedReset = new MouseEvent('click', { bubbles: true, cancelable: true });
      resetBtn.dispatchEvent(guardedReset);
      expect(guardedReset.defaultPrevented).toBe(true);
    } finally {
      fixture.destroy();
      host.remove();
    }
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

  it('auto-seeds initial summary preview silently while keeping Run enabled and Reset able to clear it', async () => {
    TestBed.configureTestingModule({
      imports: [AiTasksSuiteWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const liveAnnouncer = TestBed.inject(LiveAnnouncerService);
    const announceSpy = vi.spyOn(liveAnnouncer, 'announce');

    const fixture = TestBed.createComponent(AiTasksSuiteWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const runBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-tasks-run-btn"]')!;
    const stopBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-tasks-stop-btn"]')!;
    const resetBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-tasks-clear-btn"]')!;

    await vi.waitFor(() => {
      fixture.detectChanges();
      const output = host.querySelector<HTMLPreElement>('[data-testid="ai-tasks-text-output"]');
      expect(output?.textContent?.trim().length).toBeGreaterThan(0);
    });

    expect(runBtn.getAttribute('aria-disabled')).toBeNull();
    expect(stopBtn.getAttribute('aria-disabled')).toBe('true');
    expect(resetBtn.getAttribute('aria-disabled')).toBeNull();
    expect(announceSpy).not.toHaveBeenCalled();

    resetBtn.click();
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="ai-tasks-text-output"]')).toBeNull();
    expect(resetBtn.getAttribute('aria-disabled')).toBe('true');

    fixture.destroy();
  });
});
