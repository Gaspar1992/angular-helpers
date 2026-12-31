import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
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

    fixture.destroy();
  });

  it('pauses for human approval when toggle is enabled and resumes after approval', async () => {
    TestBed.configureTestingModule({
      imports: [AiAgentWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiAgentWidgetComponent);
    fixture.detectChanges();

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
    runBtn!.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelector('[data-testid="ai-agent-approval-banner"]')).toBeTruthy();
    });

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

    fixture.destroy();
  });
});
