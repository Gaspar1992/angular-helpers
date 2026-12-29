import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import {
  type AiProvider,
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
} from '@angular-helpers/ai';
import { createSimulatedAiProvider, provideAiDemo } from '../ai-demo-fallback.provider';
import { AiDiagnosticsWidgetComponent } from './ai-diagnostics-widget.component';

describe('AiDiagnosticsWidgetComponent', () => {
  it('never auto-creates a session on init and prepares only on explicit user click', async () => {
    const baseProvider = createSimulatedAiProvider({
      tokenDelayMs: 0,
      initialContextUsage: 148,
      contextWindow: 4096,
    });
    const createSessionSpy = vi.fn(baseProvider.createSession.bind(baseProvider));
    const spiedProvider: AiProvider = {
      kind: 'fallback',
      availability: () => baseProvider.availability(),
      createSession: createSessionSpy,
    };

    TestBed.configureTestingModule({
      imports: [AiDiagnosticsWidgetComponent],
      providers: [
        provideRouter([]),
        provideAi(
          withBuiltInPrompt(),
          withFallbackProvider(() => spiedProvider),
        ),
      ],
    });

    const fixture = TestBed.createComponent(AiDiagnosticsWidgetComponent);
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.componentInstance.model.providerKind()).toBe('fallback');
    });

    // User-gesture guardrail: createSession must NEVER be called automatically during mount.
    expect(createSessionSpy).not.toHaveBeenCalled();

    const host = fixture.nativeElement as HTMLElement;
    expect(
      host.querySelector('[data-testid="ai-diagnostics-mode-badge"]')?.textContent?.trim(),
    ).toBe('SIMULATED MODE');
    expect(
      host.querySelector('[data-testid="ai-diagnostics-prompt-api-status"]')?.textContent?.trim(),
    ).toBe('Unavailable in this browser');
    expect(
      host.querySelector('[data-testid="ai-diagnostics-provider-kind"]')?.textContent?.trim(),
    ).toBe('Fallback — Simulated');
    expect(host.querySelector('[data-testid="ai-context-usage"]')?.textContent?.trim()).toBe(
      '0 / 4096 tokens',
    );

    const prepareBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-prepare-model-btn"]',
    );
    expect(prepareBtn).toBeTruthy();
    prepareBtn!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(createSessionSpy).toHaveBeenCalledTimes(1);
    expect(prepareBtn?.textContent?.trim()).toBe('Model Ready (Simulated)');
    expect(host.querySelector('[data-testid="ai-context-usage"]')?.textContent?.trim()).toBe(
      '148 / 4096 tokens',
    );
    expect(host.querySelector('[data-testid="ai-webmcp-status"]')).toBeTruthy();

    fixture.destroy();
  });

  it('mounts cleanly with provideAiDemo()', async () => {
    TestBed.configureTestingModule({
      imports: [AiDiagnosticsWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiDiagnosticsWidgetComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('app-demo-card')).toBeTruthy();
    fixture.destroy();
  });
});
