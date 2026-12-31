import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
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
});
