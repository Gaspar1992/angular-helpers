import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import {
  provideSecurity,
  WebCryptoService,
  withInputSanitizer,
  withRateLimiter,
  withSecureStorage,
} from '@angular-helpers/security';
import { InputSanitizerCardComponent } from './input-sanitizer-card.component';
import { SecureStorageCardComponent } from './secure-storage-card.component';
import { WebCryptoCardComponent } from './web-crypto-card.component';
import { SecurityDemoLogService } from '../shared/security-demo-log.service';
import { RateLimiterUtilitiesCardComponent } from '../../security-utilities/cards/rate-limiter-utilities-card.component';
import { WorkerHttpDemoLogService } from '../../worker-http/shared/log.service';

describe('Extracted demo cards & shared log service', () => {
  it('sanitizes HTML, escapes HTML, and validates URLs in InputSanitizerCardComponent', () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideSecurity(withInputSanitizer()), SecurityDemoLogService],
    });
    const fixture = TestBed.createComponent(InputSanitizerCardComponent);
    const component = fixture.componentInstance;
    const logService = TestBed.inject(SecurityDemoLogService);
    fixture.detectChanges();

    component.sanitizeHtml();
    expect(component.sanitizedHtml()).not.toContain('<script>');

    component.escapeHtml();
    expect(component.sanitizedHtml()).toContain('&lt;b&gt;');

    component.urlInput.set('https://angular.dev');
    component.sanitizeUrl();
    expect(component.sanitizedUrl()).toBe('https://angular.dev/');

    component.urlInput.set('javascript:alert(1)');
    component.sanitizeUrl();
    expect(component.sanitizedUrl()).toBeFalsy();
    expect(logService.logs().length).toBeGreaterThanOrEqual(4);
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

  it('stores, retrieves, initializes with passphrase, and clears SecureStorageCardComponent', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideSecurity(withSecureStorage()), SecurityDemoLogService],
    });
    const fixture = TestBed.createComponent(SecureStorageCardComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    const promptSpy = vi.spyOn(globalThis, 'prompt').mockReturnValue('demo-passphrase');
    try {
      await component.initWithPassphrase();
      expect(component.storageResult()).toContain('PBKDF2');
    } finally {
      promptSpy.mockRestore();
    }

    await component.storeData();
    fixture.detectChanges();
    expect(component.storageResult()).toContain('Stored encrypted value');
    expect(component.storageResult()).not.toContain('✅');
    const el = fixture.nativeElement as HTMLElement;
    const statusBanner = el.querySelector(
      '[data-testid="secure-storage-status-banner"]',
    ) as HTMLElement;
    expect(statusBanner.getAttribute('role')).toBe('status');
    expect(statusBanner.getAttribute('aria-live')).toBe('polite');

    await component.retrieveData();
    fixture.detectChanges();
    expect(component.storageResult()).toContain('Retrieved:');

    component.storageValue.set('{invalid json');
    await component.storeData();
    fixture.detectChanges();
    expect(component.storageResult()).toContain('Invalid JSON');
    expect(component.storageResult()).not.toContain('❌');
    expect(statusBanner.getAttribute('role')).toBe('alert');
    expect(statusBanner.getAttribute('aria-live')).toBe('assertive');

    component.clearStorage();
    fixture.detectChanges();
    expect(component.storageResult()).toContain('Storage cleared');
    expect(statusBanner.getAttribute('role')).toBe('status');
    expect(statusBanner.getAttribute('aria-live')).toBe('polite');

    await component.retrieveData();
    fixture.detectChanges();
    expect(component.storageResult()).toContain('Key not found');
    expect(statusBanner.getAttribute('role')).toBe('alert');
    expect(statusBanner.getAttribute('aria-live')).toBe('assertive');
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
