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

  it('toggles tabindex, role="region", and aria-label on provider output and telemetry event list based on overflow', () => {
    const observedCallbacks = new Map<Element, ResizeObserverCallback>();
    const originalResizeObserver = globalThis.ResizeObserver;

    class MockResizeObserver {
      constructor(private readonly cb: ResizeObserverCallback) {}
      observe(target: Element): void {
        observedCallbacks.set(target, this.cb);
      }
      unobserve(target: Element): void {
        observedCallbacks.delete(target);
      }
      disconnect(): void {
        observedCallbacks.clear();
      }
    }

    vi.stubGlobal('ResizeObserver', MockResizeObserver);

    try {
      TestBed.configureTestingModule({
        imports: [AiTelemetryWidgetComponent],
        providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
      });

      const fixture = TestBed.createComponent(AiTelemetryWidgetComponent);
      fixture.detectChanges();

      const host = fixture.nativeElement as HTMLElement;
      const containers = [
        {
          el: host.querySelector<HTMLElement>('[data-testid="ai-telemetry-output"]')!,
          expectedLabel: 'Latest provider response',
        },
        {
          el: host.querySelector<HTMLElement>('[data-testid="ai-telemetry-event-list"]')!,
          expectedLabel: 'Captured AI telemetry events',
        },
      ];

      const controllers = containers.map(({ el, expectedLabel }) => {
        expect(el).toBeTruthy();
        let scrollHeight = 100;
        Object.defineProperty(el, 'clientHeight', { configurable: true, value: 160 });
        Object.defineProperty(el, 'scrollHeight', {
          configurable: true,
          get: () => scrollHeight,
        });
        Object.defineProperty(el, 'clientWidth', { configurable: true, value: 400 });
        Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 400 });
        el.style.overflowY = 'auto';
        el.style.overflowX = 'hidden';

        return {
          el,
          expectedLabel,
          setOverflow(overflowing: boolean): void {
            scrollHeight = overflowing ? 520 : 100;
            const cb = observedCallbacks.get(el);
            expect(cb).toBeDefined();
            cb?.([{ target: el } as ResizeObserverEntry], {} as ResizeObserver);
            fixture.detectChanges();
          },
        };
      });

      // Non-overflowing containers must omit tabindex, role, and aria-label
      for (const ctrl of controllers) {
        ctrl.setOverflow(false);
        expect(ctrl.el.getAttribute('tabindex')).toBeNull();
        expect(ctrl.el.getAttribute('role')).toBeNull();
        expect(ctrl.el.getAttribute('aria-label')).toBeNull();
      }

      // Overflowing containers receive tabindex="0", role="region", and expected aria-label
      for (const ctrl of controllers) {
        ctrl.setOverflow(true);
        expect(ctrl.el.getAttribute('tabindex')).toBe('0');
        expect(ctrl.el.getAttribute('role')).toBe('region');
        expect(ctrl.el.getAttribute('aria-label')).toBe(ctrl.expectedLabel);
      }

      // Returning below overflow threshold removes region attributes
      for (const ctrl of controllers) {
        ctrl.setOverflow(false);
        expect(ctrl.el.getAttribute('tabindex')).toBeNull();
        expect(ctrl.el.getAttribute('role')).toBeNull();
        expect(ctrl.el.getAttribute('aria-label')).toBeNull();
      }

      fixture.destroy();
    } finally {
      vi.stubGlobal('ResizeObserver', originalResizeObserver);
    }
  });

  it('auto-seeds initial structured-output spans and output silently without incrementing redactions', async () => {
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

    await vi.waitFor(() => {
      fixture.detectChanges();
      const count = Number(
        host.querySelector('[data-testid="ai-telemetry-count"]')?.textContent?.trim() ?? '0',
      );
      expect(count).toBeGreaterThanOrEqual(2);
      expect(host.querySelector('[data-testid="ai-telemetry-event-start"]')).toBeTruthy();
      expect(host.querySelector('[data-testid="ai-telemetry-event-finish"]')).toBeTruthy();
      const output = host.querySelector('[data-testid="ai-telemetry-output"]')?.textContent ?? '';
      expect(output).toContain('"highlights"');
    });

    expect(host.querySelector('[data-testid="ai-telemetry-redactions"]')?.textContent?.trim()).toBe(
      '0',
    );
    expect(announce).not.toHaveBeenCalled();

    fixture.destroy();
  });
});
