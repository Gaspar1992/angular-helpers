import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { provideAiDemo } from '../ai-demo-fallback.provider';
import { AiStructuredJsonWidgetComponent } from './ai-structured-json-widget.component';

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
    expect(stopBtn!.disabled).toBe(true);
    expect(stopBtn!.classList.contains('btn')).toBe(true);
    expect(stopBtn!.classList.contains('btn-outline')).toBe(true);
    expect(stopBtn!.classList.contains('btn-sm')).toBe(true);
    expect(stopBtn!.classList.contains('btn-ghost')).toBe(false);
    expect(stopBtn!.classList.contains('border-base-content/20')).toBe(false);

    fixture.destroy();
  });
});
