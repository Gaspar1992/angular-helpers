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

  it('sets autocomplete on name input and toggles aria-invalid with bio semantic validation', async () => {
    TestBed.configureTestingModule({
      imports: [AiFormsWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiFormsWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const nameInput = host.querySelector<HTMLInputElement>('[data-testid="ai-forms-name-input"]')!;
    const bioInput = host.querySelector<HTMLTextAreaElement>('[data-testid="ai-forms-bio-input"]')!;

    expect(nameInput.getAttribute('autocomplete')).toBe('name');
    expect(bioInput.getAttribute('autocomplete')).toBeNull();
    expect(bioInput.getAttribute('aria-invalid')).toBeNull();

    // Trigger invalid bio -> aria-invalid="true"
    host.querySelector<HTMLButtonElement>('[data-testid="ai-forms-invalid-bio-btn"]')!.click();
    fixture.detectChanges();
    await vi.waitFor(
      () => {
        fixture.detectChanges();
        expect(host.querySelector('[data-testid="ai-forms-semantic-error"]')).toBeTruthy();
        expect(bioInput.getAttribute('aria-invalid')).toBe('true');
      },
      { timeout: 2000 },
    );

    // Recover with valid bio -> aria-invalid removed
    host.querySelector<HTMLButtonElement>('[data-testid="ai-forms-valid-bio-btn"]')!.click();
    fixture.detectChanges();
    await vi.waitFor(
      () => {
        fixture.detectChanges();
        expect(host.querySelector('[data-testid="ai-forms-semantic-valid"]')).toBeTruthy();
        expect(bioInput.getAttribute('aria-invalid')).toBeNull();
      },
      { timeout: 2000 },
    );

    // Trigger invalid bio again and reset form -> aria-invalid removed
    host.querySelector<HTMLButtonElement>('[data-testid="ai-forms-invalid-bio-btn"]')!.click();
    fixture.detectChanges();
    await vi.waitFor(
      () => {
        fixture.detectChanges();
        expect(bioInput.getAttribute('aria-invalid')).toBe('true');
      },
      { timeout: 2000 },
    );

    host.querySelector<HTMLButtonElement>('[data-testid="ai-forms-reset-btn"]')!.click();
    fixture.detectChanges();
    expect(bioInput.getAttribute('aria-invalid')).toBeNull();

    fixture.destroy();
  });
});
