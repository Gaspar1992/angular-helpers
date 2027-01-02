import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
import { provideAiDemo } from '../ai-demo-fallback.provider';
import { AiTelemetryWidgetComponent } from './ai-telemetry-widget.component';

describe('AiTelemetryWidgetComponent', () => {
  it('records telemetry start/finish events and redacts PII emails via middleware', async () => {
    TestBed.configureTestingModule({
      imports: [AiTelemetryWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiTelemetryWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const redactBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-telemetry-redact-btn"]',
    )!;
    redactBtn.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(
        host.querySelector('[data-testid="ai-telemetry-redactions"]')?.textContent?.trim(),
      ).toBe('1');
      expect(host.querySelector('[data-testid="ai-telemetry-event-finish"]')).toBeTruthy();
      expect(host.querySelector('[data-testid="ai-telemetry-output"]')?.textContent).toContain(
        '[REDACTED_EMAIL]',
      );
    });

    fixture.destroy();
  });

  it('uses [appScrollableRegion], omits broad aria-live on scroll containers, and announces completions via LiveAnnouncerService', async () => {
    const announce = vi.fn();

    TestBed.configureTestingModule({
      imports: [AiTelemetryWidgetComponent],
      providers: [
        provideRouter([]),
        provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 }),
        { provide: LiveAnnouncerService, useValue: { announce } },
      ],
    });

    const fixture = TestBed.createComponent(AiTelemetryWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const metricsEl = host.querySelector<HTMLElement>('[data-testid="ai-telemetry-metrics"]');
    const outputEl = host.querySelector<HTMLElement>('[data-testid="ai-telemetry-output"]');
    const eventListEl = host.querySelector<HTMLElement>('[data-testid="ai-telemetry-event-list"]');

    expect(metricsEl?.getAttribute('aria-live')).toBeNull();
    expect(outputEl?.parentElement?.getAttribute('aria-live')).toBeNull();
    expect(outputEl?.getAttribute('aria-live')).toBeNull();
    expect(eventListEl?.getAttribute('aria-live')).toBeNull();

    const scrollableRegions = fixture.debugElement.queryAll(
      By.directive(ScrollableRegionDirective),
    );
    expect(scrollableRegions.length).toBe(2);

    host.querySelector<HTMLButtonElement>('[data-testid="ai-telemetry-redact-btn"]')!.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(announce).toHaveBeenCalledWith('PII redaction check completed. 1 prompts redacted.');
    });

    host.querySelector<HTMLButtonElement>('[data-testid="ai-telemetry-clear-btn"]')!.click();
    fixture.detectChanges();
    expect(announce).toHaveBeenCalledWith('Telemetry log cleared.');

    fixture.destroy();
  });

  it('uses aria-disabled with click guards on telemetry run buttons and retains keyboard focus while running', async () => {
    TestBed.configureTestingModule({
      imports: [AiTelemetryWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiTelemetryWidgetComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();

      const streamBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-telemetry-stream-btn"]',
      )!;
      const structuredBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-telemetry-structured-btn"]',
      )!;
      const redactBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-telemetry-redact-btn"]',
      )!;

      streamBtn.focus();
      expect(document.activeElement).toBe(streamBtn);

      streamBtn.click();
      fixture.detectChanges();

      // While running, buttons use aria-disabled="true" (never native disabled) and keep focus
      expect(streamBtn.disabled).toBe(false);
      expect(streamBtn.getAttribute('aria-disabled')).toBe('true');
      expect(structuredBtn.disabled).toBe(false);
      expect(structuredBtn.getAttribute('aria-disabled')).toBe('true');
      expect(redactBtn.disabled).toBe(false);
      expect(redactBtn.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(streamBtn);

      // Guarded click while running must be prevented
      const guardedClick = new MouseEvent('click', { bubbles: true, cancelable: true });
      structuredBtn.dispatchEvent(guardedClick);
      expect(guardedClick.defaultPrevented).toBe(true);

      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(streamBtn.getAttribute('aria-disabled')).toBeNull();
      });
      expect(document.activeElement).toBe(streamBtn);
    } finally {
      fixture.destroy();
      host.remove();
    }
  });
});
