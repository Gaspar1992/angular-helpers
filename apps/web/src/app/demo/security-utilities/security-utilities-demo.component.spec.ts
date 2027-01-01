import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { Observable, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import {
  type CopyStatus,
  CsrfService,
  type HibpResult,
  HibpService,
  JwtService,
  RateLimiterService,
  SensitiveClipboardService,
} from '@angular-helpers/security';
import { HibpCardComponent } from './cards/hibp-card.component';
import { JwtCardComponent } from './cards/jwt-card.component';
import { SecurityValidatorsCardComponent } from './cards/security-validators-card.component';
import { SensitiveClipboardCardComponent } from './cards/sensitive-clipboard-card.component';
import { SecurityUtilitiesDemoComponent } from './security-utilities-demo.component';

describe('SecurityUtilitiesDemoComponent', () => {
  function setup(options?: {
    hibpResult?: ReturnType<typeof vi.fn>;
    copy$?: ReturnType<typeof vi.fn>;
    jwtDecode?: ReturnType<typeof vi.fn>;
    useRealJwt?: boolean;
  }) {
    const isPasswordLeaked =
      options?.hibpResult ??
      vi.fn().mockResolvedValue({ leaked: false, count: 0 } satisfies HibpResult);

    const copy$ =
      options?.copy$ ??
      vi.fn().mockReturnValue(
        new Observable<CopyStatus>((subscriber) => {
          subscriber.next('copied');
          subscriber.complete();
        }),
      );

    const jwtMock = {
      decode: options?.jwtDecode ?? vi.fn().mockReturnValue({ sub: 'user-1' }),
      isExpired: vi.fn().mockReturnValue(false),
      expiresIn: vi.fn().mockReturnValue(60_000),
    };

    const csrfMock = {
      getToken: vi.fn().mockReturnValue(null),
      generateToken: vi.fn().mockReturnValue('a'.repeat(64)),
      storeToken: vi.fn(),
      clearToken: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        RateLimiterService,
        options?.useRealJwt ? JwtService : { provide: JwtService, useValue: jwtMock },
        { provide: HibpService, useValue: { isPasswordLeaked, isSupported: () => true } },
        { provide: CsrfService, useValue: csrfMock },
        {
          provide: SensitiveClipboardService,
          useValue: { copy$, cancelPendingClear: vi.fn(), isSupported: () => true },
        },
      ],
    });

    const fixture = TestBed.createComponent(SecurityUtilitiesDemoComponent);
    fixture.detectChanges();

    const validatorsCard = fixture.debugElement.query(By.directive(SecurityValidatorsCardComponent))
      .componentInstance as SecurityValidatorsCardComponent;
    const jwtCard = fixture.debugElement.query(By.directive(JwtCardComponent))
      .componentInstance as JwtCardComponent;
    const hibpCard = fixture.debugElement.query(By.directive(HibpCardComponent))
      .componentInstance as HibpCardComponent;
    const clipboardCard = fixture.debugElement.query(By.directive(SensitiveClipboardCardComponent))
      .componentInstance as SensitiveClipboardCardComponent;

    return {
      fixture,
      el: fixture.nativeElement as HTMLElement,
      validatorsCard,
      jwtCard,
      hibpCard,
      clipboardCard,
      isPasswordLeaked,
      copy$,
      jwtMock,
    };
  }

  it('gates pristine errors on initial load, shows live password checklist, and reveals errors on blur and input', () => {
    const { fixture, el } = setup();

    const validatorsCardEl = el.querySelector('[data-testid="validators-card"]') as HTMLElement;
    const statusBadge = el.querySelector('[data-testid="validators-status"]') as HTMLElement;
    const passwordInput = el.querySelector(
      '[data-testid="validators-password"]',
    ) as HTMLInputElement;
    const bioInput = el.querySelector('[data-testid="validators-bio"]') as HTMLInputElement;
    const homepageInput = el.querySelector(
      '[data-testid="validators-homepage"]',
    ) as HTMLInputElement;
    const checklist = el.querySelector(
      '[data-testid="validators-password-checklist"]',
    ) as HTMLElement;
    const ruleRequired = el.querySelector(
      '[data-testid="validators-rule-required"]',
    ) as HTMLElement;
    const ruleScore = el.querySelector('[data-testid="validators-rule-score"]') as HTMLElement;

    // Initial pristine load: calm state with no alerts or aria-invalid
    expect(statusBadge.textContent).toContain('NOT CHECKED');
    expect(validatorsCardEl.querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(validatorsCardEl.querySelectorAll('[aria-invalid="true"]')).toHaveLength(0);
    expect(passwordInput.getAttribute('aria-invalid')).toBeNull();
    expect(passwordInput.getAttribute('aria-describedby')).toBe('validators-password-checklist');
    expect(checklist.tagName).toBe('UL');
    expect(checklist.id).toBe('validators-password-checklist');
    expect(checklist.getAttribute('aria-live')).toBeNull();
    expect(ruleRequired.tagName).toBe('LI');
    expect(ruleScore.tagName).toBe('LI');
    expect(ruleRequired.getAttribute('data-satisfied')).toBe('false');
    expect(ruleScore.getAttribute('data-satisfied')).toBe('false');
    expect(ruleRequired.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(ruleRequired.querySelector('svg path')).toBeNull();
    expect(ruleScore.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(ruleScore.querySelector('svg path')).toBeNull();
    expect(ruleRequired.querySelector('.sr-only')?.textContent).toBe('Not met: ');
    expect(ruleScore.querySelector('.sr-only')?.textContent).toBe('Not met: ');

    // Focus and blur empty password reveals required error immediately
    passwordInput.dispatchEvent(new FocusEvent('focus'));
    passwordInput.dispatchEvent(new FocusEvent('blur'));
    fixture.detectChanges();

    expect(statusBadge.textContent).toContain('INVALID');
    expect(passwordInput.getAttribute('aria-invalid')).toBe('true');
    expect(passwordInput.getAttribute('aria-describedby')).toBe(
      'validators-password-checklist validators-password-error',
    );
    const passwordError = el.querySelector(
      '[data-testid="validators-password-weak"]',
    ) as HTMLElement;
    expect(passwordError.textContent).toContain('Password is required');
    expect(passwordError.closest('[role="alert"]')).toBeTruthy();

    // Weak password updates checklist and shows score error
    passwordInput.value = '12345';
    passwordInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(ruleRequired.getAttribute('data-satisfied')).toBe('true');
    expect(ruleRequired.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(ruleRequired.querySelector('svg path')).toBeTruthy();
    expect(ruleRequired.querySelector('.sr-only')?.textContent).toBe('Met: ');
    expect(ruleScore.getAttribute('data-satisfied')).toBe('false');
    expect(ruleScore.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(ruleScore.querySelector('svg path')).toBeNull();
    expect(ruleScore.querySelector('.sr-only')?.textContent).toBe('Not met: ');
    expect(el.querySelector('[data-testid="validators-password-weak"]')?.textContent).toContain(
      'Score',
    );

    // Unsafe HTML & unsafe URL show errors once user edits them
    bioInput.value = '<p>Hello <script>alert(1)</script></p>';
    bioInput.dispatchEvent(new Event('input'));
    homepageInput.value = 'javascript:alert(1)';
    homepageInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="validators-bio-unsafe"]')?.textContent).toContain(
      'Unsafe HTML detected',
    );
    expect(el.querySelector('[data-testid="validators-homepage-unsafe"]')?.textContent).toContain(
      'Scheme not allowed',
    );

    // Valid values satisfy checklist, clear all errors, and flip badge to VALID
    passwordInput.value = 'Tr0ub4dor&3!Maple#92';
    passwordInput.dispatchEvent(new Event('input'));
    bioInput.value = 'Safe plain bio';
    bioInput.dispatchEvent(new Event('input'));
    homepageInput.value = 'https://angular-helpers.dev';
    homepageInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(ruleRequired.getAttribute('data-satisfied')).toBe('true');
    expect(ruleRequired.querySelector('svg path')).toBeTruthy();
    expect(ruleRequired.querySelector('.sr-only')?.textContent).toBe('Met: ');
    expect(ruleScore.getAttribute('data-satisfied')).toBe('true');
    expect(ruleScore.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(ruleScore.querySelector('svg path')).toBeTruthy();
    expect(ruleScore.querySelector('.sr-only')?.textContent).toBe('Met: ');
    expect(passwordInput.getAttribute('aria-describedby')).toBe('validators-password-checklist');
    expect(statusBadge.textContent).toContain('VALID');
    expect(validatorsCardEl.querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(validatorsCardEl.querySelectorAll('[aria-invalid="true"]')).toHaveLength(0);
    expect(el.querySelector('[data-testid="validators-password-weak"]')).toBeNull();
    expect(el.querySelector('[data-testid="validators-bio-unsafe"]')).toBeNull();
    expect(el.querySelector('[data-testid="validators-homepage-unsafe"]')).toBeNull();
  });

  it('reveals pristine validation errors when clicking Validate Form', () => {
    const { fixture, el } = setup();

    const validatorsCardEl = el.querySelector('[data-testid="validators-card"]') as HTMLElement;
    const statusBadge = el.querySelector('[data-testid="validators-status"]') as HTMLElement;
    const submitBtn = el.querySelector('[data-testid="validators-submit"]') as HTMLButtonElement;
    const passwordInput = el.querySelector(
      '[data-testid="validators-password"]',
    ) as HTMLInputElement;

    expect(statusBadge.textContent).toContain('NOT CHECKED');
    expect(validatorsCardEl.querySelectorAll('[role="alert"]')).toHaveLength(0);

    submitBtn.click();
    fixture.detectChanges();

    expect(statusBadge.textContent).toContain('INVALID');
    expect(passwordInput.getAttribute('aria-invalid')).toBe('true');
    const passwordError = el.querySelector(
      '[data-testid="validators-password-weak"]',
    ) as HTMLElement;
    expect(passwordError.textContent).toContain('Password is required');
    expect(passwordError.closest('[role="alert"]')).toBeTruthy();
  });

  it('populates and inspects Active, Expired, and Malformed JWT presets and logs to System Event Audit', () => {
    const { fixture, el, jwtCard } = setup({ useRealJwt: true });

    const jwtTextarea = el.querySelector('[data-testid="jwt-input"]') as HTMLTextAreaElement;
    const inspectBtn = el.querySelector('[data-testid="jwt-inspect"]') as HTMLButtonElement;
    const activeBtn = el.querySelector('[data-testid="jwt-preset-active"]') as HTMLButtonElement;
    const expiredBtn = el.querySelector('[data-testid="jwt-preset-expired"]') as HTMLButtonElement;
    const malformedBtn = el.querySelector(
      '[data-testid="jwt-preset-malformed"]',
    ) as HTMLButtonElement;

    expect(jwtTextarea.value).toBe('');
    expect(inspectBtn.disabled).toBe(true);

    // Active Token preset
    activeBtn.click();
    fixture.detectChanges();

    expect(jwtCard.jwtInput()).not.toBe('');
    expect(inspectBtn.disabled).toBe(false);
    expect(el.querySelector('[data-testid="jwt-error"]')).toBeNull();
    const activeResult = el.querySelector('[data-testid="jwt-result"]') as HTMLElement;
    expect(activeResult.textContent).toContain('false');
    expect(activeResult.textContent).toContain('demo-user-01');
    expect(jwtCard.jwtResult()?.expired).toBe(false);
    expect(jwtCard.jwtResult()?.expiresIn).toBeGreaterThan(0);
    expect(jwtCard.jwtResult()?.sub).toBe('demo-user-01');
    expect(el.querySelector('[data-testid="log-card"]')?.textContent).toContain('decoded token');

    // Expired Token preset
    expiredBtn.click();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="jwt-error"]')).toBeNull();
    const expiredResult = el.querySelector('[data-testid="jwt-result"]') as HTMLElement;
    expect(expiredResult.textContent).toContain('true');
    expect(expiredResult.textContent).toContain('demo-user-01');
    expect(jwtCard.jwtResult()?.expired).toBe(true);
    expect(jwtCard.jwtResult()?.expiresIn).toBeLessThan(0);

    // Malformed Token preset
    malformedBtn.click();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="jwt-result"]')).toBeNull();
    const errorBanner = el.querySelector('[data-testid="jwt-error"]') as HTMLElement;
    expect(errorBanner).toBeTruthy();
    expect(errorBanner.textContent).toContain('3 segments');
    expect(el.querySelector('[data-testid="log-card"]')?.textContent).toContain('decode error');

    // Clearing the textarea disables Inspect Token again and guards direct calls
    jwtCard.onJwtInputChange('   ');
    fixture.detectChanges();
    expect(inspectBtn.disabled).toBe(true);
    const prevError = jwtCard.jwtError();
    jwtCard.inspectJwt();
    expect(jwtCard.jwtError()).toBe(prevError);
  });

  it('disables JWT, HIBP, and Sensitive Clipboard submit buttons on empty input and guards handlers', async () => {
    const { fixture, el, jwtCard, hibpCard, clipboardCard, jwtMock, isPasswordLeaked, copy$ } =
      setup();

    const jwtBtn = el.querySelector('[data-testid="jwt-inspect"]') as HTMLButtonElement;
    const hibpBtn = el.querySelector('[data-testid="hibp-check"]') as HTMLButtonElement;
    const copyBtn = el.querySelector('[data-testid="clipboard-copy-3s"]') as HTMLButtonElement;

    expect(jwtBtn.disabled).toBe(true);
    expect(hibpBtn.disabled).toBe(true);
    expect(copyBtn.disabled).toBe(true);

    // Direct empty handler invocations do nothing
    jwtCard.inspectJwt();
    await hibpCard.checkHibp();
    clipboardCard.copySensitive(3000);
    expect(jwtMock.decode).not.toHaveBeenCalled();
    expect(isPasswordLeaked).not.toHaveBeenCalled();
    expect(copy$).not.toHaveBeenCalled();

    // Whitespace-only JWT stays disabled
    jwtCard.jwtInput.set('   ');
    fixture.detectChanges();
    expect(jwtBtn.disabled).toBe(true);

    // Non-empty inputs enable buttons
    jwtCard.jwtInput.set('eyJ.eyJ.sig');
    hibpCard.hibpInput.set('hunter2');
    clipboardCard.clipboardInput.set('top-secret');
    fixture.detectChanges();

    expect(jwtBtn.disabled).toBe(false);
    expect(hibpBtn.disabled).toBe(false);
    expect(copyBtn.disabled).toBe(false);
  });

  it('clears stale HIBP results and renders an error banner with working Retry on fail-open errors and thrown rejections', async () => {
    const isPasswordLeaked = vi
      .fn()
      .mockResolvedValueOnce({ leaked: true, count: 42 } satisfies HibpResult)
      .mockResolvedValueOnce({ leaked: false, count: 0, error: 'network' } satisfies HibpResult)
      .mockResolvedValueOnce({ leaked: false, count: 0, error: 'unsupported' } satisfies HibpResult)
      .mockRejectedValueOnce(new Error('TLS handshake failed'))
      .mockResolvedValueOnce({ leaked: false, count: 0 } satisfies HibpResult);

    const { fixture, el, hibpCard } = setup({ hibpResult: isPasswordLeaked });

    const secretPassword = 'CorrectHorseBatteryStaple#99';
    hibpCard.hibpInput.set(secretPassword);
    fixture.detectChanges();

    // 1. Initial breached result
    await hibpCard.checkHibp();
    fixture.detectChanges();
    const hibpResultEl = el.querySelector('[data-testid="hibp-result"]') as HTMLElement;
    expect(hibpResultEl.textContent).toContain('BREACHED');
    expect(hibpResultEl.textContent).toContain('42');
    const incidentLabel = Array.from(hibpResultEl.querySelectorAll('.kv-key')).find(
      (node) => node.textContent?.trim() === 'Incident Count',
    ) as HTMLElement | undefined;
    expect(incidentLabel?.classList.contains('text-error')).toBe(true);
    expect(incidentLabel?.classList.contains('text-error/60')).toBe(false);
    expect(el.querySelector('[data-testid="hibp-error-banner"]')).toBeNull();

    // 2. Fail-open 'network' error clears stale result and does NOT render SAFE
    await hibpCard.checkHibp();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="hibp-result"]')).toBeNull();
    let errorBanner = el.querySelector('[data-testid="hibp-error-banner"]') as HTMLElement;
    expect(errorBanner).toBeTruthy();
    expect(errorBanner.getAttribute('role')).toBe('alert');
    expect(errorBanner.textContent).toContain('Have I Been Pwned API');

    // 3. Fail-open 'unsupported' error via Retry button
    const retryBtn1 = Array.from(errorBanner.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Retry',
    ) as HTMLButtonElement;
    retryBtn1.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="hibp-result"]')).toBeNull();
    errorBanner = el.querySelector('[data-testid="hibp-error-banner"]') as HTMLElement;
    expect(errorBanner.textContent).toContain('unavailable in this browser context');

    // 4. Thrown exception renders error message and clears prior result
    await hibpCard.checkHibp();
    fixture.detectChanges();
    errorBanner = el.querySelector('[data-testid="hibp-error-banner"]') as HTMLElement;
    expect(errorBanner.textContent).toContain('TLS handshake failed');

    // 5. Retry succeeds and shows SAFE
    const retryBtn2 = Array.from(errorBanner.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Retry',
    ) as HTMLButtonElement;
    retryBtn2.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="hibp-error-banner"]')).toBeNull();
    expect(el.querySelector('[data-testid="hibp-result"]')?.textContent).toContain('SAFE');

    // Password is never leaked in audit log
    expect(el.querySelector('[data-testid="log-card"]')?.textContent).not.toContain(secretPassword);
  });

  it('tracks SensitiveClipboard copy$() lifecycle with semantic tone classes, Abort Clear state, and teardown unsubscribe', () => {
    const statusSubject = new Subject<CopyStatus>();
    let teardownCount = 0;
    const copy$ = vi.fn().mockImplementation(
      () =>
        new Observable<CopyStatus>((subscriber) => {
          const inner = statusSubject.subscribe(subscriber);
          return () => {
            teardownCount += 1;
            inner.unsubscribe();
          };
        }),
    );

    const { fixture, el, clipboardCard } = setup({ copy$ });

    const statusEl = el.querySelector('[data-testid="clipboard-status"]') as HTMLElement;
    const cancelBtn = el.querySelector('[data-testid="clipboard-cancel"]') as HTMLButtonElement;

    // Idle state: Abort Clear disabled, neutral class (not text-success)
    expect(statusEl.textContent?.trim()).toBe('idle');
    expect(statusEl.className).toContain('text-base-content');
    expect(statusEl.className).not.toContain('text-success');
    expect(statusEl.className).not.toContain('animate-pulse');
    expect(cancelBtn.disabled).toBe(true);

    // Start copy: copying state (text-info), Abort Clear still disabled until timer starts
    clipboardCard.clipboardInput.set('api_key_secret');
    fixture.detectChanges();
    clipboardCard.copySensitive(3000);
    fixture.detectChanges();

    expect(statusEl.textContent?.trim()).toBe('copying');
    expect(statusEl.className).toContain('text-info');
    expect(cancelBtn.disabled).toBe(true);

    // Emits 'copied': text-success, Abort Clear enabled
    statusSubject.next('copied');
    fixture.detectChanges();
    expect(statusEl.textContent?.trim()).toBe('copied — clearing in 3000ms');
    expect(statusEl.className).toContain('text-success');
    expect(cancelBtn.disabled).toBe(false);

    // Emits 'cleared': text-success, Abort Clear disabled
    statusSubject.next('cleared');
    statusSubject.complete();
    fixture.detectChanges();
    expect(statusEl.textContent?.trim()).toBe('cleared');
    expect(statusEl.className).toContain('text-success');
    expect(cancelBtn.disabled).toBe(true);

    // Test 'read-denied', 'changed', and 'error' tones
    for (const [status, expectedClass] of [
      ['read-denied', 'text-warning'],
      ['changed', 'text-warning'],
      ['error', 'text-error'],
    ] as const) {
      const s = new Subject<CopyStatus>();
      copy$.mockReturnValueOnce(s.asObservable());
      clipboardCard.copySensitive(3000);
      s.next('copied');
      s.next(status);
      s.complete();
      fixture.detectChanges();

      expect(statusEl.textContent?.trim()).toBe(status);
      expect(statusEl.className).toContain(expectedClass);
      expect(statusEl.className).not.toContain('text-success');
      expect(cancelBtn.disabled).toBe(true);
    }

    // Test Abort Clear cancellation unsubscribes and applies text-warning
    let cancelTeardown = 0;
    const cancelSubject = new Subject<CopyStatus>();
    copy$.mockReturnValueOnce(
      new Observable<CopyStatus>((subscriber) => {
        const inner = cancelSubject.subscribe(subscriber);
        return () => {
          cancelTeardown += 1;
          inner.unsubscribe();
        };
      }),
    );

    clipboardCard.copySensitive(3000);
    cancelSubject.next('copied');
    fixture.detectChanges();
    expect(cancelBtn.disabled).toBe(false);

    cancelBtn.click();
    fixture.detectChanges();
    expect(cancelTeardown).toBe(1);
    expect(statusEl.textContent?.trim()).toBe('cancelled');
    expect(statusEl.className).toContain('text-warning');
    expect(statusEl.className).not.toContain('text-success');
    expect(cancelBtn.disabled).toBe(true);

    // Test DestroyRef teardown unsubscribes active copy$() stream
    let destroyTeardown = 0;
    const destroySubject = new Subject<CopyStatus>();
    copy$.mockReturnValueOnce(
      new Observable<CopyStatus>((subscriber) => {
        const inner = destroySubject.subscribe(subscriber);
        return () => {
          destroyTeardown += 1;
          inner.unsubscribe();
        };
      }),
    );

    clipboardCard.copySensitive(3000);
    destroySubject.next('copied');
    fixture.detectChanges();

    fixture.destroy();
    expect(destroyTeardown).toBe(1);
    expect(teardownCount).toBe(1);
  });

  it('handles synchronous error from copy$() with text-error class', () => {
    const copy$ = vi.fn().mockReturnValue(
      new Observable<CopyStatus>((subscriber) => {
        subscriber.error(new Error('Clipboard API not available'));
      }),
    );

    const { fixture, el, clipboardCard } = setup({ copy$ });
    clipboardCard.clipboardInput.set('secret');
    fixture.detectChanges();

    clipboardCard.copySensitive(3000);
    fixture.detectChanges();

    const statusEl = el.querySelector('[data-testid="clipboard-status"]') as HTMLElement;
    const cancelBtn = el.querySelector('[data-testid="clipboard-cancel"]') as HTMLButtonElement;
    expect(statusEl.textContent?.trim()).toBe('error');
    expect(statusEl.className).toContain('text-error');
    expect(cancelBtn.disabled).toBe(true);
  });

  it('forwards AbortSignal from HibpCardComponent to HibpService.isPasswordLeaked and aborts on destroy', async () => {
    let observedSignal: AbortSignal | undefined;
    const isPasswordLeaked = vi
      .fn()
      .mockImplementation((_password: string, options?: { signal?: AbortSignal }) => {
        observedSignal = options?.signal;
        return new Promise<HibpResult>((resolve) => {
          options?.signal?.addEventListener(
            'abort',
            () => resolve({ leaked: false, count: 0, error: 'network' }),
            { once: true },
          );
        });
      });

    const { fixture, hibpCard } = setup({ hibpResult: isPasswordLeaked });
    hibpCard.hibpInput.set('CorrectHorseBatteryStaple#99');
    fixture.detectChanges();

    const pending = hibpCard.checkHibp();
    expect(isPasswordLeaked).toHaveBeenCalledWith('CorrectHorseBatteryStaple#99', {
      signal: expect.any(AbortSignal),
    });
    expect(observedSignal).toBeInstanceOf(AbortSignal);
    expect(observedSignal?.aborted).toBe(false);

    fixture.destroy();
    expect(observedSignal?.aborted).toBe(true);
    await pending;
  });

  it('exposes WCAG 2.2 SC 1.3.5 autocomplete tokens on personal-data inputs and omits them on freeform bio', () => {
    const { el } = setup();

    expect(el.querySelector('#validators-password')?.getAttribute('autocomplete')).toBe(
      'new-password',
    );
    expect(el.querySelector('#validators-homepage')?.getAttribute('autocomplete')).toBe('url');
    expect(el.querySelector('#hibp-password-input')?.getAttribute('autocomplete')).toBe(
      'current-password',
    );
    expect(el.querySelector('#validators-bio')?.getAttribute('autocomplete')).toBeNull();
  });
});
