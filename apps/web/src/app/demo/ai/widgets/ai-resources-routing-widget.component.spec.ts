import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideAi, withFallbackProvider, type AiProvider } from '@angular-helpers/ai';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideAiDemo } from '../ai-demo-fallback.provider';
import { AiResourcesRoutingWidgetComponent } from './ai-resources-routing-widget.component';

describe('AiResourcesRoutingWidgetComponent', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('uses aria-disabled with click guard on Stop button and retains keyboard focus when stopping', () => {
    TestBed.configureTestingModule({
      imports: [AiResourcesRoutingWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 50, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiResourcesRoutingWidgetComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();

      const reloadBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-resource-reload-btn"]',
      )!;
      const stopBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-resource-stop-btn"]',
      )!;
      expect(reloadBtn).toBeTruthy();
      expect(stopBtn).toBeTruthy();

      // Trigger reload to ensure activeResource().isLoading() is true
      reloadBtn.click();
      fixture.detectChanges();

      expect(stopBtn.disabled).toBe(false);
      expect(stopBtn.getAttribute('aria-disabled')).toBeNull();

      // Focusing and clicking Stop stops stream, sets aria-disabled="true", and keeps focus
      stopBtn.focus();
      expect(document.activeElement).toBe(stopBtn);

      stopBtn.click();
      fixture.detectChanges();

      expect(stopBtn.disabled).toBe(false);
      expect(stopBtn.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(stopBtn);

      // Repeated activation while aria-disabled="true" is guarded with preventDefault
      const activeResource = (
        fixture.componentInstance as unknown as {
          activeResource: () => { stop: () => void };
        }
      ).activeResource();
      const stopSpy = vi.spyOn(activeResource, 'stop');

      const guardedEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
      stopBtn.dispatchEvent(guardedEvent);
      expect(guardedEvent.defaultPrevented).toBe(true);
      expect(stopSpy).not.toHaveBeenCalled();
    } finally {
      fixture.destroy();
      host.remove();
    }
  });

  it('announces selectTopic, reload, stop, clear, and resolved transitions politely without mount noise', async () => {
    TestBed.configureTestingModule({
      imports: [AiResourcesRoutingWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 20, structuredDelayMs: 0 })],
    });

    const liveAnnouncer = TestBed.inject(LiveAnnouncerService);
    const announceSpy = vi.spyOn(liveAnnouncer, 'announce');

    const fixture = TestBed.createComponent(AiResourcesRoutingWidgetComponent);
    fixture.detectChanges();

    // Initial mount must not emit a spurious announcement synchronously
    expect(announceSpy).not.toHaveBeenCalled();

    const host = fixture.nativeElement as HTMLElement;

    // Wait for initial auto-load to resolve
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelector('[data-testid="ai-resource-status"]')?.textContent).toContain(
        'resolved',
      );
    });
    expect(announceSpy).toHaveBeenCalledWith('AI resource resolved.');

    // Click a topic preset
    announceSpy.mockClear();
    const presetButtons = Array.from(host.querySelectorAll<HTMLButtonElement>('button'));
    const zonelessPreset = presetButtons.find((btn) =>
      btn.textContent?.includes('Zoneless vs Zone.js'),
    );
    expect(zonelessPreset).toBeTruthy();
    zonelessPreset!.click();
    fixture.detectChanges();

    expect(announceSpy).toHaveBeenCalledWith('Topic set to Zoneless vs Zone.js.');

    // Wait for the new topic to resolve
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelector('[data-testid="ai-resource-status"]')?.textContent).toContain(
        'resolved',
      );
    });
    expect(announceSpy).toHaveBeenCalledWith('AI resource resolved.');

    // Reload and then stop while loading/streaming
    announceSpy.mockClear();
    const reloadBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-resource-reload-btn"]',
    );
    const stopBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-resource-stop-btn"]');
    reloadBtn!.click();
    fixture.detectChanges();
    expect(announceSpy).toHaveBeenCalledWith('Reloading AI resource.');

    stopBtn!.click();
    fixture.detectChanges();
    expect(announceSpy).toHaveBeenCalledWith('AI resource stopped.');

    // Clear resets topic and announces politely
    announceSpy.mockClear();
    const clearBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-resource-clear-btn"]');
    clearBtn!.click();
    fixture.detectChanges();
    expect(announceSpy).toHaveBeenCalledWith('AI resource cleared.');

    fixture.destroy();
  });

  it('announces resource errors assertively via LiveAnnouncerService', async () => {
    const failingProvider: AiProvider = {
      kind: 'fallback',
      availability: async () => 'available',
      createSession: async () => ({
        contextUsage: 0,
        contextWindow: 4096,
        prompt: async () => {
          throw new Error('Provider rate limit exceeded');
        },
        promptStreaming: () => ({
          [Symbol.asyncIterator]: () => ({
            next: () => Promise.reject(new Error('Provider rate limit exceeded')),
          }),
        }),
        promptStructured: async () => {
          throw new Error('Provider rate limit exceeded');
        },
        promptStructuredStreaming: () => ({
          [Symbol.asyncIterator]: () => ({
            next: () => Promise.reject(new Error('Provider rate limit exceeded')),
          }),
        }),
        clone: async () => {
          throw new Error('Provider rate limit exceeded');
        },
        measureContextUsage: async () => 0,
        onContextOverflow: () => () => undefined,
        destroy: () => undefined,
      }),
    };

    TestBed.configureTestingModule({
      imports: [AiResourcesRoutingWidgetComponent],
      providers: [provideRouter([]), provideAi(withFallbackProvider(() => failingProvider))],
    });

    const liveAnnouncer = TestBed.inject(LiveAnnouncerService);
    const announceSpy = vi.spyOn(liveAnnouncer, 'announce');

    const fixture = TestBed.createComponent(AiResourcesRoutingWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelector('[data-testid="ai-resource-status"]')?.textContent).toContain(
        'error',
      );
      expect(announceSpy).toHaveBeenCalledWith(
        'AI resource error: Provider rate limit exceeded',
        'assertive',
      );
    });

    fixture.destroy();
  });
});
