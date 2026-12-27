import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import {
  provideSecurity,
  RegexAnalyzerService,
  WebCryptoService,
  withInputSanitizer,
  withPasswordStrength,
  withRateLimiter,
  withRegexSecurity,
  withSecureStorage,
  withWebCrypto,
} from '@angular-helpers/security';
import { RegexSecurityCardComponent } from './cards/regex-security-card.component';
import { WebCryptoCardComponent } from './cards/web-crypto-card.component';
import { SecurityDemoComponent } from './security-demo.component';

describe('SecurityDemoComponent', () => {
  function setup(options?: { mockCrypto?: boolean }) {
    const mockHmacKey = { type: 'secret' } as CryptoKey;
    const mockAesKey = { type: 'secret' } as CryptoKey;
    const cryptoMock = {
      hash: vi.fn().mockResolvedValue('deadbeef0123456789'),
      generateHmacKey: vi.fn().mockResolvedValue(mockHmacKey),
      sign: vi.fn().mockResolvedValue('hmac-signature-hex'),
      generateAesKey: vi.fn().mockResolvedValue(mockAesKey),
      encryptAes: vi.fn().mockResolvedValue({
        ciphertext: new Uint8Array([0xca, 0xfe, 0xba, 0xbe]).buffer,
        iv: new Uint8Array(12),
      }),
    };

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideSecurity(
          withRegexSecurity(),
          withWebCrypto(),
          withSecureStorage(),
          withInputSanitizer(),
          withPasswordStrength(),
          withRateLimiter(),
        ),
        ...(options?.mockCrypto ? [{ provide: WebCryptoService, useValue: cryptoMock }] : []),
      ],
    });

    const fixture = TestBed.createComponent(SecurityDemoComponent);
    fixture.detectChanges();

    const regexCard = fixture.debugElement.query(By.directive(RegexSecurityCardComponent))
      .componentInstance as RegexSecurityCardComponent;
    const webCryptoCard = fixture.debugElement.query(By.directive(WebCryptoCardComponent))
      .componentInstance as WebCryptoCardComponent;

    return {
      fixture,
      el: fixture.nativeElement as HTMLElement,
      regexCard,
      webCryptoCard,
      analyzer: TestBed.inject(RegexAnalyzerService),
      cryptoMock,
      mockHmacKey,
      mockAesKey,
    };
  }

  it('uses a ReDoS-safe default email regex that passes RegexAnalyzerService and matches test@example.com', async () => {
    const { fixture, regexCard, analyzer } = setup();

    expect(regexCard.regexPattern()).toBe('^[a-z0-9._%+-]+@[a-z0-9-]+\\.[a-z]+$');
    expect(regexCard.regexInput()).toBe('test@example.com');

    const analysis = await analyzer.analyzePatternSecurity(regexCard.regexPattern());
    expect(analysis.safe).toBe(true);
    expect(analysis.risk).toBe('low');
    expect(analysis.warnings).toEqual([]);

    await regexCard.testRegex();
    fixture.detectChanges();

    expect(regexCard.regexStatus()).toBe('done');
    expect(regexCard.regexResult()).toBe('Match found');
  });

  it('applies presets, clears prior regex results, and rejects the ReDoS demo pattern', async () => {
    const { fixture, el, regexCard } = setup();

    // Run default safe test first so prior result/time/status are populated
    await regexCard.testRegex();
    fixture.detectChanges();
    expect(regexCard.regexResult()).toBe('Match found');
    expect(regexCard.regexTime()).not.toBeNull();
    const matchBanner = el.querySelector('[data-testid="regex-status-banner"]') as HTMLElement;
    expect(matchBanner.getAttribute('role')).toBe('status');
    expect(matchBanner.getAttribute('aria-live')).toBe('polite');
    expect(matchBanner.textContent).toContain('ms');

    // Select ReDoS Demo Pattern preset
    const redosPresetBtn = el.querySelector(
      '[data-testid="sec-regex-preset-redos"]',
    ) as HTMLButtonElement;
    redosPresetBtn.click();
    fixture.detectChanges();

    expect(regexCard.regexPattern()).toBe('^(a+)+$');
    expect(regexCard.regexInput()).toBe('aaaaaaaaaaaaaaaaaaaa!');
    expect(regexCard.regexResult()).toBeNull();
    expect(regexCard.regexTime()).toBeNull();
    expect(regexCard.regexStatus()).toBe('idle');

    // Run Safe Test with ReDoS preset -> must be rejected statically
    await regexCard.testRegex();
    fixture.detectChanges();

    expect(regexCard.regexStatus()).toBe('error');
    expect(regexCard.regexResult()).toContain('Pattern rejected');
    const errorBanner = el.querySelector('[data-testid="regex-status-banner"]') as HTMLElement;
    expect(errorBanner.getAttribute('role')).toBe('alert');
    expect(errorBanner.getAttribute('aria-live')).toBe('assertive');

    // Select Safe Email preset -> restores defaults and clears error state
    const safeEmailPresetBtn = el.querySelector(
      '[data-testid="sec-regex-preset-safe-email"]',
    ) as HTMLButtonElement;
    safeEmailPresetBtn.click();
    fixture.detectChanges();

    expect(regexCard.regexPattern()).toBe('^[a-z0-9._%+-]+@[a-z0-9-]+\\.[a-z]+$');
    expect(regexCard.regexInput()).toBe('test@example.com');
    expect(regexCard.regexResult()).toBeNull();
    expect(regexCard.regexTime()).toBeNull();
    expect(regexCard.regexStatus()).toBe('idle');
  });

  it('shows an initial WebCrypto preview hint and processes the editable cryptoInput payload', async () => {
    const { fixture, el, webCryptoCard, cryptoMock, mockHmacKey, mockAesKey } = setup({
      mockCrypto: true,
    });

    const input = el.querySelector('#sec-crypto-input') as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(webCryptoCard.cryptoInput()).toBe('Sensitive project data');

    // Initial preview hint is visible before any crypto output exists
    expect(el.querySelector('[data-testid="sec-crypto-initial-hint"]')).toBeTruthy();

    // Update payload and run SHA-256, HMAC, and AES-GCM
    webCryptoCard.cryptoInput.set('Custom secret payload');
    fixture.detectChanges();

    await webCryptoCard.hashData();
    await webCryptoCard.generateHmac();
    await webCryptoCard.encryptAes();
    fixture.detectChanges();

    expect(cryptoMock.hash).toHaveBeenCalledWith('Custom secret payload');
    expect(cryptoMock.sign).toHaveBeenCalledWith(mockHmacKey, 'Custom secret payload');
    expect(cryptoMock.encryptAes).toHaveBeenCalledWith(mockAesKey, 'Custom secret payload');
    expect(webCryptoCard.hashResult()).toBe('deadbeef0123456789');
    expect(webCryptoCard.hmacSignature()).toBe('hmac-signature-hex');
    expect(webCryptoCard.encryptedData()).toBe('cafebabe');

    // Initial hint is hidden once output is present
    expect(el.querySelector('[data-testid="sec-crypto-initial-hint"]')).toBeNull();
  });

  it('disables WebCrypto actions and shows an inline prompt when cryptoInput is empty or whitespace', async () => {
    const { fixture, el, webCryptoCard, cryptoMock } = setup({ mockCrypto: true });

    webCryptoCard.cryptoInput.set('   ');
    fixture.detectChanges();

    expect(webCryptoCard.hasCryptoInput()).toBe(false);
    expect(el.querySelector('[data-testid="sec-crypto-empty-hint"]')).toBeTruthy();

    const buttons = Array.from(el.querySelectorAll('button')).filter((btn) =>
      ['SHA-256', 'HMAC', 'AES-GCM'].includes(btn.textContent?.trim() ?? ''),
    );
    expect(buttons).toHaveLength(3);
    for (const btn of buttons) {
      expect(btn.disabled).toBe(true);
    }

    await webCryptoCard.hashData();
    await webCryptoCard.generateHmac();
    await webCryptoCard.encryptAes();

    expect(cryptoMock.hash).not.toHaveBeenCalled();
    expect(cryptoMock.sign).not.toHaveBeenCalled();
    expect(cryptoMock.encryptAes).not.toHaveBeenCalled();
  });
});
