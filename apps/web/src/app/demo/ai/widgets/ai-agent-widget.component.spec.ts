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

  it('shows truthful idle/seeded status and Standby tool badges initially and after Clear', async () => {
    TestBed.configureTestingModule({
      imports: [AiAgentWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiAgentWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const statusEl = host.querySelector('[data-testid="ai-agent-provider-status"]');
    const toolsPanel = host.querySelector('[data-testid="ai-agent-tools-panel"]');
    const toolBadges = () =>
      Array.from(toolsPanel!.querySelectorAll('.badge-xs')).map((el) => el.textContent?.trim());

    // Initial seeded state: no fabricated 214 / 4096 tokens, all tools Standby
    expect(statusEl?.textContent).not.toContain('214 / 4096');
    expect(statusEl?.textContent).toContain('2 seeded messages');
    expect(toolBadges()).toEqual(['Standby', 'Standby']);

    // Run a tool call -> real token counts appear and called tool becomes Active
    const input = host.querySelector<HTMLInputElement>('[data-testid="ai-agent-input"]')!;
    const runBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-agent-run-btn"]')!;
    input.value = 'Check release status for v2.4.0';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    runBtn.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(statusEl?.textContent).toContain('tokens');
      expect(toolBadges()).toEqual(['Active', 'Standby']);
    });

    // Clear resets to honest idle state and Standby badges
    const clearBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-agent-clear-btn"]')!;
    clearBtn.click();
    fixture.detectChanges();

    expect(statusEl?.textContent).not.toContain('214 / 4096');
    expect(statusEl?.textContent).toContain('Context: idle');
    expect(toolBadges()).toEqual(['Standby', 'Standby']);

    fixture.destroy();
  });

  it('interleaves tool traces chronologically across multi-turn conversations', async () => {
    TestBed.configureTestingModule({
      imports: [AiAgentWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiAgentWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const clearBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-agent-clear-btn"]')!;
    clearBtn.click();
    fixture.detectChanges();

    const input = host.querySelector<HTMLInputElement>('[data-testid="ai-agent-input"]')!;
    const runTurn = async (prompt: string, expectedTool: string, expectedCount: number) => {
      input.value = prompt;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      host.querySelector<HTMLButtonElement>('[data-testid="ai-agent-run-btn"]')!.click();

      await vi.waitFor(() => {
        fixture.detectChanges();
        const traces = host.querySelectorAll('[data-testid="ai-agent-tool-trace"]');
        const replies = host.querySelectorAll('[data-testid="ai-agent-assistant-reply"]');
        expect(traces.length).toBe(expectedCount);
        expect(replies.length).toBe(expectedCount);
        expect(traces[expectedCount - 1].textContent).toContain(expectedTool);
        expect(traces[expectedCount - 1].textContent).toContain('Completed');
      });
    };

    await runTurn('Check release status for v2.4.0', 'getReleaseStatus', 1);
    await runTurn('Search docs for injectAiAgent', 'searchDocs', 2);

    const feed = host.querySelector('[data-testid="ai-agent-feed"]')!;
    const children = Array.from(feed.children);
    expect(children.length).toBe(6);

    // Turn 1: User prompt -> getReleaseStatus trace -> Assistant reply
    expect(children[0].textContent).toContain('Check release status for v2.4.0');
    expect(children[1].getAttribute('data-testid')).toBe('ai-agent-tool-trace');
    expect(children[1].textContent).toContain('getReleaseStatus');
    expect(children[2].querySelector('[data-testid="ai-agent-assistant-reply"]')).toBeTruthy();

    // Turn 2: User prompt -> searchDocs trace -> Assistant reply
    expect(children[3].textContent).toContain('Search docs for injectAiAgent');
    expect(children[4].getAttribute('data-testid')).toBe('ai-agent-tool-trace');
    expect(children[4].textContent).toContain('searchDocs');
    expect(children[5].querySelector('[data-testid="ai-agent-assistant-reply"]')).toBeTruthy();

    fixture.destroy();
  });

  it('marks an unfinished tool call as Aborted when stopped during approval', async () => {
    TestBed.configureTestingModule({
      imports: [AiAgentWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiAgentWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const toggle = host.querySelector<HTMLInputElement>(
      '[data-testid="ai-agent-approval-toggle"]',
    )!;
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const input = host.querySelector<HTMLInputElement>('[data-testid="ai-agent-input"]')!;
    input.value = 'Search docs for injectAiAgent';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    host.querySelector<HTMLButtonElement>('[data-testid="ai-agent-run-btn"]')!.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      const trace = host.querySelector('[data-testid="ai-agent-tool-trace"]');
      expect(trace?.textContent).toContain('Awaiting approval');
    });

    host.querySelector<HTMLButtonElement>('[data-testid="ai-agent-stop-btn"]')!.click();
    fixture.detectChanges();

    const trace = host.querySelector('[data-testid="ai-agent-tool-trace"]');
    expect(trace?.textContent).toContain('Aborted');
    expect(trace?.textContent).not.toContain('Running');

    fixture.destroy();
  });
});
