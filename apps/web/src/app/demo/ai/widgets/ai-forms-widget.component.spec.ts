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

  it('uses aria-disabled on autofill/completion triggers and hands focus off when preview/completion buttons unmount', async () => {
    TestBed.configureTestingModule({
      imports: [AiFormsWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiFormsWidgetComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();

      const autofillBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-forms-autofill-btn"]',
      )!;
      autofillBtn.focus();
      autofillBtn.click();
      fixture.detectChanges();

      expect(autofillBtn.disabled).toBe(false);

      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(host.querySelector('[data-testid="ai-forms-apply-btn"]')).toBeTruthy();
      });

      // Applying preview mounts Revert Snapshot while keeping Apply mounted and focused
      const applyBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-forms-apply-btn"]')!;
      applyBtn.focus();
      applyBtn.click();
      fixture.detectChanges();

      const revertBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-forms-revert-btn"]',
      )!;
      expect(revertBtn).toBeTruthy();
      expect(document.activeElement).toBe(applyBtn);

      // Reverting unmounts Revert Snapshot and hands focus to Stream Autofill Preview
      revertBtn.focus();
      revertBtn.click();
      fixture.detectChanges();

      expect(host.querySelector('[data-testid="ai-forms-revert-btn"]')).toBeNull();
      expect(document.activeElement).toBe(autofillBtn);

      // Clicking Discard unmounts Discard and hands focus back to Stream Autofill Preview
      const discardBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-forms-discard-btn"]',
      )!;
      expect(discardBtn).toBeTruthy();
      discardBtn.focus();
      discardBtn.click();
      fixture.detectChanges();

      expect(host.querySelector('[data-testid="ai-forms-discard-btn"]')).toBeNull();
      expect(document.activeElement).toBe(autofillBtn);

      // Trigger inline bio completion and verify Dismiss hands focus to #ai-forms-bio-input
      const completeBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-forms-complete-btn"]',
      )!;
      const bioInput = host.querySelector<HTMLTextAreaElement>('#ai-forms-bio-input')!;
      completeBtn.focus();
      completeBtn.click();
      expect(completeBtn.disabled).toBe(false);

      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(host.querySelector('[data-testid="ai-forms-dismiss-completion-btn"]')).toBeTruthy();
      });

      const dismissCompletionBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-forms-dismiss-completion-btn"]',
      )!;
      dismissCompletionBtn.focus();
      dismissCompletionBtn.click();
      fixture.detectChanges();

      expect(host.querySelector('[data-testid="ai-forms-completion-banner"]')).toBeNull();
      expect(document.activeElement).toBe(bioInput);
    } finally {
      fixture.destroy();
      host.remove();
    }
  });

  it('auto-seeds staged autofill preview on mount while keeping form controls empty and pristine', async () => {
    TestBed.configureTestingModule({
      imports: [AiFormsWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiFormsWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const nameInput = host.querySelector<HTMLInputElement>('[data-testid="ai-forms-name-input"]')!;
    const bioInput = host.querySelector<HTMLTextAreaElement>('[data-testid="ai-forms-bio-input"]')!;

    await vi.waitFor(() => {
      fixture.detectChanges();
      const previewText =
        host.querySelector('[data-testid="ai-forms-staged-preview"]')?.textContent ?? '';
      expect(previewText).toContain('Elena Vance');
      expect(previewText).toContain('Angular');
    });

    expect(nameInput.value).toBe('');
    expect(bioInput.value).toBe('');
    expect(host.querySelector('[data-testid="ai-forms-name-dirty-badge"]')).toBeNull();

    fixture.destroy();
  });
});
