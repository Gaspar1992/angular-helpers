import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type HibpResult, HibpService } from '@angular-helpers/security';
import { SignalFormsValidatorsCardComponent } from './cards/signal-forms-validators-card.component';
import { SecuritySignalFormsDemoComponent } from './security-signal-forms-demo.component';

describe('SecuritySignalFormsDemoComponent', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function setup(hibpMock?: ReturnType<typeof vi.fn>) {
    const isPasswordLeaked =
      hibpMock ?? vi.fn().mockResolvedValue({ leaked: false, count: 0 } satisfies HibpResult);

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: HibpService, useValue: { isPasswordLeaked, isSupported: () => true } },
      ],
    });

    const fixture = TestBed.createComponent(SecuritySignalFormsDemoComponent);
    fixture.detectChanges();
    const card = fixture.debugElement.query(By.directive(SignalFormsValidatorsCardComponent))
      .componentInstance as SignalFormsValidatorsCardComponent;
    return {
      fixture,
      el: fixture.nativeElement as HTMLElement,
      card,
      isPasswordLeaked,
    };
  }

  async function flushHibpDebounce(fixture: ReturnType<typeof setup>['fixture']) {
    await vi.advanceTimersByTimeAsync(350);
    fixture.detectChanges();
  }

  it('masks non-empty passwords with bullets in sf-value and never renders plaintext password', () => {
    const { fixture, el, card } = setup();

    const valuePre = el.querySelector('[data-testid="sf-value"]') as HTMLElement;
    expect(JSON.parse(valuePre.textContent ?? '{}').password).toBe('');

    const secret = 'SuperSecret#2026!';
    card.model.update((m) => ({ ...m, password: secret }));
    fixture.detectChanges();

    const parsed = JSON.parse(valuePre.textContent ?? '{}');
    expect(parsed.password).toBe('•'.repeat(secret.length));
    expect(el.textContent).not.toContain(secret);
  });

  it('prevents native submit and renders a success DemoStatusBannerComponent on valid submission', async () => {
    vi.useFakeTimers();
    const { fixture, el } = setup();

    const validPresetBtn = el.querySelector('[data-testid="sf-preset-valid"]') as HTMLButtonElement;
    validPresetBtn.click();
    fixture.detectChanges();
    await flushHibpDebounce(fixture);

    const submitBtn = el.querySelector('[data-testid="sf-submit"]') as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(false);

    const formEl = el.querySelector('form') as HTMLFormElement;
    const submitEvent = new Event('submit', { bubbles: true, cancelable: true });
    formEl.dispatchEvent(submitEvent);
    fixture.detectChanges();

    expect(submitEvent.defaultPrevented).toBe(true);

    const banner = el.querySelector('[data-testid="sf-submit-banner"]') as HTMLElement;
    expect(banner).toBeTruthy();
    expect(banner.getAttribute('role')).toBe('status');
    expect(banner.textContent).toContain('Registration submitted');

    // Dismissing the banner removes it
    const dismissBtn = banner.querySelector(
      'button[aria-label="Dismiss message"]',
    ) as HTMLButtonElement;
    dismissBtn.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="sf-submit-banner"]')).toBeNull();
  });

  it('marks all fields touched and renders an error DemoStatusBannerComponent on invalid submission', () => {
    const { fixture, el } = setup();

    const formEl = el.querySelector('form') as HTMLFormElement;
    const submitEvent = new Event('submit', { bubbles: true, cancelable: true });
    formEl.dispatchEvent(submitEvent);
    fixture.detectChanges();

    expect(submitEvent.defaultPrevented).toBe(true);
    expect(el.querySelector('[data-testid="sf-email-error"]')?.textContent).toContain(
      'Email is required',
    );
    expect(el.querySelector('[data-testid="sf-password-error"]')?.textContent).toContain(
      'Password is required',
    );

    const banner = el.querySelector('[data-testid="sf-submit-banner"]') as HTMLElement;
    expect(banner).toBeTruthy();
    expect(banner.getAttribute('role')).toBe('alert');
    expect(banner.textContent).toContain('Fix validation errors');
  });

  it('renders an info banner if submitted while async breach validation is still pending', async () => {
    vi.useFakeTimers();
    let resolveHibp!: (value: HibpResult) => void;
    const pendingHibp = vi.fn().mockImplementation(
      () =>
        new Promise<HibpResult>((resolve) => {
          resolveHibp = resolve;
        }),
    );
    const { fixture, el } = setup(pendingHibp);

    const validPresetBtn = el.querySelector('[data-testid="sf-preset-valid"]') as HTMLButtonElement;
    validPresetBtn.click();
    fixture.detectChanges();

    // Advance past debounce so hibp.isPasswordLeaked is invoked and still pending
    await vi.advanceTimersByTimeAsync(350);
    fixture.detectChanges();

    const formEl = el.querySelector('form') as HTMLFormElement;
    formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();

    const banner = el.querySelector('[data-testid="sf-submit-banner"]') as HTMLElement;
    expect(banner.getAttribute('role')).toBe('status');
    expect(banner.textContent).toContain('Validation in progress');

    resolveHibp({ leaked: false, count: 0 });
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
  });

  it('populates validation errors immediately on invalid presets and restores empty state on Reset', async () => {
    vi.useFakeTimers();
    const { fixture, el } = setup();

    // Weak password preset
    (el.querySelector('[data-testid="sf-preset-weak-password"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    await flushHibpDebounce(fixture);
    expect(el.querySelector('[data-testid="sf-password-error"]')).toBeTruthy();

    // XSS bio preset
    (el.querySelector('[data-testid="sf-preset-xss-bio"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    await flushHibpDebounce(fixture);
    expect(el.querySelector('[data-testid="sf-bio-error"]')).toBeTruthy();

    // Unsafe URL preset
    (el.querySelector('[data-testid="sf-preset-unsafe-url"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    await flushHibpDebounce(fixture);
    expect(el.querySelector('[data-testid="sf-homepage-error"]')).toBeTruthy();

    // Reset restores empty model and clears visible errors
    const resetBtn = el.querySelector('[data-testid="sf-reset"]') as HTMLButtonElement;
    expect(resetBtn.type).toBe('button');
    resetBtn.click();
    fixture.detectChanges();

    const parsed = JSON.parse(
      (el.querySelector('[data-testid="sf-value"]') as HTMLElement).textContent ?? '{}',
    );
    expect(parsed).toEqual({ email: '', password: '', bio: '', homepage: '' });
    expect(el.querySelector('[data-testid="sf-email-error"]')).toBeNull();
    expect(el.querySelector('[data-testid="sf-password-error"]')).toBeNull();
    expect(el.querySelector('[data-testid="sf-bio-error"]')).toBeNull();
    expect(el.querySelector('[data-testid="sf-homepage-error"]')).toBeNull();
    expect(el.querySelector('[data-testid="sf-submit-banner"]')).toBeNull();
  });

  it('exposes WCAG 2.2 SC 1.3.5 autocomplete tokens on personal-data inputs and omits them on freeform bio', () => {
    const { el } = setup();

    expect(el.querySelector('#sf-email')?.getAttribute('autocomplete')).toBe('email');
    expect(el.querySelector('#sf-password')?.getAttribute('autocomplete')).toBe('new-password');
    expect(el.querySelector('#sf-homepage')?.getAttribute('autocomplete')).toBe('url');
    expect(el.querySelector('#sf-bio')?.getAttribute('autocomplete')).toBeNull();
  });
});
