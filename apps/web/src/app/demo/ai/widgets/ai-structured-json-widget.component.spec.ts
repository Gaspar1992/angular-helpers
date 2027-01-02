import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { AiTestingController, provideAiTesting } from '@angular-helpers/ai/testing';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { provideAiDemo } from '../ai-demo-fallback.provider';
import { AiStructuredJsonWidgetComponent } from './ai-structured-json-widget.component';

async function flushMicrotasks(count = 8): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await Promise.resolve();
  }
}

describe('AiStructuredJsonWidgetComponent', () => {
  it('switches JSON Schema presets, streams structured output, and clears output', async () => {
    TestBed.configureTestingModule({
      imports: [AiStructuredJsonWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiStructuredJsonWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const select = host.querySelector<HTMLSelectElement>('[data-testid="ai-schema-select"]');
    const extractBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-structured-extract-btn"]',
    );
    const preview = host.querySelector<HTMLElement>('[data-testid="ai-structured-json-preview"]');

    expect(select).toBeTruthy();
    expect(extractBtn).toBeTruthy();
    expect(preview?.textContent).toContain('"priority": "high"');

    select!.value = 'sentiment';
    select!.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(preview?.textContent).toContain('"sentiment": "positive"');

    extractBtn!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="ai-structured-status"]')?.textContent?.trim()).toBe(
      'validated',
    );
    expect(preview?.textContent).toContain('"confidence": 0.94');

    const clearBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-structured-clear-btn"]',
    );
    clearBtn!.click();
    fixture.detectChanges();

    expect(preview?.textContent).toContain('Cleared.');
    fixture.destroy();
  });

  it('submits structured extraction via form submit when non-empty and ignores empty or loading submits', async () => {
    TestBed.configureTestingModule({
      imports: [AiStructuredJsonWidgetComponent],
      providers: [provideRouter([]), provideAiTesting()],
    });

    const controller = TestBed.inject(AiTestingController);
    const fixture = TestBed.createComponent(AiStructuredJsonWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const input = host.querySelector<HTMLInputElement>('#ai-structured-prompt');
    const form = input?.closest('form');
    const extractBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-structured-extract-btn"]',
    );
    expect(input).toBeTruthy();
    expect(form).toBeTruthy();
    expect(extractBtn?.type).toBe('submit');

    // Empty input does nothing on submit.
    input!.value = '   ';
    input!.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flushMicrotasks();
    controller.verify();

    // Non-empty input submits extraction.
    input!.value = 'Urgent: ship Enter submit fix';
    input!.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flushMicrotasks();
    fixture.detectChanges();

    const req = controller.expectOne({ method: 'promptStructuredStreaming' });
    expect(req.input).toBe('Urgent: ship Enter submit fix');

    // Submitting again while loading does nothing.
    form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flushMicrotasks();
    expect(controller.match({ method: 'promptStructuredStreaming' }).length).toBe(0);

    req.flushStructured({
      title: 'Urgent: ship Enter submit fix',
      priority: 'high',
      assignee: 'Frontend Team',
      tags: ['signals'],
      completed: false,
    });
    await flushMicrotasks();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="ai-structured-status"]')?.textContent?.trim()).toBe(
      'validated',
    );
    controller.verify();
    fixture.destroy();
  });

  it('removes broad aria-live on the JSON card and announces only discrete lifecycle milestones', async () => {
    const announce = vi.fn();

    TestBed.configureTestingModule({
      imports: [AiStructuredJsonWidgetComponent],
      providers: [
        provideRouter([]),
        provideAiTesting(),
        { provide: LiveAnnouncerService, useValue: { announce } },
      ],
    });

    const controller = TestBed.inject(AiTestingController);
    const fixture = TestBed.createComponent(AiStructuredJsonWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const card = host.querySelector<HTMLElement>('[data-testid="ai-structured-json-card"]');
    const preview = host.querySelector<HTMLElement>('[data-testid="ai-structured-json-preview"]');
    expect(card).toBeTruthy();
    expect(card?.getAttribute('aria-live')).toBeNull();
    expect(preview?.getAttribute('aria-live')).toBeNull();

    const select = host.querySelector<HTMLSelectElement>('[data-testid="ai-schema-select"]')!;
    const extractBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-structured-extract-btn"]',
    )!;
    const stopBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-structured-stop-btn"]',
    )!;
    const clearBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-structured-clear-btn"]',
    )!;

    // 1. Schema change announces once (and duplicate selection is ignored)
    select.value = 'sentiment';
    select.dispatchEvent(new Event('change'));
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenNthCalledWith(1, 'Schema changed to Sentiment Analysis.');

    // 2. Extraction streams partial snapshots without per-chunk announcements
    extractBtn.click();
    await flushMicrotasks();

    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenNthCalledWith(2, 'JSON extraction started.');

    const req1 = controller.expectOne({ method: 'promptStructuredStreaming' });
    req1.emitPartial({ sentiment: 'positive' });
    req1.emitPartial({ sentiment: 'positive', confidence: 0.94 });
    await flushMicrotasks();
    fixture.detectChanges();

    expect(announce).toHaveBeenCalledTimes(2);

    req1.emitPartial({
      sentiment: 'positive',
      confidence: 0.94,
      summary: 'Great streaming ergonomics.',
      keyPhrases: ['signals'],
    });
    req1.complete();
    await flushMicrotasks(8);
    fixture.detectChanges();

    expect(announce).toHaveBeenCalledTimes(3);
    expect(announce).toHaveBeenNthCalledWith(3, 'JSON extraction complete.');

    // 3. Stop mid-stream announces stopped and suppresses completion
    extractBtn.click();
    await flushMicrotasks();
    const req2 = controller.expectOne({ method: 'promptStructuredStreaming' });
    req2.emitPartial({ sentiment: 'positive' });
    await flushMicrotasks();
    fixture.detectChanges();

    stopBtn.click();
    await flushMicrotasks(8);
    fixture.detectChanges();

    expect(announce).toHaveBeenCalledTimes(5);
    expect(announce).toHaveBeenNthCalledWith(4, 'JSON extraction started.');
    expect(announce).toHaveBeenNthCalledWith(5, 'JSON extraction stopped.');

    // 4. Clear announces once
    clearBtn.click();
    fixture.detectChanges();

    expect(announce).toHaveBeenCalledTimes(6);
    expect(announce).toHaveBeenNthCalledWith(6, 'JSON output cleared.');

    // 5. Error renders role="alert" without duplicate LiveAnnouncerService call
    extractBtn.click();
    await flushMicrotasks();
    const req3 = controller.expectOne({ method: 'promptStructuredStreaming' });
    req3.error(new Error('Schema extraction failed'));
    await flushMicrotasks(8);
    fixture.detectChanges();

    const errorBanner = host.querySelector('[data-testid="ai-structured-error"]');
    expect(errorBanner?.getAttribute('role')).toBe('alert');
    expect(errorBanner?.textContent).toContain('Schema extraction failed');
    expect(announce).toHaveBeenCalledTimes(7);
    expect(announce).toHaveBeenNthCalledWith(7, 'JSON extraction started.');

    controller.verify();
    fixture.destroy();
  });

  it('uses btn-outline styling on the Stop button for SC 1.4.11 border contrast', () => {
    TestBed.configureTestingModule({
      imports: [AiStructuredJsonWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiStructuredJsonWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const stopBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-structured-stop-btn"]');
    expect(stopBtn).toBeTruthy();
    expect(stopBtn!.getAttribute('type')).toBe('button');
    expect(stopBtn!.disabled).toBe(false);
    expect(stopBtn!.getAttribute('aria-disabled')).toBe('true');
    expect(stopBtn!.classList.contains('btn')).toBe(true);
    expect(stopBtn!.classList.contains('btn-outline')).toBe(true);
    expect(stopBtn!.classList.contains('btn-sm')).toBe(true);
    expect(stopBtn!.classList.contains('btn-ghost')).toBe(false);
    expect(stopBtn!.classList.contains('border-base-content/20')).toBe(false);

    fixture.destroy();
  });

  it('uses aria-disabled with click guards on Extract JSON, Stop, and Clear buttons and retains focus', async () => {
    TestBed.configureTestingModule({
      imports: [AiStructuredJsonWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiStructuredJsonWidgetComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();

      const extractBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-structured-extract-btn"]',
      )!;
      const stopBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-structured-stop-btn"]',
      )!;
      const clearBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-structured-clear-btn"]',
      )!;

      // Clear becomes aria-disabled="true" (never native disabled) and keeps focus
      clearBtn.focus();
      clearBtn.click();
      fixture.detectChanges();
      expect(clearBtn.disabled).toBe(false);
      expect(clearBtn.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(clearBtn);

      // Guarded click on aria-disabled Stop is prevented
      const guardedStop = new MouseEvent('click', { bubbles: true, cancelable: true });
      stopBtn.dispatchEvent(guardedStop);
      expect(guardedStop.defaultPrevented).toBe(true);

      // Extract JSON becomes aria-disabled="true" while loading and retains focus
      extractBtn.focus();
      extractBtn.click();
      fixture.detectChanges();
      expect(extractBtn.disabled).toBe(false);
      expect(document.activeElement).toBe(extractBtn);
    } finally {
      fixture.destroy();
      host.remove();
    }
  });
});
