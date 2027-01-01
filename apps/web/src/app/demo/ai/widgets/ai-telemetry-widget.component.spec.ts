import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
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
});
