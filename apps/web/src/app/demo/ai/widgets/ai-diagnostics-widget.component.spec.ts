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
import { AiPlaygroundStateService } from '../ai-playground-state.service';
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
    expect(prepareBtn?.disabled).toBe(true);
    expect(prepareBtn?.textContent?.trim()).toBe('Model Ready (Simulated)');
    expect(host.querySelector('[data-testid="ai-context-usage"]')?.textContent?.trim()).toBe(
      '148 / 4096 tokens',
    );
    expect(host.querySelector('[data-testid="ai-webmcp-status"]')).toBeTruthy();

    // Subsequent clicks and direct prepareModel() calls must not create another session.
    prepareBtn!.click();
    await fixture.componentInstance.prepareModel();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(createSessionSpy).toHaveBeenCalledTimes(1);

    fixture.destroy();
  });

  it('displays shared playground context metrics when AiPlaygroundStateService is provided', async () => {
    TestBed.configureTestingModule({
      imports: [AiDiagnosticsWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0 }), AiPlaygroundStateService],
    });

    const playgroundState = TestBed.inject(AiPlaygroundStateService);
    const fixture = TestBed.createComponent(AiDiagnosticsWidgetComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-testid="ai-context-usage"]')?.textContent?.trim()).toBe(
      '0 / 4096 tokens',
    );

    playgroundState.updateContextMetrics(312, 8192);
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="ai-context-usage"]')?.textContent?.trim()).toBe(
      '312 / 8192 tokens',
    );

    playgroundState.resetContextMetrics();
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="ai-context-usage"]')?.textContent?.trim()).toBe(
      '0 / 4096 tokens',
    );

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
