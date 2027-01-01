import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { describe, expect, it, vi } from 'vitest';
import { provideAiDemo } from '../ai-demo-fallback.provider';
import { AiAgentWidgetComponent } from './ai-agent-widget.component';

describe('AiAgentWidgetComponent', () => {
  it('executes tool loops and displays tool call trace with arguments and result', async () => {
    TestBed.configureTestingModule({
      imports: [AiAgentWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiAgentWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const input = host.querySelector<HTMLInputElement>('[data-testid="ai-agent-input"]');
    const runBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-agent-run-btn"]');
    expect(input).toBeTruthy();
    expect(runBtn).toBeTruthy();

    input!.value = 'Check release status for v2.4.0';
    input!.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    runBtn!.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      const trace = host.querySelector('[data-testid="ai-agent-tool-trace"]');
      expect(trace?.textContent).toContain('getReleaseStatus');
      expect(trace?.textContent).toContain('Completed');
    });

    const argsPre = host.querySelector<HTMLPreElement>('[data-testid="ai-agent-tool-args"]');
    const resultPre = host.querySelector<HTMLPreElement>('[data-testid="ai-agent-tool-result"]');
    expect(argsPre).toBeTruthy();
    expect(resultPre).toBeTruthy();
    // Non-overflowing in jsdom (0 clientWidth / 0 scrollWidth) stays unfocusable
    expect(argsPre?.getAttribute('tabindex')).toBeNull();
    expect(resultPre?.getAttribute('tabindex')).toBeNull();

    fixture.destroy();
  });

  it('pauses for human approval when toggle is enabled, announces without shifting focus, and resumes after approval', async () => {
    TestBed.configureTestingModule({
      imports: [AiAgentWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const liveAnnouncer = TestBed.inject(LiveAnnouncerService);
    const announceSpy = vi.spyOn(liveAnnouncer, 'announce');

    const fixture = TestBed.createComponent(AiAgentWidgetComponent);
    fixture.detectChanges();

    // Mounting must not emit spurious announcements
    expect(announceSpy).not.toHaveBeenCalled();

    const host = fixture.nativeElement as HTMLElement;
    const toggle = host.querySelector<HTMLInputElement>('[data-testid="ai-agent-approval-toggle"]');
    expect(toggle).toBeTruthy();
    toggle!.checked = true;
    toggle!.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const input = host.querySelector<HTMLInputElement>('[data-testid="ai-agent-input"]');
    input!.value = 'Search docs for injectAiAgent';
    input!.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const runBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-agent-run-btn"]');
    input!.focus();
    const activeBefore = document.activeElement;
    runBtn!.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelector('[data-testid="ai-agent-approval-banner"]')).toBeTruthy();
      expect(announceSpy).toHaveBeenCalledWith(
        'Approval required for tool searchDocs. Execution paused.',
      );
    });

    // Focus must not be stolen into the approval banner
    const banner = host.querySelector('[data-testid="ai-agent-approval-banner"]')!;
    expect(banner.contains(document.activeElement)).toBe(false);
    expect(document.activeElement).toBe(activeBefore);

    const approveBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-agent-approve-btn"]',
    );
    approveBtn!.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelector('[data-testid="ai-agent-approval-banner"]')).toBeNull();
      const trace = host.querySelector('[data-testid="ai-agent-tool-trace"]');
      expect(trace?.textContent).toContain('searchDocs');
      expect(trace?.textContent).toContain('Completed');
    });

    expect(announceSpy).toHaveBeenCalledWith('Tool call approved.');
    fixture.destroy();
  });

  it('uses aria-disabled with click guards on preset, clear, and run buttons and keeps focus on Clear', () => {
    TestBed.configureTestingModule({
      imports: [AiAgentWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 50, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiAgentWidgetComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();

      const clearBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-agent-clear-btn"]')!;
      const runBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-agent-run-btn"]')!;
      const presetBtns = Array.from(
        host.querySelectorAll<HTMLButtonElement>('[aria-label="Agent prompt presets"] button'),
      );

      // Run button is aria-disabled when prompt is empty, never native disabled
      expect(runBtn.disabled).toBe(false);
      expect(runBtn.getAttribute('aria-disabled')).toBe('true');
      const runClickEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
      runBtn.dispatchEvent(runClickEvent);
      expect(runClickEvent.defaultPrevented).toBe(true);

      // Clear button clears seeded messages, becomes aria-disabled, and retains focus
      expect(clearBtn.disabled).toBe(false);
      expect(clearBtn.getAttribute('aria-disabled')).toBeNull();
      clearBtn.focus();
      expect(document.activeElement).toBe(clearBtn);

      clearBtn.click();
      fixture.detectChanges();

      expect(clearBtn.disabled).toBe(false);
      expect(clearBtn.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(clearBtn);

      // Repeated click on aria-disabled Clear is guarded
      const clearAgainEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
      clearBtn.dispatchEvent(clearAgainEvent);
      expect(clearAgainEvent.defaultPrevented).toBe(true);

      // Activating a preset starts a run, sets aria-disabled on presets (never native disabled), and guards repeated clicks
      const firstPreset = presetBtns[0]!;
      firstPreset.focus();
      firstPreset.click();
      fixture.detectChanges();

      expect(firstPreset.disabled).toBe(false);
      expect(firstPreset.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(firstPreset);

      const guardedPresetClick = new MouseEvent('click', { bubbles: true, cancelable: true });
      firstPreset.dispatchEvent(guardedPresetClick);
      expect(guardedPresetClick.defaultPrevented).toBe(true);

      // Stop button unmounts on activation and hands focus to Run Agent button
      const stopBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-agent-stop-btn"]')!;
      expect(stopBtn).toBeTruthy();
      stopBtn.focus();
      expect(document.activeElement).toBe(stopBtn);

      stopBtn.click();
      fixture.detectChanges();

      const nextRunBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-agent-run-btn"]')!;
      expect(nextRunBtn).toBeTruthy();
      expect(document.activeElement).toBe(nextRunBtn);
    } finally {
      fixture.destroy();
      host.remove();
    }
  });

  it('hands focus to #ai-agent-input when Approve or Deny resolves the final pending approval', async () => {
    TestBed.configureTestingModule({
      imports: [AiAgentWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiAgentWidgetComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();

      const toggle = host.querySelector<HTMLInputElement>(
        '[data-testid="ai-agent-approval-toggle"]',
      )!;
      toggle.checked = true;
      toggle.dispatchEvent(new Event('change'));
      fixture.detectChanges();

      const input = host.querySelector<HTMLInputElement>('#ai-agent-input')!;
      input.value = 'Search docs for injectAiAgent';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      const runBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-agent-run-btn"]')!;
      runBtn.click();

      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(host.querySelector('[data-testid="ai-agent-deny-btn"]')).toBeTruthy();
      });

      const denyBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-agent-deny-btn"]')!;
      denyBtn.focus();
      expect(document.activeElement).toBe(denyBtn);

      denyBtn.click();
      fixture.detectChanges();

      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(host.querySelector('[data-testid="ai-agent-approval-banner"]')).toBeNull();
        expect(document.activeElement).toBe(input);
      });
    } finally {
      fixture.destroy();
      host.remove();
    }
  });
});
