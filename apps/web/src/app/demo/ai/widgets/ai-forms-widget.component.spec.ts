import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { provideAiDemo } from '../ai-demo-fallback.provider';
import { AiFormsWidgetComponent } from './ai-forms-widget.component';

describe('AiFormsWidgetComponent', () => {
  it('streams autofill preview, preserves dirty fields on apply, and validates bio semantics', async () => {
    TestBed.configureTestingModule({
      imports: [AiFormsWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiFormsWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const nameInput = host.querySelector<HTMLInputElement>('[data-testid="ai-forms-name-input"]')!;
    const autofillBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-forms-autofill-btn"]',
    )!;

    // Mark name dirty to verify preserveDirty protection
    nameInput.value = 'Custom User';
    nameInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="ai-forms-name-dirty-badge"]')).toBeTruthy();

    autofillBtn.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelector('[data-testid="ai-forms-apply-btn"]')).toBeTruthy();
    });

    host.querySelector<HTMLButtonElement>('[data-testid="ai-forms-apply-btn"]')!.click();
    fixture.detectChanges();

    expect(nameInput.value).toBe('Custom User');
    const summaryText =
      host.querySelector('[data-testid="ai-forms-apply-summary"]')?.textContent ?? '';
    expect(summaryText).toContain('bio');
    expect(summaryText).toContain('name');

    // Trigger invalid bio with phone number
    host.querySelector<HTMLButtonElement>('[data-testid="ai-forms-invalid-bio-btn"]')!.click();
    fixture.detectChanges();
    await vi.waitFor(
      () => {
        fixture.detectChanges();
        expect(
          host.querySelector('[data-testid="ai-forms-semantic-error"]')?.textContent,
        ).toContain('phone');
      },
      { timeout: 2000 },
    );

    fixture.destroy();
  });
});
