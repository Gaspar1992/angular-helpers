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
});
