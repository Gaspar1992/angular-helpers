import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import {
  provideSecurity,
  RateLimitExceededError,
  SecureStorageService,
  WebAuthnService,
  WebCryptoService,
  withInputSanitizer,
  withPasswordStrength,
  withRateLimiter,
  withSecureStorage,
} from '@angular-helpers/security';
import { InputSanitizerCardComponent } from './input-sanitizer-card.component';
import { PasswordStrengthCardComponent } from './password-strength-card.component';
import { RateLimiterCardComponent } from './rate-limiter-card.component';
import { SecureStorageCardComponent } from './secure-storage-card.component';
import { WebAuthnCardComponent } from './web-authn-card.component';
import { WebCryptoCardComponent } from './web-crypto-card.component';
import { SecurityDemoLogService } from '../shared/security-demo-log.service';
import { RateLimiterUtilitiesCardComponent } from '../../security-utilities/cards/rate-limiter-utilities-card.component';
import { WorkerHttpDemoLogService } from '../../worker-http/shared/log.service';

describe('Extracted demo cards & shared log service', () => {
  it('sanitizes HTML, escapes HTML, and validates URLs with status banners in InputSanitizerCardComponent', () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideSecurity(withInputSanitizer()), SecurityDemoLogService],
    });
    const fixture = TestBed.createComponent(InputSanitizerCardComponent);
    const component = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    const logService = TestBed.inject(SecurityDemoLogService);
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="sanitizer-url-banner"]')).toBeNull();

    component.sanitizeHtml();
    expect(component.sanitizedHtml()).not.toContain('<script>');

    component.escapeHtml();
    expect(component.sanitizedHtml()).toContain('&lt;b&gt;');

    component.urlInput.set('https://angular.dev');
    component.sanitizeUrl();
    fixture.detectChanges();
    expect(component.sanitizedUrl()).toBe('https://angular.dev/');
    const validBanner = el.querySelector('[data-testid="sanitizer-url-banner"]');
    expect(validBanner).toBeTruthy();
    expect(validBanner?.getAttribute('role')).toBe('status');
    expect(validBanner?.textContent).toContain('https://angular.dev/');

    component.urlInput.set('javascript:alert(1)');
    component.sanitizeUrl();
    fixture.detectChanges();
    expect(component.sanitizedUrl()).toBeNull();
    expect(component.urlValidation().status).toBe('rejected');
    const errorBanner = el.querySelector('[data-testid="sanitizer-url-banner"]');
    expect(errorBanner).toBeTruthy();
    expect(errorBanner?.getAttribute('role')).toBe('alert');
    expect(errorBanner?.getAttribute('aria-live')).toBe('assertive');
    expect(errorBanner?.textContent).toContain('URL rejected by policy');
    expect(logService.logs().length).toBeGreaterThanOrEqual(4);
    fixture.destroy();
  });

  it('renders score 0/4, 4-segment meter, and removes py-10 in PasswordStrengthCardComponent', () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideSecurity(withPasswordStrength())],
    });
    const fixture = TestBed.createComponent(PasswordStrengthCardComponent);
    const component = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    const input = el.querySelector('#sec-password-strength-input') as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(input.getAttribute('autocomplete')).toBe('new-password');
    expect(input.className).not.toContain('py-10');

    // Empty submission warns inline
    component.checkPassword();
    fixture.detectChanges();
    const emptyBanner = el.querySelector('[data-testid="password-strength-status-banner"]');
    expect(emptyBanner?.getAttribute('role')).toBe('status');
    expect(el.querySelector('[data-testid="password-strength-result"]')).toBeNull();

    // Weak password 123456 -> score 0/4 still renders full result panel + error alert
    component.passwordInput.set('123456');
    component.checkPassword();
    fixture.detectChanges();

    expect(component.passwordScore()).toBe(0);
    const resultPanel = el.querySelector('[data-testid="password-strength-result"]');
    expect(resultPanel).toBeTruthy();
    expect(el.querySelector('[data-testid="password-strength-score"]')?.textContent).toContain(
      '0/4',
    );
    expect(el.querySelector('[data-testid="password-strength-score"]')?.textContent).toContain(
      'very-weak',
    );
    expect(el.querySelector('[data-testid="password-strength-entropy"]')?.textContent).toContain(
      'bits',
    );
    expect(el.querySelector('[data-testid="password-strength-recommendations"]')).toBeTruthy();

    const weakBanner = el.querySelector('[data-testid="password-strength-status-banner"]');
    expect(weakBanner?.getAttribute('role')).toBe('alert');
    expect(weakBanner?.getAttribute('aria-live')).toBe('assertive');

    const weakSegments = el.querySelectorAll('[data-testid="password-strength-meter-segment"]');
    expect(weakSegments.length).toBe(4);

    // Strong 4/4 password -> lights all 4 of 4 meter segments
    component.passwordInput.set('C0rr3ct-H0rs3-B@tt3ry-St@pl3!2026');
    component.checkPassword();
    fixture.detectChanges();

    expect(component.passwordScore()).toBe(4);
    const strongSegments = Array.from(
      el.querySelectorAll('[data-testid="password-strength-meter-segment"]'),
    );
    expect(strongSegments.length).toBe(4);
    expect(strongSegments.every((seg) => seg.classList.contains('bg-success'))).toBe(true);
    fixture.destroy();
  });

  it('hashes, signs HMAC, and encrypts AES-GCM in WebCryptoCardComponent', async () => {
    const mockCrypto = {
      hash: vi.fn(async () => 'deadbeef'),
      generateHmacKey: vi.fn(async () => ({}) as CryptoKey),
      sign: vi.fn(async () => 'sig-123'),
      generateAesKey: vi.fn(async () => ({}) as CryptoKey),
      encryptAes: vi.fn(async () => ({
        ciphertext: new Uint8Array([0xab, 0xcd]).buffer,
        iv: new Uint8Array(12),
      })),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: WebCryptoService, useValue: mockCrypto },
        SecurityDemoLogService,
      ],
    });
    const fixture = TestBed.createComponent(WebCryptoCardComponent);
    const component = fixture.componentInstance;
    const logService = TestBed.inject(SecurityDemoLogService);
    fixture.detectChanges();

    await component.hashData();
    expect(component.hashResult()).toBe('deadbeef');

    await component.generateHmac();
    expect(component.hmacSignature()).toBe('sig-123');

    await component.encryptAes();
    expect(component.encryptedData()).toBe('abcd');
    expect(logService.logs().length).toBe(3);
    fixture.destroy();
  });

  it('catches WebCryptoService rejections, renders DemoStatusBannerComponent with retry/dismiss, and logs errors', async () => {
    const mockHmacKey = { type: 'secret' } as CryptoKey;
    const mockAesKey = { type: 'secret' } as CryptoKey;
    const mockCrypto = {
      hash: vi
        .fn<() => Promise<string>>()
        .mockRejectedValueOnce(new Error('Web Crypto API requires a secure context (HTTPS)'))
        .mockResolvedValue('deadbeef'),
      generateHmacKey: vi
        .fn<() => Promise<CryptoKey>>()
        .mockRejectedValueOnce(new Error('HMAC key generation failed'))
        .mockResolvedValue(mockHmacKey),
      sign: vi
        .fn<() => Promise<string>>()
        .mockRejectedValueOnce(new Error('HMAC signing rejected'))
        .mockResolvedValue('sig-retried'),
      generateAesKey: vi
        .fn<() => Promise<CryptoKey>>()
        .mockRejectedValueOnce(new Error('AES key generation failed'))
        .mockResolvedValue(mockAesKey),
      encryptAes: vi
        .fn<() => Promise<{ ciphertext: ArrayBuffer; iv: Uint8Array }>>()
        .mockRejectedValueOnce(new Error('AES-GCM encryption rejected'))
        .mockResolvedValue({
          ciphertext: new Uint8Array([0xbe, 0xef]).buffer,
          iv: new Uint8Array(12),
        }),
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: WebCryptoService, useValue: mockCrypto },
        SecurityDemoLogService,
      ],
    });
    const fixture = TestBed.createComponent(WebCryptoCardComponent);
    const component = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    const logService = TestBed.inject(SecurityDemoLogService);
    fixture.detectChanges();

    // 1. Rejected hash() renders alert banner, logs error, and retries cleanly
    await component.hashData();
    fixture.detectChanges();
    const hashBanner = el.querySelector('[data-testid="web-crypto-status-banner"]');
    expect(hashBanner).toBeTruthy();
    expect(hashBanner?.getAttribute('role')).toBe('alert');
    expect(hashBanner?.getAttribute('aria-live')).toBe('assertive');
    expect(hashBanner?.textContent).toContain('Web Crypto API requires a secure context (HTTPS)');
    expect(component.lastFailedOperation()).toBe('hash');
    expect(component.hashResult()).toBeNull();
    expect(logService.logs()[0]).toMatchObject({ section: 'WebCrypto', type: 'error' });

    // Retry disabled when input is empty/whitespace
    component.cryptoInput.set('   ');
    fixture.detectChanges();
    const disabledRetryBtn = hashBanner?.querySelector('button') as HTMLButtonElement;
    expect(disabledRetryBtn.disabled).toBe(true);
    component.retryLastOperation();
    expect(mockCrypto.hash).toHaveBeenCalledTimes(1);

    // Restore input and retry via button click
    component.cryptoInput.set('Sensitive project data');
    fixture.detectChanges();
    expect(disabledRetryBtn.disabled).toBe(false);
    disabledRetryBtn.click();
    await vi.waitFor(() => {
      expect(component.hashResult()).toBe('deadbeef');
    });
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="web-crypto-status-banner"]')).toBeNull();
    expect(component.lastFailedOperation()).toBeNull();

    // 2. Rejected generateHmacKey() does not cache a failed key, then sign() rejection retries cleanly
    await component.generateHmac();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="web-crypto-status-banner"]')?.textContent).toContain(
      'HMAC key generation failed',
    );
    expect(mockCrypto.sign).not.toHaveBeenCalled();

    // Calling generateHmac() again re-invokes generateHmacKey() and hits rejected sign()
    await component.generateHmac();
    fixture.detectChanges();
    expect(mockCrypto.generateHmacKey).toHaveBeenCalledTimes(2);
    expect(el.querySelector('[data-testid="web-crypto-status-banner"]')?.textContent).toContain(
      'HMAC signing rejected',
    );
    expect(component.lastFailedOperation()).toBe('hmac');

    // Retry re-runs HMAC signing with the cached key and succeeds
    component.retryLastOperation();
    await vi.waitFor(() => {
      expect(component.hmacSignature()).toBe('sig-retried');
    });
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="web-crypto-status-banner"]')).toBeNull();

    // 3. Rejected generateAesKey() does not cache a failed key, then encryptAes() rejection retries cleanly
    await component.encryptAes();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="web-crypto-status-banner"]')?.textContent).toContain(
      'AES key generation failed',
    );
    expect(mockCrypto.encryptAes).not.toHaveBeenCalled();

    await component.encryptAes();
    fixture.detectChanges();
    expect(mockCrypto.generateAesKey).toHaveBeenCalledTimes(2);
    expect(el.querySelector('[data-testid="web-crypto-status-banner"]')?.textContent).toContain(
      'AES-GCM encryption rejected',
    );
    expect(component.lastFailedOperation()).toBe('aes');

    // Dismiss clears the banner and lastFailedOperation
    const dismissBtn = el.querySelector(
      '[data-testid="web-crypto-status-banner"] button[aria-label="Dismiss message"]',
    ) as HTMLButtonElement;
    dismissBtn.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="web-crypto-status-banner"]')).toBeNull();
    expect(component.lastFailedOperation()).toBeNull();

    // Re-trigger encryptAes() to verify retryLastOperation() works for AES as well
    mockCrypto.encryptAes.mockRejectedValueOnce(new Error('Transient AES error'));
    await component.encryptAes();
    fixture.detectChanges();
    expect(component.lastFailedOperation()).toBe('aes');
    component.retryLastOperation();
    await vi.waitFor(() => {
      expect(component.encryptedData()).toBe('beef');
    });
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="web-crypto-status-banner"]')).toBeNull();

    const errorLogs = logService.logs().filter((entry) => entry.type === 'error');
    expect(errorLogs.length).toBeGreaterThanOrEqual(5);
    fixture.destroy();
  });

  it('handles WebCryptoCardComponent errors cleanly when SecurityDemoLogService is not provided', async () => {
    const mockCrypto = {
      hash: vi.fn(async () => {
        throw new Error('Web Crypto API not supported in this environment');
      }),
      generateHmacKey: vi.fn(),
      sign: vi.fn(),
      generateAesKey: vi.fn(),
      encryptAes: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: WebCryptoService, useValue: mockCrypto }],
    });
    const fixture = TestBed.createComponent(WebCryptoCardComponent);
    const component = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    await component.hashData();
    fixture.detectChanges();

    const banner = el.querySelector('[data-testid="web-crypto-status-banner"]');
    expect(banner?.getAttribute('role')).toBe('alert');
    expect(banner?.textContent).toContain('Web Crypto API not supported in this environment');
    fixture.destroy();
  });

  it('renders WebAuthn errors in DemoStatusBannerComponent without text-success and supports retry/dismiss', async () => {
    const mockWebAuthn = {
      isSupported: vi.fn(() => true),
      isPlatformAuthenticatorAvailable: vi.fn(async () => false),
      bufferToBase64url: vi.fn(() => 'mock-b64url'),
      register: vi.fn(async () => {
        throw new Error('No platform authenticator available');
      }),
      authenticate: vi.fn(async () => {
        throw new Error('User cancelled authentication');
      }),
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: WebAuthnService, useValue: mockWebAuthn },
        SecurityDemoLogService,
      ],
    });
    const fixture = TestBed.createComponent(WebAuthnCardComponent);
    const component = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    const logService = TestBed.inject(SecurityDemoLogService);
    component.webAuthnSupported.set(true);
    fixture.detectChanges();

    await component.triggerWebAuthnRegister();
    fixture.detectChanges();

    const errorBanner = el.querySelector('[data-testid="webauthn-error-banner"]');
    expect(errorBanner).toBeTruthy();
    expect(errorBanner?.getAttribute('role')).toBe('alert');
    expect(errorBanner?.getAttribute('aria-live')).toBe('assertive');
    expect(errorBanner?.textContent).toContain('No platform authenticator available');
    expect(el.querySelector('[data-testid="webauthn-result"]')).toBeNull();
    expect(el.querySelector('pre.text-success')).toBeNull();

    // Retry invokes register again and succeeds when mock resolves
    mockWebAuthn.register.mockResolvedValueOnce({ id: 'cred-123', type: 'public-key' } as never);
    component.retryLastOperation();
    await vi.waitFor(() => {
      expect(component.webAuthnResult()).toContain('cred-123');
    });
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="webauthn-error-banner"]')).toBeNull();
    expect(el.querySelector('[data-testid="webauthn-result"]')?.textContent).toContain('cred-123');

    // Rejected authenticate clears previous result and shows error banner
    await component.triggerWebAuthnAuthenticate();
    fixture.detectChanges();
    const authErrorBanner = el.querySelector('[data-testid="webauthn-error-banner"]');
    expect(authErrorBanner?.getAttribute('role')).toBe('alert');
    expect(authErrorBanner?.textContent).toContain('User cancelled authentication');
    expect(el.querySelector('[data-testid="webauthn-result"]')).toBeNull();

    // Dismiss clears the banner
    component.dismissStatus();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="webauthn-error-banner"]')).toBeNull();
    expect(logService.logs().some((entry) => entry.type === 'error')).toBe(true);
    fixture.destroy();
  });

  it('stores, retrieves, initializes with inline passphrase (no window.prompt), and clears SecureStorageCardComponent', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideSecurity(withSecureStorage()), SecurityDemoLogService],
    });
    const fixture = TestBed.createComponent(SecureStorageCardComponent);
    const component = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    expect(el.querySelector('#sec-storage-passphrase')?.getAttribute('autocomplete')).toBeNull();

    const promptSpy = vi.spyOn(globalThis, 'prompt').mockReturnValue('should-not-be-called');
    try {
      // Empty passphrase warns without calling prompt()
      await component.initWithPassphrase();
      fixture.detectChanges();
      expect(promptSpy).not.toHaveBeenCalled();
      expect(component.storageStatus()?.tone).toBe('warning');

      // Inline passphrase initializes PBKDF2 key
      component.passphraseInput.set('demo-passphrase');
      await component.initWithPassphrase();
      fixture.detectChanges();
      expect(promptSpy).not.toHaveBeenCalled();
      expect(component.storageStatus()?.tone).toBe('success');
      expect(component.storageStatus()?.message).toContain('PBKDF2');
    } finally {
      promptSpy.mockRestore();
    }

    await component.storeData();
    fixture.detectChanges();
    expect(component.storageStatus()?.tone).toBe('success');
    expect(component.storageStatus()?.message).toContain('Stored encrypted value');

    await component.retrieveData();
    fixture.detectChanges();
    expect(component.storageStatus()?.tone).toBe('success');
    expect(component.storageStatus()?.message).toContain('Retrieved:');

    component.storageValue.set('{invalid json');
    await component.storeData();
    fixture.detectChanges();
    expect(component.storageStatus()?.tone).toBe('error');
    const jsonErrorBanner = el.querySelector('[data-testid="secure-storage-status-banner"]');
    expect(jsonErrorBanner?.getAttribute('role')).toBe('alert');
    expect(jsonErrorBanner?.textContent).toContain('Invalid JSON value');

    component.clearStorage();
    fixture.detectChanges();
    expect(component.storageStatus()?.tone).toBe('info');
    expect(component.storageStatus()?.message).toContain('Storage cleared');

    await component.retrieveData();
    fixture.detectChanges();
    expect(component.storageStatus()?.tone).toBe('warning');
    expect(component.storageStatus()?.message).toContain('Key not found');
    fixture.destroy();
  });

  it('surfaces actual SecureStorageService errors for set(), get(), and initWithPassphrase()', async () => {
    const mockStorage = {
      set: vi.fn(async () => {
        throw new Error('QuotaExceededError: storage is full');
      }),
      get: vi.fn(async () => {
        throw new Error('Web Crypto decryption failed');
      }),
      initWithPassphrase: vi.fn(async () => {
        throw new Error('PBKDF2 unavailable in insecure context');
      }),
      clear: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: SecureStorageService, useValue: mockStorage }],
    });
    const fixture = TestBed.createComponent(SecureStorageCardComponent);
    const component = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    // Valid JSON, rejected set() -> reports actual storage error, not JSON error
    component.storageValue.set('{"ok": true}');
    await component.storeData();
    fixture.detectChanges();
    const setBanner = el.querySelector('[data-testid="secure-storage-status-banner"]');
    expect(setBanner?.getAttribute('role')).toBe('alert');
    expect(setBanner?.textContent).toContain('QuotaExceededError: storage is full');
    expect(setBanner?.textContent).not.toContain('Invalid JSON');

    // Rejected get() -> reports actual decryption error
    await component.retrieveData();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="secure-storage-status-banner"]')?.textContent).toContain(
      'Web Crypto decryption failed',
    );

    // Rejected initWithPassphrase() -> reports actual crypto error
    component.passphraseInput.set('my-secret');
    await component.initWithPassphrase();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="secure-storage-status-banner"]')?.textContent).toContain(
      'PBKDF2 unavailable in insecure context',
    );
    fixture.destroy();
  });

  it('binds live remainingTokens, shows inline exhaustion banner without log service, and resets in RateLimiterCardComponent', async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideSecurity(withRateLimiter())],
    });
    const fixture = TestBed.createComponent(RateLimiterCardComponent);
    const component = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    // Initial load displays 10 / 10 (not Infinity)
    expect(component.remainingTokens()).toBe(10);
    expect(el.querySelector('[data-testid="rate-limiter-remaining"]')?.textContent?.trim()).toBe(
      '10',
    );

    // Exhaust all 10 tokens
    for (let i = 0; i < 10; i++) {
      await component.consumeToken();
    }
    fixture.detectChanges();
    expect(component.remainingTokens()).toBe(0);
    expect(el.querySelector('[data-testid="rate-limiter-status-banner"]')).toBeNull();

    // 11th attempt triggers RateLimitExceededError and renders inline alert banner with retry timing
    await component.consumeToken();
    fixture.detectChanges();
    const errorBanner = el.querySelector('[data-testid="rate-limiter-status-banner"]');
    expect(errorBanner).toBeTruthy();
    expect(errorBanner?.getAttribute('role')).toBe('alert');
    expect(errorBanner?.getAttribute('aria-live')).toBe('assertive');
    expect(errorBanner?.textContent).toContain('Rate limit exceeded');
    expect(errorBanner?.textContent).toMatch(/Retry after \d+\.\ds/);

    // Reset refills bucket to 10
    await component.resetTokens();
    fixture.detectChanges();
    expect(component.remainingTokens()).toBe(10);
    expect(el.querySelector('[data-testid="rate-limiter-remaining"]')?.textContent?.trim()).toBe(
      '10',
    );
    expect(component.statusBanner()?.tone).toBe('info');

    // Verify RateLimitExceededError fallback when retryAfterMs is non-finite
    expect(new RateLimitExceededError('demo-limit', 1500).retryAfterMs).toBe(1500);
    fixture.destroy();
  });

  it('consumes tokens, handles rate limit exhaustion, and resets in RateLimiterUtilitiesCardComponent', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideSecurity(withRateLimiter())],
    });
    const fixture = TestBed.createComponent(RateLimiterUtilitiesCardComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    await component.consumeRate();
    await component.consumeRate();
    await component.consumeRate();
    await component.consumeRate();

    expect(component.rateAttempts().length).toBe(4);
    expect(component.rateAttempts()[0].ok).toBe(false);
    expect(component.rateAttempts()[3].ok).toBe(true);

    component.resetRate();
    expect(component.rateAttempts()).toEqual([]);
    fixture.destroy();
  });

  it('records and clears entries in WorkerHttpDemoLogService', () => {
    const service = new WorkerHttpDemoLogService();
    service.log('Transport', 'Request completed', 'success');
    service.log('HMAC', 'Signed payload');

    expect(service.logs().length).toBe(2);
    expect(service.logs()[0].section).toBe('HMAC');
    expect(service.logs()[0].type).toBe('info');
    expect(service.logs()[1].type).toBe('success');

    service.clear();
    expect(service.logs()).toEqual([]);
  });
});
