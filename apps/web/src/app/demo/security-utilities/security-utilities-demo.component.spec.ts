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
        { provide: JwtService, useValue: jwtMock },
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

  it('explains the required password rule on initial load and updates Reactive Forms errors via DemoFieldComponent', () => {
    const { fixture, el, validatorsCard } = setup();

    const statusBadge = el.querySelector('[data-testid="validators-status"]') as HTMLElement;
    expect(statusBadge.textContent).toContain('INVALID');

    const passwordInput = el.querySelector(
      '[data-testid="validators-password"]',
    ) as HTMLInputElement;
    expect(passwordInput.getAttribute('aria-invalid')).toBe('true');
    expect(passwordInput.getAttribute('aria-describedby')).toBe('validators-password-error');

    const passwordError = el.querySelector(
      '[data-testid="validators-password-weak"]',
    ) as HTMLElement;
    expect(passwordError.textContent).toContain('Password is required');
    expect(passwordError.closest('[role="alert"]')).toBeTruthy();

    // Weak password
    validatorsCard.form.controls.password.setValue('12345');
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="validators-password-weak"]')?.textContent).toContain(
      'Score',
    );

    // Unsafe HTML & unsafe URL
    validatorsCard.form.controls.bio.setValue('<p>Hello <script>alert(1)</script></p>');
    validatorsCard.form.controls.homepage.setValue('javascript:alert(1)');
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="validators-bio-unsafe"]')?.textContent).toContain(
      'Unsafe HTML detected',
    );
    expect(el.querySelector('[data-testid="validators-homepage-unsafe"]')?.textContent).toContain(
      'Scheme not allowed',
    );

    // Valid values clear all errors and flip badge to VALID
    validatorsCard.form.controls.password.setValue('Tr0ub4dor&3!Maple#92');
    validatorsCard.form.controls.bio.setValue('Safe plain bio');
    validatorsCard.form.controls.homepage.setValue('https://angular-helpers.dev');
    fixture.detectChanges();

    expect(statusBadge.textContent).toContain('VALID');
    expect(el.querySelector('[data-testid="validators-password-weak"]')).toBeNull();
    expect(el.querySelector('[data-testid="validators-bio-unsafe"]')).toBeNull();
    expect(el.querySelector('[data-testid="validators-homepage-unsafe"]')).toBeNull();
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
    expect(el.querySelector('[data-testid="hibp-result"]')?.textContent).toContain('BREACHED');
    expect(el.querySelector('[data-testid="hibp-result"]')?.textContent).toContain('42');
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
});
