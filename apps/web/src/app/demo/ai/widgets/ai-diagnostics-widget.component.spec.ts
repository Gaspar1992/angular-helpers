import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import {
  type AiProvider,
  type AiSession,
  provideAi,
  withBuiltInPrompt,
  withFallbackProvider,
} from '@angular-helpers/ai';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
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
    document.body.appendChild(host);
    try {
      prepareBtn!.focus();
      prepareBtn!.click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(createSessionSpy).toHaveBeenCalledTimes(1);
      expect(prepareBtn?.disabled).toBe(false);
      expect(prepareBtn?.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(prepareBtn);
      expect(prepareBtn?.textContent?.trim()).toBe('Model Ready (Simulated)');
      expect(host.querySelector('[data-testid="ai-context-usage"]')?.textContent?.trim()).toBe(
        '148 / 4096 tokens',
      );
      expect(host.querySelector('[data-testid="ai-webmcp-status"]')).toBeTruthy();

      // Subsequent clicks and direct prepareModel() calls must not create another session.
      const guardedClick = new MouseEvent('click', { bubbles: true, cancelable: true });
      prepareBtn!.dispatchEvent(guardedClick);
      expect(guardedClick.defaultPrevented).toBe(true);
      await fixture.componentInstance.prepareModel();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(createSessionSpy).toHaveBeenCalledTimes(1);
    } finally {
      fixture.destroy();
      host.remove();
    }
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

  it('removes broad aria-live and announces preparation, throttled download milestones, and ready status', async () => {
    const announce = vi.fn();
    let emitProgress: ((percent: number) => void) | undefined;
    let resolveSession!: (session: AiSession) => void;

    const baseProvider = createSimulatedAiProvider({
      tokenDelayMs: 0,
      initialContextUsage: 148,
      contextWindow: 4096,
    });
    const baseSession = await baseProvider.createSession({});

    const streamingDownloadProvider: AiProvider = {
      kind: 'fallback',
      availability: async () => 'downloadable',
      createSession: (_options, onDownloadProgress) => {
        emitProgress = onDownloadProgress;
        return new Promise<AiSession>((resolve) => {
          resolveSession = resolve;
        });
      },
    };

    TestBed.configureTestingModule({
      imports: [AiDiagnosticsWidgetComponent],
      providers: [
        provideRouter([]),
        provideAi(
          withBuiltInPrompt(),
          withFallbackProvider(() => streamingDownloadProvider),
        ),
        { provide: LiveAnnouncerService, useValue: { announce } },
      ],
    });

    const fixture = TestBed.createComponent(AiDiagnosticsWidgetComponent);
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.componentInstance.model.providerKind()).toBe('fallback');
    });

    const host = fixture.nativeElement as HTMLElement;
    const surface = host.querySelector<HTMLElement>('[data-testid="ai-diagnostics-surface"]');
    expect(surface).toBeTruthy();
    expect(surface?.getAttribute('aria-live')).toBeNull();
    expect(announce).not.toHaveBeenCalled();

    const prepareBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-prepare-model-btn"]',
    )!;
    prepareBtn.click();
    fixture.detectChanges();

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenNthCalledWith(1, 'Preparing AI model.');

    await vi.waitFor(() => {
      expect(emitProgress).toBeDefined();
    });

    // Intermediate progress updates below 25% should not announce.
    emitProgress!(10);
    fixture.detectChanges();
    expect(announce).toHaveBeenCalledTimes(1);

    // 25% milestone announces once; 35% and 49% are throttled.
    emitProgress!(25);
    fixture.detectChanges();
    emitProgress!(35);
    fixture.detectChanges();
    emitProgress!(49);
    fixture.detectChanges();
    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenNthCalledWith(2, 'Model download 25%.');

    // 50%, 75%, 100% milestones announce once each.
    emitProgress!(55);
    fixture.detectChanges();
    expect(announce).toHaveBeenCalledTimes(3);
    expect(announce).toHaveBeenNthCalledWith(3, 'Model download 50%.');

    emitProgress!(75);
    fixture.detectChanges();
    emitProgress!(90);
    fixture.detectChanges();
    expect(announce).toHaveBeenCalledTimes(4);
    expect(announce).toHaveBeenNthCalledWith(4, 'Model download 75%.');

    emitProgress!(100);
    fixture.detectChanges();
    expect(announce).toHaveBeenCalledTimes(5);
    expect(announce).toHaveBeenNthCalledWith(5, 'Model download 100%.');

    resolveSession(baseSession);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(announce).toHaveBeenCalledTimes(6);
    });
    expect(announce).toHaveBeenNthCalledWith(6, 'AI model ready (Simulated).');

    fixture.destroy();
  });

  it('does not duplicate preparation errors via LiveAnnouncerService when role="alert" renders', async () => {
    const announce = vi.fn();
    const failingProvider: AiProvider = {
      kind: 'fallback',
      availability: async () => 'available',
      createSession: async () => {
        throw new Error('Model initialization failed');
      },
    };

    TestBed.configureTestingModule({
      imports: [AiDiagnosticsWidgetComponent],
      providers: [
        provideRouter([]),
        provideAi(
          withBuiltInPrompt(),
          withFallbackProvider(() => failingProvider),
        ),
        { provide: LiveAnnouncerService, useValue: { announce } },
      ],
    });

    const fixture = TestBed.createComponent(AiDiagnosticsWidgetComponent);
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.componentInstance.model.providerKind()).toBe('fallback');
    });

    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLButtonElement>('[data-testid="ai-prepare-model-btn"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    const alertEl = host.querySelector('[data-testid="ai-diagnostics-error"]');
    expect(alertEl?.getAttribute('role')).toBe('alert');
    expect(alertEl?.textContent).toContain('Model initialization failed');
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenNthCalledWith(1, 'Preparing AI model.');

    fixture.destroy();
  });
});
