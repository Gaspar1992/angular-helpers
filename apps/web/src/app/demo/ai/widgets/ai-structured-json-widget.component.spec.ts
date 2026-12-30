import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { AiTestingController, provideAiTesting } from '@angular-helpers/ai/testing';
import { provideAiDemo } from '../ai-demo-fallback.provider';
import { AiStructuredJsonWidgetComponent } from './ai-structured-json-widget.component';

async function flushMicrotasks(count = 4): Promise<void> {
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
});
